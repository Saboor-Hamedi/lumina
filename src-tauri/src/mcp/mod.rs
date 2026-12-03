//! Model Context Protocol (MCP) subsystem for Lumina.
//!
//! Organized cleanly into:
//! - `types`  — Config, status, tool metadata, and call result models.
//! - `client` — Stdio & Streamable HTTP JSON-RPC 2.0 MCP Client runtime.
//! - `server` — Headless `lumina --mcp` Stdio MCP Server powered by `lumina_core`.

pub mod client;
pub mod server;
pub mod types;

use crate::commands::common::{
    get_app_data_dir, resolve_workspace_path, run_blocking, write_string_atomic,
};
use client::{call_tool_on_connection, client_manager, establish_connection};
use lumina_core::secrets::{
    decrypt_secret_with_key, encrypt_secret_with_key, load_or_create_master_key,
};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use types::{
    McpCallResult, McpConfig, McpHostAppStatus, McpServerConfig, McpServerSnippet, McpServerStatus,
};

fn mcp_config_path() -> PathBuf {
    get_app_data_dir().join("mcp_servers.json")
}

fn encrypt_config_secrets(config: &McpConfig, master_key: &[u8; 32]) -> McpConfig {
    let mut out = config.clone();
    for srv in &mut out.servers {
        for v in srv.env.values_mut() {
            if !v.is_empty() {
                *v = encrypt_secret_with_key(v, master_key);
            }
        }
        for v in srv.headers.values_mut() {
            if !v.is_empty() {
                *v = encrypt_secret_with_key(v, master_key);
            }
        }
    }
    out
}

fn decrypt_config_secrets(config: &mut McpConfig, master_key: &[u8; 32]) {
    for srv in &mut config.servers {
        for v in srv.env.values_mut() {
            if !v.is_empty() {
                *v = decrypt_secret_with_key(v, master_key);
            }
        }
        for v in srv.headers.values_mut() {
            if !v.is_empty() {
                *v = decrypt_secret_with_key(v, master_key);
            }
        }
    }
}

fn load_config_sync() -> McpConfig {
    let path = mcp_config_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(mut cfg) = serde_json::from_str::<McpConfig>(&raw) {
            let key = load_or_create_master_key(&get_app_data_dir());
            decrypt_config_secrets(&mut cfg, &key);
            return cfg;
        }
    }
    McpConfig::default()
}

fn save_config_sync(config: &McpConfig) -> Result<(), String> {
    let app_dir = get_app_data_dir();
    let path = app_dir.join("mcp_servers.json");
    let key = load_or_create_master_key(&app_dir);
    let encrypted = encrypt_config_secrets(config, &key);
    let json = serde_json::to_string_pretty(&encrypted).map_err(|e| e.to_string())?;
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
        // Disconnect any servers that were removed, disabled, or had their config changed.
        if let Ok(mut mgr) = client_manager().lock() {
            mgr.sync_with_config(&config.servers);
        }
        Ok(config)
    })
    .await
}

#[tauri::command]
pub async fn mcp_list_servers() -> Result<Vec<McpServerStatus>, String> {
    run_blocking(|| {
        let cfg = load_config_sync();
        let mut mgr = client_manager()
            .lock()
            .map_err(|_| "MCP client manager lock poisoned".to_string())?;
        Ok(mgr.list_statuses(&cfg.servers))
    })
    .await
}

#[tauri::command]
pub async fn mcp_connect_server(server_id: String) -> Result<McpServerStatus, String> {
    run_blocking(move || {
        let cfg = load_config_sync();
        let server_cfg: McpServerConfig = cfg
            .servers
            .into_iter()
            .find(|s| s.id == server_id)
            .ok_or_else(|| format!("MCP server '{server_id}' not found in config"))?;

        if !server_cfg.enabled {
            return Err(format!("MCP server '{}' is disabled", server_cfg.name));
        }

        // Disconnect any previous instance first without holding the lock during spawn/init I/O.
        if let Ok(mut mgr) = client_manager().lock() {
            mgr.disconnect(&server_id);
        }

        match establish_connection(server_cfg) {
            Ok((conn, status)) => {
                let mut mgr = client_manager()
                    .lock()
                    .map_err(|_| "MCP client manager lock poisoned".to_string())?;
                mgr.insert_connection(server_id, conn);
                Ok(status)
            }
            Err(err) => {
                if let Ok(mut mgr) = client_manager().lock() {
                    mgr.record_error(server_id, err.clone());
                }
                Err(err)
            }
        }
    })
    .await
}

#[tauri::command]
pub async fn mcp_disconnect_server(server_id: String) -> Result<bool, String> {
    run_blocking(move || {
        let mut mgr = client_manager()
            .lock()
            .map_err(|_| "MCP client manager lock poisoned".to_string())?;
        mgr.disconnect(&server_id);
        Ok(true)
    })
    .await
}

#[tauri::command]
pub async fn mcp_call_tool(
    server_id: String,
    tool_name: String,
    arguments: Value,
) -> Result<McpCallResult, String> {
    run_blocking(move || {
        let conn_arc = {
            let mgr = client_manager()
                .lock()
                .map_err(|_| "MCP client manager lock poisoned".to_string())?;
            mgr.get_connection(&server_id)
                .ok_or_else(|| format!("MCP server '{server_id}' is not connected"))?
        };
        call_tool_on_connection(&conn_arc, &tool_name, arguments)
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
