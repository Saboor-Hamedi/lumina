//! External MCP Host App Discovery, Standalone Binary Sync & Config Patching.
//!
//! Project standard: please keep files under 700 lines (and never go beyond 800 lines).
//! Manages one-click MCP setup and live workspace syncing for Claude, Antigravity, and Codex.

use crate::commands::common::write_string_atomic;
use crate::mcp::types::McpHostAppStatus;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

/// Build ready-to-copy JSON snippet for external MCP clients.
pub fn build_server_snippet(vault_path: &Path, read_only: bool) -> (String, String) {
    let exe = resolve_mcp_server_executable();
    let vault_str = vault_path.to_string_lossy().to_string();

    let mut args = vec![
        "--mcp".to_string(),
        "--follow-workspace".to_string(),
        "--vault".to_string(),
        vault_str,
    ];
    if read_only {
        args.push("--read-only".to_string());
    }

    let entry = json!({
        "mcpServers": {
            "lumina": {
                "command": exe,
                "args": args
            }
        }
    });

    let pretty = serde_json::to_string_pretty(&entry).unwrap_or_default();
    (exe, pretty)
}

fn user_home_dir() -> PathBuf {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."))
}

pub(crate) fn standalone_mcp_exe_path(home: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    let bin_name = "lumina-mcp.exe";
    #[cfg(not(target_os = "windows"))]
    let bin_name = "lumina-mcp";
    home.join(".lumina").join("bin").join(bin_name)
}

fn copy_file_if_changed(src: &Path, dst: &Path) {
    let Ok(src_meta) = fs::metadata(src) else {
        return;
    };
    if let Ok(dst_meta) = fs::metadata(dst) {
        let same_len = src_meta.len() == dst_meta.len();
        let up_to_date = match (src_meta.modified(), dst_meta.modified()) {
            (Ok(s), Ok(d)) => d >= s,
            _ => false,
        };
        if same_len && up_to_date {
            return;
        }
    }
    if let Some(parent) = dst.parent() {
        let _ = fs::create_dir_all(parent);
    }
    // On Windows, a running MCP client holds `lumina-mcp.exe` open so direct `fs::copy` fails
    // with sharing violation. Renaming a running executable IS allowed on Windows, so rename
    // the old binary aside first, copy the fresh binary into place, and best-effort clean up
    // the stale `.old` binary on the next sync.
    if fs::copy(src, dst).is_err() {
        let backup = dst.with_extension("old.exe");
        let _ = fs::remove_file(&backup);
        if fs::rename(dst, &backup).is_ok() {
            let _ = fs::copy(src, dst);
        }
    } else {
        let backup = dst.with_extension("old.exe");
        let _ = fs::remove_file(&backup);
    }
}

/// Sync a standalone copy of the Lumina binary to `~/.lumina/bin/lumina-mcp(.exe)`
/// so closing Lumina, rebuilding in dev mode, or updating the app NEVER terminates
/// Claude's, Antigravity's, or Codex's running MCP server process.
pub(crate) fn sync_standalone_mcp_executable(current_exe: &Path, home: &Path) -> PathBuf {
    let dst = standalone_mcp_exe_path(home);
    if current_exe != dst {
        copy_file_if_changed(current_exe, &dst);

        #[cfg(target_os = "windows")]
        if let (Some(src_dir), Some(dst_dir)) = (current_exe.parent(), dst.parent()) {
            let dll_src = src_dir.join("WebView2Loader.dll");
            if dll_src.is_file() {
                copy_file_if_changed(&dll_src, &dst_dir.join("WebView2Loader.dll"));
            }
        }
    }

    if dst.is_file() {
        dst
    } else {
        current_exe.to_path_buf()
    }
}

fn resolve_mcp_server_executable() -> String {
    let Ok(current) = std::env::current_exe() else {
        return "lumina".to_string();
    };
    let home = user_home_dir();
    sync_standalone_mcp_executable(&current, &home)
        .to_string_lossy()
        .to_string()
}

/// Pointer file storing the currently active Lumina workspace path outside
/// Windows MSIX `%APPDATA%` virtualization so running MCP servers pick up
/// workspace switches immediately without restarting host apps.
pub(crate) fn active_workspace_pointer_path() -> PathBuf {
    user_home_dir().join(".lumina").join("active_workspace")
}

pub(crate) fn write_active_workspace_pointer_to(pointer_path: &Path, vault_path: &Path) {
    let raw = vault_path.to_string_lossy();
    if !raw.trim().is_empty() {
        let _ = write_string_atomic(pointer_path, raw.trim());
    }
}

pub(crate) fn read_active_workspace_pointer(pointer_path: &Path) -> Option<PathBuf> {
    let raw = fs::read_to_string(pointer_path).ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let pb = PathBuf::from(trimmed);
    if pb.is_dir() {
        Some(pb)
    } else {
        None
    }
}

#[cfg(target_os = "windows")]
fn find_claude_data_config_path(home: &Path) -> Option<PathBuf> {
    let local_app_data = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| home.join("AppData").join("Local"));
    let claude_data = local_app_data.join("Claude-Data");
    let entries = fs::read_dir(claude_data).ok()?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if name.starts_with("claude_") && entry.path().is_dir() {
            return Some(entry.path().join("claude_desktop_config.json"));
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn find_claude_msix_config_path(home: &Path) -> Option<PathBuf> {
    let local_app_data = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| home.join("AppData").join("Local"));
    let packages = local_app_data.join("Packages");
    let entries = fs::read_dir(packages).ok()?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with("Claude_") {
            return Some(
                entry
                    .path()
                    .join("LocalCache")
                    .join("Roaming")
                    .join("Claude")
                    .join("claude_desktop_config.json"),
            );
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn claude_classic_config_path(home: &Path) -> PathBuf {
    std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| home.join("AppData").join("Roaming"))
        .join("Claude")
        .join("claude_desktop_config.json")
}

fn claude_code_config_path(home: &Path) -> PathBuf {
    home.join(".claude.json")
}

/// Resolves the primary config file path for a supported host app (`claude`, `antigravity`, `codex`).
pub(crate) fn host_app_config_path(app_id: &str) -> Option<(&'static str, PathBuf)> {
    let home = user_home_dir();
    match app_id {
        "claude" => {
            #[cfg(target_os = "windows")]
            let p = find_claude_data_config_path(&home)
                .or_else(|| find_claude_msix_config_path(&home))
                .unwrap_or_else(|| claude_classic_config_path(&home));
            #[cfg(target_os = "macos")]
            let p = home
                .join("Library")
                .join("Application Support")
                .join("Claude")
                .join("claude_desktop_config.json");
            #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
            let p = home.join(".config").join("Claude").join("claude_desktop_config.json");
            Some(("Claude", p))
        }
        "antigravity" => Some((
            "Antigravity",
            home.join(".gemini").join("config").join("mcp_config.json"),
        )),
        "codex" => Some(("Codex", home.join(".codex").join("config.toml"))),
        _ => None,
    }
}

fn claude_secondary_config_paths(primary: &Path) -> Vec<PathBuf> {
    let home = user_home_dir();
    let mut paths = Vec::new();
    #[cfg(target_os = "windows")]
    {
        if let Some(msix) = find_claude_msix_config_path(&home) {
            if msix != primary {
                paths.push(msix);
            }
        }
        let classic = claude_classic_config_path(&home);
        if classic != primary && !paths.contains(&classic) {
            paths.push(classic);
        }
    }
    let claude_code = claude_code_config_path(&home);
    if claude_code != primary && !paths.contains(&claude_code) {
        paths.push(claude_code);
    }
    paths
}

pub(crate) fn is_lumina_configured_in_json_file(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
        .and_then(|v| v.get("mcpServers")?.get("lumina").cloned())
        .is_some()
}

fn is_toml_section_header(line: &str) -> Option<&str> {
    let trimmed = line.trim();
    if !trimmed.starts_with('[') || trimmed.starts_with("[[") {
        return None;
    }
    let without_comment = trimmed.split('#').next().unwrap_or("").trim();
    if without_comment.starts_with('[')
        && without_comment.ends_with(']')
        && without_comment.len() >= 2
    {
        Some(without_comment[1..without_comment.len() - 1].trim())
    } else {
        None
    }
}

fn is_lumina_toml_section(header: &str) -> bool {
    header == "mcp_servers.lumina"
        || header == "mcp_servers.\"lumina\""
        || header == "mcp_servers.'lumina'"
        || header.starts_with("mcp_servers.lumina.")
        || header.starts_with("mcp_servers.\"lumina\".")
        || header.starts_with("mcp_servers.'lumina'.")
}

pub(crate) fn is_lumina_configured_in_toml(raw: &str) -> bool {
    raw.lines().filter_map(is_toml_section_header).any(|h| {
        h == "mcp_servers.lumina"
            || h == "mcp_servers.\"lumina\""
            || h == "mcp_servers.'lumina'"
    })
}

fn strip_lumina_toml_section(raw: &str) -> String {
    let mut kept: Vec<&str> = Vec::new();
    let mut skipping = false;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            if let Some(header) = is_toml_section_header(line) {
                skipping = is_lumina_toml_section(header);
                if skipping {
                    continue;
                }
            } else {
                skipping = false;
            }
        }
        if !skipping {
            kept.push(line);
        }
    }

    while kept.last().map(|l| l.trim().is_empty()).unwrap_or(false) {
        kept.pop();
    }

    if kept.is_empty() {
        String::new()
    } else {
        format!("{}\n", kept.join("\n"))
    }
}

pub(crate) fn upsert_lumina_in_toml_config(
    path: &Path,
    exe: &str,
    args: &[String],
) -> Result<(), String> {
    let existing = if path.is_file() {
        fs::read_to_string(path).unwrap_or_default()
    } else {
        String::new()
    };

    let base = strip_lumina_toml_section(&existing);
    let quoted_exe = serde_json::to_string(exe).map_err(|e| e.to_string())?;
    let quoted_args: Result<Vec<String>, _> = args.iter().map(serde_json::to_string).collect();
    let quoted_args = quoted_args.map_err(|e| e.to_string())?;

    let block = format!(
        "[mcp_servers.lumina]\ncommand = {quoted_exe}\nargs = [{}]\n",
        quoted_args.join(", ")
    );

    let next = if base.is_empty() {
        block
    } else {
        format!("{base}\n{block}")
    };

    write_string_atomic(path, &next)
        .map_err(|e| format!("Failed to write {}: {e}", path.display()))
}

pub(crate) fn remove_lumina_from_toml_config(path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Ok(());
    }
    let existing = fs::read_to_string(path).unwrap_or_default();
    if !is_lumina_configured_in_toml(&existing) {
        return Ok(());
    }
    let next = strip_lumina_toml_section(&existing);
    write_string_atomic(path, &next)
        .map_err(|e| format!("Failed to update {}: {e}", path.display()))
}

/// Lists installation and connection status for supported MCP host apps.
pub fn list_host_apps() -> Vec<McpHostAppStatus> {
    ["claude", "antigravity", "codex"]
        .iter()
        .filter_map(|&id| {
            let (name, path) = host_app_config_path(id)?;
            let parent_exists = path.parent().map(|p| p.exists()).unwrap_or(false);
            let file_exists = path.is_file();

            let (detected, connected) = match id {
                "codex" => {
                    let connected = file_exists
                        && fs::read_to_string(&path)
                            .map(|raw| is_lumina_configured_in_toml(&raw))
                            .unwrap_or(false);
                    (parent_exists || file_exists, connected)
                }
                "claude" => {
                    let claude_code = claude_code_config_path(&user_home_dir());
                    let detected = parent_exists || file_exists || claude_code.is_file();
                    let connected = is_lumina_configured_in_json_file(&path)
                        || is_lumina_configured_in_json_file(&claude_code);
                    (detected, connected)
                }
                _ => (
                    parent_exists || file_exists,
                    is_lumina_configured_in_json_file(&path),
                ),
            };

            Some(McpHostAppStatus {
                id: id.to_string(),
                name: name.to_string(),
                config_path: path.to_string_lossy().to_string(),
                detected,
                connected,
            })
        })
        .collect()
}

pub(crate) fn upsert_lumina_in_host_config(
    path: &Path,
    exe: &str,
    args: &[String],
) -> Result<(), String> {
    let mut root: Value = if path.is_file() {
        let raw = fs::read_to_string(path).unwrap_or_default();
        if raw.trim().is_empty() {
            json!({})
        } else {
            serde_json::from_str(&raw).map_err(|e| {
                format!("Existing config at {} is not valid JSON: {e}", path.display())
            })?
        }
    } else {
        json!({})
    };

    if !root.is_object() {
        root = json!({});
    }
    let root_obj = root.as_object_mut().unwrap();
    if !root_obj
        .get("mcpServers")
        .map(|v| v.is_object())
        .unwrap_or(false)
    {
        root_obj.insert("mcpServers".to_string(), json!({}));
    }
    if let Some(servers) = root_obj.get_mut("mcpServers").and_then(|v| v.as_object_mut()) {
        servers.insert(
            "lumina".to_string(),
            json!({
                "command": exe,
                "args": args
            }),
        );
    }

    let formatted = serde_json::to_string_pretty(&root).map_err(|e| e.to_string())?;
    write_string_atomic(path, &formatted)
        .map_err(|e| format!("Failed to write {}: {e}", path.display()))
}

/// Registers Lumina's standalone MCP server into the specified host app's configuration.
pub fn install_host_app(
    app_id: &str,
    vault_path: &Path,
    read_only: bool,
) -> Result<McpHostAppStatus, String> {
    let (name, path) =
        host_app_config_path(app_id).ok_or_else(|| format!("Unsupported host app: {app_id}"))?;

    let exe = resolve_mcp_server_executable();
    let vault_str = vault_path.to_string_lossy().to_string();

    let mut args = vec![
        "--mcp".to_string(),
        "--follow-workspace".to_string(),
        "--vault".to_string(),
        vault_str,
    ];
    if read_only {
        args.push("--read-only".to_string());
    }

    write_active_workspace_pointer_to(&active_workspace_pointer_path(), vault_path);

    if app_id == "codex" {
        upsert_lumina_in_toml_config(&path, &exe, &args)?;
    } else {
        upsert_lumina_in_host_config(&path, &exe, &args)?;
    }

    if app_id == "claude" {
        let claude_code_path = claude_code_config_path(&user_home_dir());
        for secondary in claude_secondary_config_paths(&path) {
            let should_sync = if secondary == claude_code_path {
                secondary.is_file()
            } else {
                secondary.parent().map(|p| p.exists()).unwrap_or(false)
            };
            if should_sync {
                let _ = upsert_lumina_in_host_config(&secondary, &exe, &args);
            }
        }
    }

    Ok(McpHostAppStatus {
        id: app_id.to_string(),
        name: name.to_string(),
        config_path: path.to_string_lossy().to_string(),
        detected: true,
        connected: true,
    })
}

pub(crate) fn remove_lumina_from_host_config(path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Ok(());
    }
    let raw = fs::read_to_string(path).unwrap_or_default();
    if let Ok(mut root) = serde_json::from_str::<Value>(&raw) {
        if let Some(servers) = root
            .as_object_mut()
            .and_then(|o| o.get_mut("mcpServers"))
            .and_then(|v| v.as_object_mut())
        {
            if servers.remove("lumina").is_some() {
                let formatted = serde_json::to_string_pretty(&root).map_err(|e| e.to_string())?;
                write_string_atomic(path, &formatted)
                    .map_err(|e| format!("Failed to update {}: {e}", path.display()))?;
            }
        }
    }
    Ok(())
}

/// Removes Lumina's MCP server entry from the specified host app's configuration.
pub fn uninstall_host_app(app_id: &str) -> Result<McpHostAppStatus, String> {
    let (name, path) =
        host_app_config_path(app_id).ok_or_else(|| format!("Unsupported host app: {app_id}"))?;

    if app_id == "codex" {
        remove_lumina_from_toml_config(&path)?;
    } else {
        remove_lumina_from_host_config(&path)?;
    }

    if app_id == "claude" {
        for secondary in claude_secondary_config_paths(&path) {
            let _ = remove_lumina_from_host_config(&secondary);
        }
    }

    Ok(McpHostAppStatus {
        id: app_id.to_string(),
        name: name.to_string(),
        config_path: path.to_string_lossy().to_string(),
        detected: path.parent().map(|p| p.exists()).unwrap_or(false),
        connected: false,
    })
}

/// Whenever the user switches workspaces in Lumina, update the live workspace
/// pointer file (instant, zero-restart for running MCP servers) and keep any
/// already-connected host app configs in sync.
pub fn sync_connected_host_apps_workspace(vault_path: &Path) {
    write_active_workspace_pointer_to(&active_workspace_pointer_path(), vault_path);
    let cfg = crate::mcp::load_config_sync();
    let ro = cfg.local_server.read_only;
    for app in list_host_apps() {
        if app.connected {
            let _ = install_host_app(&app.id, vault_path, ro);
        }
    }
}

/// Open the config file's directory in the OS file manager for a known host app.
pub fn open_host_app_dir(app_id: &str) -> Result<bool, String> {
    let (_, path) =
        host_app_config_path(app_id).ok_or_else(|| format!("Unsupported host app: {app_id}"))?;

    let target = if path.is_file() {
        path.clone()
    } else if let Some(parent) = path.parent() {
        if parent.exists() {
            parent.to_path_buf()
        } else {
            return Err(format!(
                "Config folder does not exist yet: {}",
                parent.display()
            ));
        }
    } else {
        return Err("Config folder not found".to_string());
    };

    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("explorer");
        if target.is_file() {
            cmd.arg(format!("/select,{}", target.display()));
        } else {
            cmd.arg(&target);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if target.is_file() {
            cmd.arg("-R").arg(&target);
        } else {
            cmd.arg(&target);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to open Finder: {e}"))?;
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let dir = if target.is_file() {
            target.parent().unwrap_or(&target)
        } else {
            &target
        };
        std::process::Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
    }

    Ok(true)
}
