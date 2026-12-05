//! Embedded Multi-Tab Lumina Browser (`browser.rs`)
//!
//! Manages true embedded child WebViews (`lumina-btab-<id>`) attached directly inside
//! the `main` Tauri window via `Window::add_child` (never floating modal windows).
//!
//! Architecture & Safeguards:
//! - **Memory Protection**: Enforces an LRU cap (`MAX_LIVE_WEBVIEWS = 4`) of live child
//!   WebView2 processes. Background tabs beyond the cap are automatically suspended
//!   (`webview.close()`) to release RAM/CPU while keeping their tab metadata intact.
//! - **Persistent Sessions**: Uses a dedicated `lumina-browser-profile` data directory
//!   under `app_local_data_dir` so site logins, cookies, and storage persist cleanly.
//! - **Zero Popup Escapes**: Intercepts `target="_blank"` / `window.open` via
//!   `on_new_window` and emits `lumina-browser:open-tab` so search results open inside
//!   Lumina Browser tabs instead of spawning separate windows.
//! - **Safe Login Autofill**: `browser_autofill_login` fills saved credentials into
//!   visible email/username/password inputs using JSON-escaped values.

use std::sync::Mutex;
use serde::{Deserialize, Serialize};
use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl,
};

const BROWSER_TAB_PREFIX: &str = "lumina-btab-";
const MAX_LIVE_WEBVIEWS: usize = 4;

static LIVE_TABS_LRU: Mutex<Vec<String>> = Mutex::new(Vec::new());

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BrowserViewportBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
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

/// Child WebViews are natively attached inside `main` and move with it automatically.
pub fn sync_browser_tabs_with_main(_app: &tauri::AppHandle) {}

#[cfg(target_os = "windows")]
fn bring_child_webview_to_front(app: &tauri::AppHandle, webview: &tauri::Webview) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
    };
    let main_hwnd_raw = app
        .get_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as isize);

    let _ = webview.with_webview(move |platform_wv| unsafe {
        let controller = platform_wv.controller();
        let mut child_hwnd = HWND::default();
        if controller.ParentWindow(&mut child_hwnd).is_ok() && !child_hwnd.is_invalid() {
            if main_hwnd_raw != Some(child_hwnd.0 as isize) {
                let _ = SetWindowPos(
                    child_hwnd,
                    Some(HWND_TOP),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                );
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn bring_child_webview_to_front(_app: &tauri::AppHandle, _webview: &tauri::Webview) {}

fn hide_other_browser_tabs(app: &tauri::AppHandle, keep_label: Option<&str>) {
    for (label, webview) in app.webviews() {
        if label.starts_with(BROWSER_TAB_PREFIX) && keep_label != Some(label.as_str()) {
            let _ = webview.hide();
        }
    }
}

fn compute_physical_bounds(
    app: &tauri::AppHandle,
    bounds: &BrowserViewportBounds,
) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    let scale = app
        .get_window("main")
        .and_then(|w| w.scale_factor().ok())
        .unwrap_or(1.0)
        .max(0.5);
    let x = (bounds.x.max(0.0) * scale).round() as i32;
    let y = (bounds.y.max(0.0) * scale).round() as i32;
    let w = (bounds.width.max(120.0) * scale).round() as u32;
    let h = (bounds.height.max(120.0) * scale).round() as u32;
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

/// Creates (or activates & repositions) a true embedded child WebView inside `main`
/// for an internal Lumina Browser tab, enforcing the LRU memory cap.
#[tauri::command]
pub async fn browser_sync_tab(
    app: tauri::AppHandle,
    tab_id: String,
    url: String,
    bounds: BrowserViewportBounds,
    visible: bool,
) -> Result<(), String> {
    let parsed = validate_browser_url(&url)?;
    let label = tab_label(&tab_id);
    let (pos, size) = compute_physical_bounds(&app, &bounds);

    if visible {
        hide_other_browser_tabs(&app, Some(&label));
    }

    if let Some(existing) = app.get_webview(&label) {
        if let Ok(curr) = existing.url() {
            if curr.as_str() != parsed.as_str() {
                let _ = existing.navigate(parsed);
            }
        }
        let _ = existing.set_size(size);
        let _ = existing.set_position(pos);
        if visible {
            let _ = existing.show();
            bring_child_webview_to_front(&app, &existing);
            touch_tab_and_evict_lru(&app, &tab_id);
        } else {
            let _ = existing.hide();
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

    let mut builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed))
        .on_navigation(move |nav_url| {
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

    // Dedicated persistent profile directory so cookies & logins survive restarts cleanly.
    if let Ok(data_dir) = app.path().app_local_data_dir() {
        let profile_dir = data_dir.join("lumina-browser-profile");
        let _ = std::fs::create_dir_all(&profile_dir);
        builder = builder.data_directory(profile_dir);
    }

    let child = main_win
        .add_child(builder, pos, size)
        .map_err(|e| format!("Failed to embed browser tab webview: {}", e))?;

    if visible {
        let _ = child.show();
        bring_child_webview_to_front(&app, &child);
        touch_tab_and_evict_lru(&app, &tab_id);
    } else {
        let _ = child.hide();
    }

    Ok(())
}

/// Updates bounds & visibility for an existing embedded browser tab without triggering navigation.
#[tauri::command]
pub async fn browser_set_bounds(
    app: tauri::AppHandle,
    tab_id: String,
    bounds: BrowserViewportBounds,
    visible: bool,
) -> Result<(), String> {
    let label = tab_label(&tab_id);
    let (pos, size) = compute_physical_bounds(&app, &bounds);

    if visible {
        hide_other_browser_tabs(&app, Some(&label));
    }

    if let Some(webview) = app.get_webview(&label) {
        let _ = webview.set_size(size);
        let _ = webview.set_position(pos);
        if visible {
            let _ = webview.show();
            bring_child_webview_to_front(&app, &webview);
        } else {
            let _ = webview.hide();
        }
    }
    Ok(())
}

/// Navigates an existing embedded browser tab to a validated URL.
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

/// Runs back, forward, or reload inside an existing embedded browser tab.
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

/// Hides all embedded Lumina Browser tab WebViews (e.g. when switching workspace tabs or opening modals).
#[tauri::command]
pub async fn browser_hide_all(app: tauri::AppHandle) -> Result<(), String> {
    hide_other_browser_tabs(&app, None);
    Ok(())
}

/// Closes and destroys a specific embedded browser tab WebView (immediately stopping audio/video & freeing RAM).
#[tauri::command]
pub async fn browser_close_tab(app: tauri::AppHandle, tab_id: String) -> Result<(), String> {
    let label = tab_label(&tab_id);
    remove_from_lru(&tab_id);
    if let Some(webview) = app.get_webview(&label) {
        let _ = webview.close();
    }
    Ok(())
}

/// Suspends all background browser WebViews except `keep_tab_id` to reclaim memory on demand.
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

/// Fills saved login credentials into visible username/email and password fields on the active tab.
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
