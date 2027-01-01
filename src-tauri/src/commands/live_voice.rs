//! Standalone floating Live Voice window & OS-level global hotkey.
//!
//! Pressing the configured global shortcut (default `Ctrl + Space`) from ANY
//! application on the desktop opens a frameless, transparent, always-on-top
//! floating Live Voice window (`live-voice`) without ever showing or focusing
//! the main Lumina window.
//!
//! IMPORTANT (Windows WebView2):
//! `WebviewWindowBuilder::build()` MUST run on an async/worker thread — never
//! inside a synchronous `#[tauri::command]` or `run_on_main_thread` — otherwise
//! WebView2's synchronous COM initialization deadlocks the UI thread.

#[cfg(target_os = "windows")]
use super::common::{get_app_config_path, read_json_file};
#[cfg(target_os = "windows")]
use std::sync::atomic::AtomicU32;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

pub const LIVE_VOICE_WINDOW_LABEL: &str = "live-voice";
const LIVE_VOICE_WIDTH: f64 = 380.0;
const LIVE_VOICE_HEIGHT: f64 = 124.0;
const TOGGLE_DEBOUNCE_MS: u64 = 380;

static IS_TOGGLING: AtomicBool = AtomicBool::new(false);
static IS_HOTKEYS_PAUSED: AtomicBool = AtomicBool::new(false);
static INLINE_LIVE_ACTIVE: AtomicBool = AtomicBool::new(false);
static LAST_TOGGLE_MS: AtomicU64 = AtomicU64::new(0);
#[cfg(target_os = "windows")]
static HOTKEY_THREAD_ID: AtomicU32 = AtomicU32::new(0);
#[cfg(target_os = "windows")]
const WM_PAUSE_HOTKEYS: u32 = 0x8000 + 1; // WM_APP + 1
#[cfg(target_os = "windows")]
const WM_RESUME_HOTKEYS: u32 = 0x8000 + 2; // WM_APP + 2
#[cfg(target_os = "windows")]
const WM_SYNC_HOTKEYS: u32 = 0x8000 + 3; // WM_APP + 3

fn spotlight_hotkey_override() -> &'static Mutex<Option<String>> {
    static OVERRIDE: OnceLock<Mutex<Option<String>>> = OnceLock::new();
    OVERRIDE.get_or_init(|| Mutex::new(None))
}

#[cfg(target_os = "windows")]
fn resolve_spotlight_shortcut_string() -> String {
    if let Ok(guard) = spotlight_hotkey_override().lock() {
        if let Some(ref s) = *guard {
            return s.clone();
        }
    }
    let cfg = read_json_file(&get_app_config_path());
    cfg.get("shortcuts")
        .and_then(|s| s.get("spotlight"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| "Ctrl + Space".to_string())
}

#[cfg(target_os = "windows")]
fn parse_win_hotkey(combo: &str) -> Option<(u32, u32)> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, MOD_WIN,
    };

    let trimmed = combo.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("disabled") {
        return None;
    }

    let mut mods = MOD_NOREPEAT.0;
    let mut main_key = String::new();

    for raw_part in trimmed.split('+') {
        let p = raw_part.trim().to_ascii_lowercase();
        if p.is_empty() {
            continue;
        }
        match p.as_str() {
            "ctrl" | "control" | "cntl" | "ctl" => mods |= MOD_CONTROL.0,
            "alt" | "option" => mods |= MOD_ALT.0,
            "shift" => mods |= MOD_SHIFT.0,
            "win" | "cmd" | "meta" | "command" | "super" => mods |= MOD_WIN.0,
            _ => main_key = p,
        }
    }

    if main_key.is_empty() {
        return None;
    }

    let vk: u32 = match main_key.as_str() {
        "space" => 0x20,
        "backspace" => 0x08,
        "tab" => 0x09,
        "enter" | "return" => 0x0D,
        "esc" | "escape" => 0x1B,
        "delete" | "del" => 0x2E,
        "insert" | "ins" => 0x2D,
        "home" => 0x24,
        "end" => 0x23,
        "pageup" => 0x21,
        "pagedown" => 0x22,
        "up" | "arrowup" => 0x26,
        "down" | "arrowdown" => 0x28,
        "left" | "arrowleft" => 0x25,
        "right" | "arrowright" => 0x27,
        ";" | ":" | "semicolon" => 0xBA,
        "=" | "+" | "equal" => 0xBB,
        "," | "<" | "comma" => 0xBC,
        "-" | "_" | "minus" => 0xBD,
        "." | ">" | "period" => 0xBE,
        "/" | "?" | "slash" => 0xBF,
        "`" | "~" | "backquote" => 0xC0,
        "[" | "{" | "bracketleft" => 0xDB,
        "\\" | "|" | "backslash" => 0xDC,
        "]" | "}" | "bracketright" => 0xDD,
        "'" | "\"" | "quote" => 0xDE,
        "f1" => 0x70,
        "f2" => 0x71,
        "f3" => 0x72,
        "f4" => 0x73,
        "f5" => 0x74,
        "f6" => 0x75,
        "f7" => 0x76,
        "f8" => 0x77,
        "f9" => 0x78,
        "f10" => 0x79,
        "f11" => 0x7A,
        "f12" => 0x7B,
        other => {
            let mut chars = other.chars();
            let ch = chars.next()?;
            if chars.next().is_some() {
                return None;
            }
            match ch {
                'a'..='z' => (ch as u8 - b'a' + b'A') as u32,
                '0'..='9' => ch as u32,
                _ => return None,
            }
        }
    };

    Some((mods, vk))
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

struct ToggleGuard;
impl Drop for ToggleGuard {
    fn drop(&mut self) {
        IS_TOGGLING.store(false, Ordering::SeqCst);
    }
}

fn show_or_create_live_voice_window(
    app: &AppHandle,
    toggle_if_visible: bool,
) -> Result<bool, String> {
    // Re-entrancy + rapid-press debounce guard so repeated hotkey presses never pile up or freeze
    let now = now_ms();
    let prev = LAST_TOGGLE_MS.load(Ordering::SeqCst);
    if now.saturating_sub(prev) < TOGGLE_DEBOUNCE_MS {
        return Ok(false);
    }
    if IS_TOGGLING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(false);
    }
    LAST_TOGGLE_MS.store(now, Ordering::SeqCst);
    let _guard = ToggleGuard;

    if let Some(win) = app.get_webview_window(LIVE_VOICE_WINDOW_LABEL) {
        let is_visible = win.is_visible().unwrap_or(false);
        if toggle_if_visible && is_visible {
            let _ = win.emit("live-voice-window-hide", ());
            let _ = win.hide();
            let _ = app.emit("live-voice-spotlight-state", false);
            return Ok(false);
        }
        if !is_visible && INLINE_LIVE_ACTIVE.load(Ordering::SeqCst) {
            return Ok(false);
        }
        let _ = win.show();
        let _ = win.set_focus();
        let _ = win.emit("live-voice-window-show", ());
        let _ = app.emit("live-voice-spotlight-state", true);
        return Ok(true);
    }

    if INLINE_LIVE_ACTIVE.load(Ordering::SeqCst) {
        return Ok(false);
    }

    let mut builder = WebviewWindowBuilder::new(
        app,
        LIVE_VOICE_WINDOW_LABEL,
        WebviewUrl::App("index.html?mode=live-voice#live-voice".into()),
    )
    .title("Brinsharp Live")
    .inner_size(LIVE_VOICE_WIDTH, LIVE_VOICE_HEIGHT)
    .decorations(false)
    .transparent(true)
    .background_color(tauri::window::Color(0, 0, 0, 0))
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(true);

    // Position compactly near top-center so it never opens off on the far right
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let size = monitor.size();
        let scale = monitor.scale_factor();
        let logical_w = (size.width as f64) / scale.max(1.0);
        let x = ((logical_w - LIVE_VOICE_WIDTH) / 2.0).max(24.0);
        builder = builder.position(x, 38.0);
    }

    let win = builder
        .build()
        .map_err(|e| format!("Failed to create Live Voice window: {e}"))?;

    let _ = app.emit("live-voice-spotlight-state", true);

    // Intercept OS close (Alt+F4) so the window hides cleanly and stays warm for instant re-open
    let win_clone = win.clone();
    let app_clone = app.clone();
    win.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = win_clone.emit("live-voice-window-hide", ());
            let _ = win_clone.hide();
            let _ = app_clone.emit("live-voice-spotlight-state", false);
        }
    });

    Ok(true)
}

/// Async command so `WebviewWindowBuilder::build()` runs off the main UI thread
/// (prevents Windows WebView2 COM deadlock / "Not Responding").
#[tauri::command]
pub async fn toggle_live_voice_window(app: AppHandle) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || show_or_create_live_voice_window(&app, true))
        .await
        .map_err(|e| format!("Live Voice task failed: {e}"))?
}

#[tauri::command]
pub async fn hide_live_voice_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(LIVE_VOICE_WINDOW_LABEL) {
        let _ = win.emit("live-voice-window-hide", ());
        let _ = win.hide();
    }
    let _ = app.emit("live-voice-spotlight-state", false);
    Ok(())
}

#[tauri::command]
pub fn set_inline_live_voice_active(active: bool) -> Result<(), String> {
    INLINE_LIVE_ACTIVE.store(active, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn is_spotlight_visible(app: AppHandle) -> Result<bool, String> {
    Ok(app
        .get_webview_window(LIVE_VOICE_WINDOW_LABEL)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false))
}

/// Global Spacebar handler from the main Lumina window:
/// - If Spotlight Live Voice is currently visible, stops and hides it immediately.
/// - If Spotlight Live Voice is closed/hidden (and inline Live Chat is not active), opens it cleanly.
#[tauri::command]
pub async fn handle_live_voice_space(app: AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window(LIVE_VOICE_WINDOW_LABEL) {
        if win.is_visible().unwrap_or(false) {
            let _ = win.emit("live-voice-space-action", ());
            let _ = win.emit("live-voice-window-hide", ());
            let _ = win.hide();
            let _ = app.emit("live-voice-spotlight-state", false);
            return Ok(false);
        }
    }
    if INLINE_LIVE_ACTIVE.load(Ordering::SeqCst) {
        return Ok(false);
    }
    tauri::async_runtime::spawn_blocking(move || show_or_create_live_voice_window(&app, false))
        .await
        .map_err(|e| format!("Live Voice space action failed: {e}"))?
}

/// Temporarily unregisters OS global hotkeys while the user records a new shortcut in Settings.
#[tauri::command]
pub fn pause_live_voice_hotkey() -> Result<(), String> {
    IS_HOTKEYS_PAUSED.store(true, Ordering::SeqCst);
    #[cfg(target_os = "windows")]
    {
        let tid = HOTKEY_THREAD_ID.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                use windows::Win32::Foundation::{LPARAM, WPARAM};
                use windows::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
                let _ = PostThreadMessageW(tid, WM_PAUSE_HOTKEYS, WPARAM(0), LPARAM(0));
            }
        }
    }
    Ok(())
}

/// Re-registers OS global hotkeys after closing the shortcut recorder modal.
#[tauri::command]
pub fn resume_live_voice_hotkey() -> Result<(), String> {
    IS_HOTKEYS_PAUSED.store(false, Ordering::SeqCst);
    #[cfg(target_os = "windows")]
    {
        let tid = HOTKEY_THREAD_ID.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                use windows::Win32::Foundation::{LPARAM, WPARAM};
                use windows::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
                let _ = PostThreadMessageW(tid, WM_RESUME_HOTKEYS, WPARAM(0), LPARAM(0));
            }
        }
    }
    Ok(())
}

/// Updates the OS-wide global hotkey to match the user's configured `spotlight` shortcut.
#[tauri::command]
pub fn sync_live_voice_hotkey(shortcut: Option<String>) -> Result<(), String> {
    if let Ok(mut guard) = spotlight_hotkey_override().lock() {
        *guard = shortcut;
    }
    #[cfg(target_os = "windows")]
    {
        let tid = HOTKEY_THREAD_ID.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                use windows::Win32::Foundation::{LPARAM, WPARAM};
                use windows::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
                let _ = PostThreadMessageW(tid, WM_SYNC_HOTKEYS, WPARAM(0), LPARAM(0));
            }
        }
    }
    Ok(())
}

/// Registers the OS-wide global hotkey (`shortcuts.spotlight`, default `Ctrl + Space`)
/// on Windows so pressing it from any desktop app pops the floating Live Voice window
/// directly without opening or focusing the main Lumina window.
pub fn start_live_voice_hotkey(app: AppHandle) {
    #[cfg(target_os = "windows")]
    {
        std::thread::spawn(move || unsafe {
            use windows::Win32::System::Threading::GetCurrentThreadId;
            use windows::Win32::UI::Input::KeyboardAndMouse::{
                RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS,
            };
            use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};

            HOTKEY_THREAD_ID.store(GetCurrentThreadId(), Ordering::SeqCst);

            let unregister_all = || {
                let _ = UnregisterHotKey(None, 1);
                let _ = UnregisterHotKey(None, 2);
            };
            let register_all = || {
                unregister_all();
                let shortcut_str = resolve_spotlight_shortcut_string();
                if let Some((mods, vk)) = parse_win_hotkey(&shortcut_str) {
                    let _ = RegisterHotKey(None, 2, HOT_KEY_MODIFIERS(mods), vk);
                }
            };

            register_all();

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                if msg.message == WM_PAUSE_HOTKEYS {
                    unregister_all();
                } else if msg.message == WM_RESUME_HOTKEYS || msg.message == WM_SYNC_HOTKEYS {
                    if !IS_HOTKEYS_PAUSED.load(Ordering::SeqCst) {
                        register_all();
                    }
                } else if msg.message == WM_HOTKEY {
                    if IS_HOTKEYS_PAUSED.load(Ordering::SeqCst) {
                        continue;
                    }
                    let app_handle = app.clone();
                    // Spawn off-thread so WebView2 window creation NEVER deadlocks the main UI loop
                    tauri::async_runtime::spawn_blocking(move || {
                        let _ = show_or_create_live_voice_window(&app_handle, true);
                    });
                }
            }
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}
