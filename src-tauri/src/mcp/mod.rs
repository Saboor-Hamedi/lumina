//! Model Context Protocol (MCP) subsystem for Lumina.
//!
//! Organized into:
//! - `types`     — Local MCP server config, snippet, and host app status models.
//! - `resources` — Path sandboxing, Markdown normalization, and `resources/*` handlers.
//! - `tools`     — Tool JSON schemas and `tools/call` vault handlers.
//! - `host_apps` — Standalone executable sync and Claude/Antigravity/Codex config patching.
//! - `server`    — Headless `lumina --mcp` Stdio JSON-RPC 2.0 server entry point.

pub mod diagram_compiler;
pub mod host_apps;
pub mod image_tools;
pub mod media_tools;
pub mod resources;
pub mod server;
pub mod tools;
pub mod types;

use crate::commands::common::{
    get_app_data_dir, resolve_workspace_path, run_blocking, write_string_atomic,
};
use std::fs;
use std::path::PathBuf;
use types::{McpConfig, McpHostAppStatus, McpServerSnippet};

fn mcp_config_path() -> PathBuf {
    get_app_data_dir().join("mcp_servers.json")
}

pub(crate) fn load_config_sync() -> McpConfig {
    let path = mcp_config_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(cfg) = serde_json::from_str::<McpConfig>(&raw) {
            return cfg;
        }
    }
    McpConfig::default()
}

fn save_config_sync(config: &McpConfig) -> Result<(), String> {
    let path = mcp_config_path();
    let json = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    write_string_atomic(&path, &json).map_err(|e| format!("Failed to save MCP config: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

#[tauri::command]
pub async fn mcp_get_config() -> Result<McpConfig, String> {
    run_blocking(|| Ok(load_config_sync())).await
}

#[tauri::command]
pub async fn mcp_save_config(config: McpConfig) -> Result<McpConfig, String> {
    run_blocking(move || {
        save_config_sync(&config)?;
        Ok(config)
    })
    .await
}

#[tauri::command]
pub async fn mcp_get_server_snippet(read_only: Option<bool>) -> Result<McpServerSnippet, String> {
    run_blocking(move || {
        let cfg = load_config_sync();
        let ro = read_only.unwrap_or(cfg.local_server.read_only);
        let vault = resolve_workspace_path();
        let (executable_path, config_json) = server::build_server_snippet(&vault, ro);
        Ok(McpServerSnippet {
            executable_path,
            vault_path: vault.to_string_lossy().to_string(),
            read_only: ro,
            config_json,
        })
    })
    .await
}

#[tauri::command]
pub async fn mcp_list_host_apps() -> Result<Vec<McpHostAppStatus>, String> {
    run_blocking(|| Ok(server::list_host_apps())).await
}

#[tauri::command]
pub async fn mcp_install_host_app(
    app_id: String,
    read_only: Option<bool>,
) -> Result<McpHostAppStatus, String> {
    run_blocking(move || {
        let cfg = load_config_sync();
        let ro = read_only.unwrap_or(cfg.local_server.read_only);
        let vault = resolve_workspace_path();
        server::install_host_app(&app_id, &vault, ro)
    })
    .await
}

#[tauri::command]
pub async fn mcp_uninstall_host_app(app_id: String) -> Result<McpHostAppStatus, String> {
    run_blocking(move || server::uninstall_host_app(&app_id)).await
}

#[tauri::command]
pub async fn mcp_open_host_app_dir(app_id: String) -> Result<bool, String> {
    run_blocking(move || server::open_host_app_dir(&app_id)).await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedGifResult {
    pub rel_path: String,
    pub frame_count: usize,
    pub width: u16,
    pub height: u16,
    pub bytes: usize,
}

#[tauri::command]
pub async fn create_gif_from_assets(
    images: Vec<String>,
    output_name: String,
    delay_ms: Option<u32>,
    max_width: Option<u32>,
    loop_count: Option<u16>,
) -> Result<CreatedGifResult, String> {
    run_blocking(move || {
        let vault = resolve_workspace_path();
        let (rel_path, frame_count, width, height, bytes) = media_tools::build_gif_from_assets(
            &vault,
            &images,
            &output_name,
            delay_ms.unwrap_or(900),
            max_width.unwrap_or(720),
            loop_count.unwrap_or(0),
        )?;
        Ok(CreatedGifResult {
            rel_path,
            frame_count,
            width,
            height,
            bytes,
        })
    })
    .await
}
