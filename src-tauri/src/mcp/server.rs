//! Lumina MCP Server (Stdio JSON-RPC 2.0) — Main Entry Point.
//!
//! Launch via:
//!   `lumina --mcp [--vault <path>] [--read-only]`
//!
//! Composes focused sibling modules while preserving 100% of public exports:
//! - `resources` — Path sandboxing, Markdown normalization, and `resources/*` handlers
//! - `tools`     — Tool JSON schemas and `tools/call` handlers
//! - `host_apps` — Standalone executable sync and Claude/Antigravity/Codex config patching
//!
//! Project standard: please keep files under 700 lines (and never go beyond 800 lines).

use crate::commands::common::resolve_workspace_path;
use crate::mcp::host_apps::{active_workspace_pointer_path, read_active_workspace_pointer};
use crate::mcp::resources::{handle_resources_list, handle_resources_read};
use crate::mcp::tools::{handle_tool_call, list_tools_schema};
use crate::mcp::types::MCP_PROTOCOL_VERSION;
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};
use std::path::PathBuf;

// Preserve public `mcp::server::*` re-exports for existing callers (`mcp/mod.rs`, `lib.rs`).
pub use crate::mcp::host_apps::{
    build_server_snippet, install_host_app, list_host_apps, open_host_app_dir,
    sync_connected_host_apps_workspace, uninstall_host_app,
};

#[derive(Debug, Clone)]
pub struct McpServerOptions {
    pub vault_override: Option<PathBuf>,
    pub follow_workspace: bool,
    pub read_only: bool,
}

impl McpServerOptions {
    /// Parses CLI flags (`--vault`, `--workspace`, `--follow-workspace`, `--read-only`).
    pub fn from_args(args: &[String]) -> Self {
        let mut vault_override: Option<PathBuf> = None;
        let mut follow_workspace = false;
        let mut read_only = false;

        let mut i = 0;
        while i < args.len() {
            match args[i].as_str() {
                "--vault" | "--workspace" => {
                    if let Some(p) = args.get(i + 1) {
                        if !p.trim().is_empty() {
                            vault_override = Some(PathBuf::from(p));
                        }
                        i += 1;
                    }
                }
                "--follow-workspace" => {
                    follow_workspace = true;
                }
                "--read-only" | "--readonly" => {
                    read_only = true;
                }
                _ => {}
            }
            i += 1;
        }

        Self {
            vault_override,
            follow_workspace,
            read_only,
        }
    }

    /// Resolve the active Lumina workspace path.
    /// When `--follow-workspace` is enabled, reads `~/.lumina/active_workspace` live on every
    /// request so workspace switches take effect immediately with zero restart.
    pub fn effective_vault_path(&self) -> PathBuf {
        if self.follow_workspace {
            if let Some(live) = read_active_workspace_pointer(&active_workspace_pointer_path()) {
                return live;
            }
        }
        if let Some(ref p) = self.vault_override {
            if p.is_dir() {
                return p.clone();
            }
        }
        resolve_workspace_path()
    }
}

/// Entry point when `lumina --mcp` is invoked.
/// Reads newline-delimited JSON-RPC 2.0 requests from stdin and writes responses to stdout.
pub fn run_stdio_server(options: McpServerOptions) {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();

    for line in stdin.lock().lines().map_while(Result::ok) {
        let trimmed = line.trim().trim_start_matches('\u{feff}');
        if trimmed.is_empty() {
            continue;
        }

        let Ok(req) = serde_json::from_str::<Value>(trimmed) else {
            let err_resp = json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32700, "message": "Parse error" }
            });
            let _ = writeln!(out, "{err_resp}");
            let _ = out.flush();
            continue;
        };

        // Notifications have no `id` and must not receive a response.
        let Some(id) = req.get("id").cloned() else {
            continue;
        };

        let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
        let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

        let resp = match handle_request(&options, method, &params) {
            Ok(result) => json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": result
            }),
            Err((code, message)) => json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": code, "message": message }
            }),
        };

        let _ = writeln!(out, "{resp}");
        let _ = out.flush();
    }
}

/// Routes a single JSON-RPC 2.0 MCP method to its handler.
fn handle_request(
    options: &McpServerOptions,
    method: &str,
    params: &Value,
) -> Result<Value, (i32, String)> {
    match method {
        "initialize" => {
            let requested_ver = params
                .get("protocolVersion")
                .and_then(|v| v.as_str())
                .unwrap_or(MCP_PROTOCOL_VERSION);
            let negotiated_ver = match requested_ver {
                "2024-11-05" | "2025-03-26" | "2025-06-18" | "2025-11-25" => requested_ver,
                _ => MCP_PROTOCOL_VERSION,
            };
            let instructions = if options.read_only {
                "Connected to the user's Brinsharp workspace (read-only). Brinsharp is a local-first Markdown note-taking and knowledge-graph workspace organized into folders, tags, and [[wikilinks]]. Always refer to it as the user's 'Brinsharp workspace' (never 'vault'). Do NOT mention or display local file-system paths or directories unless the user explicitly asks where the workspace is located (in which case call lumina_vault_overview with includePath: true). Start with lumina_vault_overview, or use lumina_list_notes, lumina_search_notes, lumina_read_note, lumina_get_graph, lumina_list_tags, lumina_list_images, and lumina_read_image whenever the user asks about Brinsharp, their workspace, notes, images, tags, or knowledge graph."
            } else {
                "Connected to the user's Brinsharp workspace (read & write). Brinsharp is a local-first Markdown note-taking and knowledge-graph workspace organized into folders, tags, and [[wikilinks]]. Always refer to it as the user's 'Brinsharp workspace' (never 'vault'). Do NOT mention or display local file-system paths or directories unless the user explicitly asks where the workspace is located (in which case call lumina_vault_overview with includePath: true). Start with lumina_vault_overview, or use lumina_list_notes, lumina_search_notes, lumina_read_note, lumina_get_graph, lumina_list_tags, lumina_list_images, lumina_read_image, lumina_organize_images, lumina_create_gif, lumina_save_media, lumina_create_note, lumina_update_note, and lumina_create_diagram. For images, GIFs, and videos: call lumina_list_images to inspect saved .lumina/assets/ files, lumina_read_image to visually inspect an image, lumina_organize_images to arrange images into a 'carousel', 'columns' (```images 2|3|4), 'individual' (![alt|width|align](.lumina/assets/file.png)), or 'ungroup'; call lumina_create_gif to build looping animated .gif files directly from workspace images; and call lumina_save_media to save generated 3D animations, marketing videos (.mp4, .webm, .mov, .m4v), or GIFs into .lumina/assets/ and embed them cleanly (![Caption|width|align|loop](.lumina/assets/clip.mp4)). Follow Brinsharp's native Markdown format: use clean ## / ### headings, standard - [ ] checklists, [[wikilinks]], and blank lines around fenced blocks and --- dividers (never start a note body with a bare --- rule). When writing ```mermaid diagrams, NEVER include %%{init: ...}%% directives (Brinsharp applies its own dark/light studio theme automatically); pick the best type/orientation (flowchart LR for pipelines, flowchart TD for layered architectures, sequenceDiagram with autonumber for flows, stateDiagram-v2 for lifecycles, erDiagram for schemas), group nodes into 2-4 clean subgraph layers with concise 2-5 word labels (use <br/> for short subtitles), apply cohesive semantic classDef tiers, and always double-quote labels containing parentheses, colons, brackets, or slashes."
            };
            Ok(json!({
                "protocolVersion": negotiated_ver,
                "capabilities": {
                    "tools": { "listChanged": false },
                    "resources": { "subscribe": false, "listChanged": false },
                    "prompts": { "listChanged": false }
                },
                "serverInfo": {
                    "name": "lumina-workspace",
                    "version": env!("CARGO_PKG_VERSION")
                },
                "instructions": instructions
            }))
        }
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": list_tools_schema(options.read_only) })),
        "tools/call" => handle_tool_call(options, params),
        "resources/list" => Ok(handle_resources_list(options)),
        "resources/templates/list" => Ok(json!({ "resourceTemplates": [] })),
        "resources/read" => handle_resources_read(options, params),
        "prompts/list" => Ok(json!({ "prompts": [] })),
        "roots/list" => Ok(json!({ "roots": [] })),
        "logging/setLevel" => Ok(json!({})),
        _ => Err((-32601, format!("Method not found: {method}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::host_apps::{
        host_app_config_path, is_lumina_configured_in_json_file, is_lumina_configured_in_toml,
        remove_lumina_from_host_config, remove_lumina_from_toml_config, standalone_mcp_exe_path,
        sync_standalone_mcp_executable, upsert_lumina_in_host_config, upsert_lumina_in_toml_config,
        write_active_workspace_pointer_to,
    };
    use crate::mcp::resources::validate_vault_note_path;
    use std::fs;

    fn make_temp_vault(suffix: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "lumina-mcp-server-test-{}-{}-{}",
            suffix,
            std::process::id(),
            nanos
        ));
        let _ = fs::create_dir_all(&dir);
        dir
    }

    #[test]
    fn test_validate_vault_note_path_blocks_hidden_and_non_markdown() {
        let vault = make_temp_vault("paths");

        assert!(validate_vault_note_path(&vault, "Notes/Hello.md").is_ok());
        assert!(validate_vault_note_path(&vault, "README.markdown").is_ok());

        assert!(validate_vault_note_path(&vault, ".env").is_err());
        assert!(validate_vault_note_path(&vault, ".git/config").is_err());
        assert!(validate_vault_note_path(&vault, ".lumina/secret.md").is_err());
        assert!(validate_vault_note_path(&vault, "Notes/.hidden.md").is_err());
        assert!(validate_vault_note_path(&vault, "Notes/script.js").is_err());
        assert!(validate_vault_note_path(&vault, "../escape.md").is_err());

        let _ = fs::remove_dir_all(&vault);
    }

    #[test]
    fn test_read_only_and_update_mode_validation() {
        let vault = make_temp_vault("tools");
        let ro_opts = McpServerOptions {
            vault_override: Some(vault.clone()),
            follow_workspace: false,
            read_only: true,
        };

        let create_ro = handle_tool_call(
            &ro_opts,
            &json!({ "name": "lumina_create_note", "arguments": { "path": "Test.md", "content": "hi" } }),
        )
        .unwrap();
        assert_eq!(create_ro["isError"], json!(true));

        let rw_opts = McpServerOptions {
            vault_override: Some(vault.clone()),
            follow_workspace: false,
            read_only: false,
        };
        let created = handle_tool_call(
            &rw_opts,
            &json!({ "name": "lumina_create_note", "arguments": { "path": "Test", "content": "line1" } }),
        )
        .unwrap();
        assert_eq!(created["isError"], json!(false));

        let bad_mode = handle_tool_call(
            &rw_opts,
            &json!({ "name": "lumina_update_note", "arguments": { "path": "Test.md", "content": "x", "mode": "overwrite" } }),
        )
        .unwrap();
        assert_eq!(bad_mode["isError"], json!(true));

        let appended = handle_tool_call(
            &rw_opts,
            &json!({ "name": "lumina_update_note", "arguments": { "path": "Test.md", "content": "line2", "mode": "append" } }),
        )
        .unwrap();
        assert_eq!(appended["isError"], json!(false));
        assert_eq!(
            fs::read_to_string(vault.join("Test.md")).unwrap(),
            "line1\nline2"
        );

        let _ = fs::remove_dir_all(&vault);
    }

    #[test]
    fn test_supported_host_apps_only_claude_antigravity_codex() {
        assert!(host_app_config_path("claude").is_some());
        assert!(host_app_config_path("antigravity").is_some());
        assert!(host_app_config_path("codex").is_some());

        assert!(host_app_config_path("cursor").is_none());
        assert!(host_app_config_path("windsurf").is_none());
        assert!(host_app_config_path("github").is_none());

        let ids: Vec<String> = list_host_apps().into_iter().map(|a| a.id).collect();
        assert_eq!(ids, vec!["claude", "antigravity", "codex"]);
    }

    #[test]
    fn test_codex_toml_upsert_and_remove_preserves_existing_sections() {
        let dir = make_temp_vault("codex-toml");
        let cfg = dir.join("config.toml");
        let initial = "\
model = \"gpt-5\"

[mcp_servers.node_repl]
command = 'C:\\bin\\node_repl.exe'
args = []

[features]
daemon_auto_start = false
";
        fs::write(&cfg, initial).unwrap();

        let args = vec![
            "--mcp".to_string(),
            "--vault".to_string(),
            "C:\\Users\\Test\\Documents\\lumina".to_string(),
            "--read-only".to_string(),
        ];
        upsert_lumina_in_toml_config(&cfg, "C:\\Program Files\\Brinsharp\\lumina.exe", &args).unwrap();

        let after_add = fs::read_to_string(&cfg).unwrap();
        assert!(is_lumina_configured_in_toml(&after_add));
        assert!(after_add.contains("[mcp_servers.node_repl]"));
        assert!(after_add.contains("[features]"));
        assert!(after_add.contains("daemon_auto_start = false"));
        assert!(after_add.contains("[mcp_servers.lumina]"));
        assert!(after_add.contains("C:\\\\Program Files\\\\Brinsharp\\\\lumina.exe"));
        assert!(after_add.contains("C:\\\\Users\\\\Test\\\\Documents\\\\lumina"));

        let rw_args = vec!["--mcp".to_string(), "--vault".to_string(), "D:\\Notes".to_string()];
        upsert_lumina_in_toml_config(&cfg, "lumina.exe", &rw_args).unwrap();
        let after_update = fs::read_to_string(&cfg).unwrap();
        assert_eq!(after_update.matches("[mcp_servers.lumina]").count(), 1);
        assert!(!after_update.contains("--read-only"));
        assert!(after_update.contains("D:\\\\Notes"));

        remove_lumina_from_toml_config(&cfg).unwrap();
        let after_remove = fs::read_to_string(&cfg).unwrap();
        assert!(!is_lumina_configured_in_toml(&after_remove));
        assert!(after_remove.contains("[mcp_servers.node_repl]"));
        assert!(after_remove.contains("[features]"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_claude_json_upsert_and_remove_preserves_other_servers() {
        let dir = make_temp_vault("claude-json");
        let cfg = dir.join("claude.json");
        fs::write(
            &cfg,
            r#"{"mcpServers":{"other":{"command":"echo","args":["hi"]}},"theme":"dark"}"#,
        )
        .unwrap();

        let args = vec!["--mcp".to_string(), "--vault".to_string(), "C:\\Vault".to_string()];
        upsert_lumina_in_host_config(&cfg, "lumina.exe", &args).unwrap();
        assert!(is_lumina_configured_in_json_file(&cfg));

        let parsed: Value = serde_json::from_str(&fs::read_to_string(&cfg).unwrap()).unwrap();
        assert_eq!(parsed["theme"], json!("dark"));
        assert_eq!(parsed["mcpServers"]["other"]["command"], json!("echo"));
        assert_eq!(parsed["mcpServers"]["lumina"]["command"], json!("lumina.exe"));

        remove_lumina_from_host_config(&cfg).unwrap();
        assert!(!is_lumina_configured_in_json_file(&cfg));
        let parsed_after: Value = serde_json::from_str(&fs::read_to_string(&cfg).unwrap()).unwrap();
        assert_eq!(parsed_after["mcpServers"]["other"]["command"], json!("echo"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_initialize_fast_resources_and_workspace_overview() {
        let vault = make_temp_vault("workspace");
        fs::write(vault.join("Welcome.md"), "# Welcome\nHello #lumina").unwrap();

        let opts = McpServerOptions {
            vault_override: Some(vault.clone()),
            follow_workspace: false,
            read_only: true,
        };

        let init = handle_request(
            &opts,
            "initialize",
            &json!({ "protocolVersion": "2025-11-25" }),
        )
        .unwrap();
        assert_eq!(init["protocolVersion"], json!("2025-11-25"));
        assert_eq!(init["serverInfo"]["name"], json!("lumina-workspace"));

        let res_list = handle_request(&opts, "resources/list", &json!({})).unwrap();
        let resources = res_list["resources"].as_array().unwrap();
        assert!(resources.iter().any(|r| r["uri"] == "lumina://vault/summary"));
        assert!(resources.iter().any(|r| r["uri"] == "lumina://note/Welcome.md"));

        let overview = handle_tool_call(
            &opts,
            &json!({ "name": "lumina_vault_overview", "arguments": {} }),
        )
        .unwrap();
        assert_eq!(overview["isError"], json!(false));
        let text = overview["content"][0]["text"].as_str().unwrap();
        assert!(text.contains("- Workspace:"));
        assert!(text.contains("Notes: 1"));

        assert!(handle_request(&opts, "roots/list", &json!({})).is_ok());
        assert!(handle_request(&opts, "logging/setLevel", &json!({ "level": "info" })).is_ok());

        let _ = fs::remove_dir_all(&vault);
    }

    #[test]
    fn test_active_workspace_pointer_roundtrip_and_follow_flag() {
        let dir = make_temp_vault("pointer");
        let ws_a = dir.join("workspace-a");
        let ws_b = dir.join("workspace-b");
        fs::create_dir_all(&ws_a).unwrap();
        fs::create_dir_all(&ws_b).unwrap();

        let pointer = dir.join("active_workspace");
        assert!(read_active_workspace_pointer(&pointer).is_none());

        write_active_workspace_pointer_to(&pointer, &ws_a);
        assert_eq!(read_active_workspace_pointer(&pointer), Some(ws_a.clone()));

        write_active_workspace_pointer_to(&pointer, &ws_b);
        assert_eq!(read_active_workspace_pointer(&pointer), Some(ws_b.clone()));

        let parsed = McpServerOptions::from_args(&[
            "--follow-workspace".to_string(),
            "--vault".to_string(),
            ws_a.to_string_lossy().to_string(),
            "--read-only".to_string(),
        ]);
        assert!(parsed.follow_workspace);
        assert!(parsed.read_only);
        assert_eq!(parsed.vault_override, Some(ws_a));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_sync_standalone_mcp_executable_isolates_binary() {
        let dir = make_temp_vault("standalone-bin");
        let fake_src_dir = dir.join("dev-build");
        let fake_home = dir.join("home");
        fs::create_dir_all(&fake_src_dir).unwrap();
        fs::create_dir_all(&fake_home).unwrap();

        let src_exe = fake_src_dir.join("app.exe");
        fs::write(&src_exe, b"fake-binary-v1").unwrap();

        let synced = sync_standalone_mcp_executable(&src_exe, &fake_home);
        assert_eq!(synced, standalone_mcp_exe_path(&fake_home));
        assert_eq!(fs::read(&synced).unwrap(), b"fake-binary-v1");

        fs::remove_file(&src_exe).unwrap();
        assert!(synced.is_file());

        let _ = fs::remove_dir_all(&dir);
    }
}
