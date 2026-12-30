//! Encrypted application settings and persistent AI memory commands.
//!
//! Strict separation:
//! - `<workspace>/.lumina/settings.json` — ONLY editor/app preference settings.
//! - `<app_data_dir>/app_config.json` — ALL secrets/API keys (encrypted `enc:v1:`),
//!   OAuth/bot tokens (`googleUser`, `telegramBot`), global UI config (`theme`,
//!   `shortcuts`, `noteAppearance`, `recorderWebcam`), and workspace UI state
//!   (`noteOrder`, `pinnedFolders`, `folderOrder`, `expandedFolders`, `openTabs`,
//!   `pinnedTabIds`, `lastNoteId`, `lastSnippetId`, `splitLayout`).

use super::common::{
    get_app_config_path, get_app_data_dir, memory_io_lock, read_json_file, resolve_workspace_path,
    run_blocking, set_active_workspace_path_unlocked, settings_io_lock, write_string_atomic,
};
use serde_json::{json, Map, Value};
use std::fs;

const APP_CONFIG_ONLY_KEYS: &[&str] = &[
    // API keys / secrets (encrypted at rest via `lumina_core::secrets`)
    "deepSeekKey",
    "huggingFaceKey",
    "openaiKey",
    "anthropicKey",
    "groqKey",
    "geminiKey",
    "openrouterKey",
    "apiKey",
    // Auth & integration tokens
    "googleUser",
    "telegramBot",
    // App-global config
    "theme",
    "language",
    "shortcuts",
    "noteAppearance",
    "recorderWebcam",
    "useHexVoice",
];

const WORKSPACE_STATE_KEYS: &[&str] = &[
    "noteOrder",
    "pinnedFolders",
    "folderOrder",
    "expandedFolders",
    "openTabs",
    "pinnedTabIds",
    "lastNoteId",
    "lastSnippetId",
    "splitLayout",
    "editorScrollPositions",
    "graphLandmarks",
];

// ──────────────────────────────────────────────────────────────────────────────
// Settings & Memory Tauri Commands
// ──────────────────────────────────────────────────────────────────────────────

fn settings_master_key() -> [u8; 32] {
    lumina_core::secrets::load_or_create_master_key(&get_app_data_dir())
}

fn ensure_object(val: &mut Value) {
    if !val.is_object() {
        *val = Value::Object(Map::new());
    }
}

fn normalize_ws_key(ws_path: &std::path::Path) -> String {
    let raw = ws_path.to_string_lossy().replace('\\', "/");
    let trimmed = raw.trim_end_matches('/');
    #[cfg(target_os = "windows")]
    {
        trimmed.to_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        trimmed.to_string()
    }
}

/// Moves any legacy app-config or workspace-state keys out of `settings` (and legacy flat `app_cfg.workspace`)
/// into `app_cfg` / `app_cfg.workspaces.<ws_key>`.
/// Returns `(dirty_settings, dirty_cfg)`.
fn migrate_legacy_keys(settings: &mut Value, app_cfg: &mut Value, ws_key: &str) -> (bool, bool) {
    let mut dirty_settings = false;
    let mut dirty_cfg = false;

    if let (Some(obj), Some(cfg_obj)) = (settings.as_object_mut(), app_cfg.as_object_mut()) {
        if obj.remove("metaPosition").is_some() {
            dirty_settings = true;
        }
        for k in APP_CONFIG_ONLY_KEYS {
            if let Some(val) = obj.remove(*k) {
                if !cfg_obj.contains_key(*k) {
                    cfg_obj.insert((*k).to_string(), val);
                    dirty_cfg = true;
                }
                dirty_settings = true;
            }
        }
        // Migrate legacy flat `app_cfg.workspace` into `app_cfg.workspaces.<ws_key>` once
        if let Some(legacy_ws) = cfg_obj.remove("workspace") {
            let entry = cfg_obj
                .entry("workspaces".to_string())
                .or_insert_with(|| Value::Object(Map::new()));
            if let Some(map) = entry.as_object_mut() {
                map.entry(ws_key.to_string()).or_insert(legacy_ws);
            }
            dirty_cfg = true;
        }
        for k in WORKSPACE_STATE_KEYS {
            if let Some(val) = obj.remove(*k) {
                let ws_entry = cfg_obj
                    .entry("workspaces".to_string())
                    .or_insert_with(|| Value::Object(Map::new()))
                    .as_object_mut()
                    .and_then(|m| {
                        Some(
                            m.entry(ws_key.to_string())
                                .or_insert_with(|| Value::Object(Map::new())),
                        )
                    });
                if let Some(ws_obj) = ws_entry.and_then(|v| v.as_object_mut()) {
                    if !ws_obj.contains_key(*k) {
                        ws_obj.insert((*k).to_string(), val);
                        dirty_cfg = true;
                    }
                }
                dirty_settings = true;
            }
        }
    }

    (dirty_settings, dirty_cfg)
}

/// Ensures secrets inside `app_cfg` are encrypted on disk; returns true if anything changed.
fn ensure_app_cfg_secrets_encrypted(app_cfg: &mut Value, master_key: &[u8; 32]) -> bool {
    let before = app_cfg.clone();
    lumina_core::secrets::encrypt_settings_secrets(app_cfg, master_key);
    *app_cfg != before
}

pub(super) fn get_setting_sync(key: Option<String>) -> Result<Value, String> {
    let _guard = settings_io_lock().lock().unwrap_or_else(|e| e.into_inner());
    let ws_path = resolve_workspace_path();
    let settings_file = ws_path.join(".lumina").join("settings.json");
    let mut settings = read_json_file(&settings_file);
    ensure_object(&mut settings);

    let cfg_path = get_app_config_path();
    let mut app_cfg = read_json_file(&cfg_path);
    ensure_object(&mut app_cfg);

    let master_key = settings_master_key();
    let ws_key = normalize_ws_key(&ws_path);

    // One-time seamless migration: move any legacy secrets, tokens, or workspace
    // UI state out of `<workspace>/.lumina/settings.json` into `app_config.json`.
    let (dirty_settings, mut dirty_cfg) = migrate_legacy_keys(&mut settings, &mut app_cfg, &ws_key);
    if ensure_app_cfg_secrets_encrypted(&mut app_cfg, &master_key) {
        dirty_cfg = true;
    }

    if dirty_cfg {
        if let Ok(c) = serde_json::to_string_pretty(&app_cfg) {
            let _ = write_string_atomic(&cfg_path, &c);
        }
    }
    if dirty_settings {
        if let Ok(s) = serde_json::to_string_pretty(&settings) {
            let _ = write_string_atomic(&settings_file, &s);
        }
    }

    // Decrypt secrets from `app_config.json` and merge into the returned view
    lumina_core::secrets::decrypt_settings_secrets(&mut app_cfg, &master_key);

    if let Some(obj) = settings.as_object_mut() {
        obj.insert(
            "workspacePath".to_string(),
            Value::String(ws_path.to_string_lossy().to_string()),
        );
        if let Some(cfg_obj) = app_cfg.as_object() {
            for k in APP_CONFIG_ONLY_KEYS {
                if let Some(val) = cfg_obj.get(*k) {
                    obj.insert((*k).to_string(), val.clone());
                }
            }
            if let Some(ws) = cfg_obj
                .get("workspaces")
                .and_then(|v| v.as_object())
                .and_then(|m| m.get(&ws_key))
                .and_then(|v| v.as_object())
            {
                for k in WORKSPACE_STATE_KEYS {
                    if let Some(val) = ws.get(*k) {
                        obj.insert((*k).to_string(), val.clone());
                    }
                }
            }
        }
    }

    if let Some(k) = key {
        if !k.is_empty() {
            return Ok(settings.get(&k).cloned().unwrap_or(Value::Null));
        }
    }
    Ok(settings)
}

#[tauri::command]
pub async fn get_setting(key: Option<String>) -> Result<Value, String> {
    run_blocking(move || get_setting_sync(key)).await
}

fn save_settings_sync(new_settings: Value) -> Result<bool, String> {
    let Some(updates) = new_settings.as_object() else {
        return Ok(false);
    };

    let _guard = settings_io_lock().lock().unwrap_or_else(|e| e.into_inner());

    if let Some(new_ws) = updates.get("workspacePath").and_then(|v| v.as_str()) {
        if !new_ws.trim().is_empty() {
            set_active_workspace_path_unlocked(new_ws);
        }
    }

    let ws_path = resolve_workspace_path();
    let lumina_dir = ws_path.join(".lumina");
    let _ = fs::create_dir_all(&lumina_dir);
    let settings_file = lumina_dir.join("settings.json");

    let mut current = read_json_file(&settings_file);
    ensure_object(&mut current);

    let cfg_path = get_app_config_path();
    let mut app_cfg = read_json_file(&cfg_path);
    ensure_object(&mut app_cfg);

    let master_key = settings_master_key();
    let ws_key = normalize_ws_key(&ws_path);

    // Strip any legacy keys so `settings.json` stays strictly for app settings
    let (mut dirty_settings, mut dirty_cfg) = migrate_legacy_keys(&mut current, &mut app_cfg, &ws_key);

    if let (Some(curr_obj), Some(cfg_obj)) = (current.as_object_mut(), app_cfg.as_object_mut()) {
        for (k, v) in updates {
            if k == "workspacePath" || k == "vaultPath" || k == "metaPosition" {
                continue;
            }
            if APP_CONFIG_ONLY_KEYS.contains(&k.as_str()) {
                cfg_obj.insert(k.clone(), v.clone());
                dirty_cfg = true;
                continue;
            }
            if WORKSPACE_STATE_KEYS.contains(&k.as_str()) {
                let ws_map = cfg_obj
                    .entry("workspaces".to_string())
                    .or_insert_with(|| Value::Object(Map::new()));
                if let Some(m) = ws_map.as_object_mut() {
                    let ws_entry = m
                        .entry(ws_key.clone())
                        .or_insert_with(|| Value::Object(Map::new()));
                    if let Some(ws_obj) = ws_entry.as_object_mut() {
                        ws_obj.insert(k.clone(), v.clone());
                        dirty_cfg = true;
                    }
                }
                continue;
            }
            curr_obj.insert(k.clone(), v.clone());
            dirty_settings = true;
        }
    }

    if ensure_app_cfg_secrets_encrypted(&mut app_cfg, &master_key) {
        dirty_cfg = true;
    }

    if dirty_settings {
        if let Ok(s) = serde_json::to_string_pretty(&current) {
            let _ = write_string_atomic(&settings_file, &s);
        }
    }
    if dirty_cfg {
        if let Ok(c) = serde_json::to_string_pretty(&app_cfg) {
            let _ = write_string_atomic(&cfg_path, &c);
        }
    }
    Ok(true)
}

#[tauri::command]
pub async fn save_settings(new_settings: Value) -> Result<bool, String> {
    run_blocking(move || save_settings_sync(new_settings)).await
}

pub(super) fn save_setting_sync(key: String, value: Value) -> Result<bool, String> {
    let mut map = Map::new();
    map.insert(key, value);
    save_settings_sync(Value::Object(map))
}

#[tauri::command]
pub async fn save_setting(key: String, value: Value) -> Result<bool, String> {
    run_blocking(move || save_setting_sync(key, value)).await
}

#[tauri::command]
pub async fn load_memory() -> Result<Value, String> {
    run_blocking(move || {
        let _guard = memory_io_lock().lock().unwrap_or_else(|e| e.into_inner());
        let mem_path = get_app_data_dir().join("user-memory.json");
        if mem_path.exists() {
            Ok(read_json_file(&mem_path))
        } else {
            Ok(json!({ "facts": [], "preferences": {} }))
        }
    })
    .await
}

#[tauri::command]
pub async fn save_memory(memory: Value) -> Result<bool, String> {
    run_blocking(move || {
        let _guard = memory_io_lock().lock().unwrap_or_else(|e| e.into_inner());
        let mem_path = get_app_data_dir().join("user-memory.json");
        if let Ok(s) = serde_json::to_string_pretty(&memory) {
            let _ = write_string_atomic(&mem_path, &s);
        }
        Ok(true)
    })
    .await
}

#[tauri::command]
pub fn set_window_opacity(window: tauri::WebviewWindow, opacity: f64) -> Result<bool, String> {
    let clamped = opacity.clamp(0.2, 1.0);
    #[cfg(target_os = "windows")]
    {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn GetWindowLongPtrW(hwnd: isize, index: i32) -> isize;
            fn SetWindowLongPtrW(hwnd: isize, index: i32, new_long: isize) -> isize;
            fn SetLayeredWindowAttributes(
                hwnd: isize,
                cr_key: u32,
                b_alpha: u8,
                dw_flags: u32,
            ) -> i32;
        }

        const GWL_EXSTYLE: i32 = -20;
        const WS_EX_LAYERED: isize = 0x0008_0000;
        const LWA_ALPHA: u32 = 0x0000_0002;

        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        let raw_hwnd = hwnd.0 as isize;
        let alpha = (clamped * 255.0).round() as u8;

        unsafe {
            let ex_style = GetWindowLongPtrW(raw_hwnd, GWL_EXSTYLE);
            if alpha >= 255 {
                let _ = SetLayeredWindowAttributes(raw_hwnd, 0, 255, LWA_ALPHA);
                let _ = SetWindowLongPtrW(raw_hwnd, GWL_EXSTYLE, ex_style & !WS_EX_LAYERED);
            } else {
                if (ex_style & WS_EX_LAYERED) == 0 {
                    let _ = SetWindowLongPtrW(raw_hwnd, GWL_EXSTYLE, ex_style | WS_EX_LAYERED);
                }
                let _ = SetLayeredWindowAttributes(raw_hwnd, 0, alpha, LWA_ALPHA);
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, clamped);
    }
    Ok(true)
}
