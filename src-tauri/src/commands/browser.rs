//! Embedded Side-Docked Lumina Browser (`browser.rs`)
//!
//! Uses a **single warm embedded child WebView** (`lumina-btab-main`) inside the `main`
//! Tauri window for `LuminaBrowserDock`.
//!
//! Why a single warm child WebView:
//! - Opening Tab 2, 3, 4... never spawns a second WebView2 environment on the same
//!   locked `lumina-browser-profile` directory, completely eliminating the Windows
//!   WebView2 multi-tab deadlock/freeze and cutting RAM usage dramatically.
//! - Switching tabs simply navigates the warm WebView (`<1ms` dispatch).
//! - Hidden browser docks automatically switch to `COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW`.
//! - Works seamlessly across Windows, macOS, and Linux with zero CSS/theme injection.

#[cfg(not(target_os = "macos"))]
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
#[cfg(not(target_os = "macos"))]
use std::sync::OnceLock;
use serde::{Deserialize, Serialize};
#[cfg(not(target_os = "windows"))]
use tauri::Rect;
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder},
    Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl,
};

const BROWSER_VIEW_LABEL: &str = "lumina-btab-main";
const BROWSER_KEY_HOST: &str = "lumina-browser-key.invalid";

/// Strictly keyboard-only forwarder for non-Windows platforms (macOS/Linux) so
/// Alt+Shift+ArrowLeft/Right, Alt+ArrowLeft/Right, and Ctrl/Cmd +/-/0 work from inside
/// external websites. On Windows, WebView2's native `AcceleratorKeyPressed` handles these
/// directly at the controller level (before page inputs, iframes, and built-in accelerators).
#[cfg(not(target_os = "windows"))]
const BROWSER_SHORTCUT_BRIDGE_SCRIPT: &str = r#"(function() {
  if (window !== window.top) return;
  window.addEventListener('keydown', function(e) {
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        var action = e.key === 'ArrowLeft' ? 'resize-left' : 'resize-right';
        try { window.location.assign('https://lumina-browser-key.invalid/' + action); } catch (_) {}
      } else if (e.code === 'Backslash' || e.key === '\\' || e.key === '|') {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        try { window.location.assign('https://lumina-browser-key.invalid/toggle-browser'); } catch (_) {}
      }
    } else if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        var fAction = e.key === 'ArrowLeft' ? 'focus-left' : 'focus-right';
        try { window.location.assign('https://lumina-browser-key.invalid/' + fAction); } catch (_) {}
      }
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      var zAction = null;
      if (e.key === '=' || e.key === '+') zAction = 'zoom-in';
      else if (e.key === '-' || e.key === '_') zAction = 'zoom-out';
      else if (e.key === '0') zAction = 'zoom-reset';
      if (zAction) {
        e.preventDefault();
        e.stopPropagation();
        try { window.location.assign('https://lumina-browser-key.invalid/' + zAction); } catch (_) {}
      }
    }
  }, true);
})();"#;

static CREATING_VIEW: Mutex<bool> = Mutex::new(false);
static PENDING_NAV_URL: Mutex<Option<tauri::Url>> = Mutex::new(None);
static ACTIVE_TAB_ID: Mutex<Option<String>> = Mutex::new(None);
static LAST_ACTIVE_BOUNDS: Mutex<Option<BrowserViewportBounds>> = Mutex::new(None);
static LAST_APPLIED_PHYSICAL: Mutex<Option<(i32, i32, u32, u32, i32)>> = Mutex::new(None);
static LAST_APPLIED_CLIP: Mutex<Option<(u32, u32, i32)>> = Mutex::new(None);
static LAST_APPLIED_ZOOM: Mutex<Option<f64>> = Mutex::new(None);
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
    #[serde(default)]
    pub bottom_radius: Option<f64>,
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

/// Closes the warm embedded browser WebView and resets cached state (used on window teardown & close_all).
pub fn close_browser_views_sync(app: &tauri::AppHandle) {
    BROWSER_VISIBILITY_EPOCH.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut pending) = PENDING_NAV_URL.lock() {
        *pending = None;
    }
    if let Ok(mut last) = LAST_ACTIVE_BOUNDS.lock() {
        *last = None;
    }
    if let Ok(mut applied) = LAST_APPLIED_PHYSICAL.lock() {
        *applied = None;
    }
    if let Ok(mut clip) = LAST_APPLIED_CLIP.lock() {
        *clip = None;
    }
    if let Ok(mut z) = LAST_APPLIED_ZOOM.lock() {
        *z = None;
    }
    if let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) {
        let _ = webview.close();
    }
}

/// Re-applies the active embedded browser's exact viewport bounds and Z-order
/// whenever `main` is refocused.
pub fn sync_browser_tabs_with_main(app: &tauri::AppHandle) {
    let snapshot = LAST_ACTIVE_BOUNDS
        .lock()
        .ok()
        .and_then(|guard| guard.clone());
    let Some(bounds) = snapshot else {
        return;
    };
    if let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) {
        if let Ok(mut applied) = LAST_APPLIED_PHYSICAL.lock() {
            *applied = None;
        }
        let (pos, size, bottom_radius_px) = compute_physical_bounds(app, &bounds);
        apply_webview_bounds_and_visibility(app, &webview, pos, size, bottom_radius_px, true);
    }
}

/// Immediately clamps the currently applied physical WebView rect if `main` shrinks
/// faster than the renderer's next `ResizeObserver` frame, without ever recomputing
/// from stale logical viewport bounds.
pub fn clamp_browser_tabs_to_window(app: &tauri::AppHandle, new_size: PhysicalSize<u32>) {
    if new_size.width == 0 || new_size.height == 0 {
        return;
    }
    let current = LAST_APPLIED_PHYSICAL.lock().ok().and_then(|g| *g);
    let Some((x, y, w, h, radius)) = current else {
        return;
    };
    let clamped_x = x.clamp(0, new_size.width.saturating_sub(1) as i32);
    let clamped_y = y.clamp(0, new_size.height.saturating_sub(1) as i32);
    let max_w = new_size.width.saturating_sub(clamped_x as u32).max(1);
    let max_h = new_size.height.saturating_sub(clamped_y as u32).max(1);
    let clamped_w = w.min(max_w);
    let clamped_h = h.min(max_h);
    if (clamped_x, clamped_y, clamped_w, clamped_h) == (x, y, w, h) {
        return;
    }
    if let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) {
        apply_webview_bounds_and_visibility(
            app,
            &webview,
            PhysicalPosition::new(clamped_x, clamped_y),
            PhysicalSize::new(clamped_w, clamped_h),
            radius,
            true,
        );
    }
}

#[cfg(target_os = "windows")]
fn apply_windows_child_bounds_and_zorder(
    app: &tauri::AppHandle,
    webview: &tauri::Webview,
    pos: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    bring_to_front: bool,
) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW,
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
                let (insert_after, flags) = if bring_to_front {
                    (Some(HWND_TOP), SWP_NOACTIVATE | SWP_SHOWWINDOW)
                } else {
                    (None, SWP_NOACTIVATE | SWP_NOZORDER)
                };
                let _ = SetWindowPos(child_hwnd, insert_after, x, y, w, h, flags);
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
    _bring_to_front: bool,
) {}

/// Clips the child WebView's bottom-left and bottom-right corners to match the Lumina
/// dock card's exact border-radius while keeping top corners square (Windows GDI + macOS CALayer).
#[cfg(target_os = "windows")]
fn apply_bottom_round_clip(
    app: &tauri::AppHandle,
    webview: &tauri::Webview,
    size: PhysicalSize<u32>,
    bottom_radius_px: i32,
    _bottom_radius_logical: f64,
) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Gdi::{
        CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, SetWindowRgn, RGN_OR,
    };

    let main_hwnd_raw = app
        .get_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as isize);

    let w = size.width as i32;
    let h = size.height as i32;
    let r = bottom_radius_px.clamp(0, (w.min(h) / 2).max(0));

    let _ = webview.with_webview(move |platform_wv| unsafe {
        let controller = platform_wv.controller();
        let mut child_hwnd = HWND::default();
        if controller.ParentWindow(&mut child_hwnd).is_ok()
            && !child_hwnd.is_invalid()
            && main_hwnd_raw != Some(child_hwnd.0 as isize)
        {
            if r <= 0 || w <= 2 || h <= 2 {
                let _ = SetWindowRgn(child_hwnd, None, false);
                return;
            }
            let round_rgn = CreateRoundRectRgn(0, 0, w + 1, h + 1, r * 2, r * 2);
            let top_rect_rgn = CreateRectRgn(0, 0, w, (h - r).max(1));
            let combined = CreateRectRgn(0, 0, 1, 1);
            if !round_rgn.is_invalid() && !top_rect_rgn.is_invalid() && !combined.is_invalid() {
                let _ = CombineRgn(Some(combined), Some(round_rgn), Some(top_rect_rgn), RGN_OR);
                let _ = DeleteObject(round_rgn.into());
                let _ = DeleteObject(top_rect_rgn.into());
                // SetWindowRgn takes ownership of `combined` on non-zero return.
                // Use bRedraw=false so DWM composites on the next vsync without blocking the UI thread.
                if SetWindowRgn(child_hwnd, Some(combined), false) == 0 {
                    let _ = DeleteObject(combined.into());
                }
            } else {
                if !round_rgn.is_invalid() {
                    let _ = DeleteObject(round_rgn.into());
                }
                if !top_rect_rgn.is_invalid() {
                    let _ = DeleteObject(top_rect_rgn.into());
                }
                if !combined.is_invalid() {
                    let _ = DeleteObject(combined.into());
                }
            }
        }
    });
}

#[cfg(target_os = "macos")]
fn apply_bottom_round_clip(
    _app: &tauri::AppHandle,
    webview: &tauri::Webview,
    _size: PhysicalSize<u32>,
    _bottom_radius_px: i32,
    bottom_radius_logical: f64,
) {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;

    let radius = bottom_radius_logical.max(0.0);
    let _ = webview.with_webview(move |platform_wv| unsafe {
        let wk_webview = platform_wv.inner() as *mut AnyObject;
        if wk_webview.is_null() {
            return;
        }
        let _: () = msg_send![wk_webview, setWantsLayer: true];
        let layer: *mut AnyObject = msg_send![wk_webview, layer];
        if layer.is_null() {
            return;
        }
        let _: () = msg_send![layer, setCornerRadius: radius];
        let _: () = msg_send![layer, setMasksToBounds: radius > 0.0];
        let flipped: bool = msg_send![layer, isGeometryFlipped];
        let mask: usize = if flipped {
            (1 << 2) | (1 << 3)
        } else {
            (1 << 0) | (1 << 1)
        };
        let _: () = msg_send![layer, setMaskedCorners: mask];
    });
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn apply_bottom_round_clip(
    _app: &tauri::AppHandle,
    _webview: &tauri::Webview,
    _size: PhysicalSize<u32>,
    _bottom_radius_px: i32,
    _bottom_radius_logical: f64,
) {}

fn apply_webview_zoom(webview: &tauri::Webview, zoom: f64) {
    let clamped = (zoom.clamp(0.5, 1.5) * 100.0).round() / 100.0;
    let unchanged = LAST_APPLIED_ZOOM
        .lock()
        .ok()
        .and_then(|g| *g)
        .map(|prev| (prev - clamped).abs() < 0.005)
        .unwrap_or(false);
    if unchanged {
        return;
    }
    if webview.set_zoom(clamped).is_ok() {
        if let Ok(mut guard) = LAST_APPLIED_ZOOM.lock() {
            *guard = Some(clamped);
        }
    }
}

#[cfg(target_os = "windows")]
fn attach_native_focus_listener(app: &tauri::AppHandle, webview: &tauri::Webview) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Settings3, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
        COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN,
    };
    use webview2_com::{AcceleratorKeyPressedEventHandler, FocusChangedEventHandler};
    use windows::core::Interface;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetKeyState, VK_ADD, VK_CONTROL, VK_LEFT, VK_MENU, VK_OEM_5, VK_OEM_MINUS, VK_OEM_PLUS,
        VK_RIGHT, VK_SHIFT, VK_SUBTRACT,
    };

    let focus_app = app.clone();
    let key_app = app.clone();
    let _ = webview.with_webview(move |platform_wv| unsafe {
        let controller = platform_wv.controller();

        // Disable WebView2's built-in browser accelerators (Alt+Left/Right history nav, etc.)
        // so Lumina's surface focus & dock resize shortcuts work reliably even inside inputs.
        if let Ok(core) = controller.CoreWebView2() {
            if let Ok(settings) = core.Settings() {
                if let Ok(settings3) = settings.cast::<ICoreWebView2Settings3>() {
                    let _ = settings3.SetAreBrowserAcceleratorKeysEnabled(false);
                }
            }
        }

        let mut focus_token = Default::default();
        let focus_handler = FocusChangedEventHandler::create(Box::new(move |_, _| {
            let _ = focus_app.emit_to("main", "lumina-browser:focus", serde_json::json!({}));
            Ok(())
        }));
        let _ = controller.add_GotFocus(&focus_handler, &mut focus_token);

        let mut accel_token = Default::default();
        let accel_handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let mut kind = Default::default();
            if args.KeyEventKind(&mut kind).is_err() {
                return Ok(());
            }
            if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                && kind != COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN
            {
                return Ok(());
            }

            let mut vkey: u32 = 0;
            if args.VirtualKey(&mut vkey).is_err() {
                return Ok(());
            }

            let alt = (GetKeyState(VK_MENU.0 as i32) as u16 & 0x8000) != 0;
            let shift = (GetKeyState(VK_SHIFT.0 as i32) as u16 & 0x8000) != 0;
            let ctrl = (GetKeyState(VK_CONTROL.0 as i32) as u16 & 0x8000) != 0;

            let mut status = Default::default();
            let is_repeat = args
                .PhysicalKeyStatus(&mut status)
                .map(|_| status.WasKeyDown.as_bool())
                .unwrap_or(false);

            let action: Option<&'static str> = if alt && shift && !ctrl {
                if vkey == VK_LEFT.0 as u32 {
                    Some("resize-left")
                } else if vkey == VK_RIGHT.0 as u32 {
                    Some("resize-right")
                } else if vkey == VK_OEM_5.0 as u32 {
                    if is_repeat {
                        let _ = args.SetHandled(true);
                        return Ok(());
                    }
                    Some("toggle-browser")
                } else {
                    None
                }
            } else if alt && !shift && !ctrl {
                if vkey == VK_LEFT.0 as u32 {
                    if is_repeat {
                        let _ = args.SetHandled(true);
                        return Ok(());
                    }
                    Some("focus-left")
                } else if vkey == VK_RIGHT.0 as u32 {
                    if is_repeat {
                        let _ = args.SetHandled(true);
                        return Ok(());
                    }
                    Some("focus-right")
                } else {
                    None
                }
            } else if ctrl && !alt {
                if vkey == VK_OEM_PLUS.0 as u32 || vkey == VK_ADD.0 as u32 {
                    Some("zoom-in")
                } else if vkey == VK_OEM_MINUS.0 as u32 || vkey == VK_SUBTRACT.0 as u32 {
                    Some("zoom-out")
                } else if vkey == 0x30 || vkey == 0x60 {
                    // '0' or Numpad 0
                    Some("zoom-reset")
                } else {
                    None
                }
            } else {
                None
            };

            if let Some(act) = action {
                let _ = args.SetHandled(true);
                let _ = key_app.emit_to(
                    "main",
                    "lumina-browser:shortcut",
                    serde_json::json!({ "action": act }),
                );
            }
            Ok(())
        }));
        let _ = controller.add_AcceleratorKeyPressed(&accel_handler, &mut accel_token);
    });
}

#[cfg(not(target_os = "windows"))]
fn attach_native_focus_listener(_app: &tauri::AppHandle, _webview: &tauri::Webview) {}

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
    bottom_radius_px: i32,
    visible: bool,
) {
    if !visible {
        let was_visible = LAST_APPLIED_PHYSICAL
            .lock()
            .ok()
            .map(|mut applied| applied.take().is_some())
            .unwrap_or(false);
        let _ = webview.hide();
        if was_visible {
            set_webview_memory_level(webview, true);
        }
        return;
    }

    let next_key = (pos.x, pos.y, size.width, size.height, bottom_radius_px);
    let (was_visible, unchanged) = LAST_APPLIED_PHYSICAL
        .lock()
        .ok()
        .map(|g| (g.is_some(), *g == Some(next_key)))
        .unwrap_or((false, false));
    if unchanged {
        return;
    }

    #[cfg(target_os = "windows")]
    {
        if !was_visible {
            let _ = webview.show();
            set_webview_memory_level(webview, false);
        }
        // Apply exact physical HWND + WebView2 controller bounds atomically on Windows
        // so resizing left/right never suffers from wry's logical<->physical round-trip drift.
        apply_windows_child_bounds_and_zorder(app, webview, pos, size, !was_visible);
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = webview.set_bounds(Rect {
            position: pos.into(),
            size: size.into(),
        });
        if !was_visible {
            let _ = webview.show();
            set_webview_memory_level(webview, false);
        }
    }

    // Only update the GDI/CALayer rounded-corner clip when size or radius actually changed
    // (zero `with_webview` / `SetWindowRgn` calls while dragging horizontally).
    let clip_key = (size.width, size.height, bottom_radius_px);
    let clip_changed = LAST_APPLIED_CLIP
        .lock()
        .ok()
        .map(|g| *g != Some(clip_key))
        .unwrap_or(true);
    if clip_changed || !was_visible {
        let bottom_radius_logical = LAST_ACTIVE_BOUNDS
            .lock()
            .ok()
            .and_then(|g| g.as_ref().and_then(|b| b.bottom_radius))
            .unwrap_or(0.0);
        apply_bottom_round_clip(app, webview, size, bottom_radius_px, bottom_radius_logical);
        if let Ok(mut clip) = LAST_APPLIED_CLIP.lock() {
            *clip = Some(clip_key);
        }
    }

    if let Ok(mut applied) = LAST_APPLIED_PHYSICAL.lock() {
        *applied = Some(next_key);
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
) -> (PhysicalPosition<i32>, PhysicalSize<u32>, i32) {
    let main_win = app.get_window("main");
    let fallback_scale = main_win
        .as_ref()
        .and_then(|w| w.scale_factor().ok())
        .unwrap_or(1.0)
        .max(0.5);
    let inner = main_win.as_ref().and_then(|w| w.inner_size().ok());

    let (scale_x, scale_y) = match (inner, bounds.viewport_width, bounds.viewport_height) {
        (Some(sz), Some(vw), Some(vh)) if vw >= 50.0 && vh >= 50.0 => {
            let sx = (sz.width as f64 / vw).max(0.5);
            let sy = (sz.height as f64 / vh).max(0.5);
            // If a rapid window resize made `inner_size` and `viewport_width` momentarily
            // out of sync (non-uniform X vs Y scale), use the consistent axis / fallback
            // so the WebView never stretches or jumps sideways.
            if (sx - sy).abs() > 0.08 {
                let s = if (sx - fallback_scale).abs() <= (sy - fallback_scale).abs() {
                    sx
                } else {
                    sy
                };
                (s, s)
            } else {
                (sx, sy)
            }
        }
        _ => (fallback_scale, fallback_scale),
    };

    let raw_left = (bounds.x.max(0.0) * scale_x).ceil() as i32;
    let raw_top = (bounds.y.max(0.0) * scale_y).ceil() as i32;
    let raw_right = ((bounds.x.max(0.0) + bounds.width.max(1.0)) * scale_x).floor() as i32;
    let raw_bottom = ((bounds.y.max(0.0) + bounds.height.max(1.0)) * scale_y).floor() as i32;

    let mut x = raw_left.max(0);
    let mut y = raw_top.max(0);
    let mut w = (raw_right - x).max(1) as u32;
    let mut h = (raw_bottom - y).max(1) as u32;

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

    let bottom_radius_px = (bounds.bottom_radius.unwrap_or(0.0).max(0.0) * scale_x).round() as i32;

    (
        PhysicalPosition::new(x, y),
        PhysicalSize::new(w, h),
        bottom_radius_px,
    )
}

fn sync_existing_webview(
    app: &tauri::AppHandle,
    existing: &tauri::Webview,
    parsed: tauri::Url,
    pos: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    bottom_radius_px: i32,
    visible: bool,
    zoom: Option<f64>,
) {
    if let Ok(curr) = existing.url() {
        if curr.as_str() != parsed.as_str() {
            let _ = existing.navigate(parsed);
        }
    }
    if let Some(z) = zoom {
        apply_webview_zoom(existing, z);
    }
    apply_webview_bounds_and_visibility(app, existing, pos, size, bottom_radius_px, visible);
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
    let (pos, size, bottom_radius_px) = compute_physical_bounds(&app, &bounds);
    let epoch = BROWSER_VISIBILITY_EPOCH.load(Ordering::SeqCst);

    if let Ok(mut active) = ACTIVE_TAB_ID.lock() {
        *active = Some(tab_id);
    }
    if visible {
        if let Ok(mut last) = LAST_ACTIVE_BOUNDS.lock() {
            *last = Some(bounds.clone());
        }
    }

    // Reuse the single warm WebView across all browser tabs (instant switch, zero lock deadlocks).
    if let Some(existing) = app.get_webview(BROWSER_VIEW_LABEL) {
        sync_existing_webview(&app, &existing, parsed, pos, size, bottom_radius_px, visible, zoom);
        return Ok(());
    }

    {
        let Ok(mut creating) = CREATING_VIEW.lock() else {
            return Ok(());
        };
        if *creating {
            // Queue the latest requested URL so rapid tab switches during initial WebView creation
            // are applied immediately once `add_child` finishes instead of being dropped.
            if let Ok(mut pending) = PENDING_NAV_URL.lock() {
                *pending = Some(parsed);
            }
            return Ok(());
        }
        *creating = true;
    }

    struct CreationGuard;
    impl Drop for CreationGuard {
        fn drop(&mut self) {
            if let Ok(mut creating) = CREATING_VIEW.lock() {
                *creating = false;
            }
        }
    }
    let _creation_guard = CreationGuard;

    if let Some(existing) = app.get_webview(BROWSER_VIEW_LABEL) {
        sync_existing_webview(&app, &existing, parsed, pos, size, bottom_radius_px, visible, zoom);
        return Ok(());
    }

    let initial_url_str = parsed.as_str().to_string();

    let main_win = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;

    let nav_app = app.clone();
    let load_app = app.clone();
    let title_app = app.clone();
    let new_win_app = app.clone();

    #[allow(unused_mut)]
    let mut builder = WebviewBuilder::new(BROWSER_VIEW_LABEL, WebviewUrl::External(parsed))
        .on_navigation(move |nav_url| {
            if nav_url.host_str() == Some(BROWSER_KEY_HOST) {
                let action = nav_url.path().trim_matches('/');
                if action == "focus" {
                    let _ = nav_app.emit_to("main", "lumina-browser:focus", serde_json::json!({}));
                } else if matches!(
                    action,
                    "resize-left"
                        | "resize-right"
                        | "focus-left"
                        | "focus-right"
                        | "toggle-browser"
                        | "zoom-in"
                        | "zoom-out"
                        | "zoom-reset"
                ) {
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
                if let Some(current_tab) = ACTIVE_TAB_ID.lock().ok().and_then(|g| g.clone()) {
                    let _ = nav_app.emit_to(
                        "main",
                        "lumina-browser:tab-navigated",
                        serde_json::json!({ "tabId": current_tab, "url": s }),
                    );
                }
            }
            true
        })
        .on_page_load(move |_webview, payload| {
            let is_loading = matches!(payload.event(), PageLoadEvent::Started);
            let url_str = payload.url().as_str();
            if url_str.starts_with("http://") || url_str.starts_with("https://") {
                if let Some(current_tab) = ACTIVE_TAB_ID.lock().ok().and_then(|g| g.clone()) {
                    let _ = load_app.emit_to(
                        "main",
                        "lumina-browser:page-load",
                        serde_json::json!({
                            "tabId": current_tab,
                            "loading": is_loading,
                            "url": url_str
                        }),
                    );
                }
            }
        })
        .on_document_title_changed(move |_webview, doc_title| {
            let trimmed = doc_title.trim();
            if !trimmed.is_empty() {
                if let Some(current_tab) = ACTIVE_TAB_ID.lock().ok().and_then(|g| g.clone()) {
                    let _ = title_app.emit_to(
                        "main",
                        "lumina-browser:tab-title",
                        serde_json::json!({ "tabId": current_tab, "title": trimmed }),
                    );
                }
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

    #[cfg(not(target_os = "windows"))]
    {
        builder = builder.initialization_script(BROWSER_SHORTCUT_BRIDGE_SCRIPT);
    }

    #[cfg(not(target_os = "macos"))]
    if let Some(profile_dir) = resolve_profile_dir(&app) {
        builder = builder.data_directory(profile_dir);
    }

    let child = main_win
        .add_child(builder, pos, size)
        .map_err(|e| format!("Failed to embed browser webview: {}", e))?;

    attach_native_focus_listener(&app, &child);

    if let Some(pending_url) = PENDING_NAV_URL.lock().ok().and_then(|mut p| p.take()) {
        if pending_url.as_str() != initial_url_str {
            let _ = child.navigate(pending_url);
        }
    }

    if let Some(z) = zoom {
        apply_webview_zoom(&child, z);
    }

    let still_visible = visible && BROWSER_VISIBILITY_EPOCH.load(Ordering::SeqCst) == epoch;
    let (final_pos, final_size, final_radius) = LAST_ACTIVE_BOUNDS
        .lock()
        .ok()
        .and_then(|g| g.as_ref().map(|b| compute_physical_bounds(&app, b)))
        .unwrap_or((pos, size, bottom_radius_px));
    apply_webview_bounds_and_visibility(
        &app,
        &child,
        final_pos,
        final_size,
        final_radius,
        still_visible,
    );

    Ok(())
}

#[tauri::command]
pub async fn browser_set_bounds(
    app: tauri::AppHandle,
    _tab_id: String,
    bounds: BrowserViewportBounds,
    visible: bool,
    zoom: Option<f64>,
) -> Result<(), String> {
    let (pos, size, bottom_radius_px) = compute_physical_bounds(&app, &bounds);
    if visible {
        if let Ok(mut last) = LAST_ACTIVE_BOUNDS.lock() {
            *last = Some(bounds);
        }
    }
    // Never contend with an in-progress `add_child` creation on the Win32 UI thread;
    // `browser_sync_tab` already reads `LAST_ACTIVE_BOUNDS` immediately after creation completes.
    if CREATING_VIEW.lock().map(|g| *g).unwrap_or(false) {
        return Ok(());
    }
    if let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) {
        if let Some(z) = zoom {
            apply_webview_zoom(&webview, z);
        }
        apply_webview_bounds_and_visibility(&app, &webview, pos, size, bottom_radius_px, visible);
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_set_zoom(
    app: tauri::AppHandle,
    _tab_id: String,
    zoom: f64,
) -> Result<(), String> {
    if let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) {
        apply_webview_zoom(&webview, zoom);
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_navigate(
    app: tauri::AppHandle,
    _tab_id: String,
    url: String,
) -> Result<(), String> {
    let parsed = validate_browser_url(&url)?;
    if let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) {
        webview.navigate(parsed).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_history_nav(
    app: tauri::AppHandle,
    _tab_id: String,
    action: String,
) -> Result<(), String> {
    let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) else {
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
    if let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) {
        apply_webview_bounds_and_visibility(
            &app,
            &webview,
            PhysicalPosition::new(0, 0),
            PhysicalSize::new(1, 1),
            0,
            false,
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_close_all(app: tauri::AppHandle) -> Result<(), String> {
    close_browser_views_sync(&app);
    Ok(())
}

#[tauri::command]
pub async fn browser_close_tab(_app: tauri::AppHandle, _tab_id: String) -> Result<(), String> {
    // Single warm WebView is reused across tabs; closing a tab updates UI state without tearing down WebView2.
    Ok(())
}

#[tauri::command]
pub async fn browser_suspend_inactive(
    app: tauri::AppHandle,
    _keep_tab_id: Option<String>,
) -> Result<usize, String> {
    if let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) {
        set_webview_memory_level(&webview, true);
    }
    Ok(0)
}

#[tauri::command]
pub async fn browser_autofill_login(
    app: tauri::AppHandle,
    _tab_id: String,
    username: String,
    password: String,
) -> Result<(), String> {
    let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) else {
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

#[tauri::command]
pub async fn browser_focus_active(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(webview) = app.get_webview(BROWSER_VIEW_LABEL) {
        let _ = webview.set_focus();
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_focus_main(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(main_webview) = app.get_webview("main") {
        let _ = main_webview.set_focus();
    } else if let Some(main_win) = app.get_window("main") {
        let _ = main_win.set_focus();
    }
    Ok(())
}
