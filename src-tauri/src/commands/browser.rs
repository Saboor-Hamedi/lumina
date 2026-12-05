//! Embedded Side-Docked Lumina Browser (`browser.rs`)
//!
//! Manages embedded child WebViews (`lumina-btab-<id>`) attached inside the `main`
//! Tauri window for `LuminaBrowserDock` (the draggable left/right side dock on the backdrop).
//!
//! - Exact CSS-to-physical pixel mapping via live `main.inner_size()`
//! - Atomic `set_bounds` + Windows `SetWindowPos` / `ICoreWebView2Controller::SetBounds`
//! - Race-safe `BROWSER_VISIBILITY_EPOCH` & `CREATING_TABS` creation guard
//! - Automatic `COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW` on hidden tabs + LRU cap (3)
//! - Cross-platform support across Windows, macOS, and Linux
//! - Zero CSS/theme/accent injection into websites.

use std::collections::{HashMap, HashSet};
#[cfg(not(target_os = "macos"))]
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
#[cfg(not(target_os = "macos"))]
use std::sync::OnceLock;
use serde::{Deserialize, Serialize};
use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    Emitter, Manager, PhysicalPosition, PhysicalSize, Rect, WebviewUrl,
};

const BROWSER_TAB_PREFIX: &str = "lumina-btab-";
const MAX_LIVE_WEBVIEWS: usize = 3;
const BROWSER_KEY_HOST: &str = "lumina-browser-key.invalid";

/// Strictly keyboard-only forwarder (zero CSS/theme touches) so Alt+Shift+ArrowLeft/Right
/// resizes the Lumina Browser dock even while keyboard focus is inside an external website.
const BROWSER_SHORTCUT_BRIDGE_SCRIPT: &str = r#"(function() {
  if (window !== window.top) return;
  window.addEventListener('keydown', function(e) {
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        var action = e.key === 'ArrowLeft' ? 'resize-left' : 'resize-right';
        try { window.location.assign('https://lumina-browser-key.invalid/' + action); } catch (_) {}
      }
    }
  }, true);
})();"#;

static LIVE_TABS_LRU: Mutex<Vec<String>> = Mutex::new(Vec::new());
static CREATING_TABS: Mutex<Option<HashSet<String>>> = Mutex::new(None);
static LAST_ACTIVE_BOUNDS: Mutex<Option<(String, BrowserViewportBounds)>> = Mutex::new(None);
static LAST_APPLIED_PHYSICAL: Mutex<Option<(String, i32, i32, u32, u32)>> = Mutex::new(None);
static LAST_APPLIED_ZOOM: Mutex<Option<HashMap<String, f64>>> = Mutex::new(None);
static BROWSER_VISIBILITY_EPOCH: AtomicU64 = AtomicU64::new(0);
#[cfg(not(target_os = "macos"))]
static PROFILE_DIR_CACHE: OnceLock<Option<PathBuf>> = OnceLock::new();

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserViewportBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub viewport_width: Option<f64>,
    #[serde(default)]
    pub viewport_height: Option<f64>,
}

fn tab_label(tab_id: &str) -> String {
    let clean: String = tab_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(40)
        .collect();
    format!(
        "{}{}",
        BROWSER_TAB_PREFIX,
        if clean.is_empty() { "default" } else { &clean }
    )
}

fn validate_browser_url(raw: &str) -> Result<tauri::Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 4096 {
        return Err("Invalid URL".to_string());
    }
    let parsed = tauri::Url::parse(trimmed).map_err(|e| format!("Invalid URL: {}", e))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        other => Err(format!("Unsupported URL scheme: {}", other)),
    }
}

/// Re-applies the active embedded browser tab's exact viewport bounds and Z-order
/// whenever `main` is resized, maximized/restored, or refocused.
pub fn sync_browser_tabs_with_main(app: &tauri::AppHandle) {
    let snapshot = LAST_ACTIVE_BOUNDS
        .lock()
        .ok()
        .and_then(|guard| guard.clone());
    let Some((label, bounds)) = snapshot else {
        return;
    };
    if let Some(webview) = app.get_webview(&label) {
        if let Ok(mut applied) = LAST_APPLIED_PHYSICAL.lock() {
            *applied = None;
        }
        let (pos, size) = compute_physical_bounds(app, &bounds);
        apply_webview_bounds_and_visibility(app, &webview, pos, size, true);
    }
}

#[cfg(target_os = "windows")]
fn apply_windows_child_bounds_and_zorder(
    app: &tauri::AppHandle,
    webview: &tauri::Webview,
    pos: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_SHOWWINDOW,
    };
    let main_hwnd_raw = app
        .get_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as isize);

    let x = pos.x;
    let y = pos.y;
    let w = size.width as i32;
    let h = size.height as i32;

    let _ = webview.with_webview(move |platform_wv| unsafe {
        let controller = platform_wv.controller();
        let mut child_hwnd = HWND::default();
        if controller.ParentWindow(&mut child_hwnd).is_ok() && !child_hwnd.is_invalid() {
            if main_hwnd_raw != Some(child_hwnd.0 as isize) {
                let _ = SetWindowPos(
                    child_hwnd,
                    Some(HWND_TOP),
                    x,
                    y,
                    w,
                    h,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW,
                );
                let _ = controller.SetBounds(RECT {
                    left: 0,
                    top: 0,
                    right: w,
                    bottom: h,
                });
            } else {
                let _ = controller.SetBounds(RECT {
                    left: x,
                    top: y,
                    right: x + w,
                    bottom: y + h,
                });
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn apply_windows_child_bounds_and_zorder(
    _app: &tauri::AppHandle,
    _webview: &tauri::Webview,
    _pos: PhysicalPosition<i32>,
    _size: PhysicalSize<u32>,
) {}

fn apply_webview_zoom(webview: &tauri::Webview, zoom: f64) {
    let clamped = (zoom.clamp(0.5, 1.5) * 100.0).round() / 100.0;
    let label = webview.label().to_string();
    let unchanged = LAST_APPLIED_ZOOM
        .lock()
        .ok()
        .and_then(|g| g.as_ref().and_then(|m| m.get(&label).copied()))
        .map(|prev| (prev - clamped).abs() < 0.005)
        .unwrap_or(false);
    if unchanged {
        return;
    }
    if webview.set_zoom(clamped).is_ok() {
        if let Ok(mut guard) = LAST_APPLIED_ZOOM.lock() {
            guard.get_or_insert_with(HashMap::new).insert(label, clamped);
        }
    }
}

#[cfg(target_os = "windows")]
fn set_webview_memory_level(webview: &tauri::Webview, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows::core::Interface;

    let level = if low {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
    } else {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
    };
    let _ = webview.with_webview(move |platform_wv| unsafe {
        if let Ok(core) = platform_wv.controller().CoreWebView2() {
            if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                let _ = core19.SetMemoryUsageTargetLevel(level);
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn set_webview_memory_level(_webview: &tauri::Webview, _low: bool) {}

fn apply_webview_bounds_and_visibility(
    app: &tauri::AppHandle,
    webview: &tauri::Webview,
    pos: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    visible: bool,
) {
    let label = webview.label().to_string();
    if !visible {
        if let Ok(mut applied) = LAST_APPLIED_PHYSICAL.lock() {
            if applied.as_ref().map(|(l, ..)| l == &label).unwrap_or(false) {
                *applied = None;
            }
        }
        let _ = webview.hide();
        set_webview_memory_level(webview, true);
        return;
    }

    let next_key = (label.clone(), pos.x, pos.y, size.width, size.height);
    let unchanged = LAST_APPLIED_PHYSICAL
        .lock()
        .ok()
        .map(|g| g.as_ref() == Some(&next_key))
        .unwrap_or(false);
    if unchanged {
        return;
    }

    let _ = webview.set_bounds(Rect {
        position: pos.into(),
        size: size.into(),
    });
    let _ = webview.show();
    set_webview_memory_level(webview, false);
    apply_windows_child_bounds_and_zorder(app, webview, pos, size);

    if let Ok(mut applied) = LAST_APPLIED_PHYSICAL.lock() {
        *applied = Some(next_key);
    }
}

fn hide_other_browser_tabs(app: &tauri::AppHandle, keep_label: Option<&str>) {
    if keep_label.is_none() {
        if let Ok(mut applied) = LAST_APPLIED_PHYSICAL.lock() {
            *applied = None;
        }
    }
    for (label, webview) in app.webviews() {
        if label.starts_with(BROWSER_TAB_PREFIX) && keep_label != Some(label.as_str()) {
            let _ = webview.hide();
            set_webview_memory_level(&webview, true);
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn resolve_profile_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    PROFILE_DIR_CACHE
        .get_or_init(|| {
            app.path().app_local_data_dir().ok().map(|data_dir| {
                let profile_dir = data_dir.join("lumina-browser-profile");
                let _ = std::fs::create_dir_all(&profile_dir);
                profile_dir
            })
        })
        .clone()
}

fn compute_physical_bounds(
    app: &tauri::AppHandle,
    bounds: &BrowserViewportBounds,
) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    let main_win = app.get_window("main");
    let fallback_scale = main_win
        .as_ref()
        .and_then(|w| w.scale_factor().ok())
        .unwrap_or(1.0)
        .max(0.5);
    let inner = main_win.as_ref().and_then(|w| w.inner_size().ok());

    let (scale_x, scale_y) = match (inner, bounds.viewport_width, bounds.viewport_height) {
        (Some(sz), Some(vw), Some(vh)) if vw >= 50.0 && vh >= 50.0 => {
            ((sz.width as f64 / vw).max(0.5), (sz.height as f64 / vh).max(0.5))
        }
        _ => (fallback_scale, fallback_scale),
    };

    let mut x = (bounds.x.max(0.0) * scale_x).round() as i32;
    let mut y = (bounds.y.max(0.0) * scale_y).round() as i32;
    let mut w = (bounds.width.max(120.0) * scale_x).round() as u32;
    let mut h = (bounds.height.max(120.0) * scale_y).round() as u32;

    if let Some(sz) = inner {
        if sz.width > 0 && sz.height > 0 {
            x = x.clamp(0, sz.width.saturating_sub(1) as i32);
            y = y.clamp(0, sz.height.saturating_sub(1) as i32);
            let max_w = sz.width.saturating_sub(x as u32).max(1);
            let max_h = sz.height.saturating_sub(y as u32).max(1);
            w = w.min(max_w);
            h = h.min(max_h);
        }
    }

    (PhysicalPosition::new(x, y), PhysicalSize::new(w, h))
}

fn touch_tab_and_evict_lru(app: &tauri::AppHandle, tab_id: &str) {
    let evicted: Vec<String> = {
        let Ok(mut lru) = LIVE_TABS_LRU.lock() else {
            return;
        };
        lru.retain(|id| id != tab_id);
        lru.insert(0, tab_id.to_string());
        if lru.len() > MAX_LIVE_WEBVIEWS {
            lru.split_off(MAX_LIVE_WEBVIEWS)
        } else {
            Vec::new()
        }
    };

    for old_id in evicted {
        let old_label = tab_label(&old_id);
        if let Some(webview) = app.get_webview(&old_label) {
            let _ = webview.close();
        }
        let _ = app.emit_to(
            "main",
            "lumina-browser:tab-suspended",
            serde_json::json!({ "tabId": old_id }),
        );
    }
}

fn remove_from_lru(tab_id: &str) {
    if let Ok(mut lru) = LIVE_TABS_LRU.lock() {
        lru.retain(|id| id != tab_id);
    }
}

#[tauri::command]
pub async fn browser_sync_tab(
    app: tauri::AppHandle,
    tab_id: String,
    url: String,
    bounds: BrowserViewportBounds,
    visible: bool,
    zoom: Option<f64>,
) -> Result<(), String> {
    let parsed = validate_browser_url(&url)?;
    let label = tab_label(&tab_id);
    let (pos, size) = compute_physical_bounds(&app, &bounds);
    let epoch = BROWSER_VISIBILITY_EPOCH.load(Ordering::SeqCst);

    if visible {
        hide_other_browser_tabs(&app, Some(&label));
        if let Ok(mut last) = LAST_ACTIVE_BOUNDS.lock() {
            *last = Some((label.clone(), bounds.clone()));
        }
    }

    if let Some(existing) = app.get_webview(&label) {
        if let Ok(curr) = existing.url() {
            if curr.as_str() != parsed.as_str() {
                let _ = existing.navigate(parsed);
            }
        }
        if let Some(z) = zoom {
            apply_webview_zoom(&existing, z);
        }
        apply_webview_bounds_and_visibility(&app, &existing, pos, size, visible);
        if visible {
            touch_tab_and_evict_lru(&app, &tab_id);
        }
        return Ok(());
    }

    {
        let Ok(mut guard) = CREATING_TABS.lock() else {
            return Ok(());
        };
        let set = guard.get_or_insert_with(HashSet::new);
        if !set.insert(label.clone()) {
            return Ok(());
        }
    }

    struct CreationGuard(String);
    impl Drop for CreationGuard {
        fn drop(&mut self) {
            if let Ok(mut guard) = CREATING_TABS.lock() {
                if let Some(set) = guard.as_mut() {
                    set.remove(&self.0);
                }
            }
        }
    }
    let _creation_guard = CreationGuard(label.clone());

    if let Some(existing) = app.get_webview(&label) {
        if let Ok(curr) = existing.url() {
            if curr.as_str() != parsed.as_str() {
                let _ = existing.navigate(parsed);
            }
        }
        if let Some(z) = zoom {
            apply_webview_zoom(&existing, z);
        }
        apply_webview_bounds_and_visibility(&app, &existing, pos, size, visible);
        if visible {
            touch_tab_and_evict_lru(&app, &tab_id);
        }
        return Ok(());
    }

    let main_win = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;

    let nav_app = app.clone();
    let nav_tab_id = tab_id.clone();
    let title_app = app.clone();
    let title_tab_id = tab_id.clone();
    let new_win_app = app.clone();

    #[allow(unused_mut)]
    let mut builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed))
        .initialization_script(BROWSER_SHORTCUT_BRIDGE_SCRIPT)
        .on_navigation(move |nav_url| {
            if nav_url.host_str() == Some(BROWSER_KEY_HOST) {
                let action = nav_url.path().trim_matches('/');
                if action == "resize-left" || action == "resize-right" {
                    let _ = nav_app.emit_to(
                        "main",
                        "lumina-browser:shortcut",
                        serde_json::json!({ "action": action }),
                    );
                }
                return false;
            }
            let s = nav_url.as_str();
            if s.starts_with("http://") || s.starts_with("https://") {
                let _ = nav_app.emit_to(
                    "main",
                    "lumina-browser:tab-navigated",
                    serde_json::json!({ "tabId": nav_tab_id, "url": s }),
                );
            }
            true
        })
        .on_document_title_changed(move |_webview, doc_title| {
            let trimmed = doc_title.trim();
            if !trimmed.is_empty() {
                let _ = title_app.emit_to(
                    "main",
                    "lumina-browser:tab-title",
                    serde_json::json!({ "tabId": title_tab_id, "title": trimmed }),
                );
            }
        })
        .on_new_window(move |new_url, _features| {
            let s = new_url.as_str();
            if s.starts_with("http://") || s.starts_with("https://") {
                let _ = new_win_app.emit_to(
                    "main",
                    "lumina-browser:open-tab",
                    serde_json::json!({ "url": s }),
                );
            }
            NewWindowResponse::Deny
        });

    #[cfg(not(target_os = "macos"))]
    if let Some(profile_dir) = resolve_profile_dir(&app) {
        builder = builder.data_directory(profile_dir);
    }

    let child = main_win
        .add_child(builder, pos, size)
        .map_err(|e| format!("Failed to embed browser tab webview: {}", e))?;

    if let Some(z) = zoom {
        apply_webview_zoom(&child, z);
    }

    let still_visible = visible && BROWSER_VISIBILITY_EPOCH.load(Ordering::SeqCst) == epoch;
    let (final_pos, final_size) = LAST_ACTIVE_BOUNDS
        .lock()
        .ok()
        .and_then(|g| g.as_ref().filter(|(l, _)| l == &label).map(|(_, b)| compute_physical_bounds(&app, b)))
        .unwrap_or((pos, size));
    apply_webview_bounds_and_visibility(&app, &child, final_pos, final_size, still_visible);
    if still_visible {
        touch_tab_and_evict_lru(&app, &tab_id);
    }

    Ok(())
}

#[tauri::command]
pub async fn browser_set_bounds(
    app: tauri::AppHandle,
    tab_id: String,
    bounds: BrowserViewportBounds,
    visible: bool,
    zoom: Option<f64>,
) -> Result<(), String> {
    let label = tab_label(&tab_id);
    let (pos, size) = compute_physical_bounds(&app, &bounds);

    if visible {
        hide_other_browser_tabs(&app, Some(&label));
        if let Ok(mut last) = LAST_ACTIVE_BOUNDS.lock() {
            *last = Some((label.clone(), bounds));
        }
    }

    if let Some(webview) = app.get_webview(&label) {
        if let Some(z) = zoom {
            apply_webview_zoom(&webview, z);
        }
        apply_webview_bounds_and_visibility(&app, &webview, pos, size, visible);
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_set_zoom(
    app: tauri::AppHandle,
    tab_id: String,
    zoom: f64,
) -> Result<(), String> {
    let label = tab_label(&tab_id);
    if let Some(webview) = app.get_webview(&label) {
        apply_webview_zoom(&webview, zoom);
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_navigate(
    app: tauri::AppHandle,
    tab_id: String,
    url: String,
) -> Result<(), String> {
    let parsed = validate_browser_url(&url)?;
    let label = tab_label(&tab_id);
    if let Some(webview) = app.get_webview(&label) {
        webview.navigate(parsed).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_history_nav(
    app: tauri::AppHandle,
    tab_id: String,
    action: String,
) -> Result<(), String> {
    let label = tab_label(&tab_id);
    let Some(webview) = app.get_webview(&label) else {
        return Ok(());
    };
    let script = match action.as_str() {
        "back" => "window.history.back()",
        "forward" => "window.history.forward()",
        "reload" => "window.location.reload()",
        _ => return Err(format!("Unknown browser action: {}", action)),
    };
    webview.eval(script).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn browser_hide_all(app: tauri::AppHandle) -> Result<(), String> {
    BROWSER_VISIBILITY_EPOCH.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut last) = LAST_ACTIVE_BOUNDS.lock() {
        *last = None;
    }
    hide_other_browser_tabs(&app, None);
    Ok(())
}

#[tauri::command]
pub async fn browser_close_all(app: tauri::AppHandle) -> Result<(), String> {
    BROWSER_VISIBILITY_EPOCH.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut last) = LAST_ACTIVE_BOUNDS.lock() {
        *last = None;
    }
    if let Ok(mut applied) = LAST_APPLIED_PHYSICAL.lock() {
        *applied = None;
    }
    if let Ok(mut lru) = LIVE_TABS_LRU.lock() {
        lru.clear();
    }
    if let Ok(mut z) = LAST_APPLIED_ZOOM.lock() {
        if let Some(map) = z.as_mut() {
            map.clear();
        }
    }
    for (label, webview) in app.webviews() {
        if label.starts_with(BROWSER_TAB_PREFIX) {
            let _ = webview.close();
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_close_tab(app: tauri::AppHandle, tab_id: String) -> Result<(), String> {
    let label = tab_label(&tab_id);
    if let Ok(mut last) = LAST_ACTIVE_BOUNDS.lock() {
        if last.as_ref().map(|(l, _)| l == &label).unwrap_or(false) {
            *last = None;
        }
    }
    remove_from_lru(&tab_id);
    if let Some(webview) = app.get_webview(&label) {
        let _ = webview.close();
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_suspend_inactive(
    app: tauri::AppHandle,
    keep_tab_id: Option<String>,
) -> Result<usize, String> {
    let keep_label = keep_tab_id.as_deref().map(tab_label);
    let mut suspended_ids: Vec<String> = Vec::new();

    if let Ok(mut lru) = LIVE_TABS_LRU.lock() {
        let mut retained = Vec::new();
        for id in lru.drain(..) {
            if keep_tab_id.as_deref() == Some(id.as_str()) {
                retained.push(id);
            } else {
                suspended_ids.push(id);
            }
        }
        *lru = retained;
    }

    for (label, webview) in app.webviews() {
        if label.starts_with(BROWSER_TAB_PREFIX) && keep_label.as_deref() != Some(label.as_str()) {
            let _ = webview.close();
        }
    }

    for id in &suspended_ids {
        let _ = app.emit_to(
            "main",
            "lumina-browser:tab-suspended",
            serde_json::json!({ "tabId": id }),
        );
    }

    Ok(suspended_ids.len())
}

#[tauri::command]
pub async fn browser_autofill_login(
    app: tauri::AppHandle,
    tab_id: String,
    username: String,
    password: String,
) -> Result<(), String> {
    let label = tab_label(&tab_id);
    let Some(webview) = app.get_webview(&label) else {
        return Err("Active browser tab is not loaded".to_string());
    };
    let user_json = serde_json::to_string(&username).map_err(|e| e.to_string())?;
    let pass_json = serde_json::to_string(&password).map_err(|e| e.to_string())?;

    let script = format!(
        r#"(function() {{
  const u = {user};
  const p = {pass};
  const setVal = (el, val) => {{
    if (!el || !val) return;
    const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    if (proto && proto.set) proto.set.call(el, val);
    else el.value = val;
    el.dispatchEvent(new Event('input', {{ bubbles: true }}));
    el.dispatchEvent(new Event('change', {{ bubbles: true }}));
  }};
  const visible = (el) => el && el.offsetParent !== null && !el.disabled && !el.readOnly;
  const userInputs = Array.from(document.querySelectorAll(
    'input[type="email"], input[autocomplete="username"], input[autocomplete="email"], input[name*="user" i], input[name*="email" i], input[name*="login" i], input[type="text"]'
  )).filter(visible);
  const passInputs = Array.from(document.querySelectorAll(
    'input[type="password"], input[autocomplete="current-password"]'
  )).filter(visible);
  if (u && userInputs[0]) setVal(userInputs[0], u);
  if (p && passInputs[0]) setVal(passInputs[0], p);
}})();"#,
        user = user_json,
        pass = pass_json
    );

    webview.eval(&script).map_err(|e| e.to_string())
}
