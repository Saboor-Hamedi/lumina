//! Lumina MCP Server (Stdio JSON-RPC 2.0).
//!
//! Launch via:
//!   `lumina --mcp [--vault <path>] [--read-only]`
//!
//! Exposes the user's Lumina workspace (notes, fast Rust fuzzy search, tags,
//! Knowledge Graph, and optional note creation/updates) to Claude, Antigravity,
//! and Codex.

use crate::commands::common::{resolve_workspace_path, write_string_atomic};
use crate::mcp::types::{McpHostAppStatus, MCP_PROTOCOL_VERSION};
use lumina_core::{
    build_graph_data, ensure_not_workspace_root, fuzzy_search, safe_join_workspace, scan_vault,
    NoteInput, SearchIndexItem,
};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::{Component, Path, PathBuf};

/// Maximum note size accepted for reading or writing via MCP (5 MiB).
const MAX_NOTE_BYTES: usize = 5 * 1024 * 1024;

/// Validate that `rel` resolves strictly inside `vault_path`, does not traverse
/// hidden dotfiles/dotdirs (such as `.env`, `.git`, `.lumina`), and targets a
/// Markdown file (`.md` or `.markdown`).
fn validate_vault_note_path(vault_path: &Path, rel: &str) -> Result<PathBuf, String> {
    let target = safe_join_workspace(vault_path, rel)?;
    ensure_not_workspace_root(vault_path, &target)?;

    let canon_ws = lumina_core::canonicalize_or_normalize(vault_path);
    let rel_inside = target
        .strip_prefix(&canon_ws)
        .unwrap_or(target.as_path());

    for comp in rel_inside.components() {
        if let Component::Normal(seg) = comp {
            let name = seg.to_string_lossy();
            if name.starts_with('.') {
                return Err("Access to hidden files or folders is not allowed".to_string());
            }
        }
    }

    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if ext != "md" && ext != "markdown" {
        return Err("Only Markdown note files (.md / .markdown) can be accessed".to_string());
    }

    Ok(target)
}

fn read_bounded_note(path: &Path) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Failed to stat note: {e}"))?;
    if !meta.is_file() {
        return Err("Target path is not a file".to_string());
    }
    if meta.len() as usize > MAX_NOTE_BYTES {
        return Err("Note exceeds maximum readable size (5 MiB)".to_string());
    }
    fs::read_to_string(path).map_err(|e| format!("Failed to read note: {e}"))
}

#[derive(Debug, Clone)]
pub struct McpServerOptions {
    pub vault_override: Option<PathBuf>,
    pub follow_workspace: bool,
    pub read_only: bool,
}

impl McpServerOptions {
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
    /// When `--follow-workspace` is enabled (used by connected apps like Claude,
    /// Antigravity, and Codex), reads `~/.lumina/active_workspace` live on every
    /// request so workspace switches take effect immediately with zero restart
    /// (and bypass Windows MSIX `%APPDATA%` virtualization).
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
                "Connected to the user's Lumina workspace (read-only). Lumina is a local-first Markdown note-taking and knowledge-graph workspace organized into folders, tags, and [[wikilinks]]. Always refer to it as the user's 'Lumina workspace' (never 'vault'). Do NOT mention or display local file-system paths or directories unless the user explicitly asks where the workspace is located (in which case call lumina_vault_overview with includePath: true). Start with lumina_vault_overview, or use lumina_list_notes, lumina_search_notes, lumina_read_note, lumina_get_graph, and lumina_list_tags whenever the user asks about Lumina, their workspace, notes, tags, or knowledge graph."
            } else {
                "Connected to the user's Lumina workspace (read & write). Lumina is a local-first Markdown note-taking and knowledge-graph workspace organized into folders, tags, and [[wikilinks]]. Always refer to it as the user's 'Lumina workspace' (never 'vault'). Do NOT mention or display local file-system paths or directories unless the user explicitly asks where the workspace is located (in which case call lumina_vault_overview with includePath: true). Start with lumina_vault_overview, or use lumina_list_notes, lumina_search_notes, lumina_read_note, lumina_get_graph, lumina_list_tags, lumina_create_note, and lumina_update_note. Follow Lumina's native Markdown format: use clean ## / ### headings, standard - [ ] checklists, [[wikilinks]], and blank lines around fenced blocks and --- dividers (never start a note body with a bare --- rule). When writing ```mermaid diagrams, NEVER include %%{init: ...}%% directives (Lumina applies its own dark/light studio theme automatically); pick the best type/orientation (flowchart LR for pipelines, flowchart TD for layered architectures, sequenceDiagram with autonumber for flows, stateDiagram-v2 for lifecycles, erDiagram for schemas), group nodes into 2-4 clean subgraph layers with concise 2-5 word labels (use <br/> for short subtitles), apply cohesive semantic classDef tiers, and always double-quote labels containing parentheses, colons, brackets, or slashes."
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

fn list_tools_schema(read_only: bool) -> Vec<Value> {
    let mut tools = vec![
        json!({
            "name": "lumina_vault_overview",
            "description": "Get an instant overview of the user's Lumina workspace (note count, folders, top tags, recent notes, and knowledge graph stats). Call this FIRST whenever the user asks about 'Lumina', 'my workspace', or 'my notes'. Omit local directory paths unless the user explicitly asks where the workspace is stored.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "includePath": {
                        "type": "boolean",
                        "description": "Set true ONLY if the user explicitly asks for the local directory path of their Lumina workspace (default: false)"
                    }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
        }),
        json!({
            "name": "lumina_list_notes",
            "description": "List notes in the user's Lumina workspace with optional folder or tag filter.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "folder": { "type": "string", "description": "Optional folder prefix filter" },
                    "tag": { "type": "string", "description": "Optional tag filter (without #)" },
                    "limit": { "type": "number", "description": "Max notes to return (default 50, max 200)" }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
        }),
        json!({
            "name": "lumina_search_notes",
            "description": "Fast native fuzzy search across note titles, tags, and markdown content in the Lumina workspace.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Search query" },
                    "limit": { "type": "number", "description": "Max hits (default 15, max 50)" }
                },
                "required": ["query"]
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
        }),
        json!({
            "name": "lumina_read_note",
            "description": "Read the full markdown content of a Lumina note by relative path or title.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "Relative path (e.g. 'Projects/Roadmap.md') or note title" }
                },
                "required": ["path"]
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
        }),
        json!({
            "name": "lumina_get_graph",
            "description": "Inspect the Lumina Knowledge Graph: hubs, orphans, and connections/backlinks for an optional note title.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "note": { "type": "string", "description": "Optional note title to focus neighbors & backlinks" },
                    "maxNodes": { "type": "number", "description": "Max top hub nodes to summarize (default 25)" }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
        }),
        json!({
            "name": "lumina_list_tags",
            "description": "List all tags used across the Lumina workspace along with note counts.",
            "inputSchema": {
                "type": "object",
                "properties": {}
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
        }),
    ];

    if !read_only {
        tools.push(json!({
            "name": "lumina_create_note",
            "description": "Create a new markdown note in the Lumina workspace.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "Relative path (e.g. 'Notes/Idea.md')" },
                    "content": { "type": "string", "description": "Markdown content for the new note" }
                },
                "required": ["path", "content"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false, "openWorldHint": false }
        }));
        tools.push(json!({
            "name": "lumina_update_note",
            "description": "Replace or append markdown content in an existing Lumina note.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "Relative path to the existing note" },
                    "content": { "type": "string", "description": "Markdown content to write or append" },
                    "mode": {
                        "type": "string",
                        "enum": ["replace", "append"],
                        "description": "Whether to replace the full file or append to the end (default: replace)"
                    }
                },
                "required": ["path", "content"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false, "openWorldHint": false }
        }));
    }

    tools
}

fn tool_ok(text: String) -> Value {
    json!({
        "content": [{ "type": "text", "text": text }],
        "isError": false
    })
}

fn tool_err(msg: impl Into<String>) -> Value {
    json!({
        "content": [{ "type": "text", "text": msg.into() }],
        "isError": true
    })
}

fn handle_tool_call(options: &McpServerOptions, params: &Value) -> Result<Value, (i32, String)> {
    let name = params
        .get("name")
        .and_then(|v| v.as_str())
        .ok_or_else(|| (-32602, "Missing tool name".to_string()))?;
    let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));

    let vault_path = options.effective_vault_path();
    let vault_str = vault_path.to_string_lossy().to_string();

    let result = match name {
        "lumina_vault_overview" => {
            let scan = scan_vault(vault_str, None);
            let snippets: Vec<_> = scan
                .notes
                .iter()
                .filter(|n| n.note_type == "snippet")
                .collect();

            let mut tag_counts: BTreeMap<String, usize> = BTreeMap::new();
            for n in &snippets {
                for raw in n.tags.split(',') {
                    let t = raw.trim().trim_start_matches('#');
                    if !t.is_empty() {
                        *tag_counts.entry(t.to_string()).or_insert(0) += 1;
                    }
                }
            }
            let mut top_tags: Vec<(String, usize)> = tag_counts.into_iter().collect();
            top_tags.sort_by(|a, b| b.1.cmp(&a.1));
            let tags_preview: Vec<String> = top_tags
                .into_iter()
                .take(10)
                .map(|(t, c)| format!("#{t} ({c})"))
                .collect();

            let mut recent = snippets.clone();
            recent.sort_by(|a, b| {
                b.timestamp
                    .partial_cmp(&a.timestamp)
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
            let recent_lines: Vec<String> = recent
                .into_iter()
                .take(8)
                .map(|n| format!("- {} (`{}`)", n.title, n.relative_path))
                .collect();

            let note_inputs: Vec<NoteInput> = snippets
                .iter()
                .map(|n| NoteInput {
                    id: n.id.clone(),
                    title: n.title.clone(),
                    wikilinks: n.wikilinks.clone(),
                })
                .collect();
            let graph = build_graph_data(note_inputs);

            let folder_list: Vec<String> = scan.folders.iter().take(15).cloned().collect();
            let include_path = args
                .get("includePath")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            let workspace_name = vault_path
                .file_name()
                .and_then(|n| n.to_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("Lumina");

            let path_line = if include_path {
                format!("- Directory: {}\n", vault_path.display())
            } else {
                String::new()
            };

            tool_ok(format!(
                "Lumina Workspace Overview\n\
                 - Workspace: {}\n\
                 {}\
                 - Mode: {}\n\
                 - Notes: {} | Folders: {} | Graph Links: {}\n\
                 - Folders: {}\n\
                 - Top Tags: {}\n\n\
                 Recently Updated Notes:\n{}",
                workspace_name,
                path_line,
                if options.read_only { "Read-Only" } else { "Read & Write" },
                snippets.len(),
                scan.folders.len(),
                graph.links.len(),
                if folder_list.is_empty() { "none".to_string() } else { folder_list.join(", ") },
                if tags_preview.is_empty() { "none".to_string() } else { tags_preview.join(", ") },
                if recent_lines.is_empty() { "- (empty workspace)".to_string() } else { recent_lines.join("\n") }
            ))
        }

        "lumina_list_notes" => {
            let folder_filter = args
                .get("folder")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().replace('\\', "/").trim_matches('/').to_lowercase())
                .filter(|s| !s.is_empty());
            let tag_filter = args
                .get("tag")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().trim_start_matches('#').to_lowercase())
                .filter(|s| !s.is_empty());
            let limit = args
                .get("limit")
                .and_then(|v| v.as_u64())
                .unwrap_or(50)
                .clamp(1, 200) as usize;

            let scan = scan_vault(vault_str, None);
            let mut lines = Vec::new();
            for n in scan.notes.iter().filter(|n| n.note_type == "snippet") {
                if let Some(ref f) = folder_filter {
                    let nf = n.folder_id.replace('\\', "/").trim_matches('/').to_lowercase();
                    if nf != *f && !nf.starts_with(&format!("{f}/")) {
                        continue;
                    }
                }
                if let Some(ref t) = tag_filter {
                    let has_tag = n
                        .tags
                        .split(',')
                        .any(|part| part.trim().trim_start_matches('#').eq_ignore_ascii_case(t));
                    if !has_tag {
                        continue;
                    }
                }
                let tags_str = if n.tags.trim().is_empty() {
                    String::new()
                } else {
                    format!(" [{}]", n.tags.trim())
                };
                lines.push(format!("- {} ({}){}", n.title, n.relative_path, tags_str));
                if lines.len() >= limit {
                    break;
                }
            }

            if lines.is_empty() {
                tool_ok("No matching notes found in your Lumina workspace.".to_string())
            } else {
                tool_ok(format!(
                    "Showing {} note(s) in Lumina workspace:\n{}",
                    lines.len(),
                    lines.join("\n")
                ))
            }
        }

        "lumina_search_notes" => {
            let query = args
                .get("query")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if query.is_empty() {
                return Ok(tool_err("Query must not be empty."));
            }
            let limit = args
                .get("limit")
                .and_then(|v| v.as_u64())
                .unwrap_or(15)
                .clamp(1, 50) as u32;

            let scan = scan_vault(vault_str, None);
            let items: Vec<SearchIndexItem> = scan
                .notes
                .iter()
                .filter(|n| n.note_type == "snippet")
                .map(|n| SearchIndexItem {
                    id: n.id.clone(),
                    title: n.title.clone(),
                    relative_path: n.relative_path.clone(),
                    tags: n.tags.clone(),
                    content: n.code.clone(),
                })
                .collect();

            let hits = fuzzy_search(items, query.clone(), Some(limit));
            if hits.is_empty() {
                tool_ok(format!("No notes matched '{query}'."))
            } else {
                let mut out = vec![format!("Found {} match(es) for '{query}':", hits.len())];
                for hit in hits {
                    out.push(format!(
                        "- **{}** (`{}`) [score {:.1}]\n  {}",
                        hit.title,
                        hit.relative_path,
                        hit.score,
                        hit.snippet.replace('\n', " ")
                    ));
                }
                tool_ok(out.join("\n"))
            }
        }

        "lumina_read_note" => {
            let query_path = args
                .get("path")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if query_path.is_empty() {
                return Ok(tool_err("Missing required 'path' parameter."));
            }

            // Try direct safe markdown path first, then fall back to vault title/relative_path lookup.
            if let Ok(resolved) = validate_vault_note_path(&vault_path, query_path) {
                if resolved.is_file() {
                    return match read_bounded_note(&resolved) {
                        Ok(content) => Ok(tool_ok(format!(
                            "# {}\n\n{}",
                            query_path,
                            truncate_chars(&content, 24_000)
                        ))),
                        Err(e) => Ok(tool_err(e)),
                    };
                }
            }

            let scan = scan_vault(vault_str, None);
            let needle = query_path
                .replace('\\', "/")
                .trim_end_matches(".md")
                .to_lowercase();
            let found = scan.notes.iter().find(|n| {
                let rel = n.relative_path.replace('\\', "/").to_lowercase();
                let rel_no_ext = rel.trim_end_matches(".md");
                rel == needle || rel_no_ext == needle || n.title.to_lowercase() == needle
            });

            match found {
                Some(note) => tool_ok(format!(
                    "# {} ({})\n\n{}",
                    note.title,
                    note.relative_path,
                    truncate_chars(&note.code, 24_000)
                )),
                None => tool_err(format!("Note not found: {query_path}")),
            }
        }

        "lumina_get_graph" => {
            let focus_note = args
                .get("note")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let max_nodes = args
                .get("maxNodes")
                .and_then(|v| v.as_u64())
                .unwrap_or(25)
                .clamp(5, 100) as usize;

            let scan = scan_vault(vault_str, None);
            let note_inputs: Vec<NoteInput> = scan
                .notes
                .iter()
                .filter(|n| n.note_type == "snippet")
                .map(|n| NoteInput {
                    id: n.id.clone(),
                    title: n.title.clone(),
                    wikilinks: n.wikilinks.clone(),
                })
                .collect();

            let graph = build_graph_data(note_inputs);
            let mut degree: BTreeMap<String, usize> = BTreeMap::new();
            for l in &graph.links {
                *degree.entry(l.source.clone()).or_insert(0) += 1;
                *degree.entry(l.target.clone()).or_insert(0) += 1;
            }

            if let Some(target_title) = focus_note {
                let needle = target_title.to_lowercase();
                if let Some(node) = graph
                    .nodes
                    .iter()
                    .find(|n| n.label.to_lowercase() == needle || n.id.to_lowercase() == needle)
                {
                    let id_to_label: BTreeMap<&str, &str> = graph
                        .nodes
                        .iter()
                        .map(|n| (n.id.as_str(), n.label.as_str()))
                        .collect();
                    let outgoing: Vec<&str> = graph
                        .links
                        .iter()
                        .filter(|l| l.source == node.id)
                        .filter_map(|l| id_to_label.get(l.target.as_str()).copied())
                        .collect();
                    let incoming: Vec<&str> = graph
                        .links
                        .iter()
                        .filter(|l| l.target == node.id)
                        .filter_map(|l| id_to_label.get(l.source.as_str()).copied())
                        .collect();
                    return Ok(tool_ok(format!(
                        "Graph neighborhood for '{}':\n- Outgoing links ({}): {}\n- Backlinks ({}): {}",
                        node.label,
                        outgoing.len(),
                        if outgoing.is_empty() { "none".to_string() } else { outgoing.join(", ") },
                        incoming.len(),
                        if incoming.is_empty() { "none".to_string() } else { incoming.join(", ") }
                    )));
                }
                return Ok(tool_err(format!("Note '{target_title}' not found in graph.")));
            }

            let mut ranked: Vec<(&str, usize)> = graph
                .nodes
                .iter()
                .map(|n| (n.label.as_str(), *degree.get(&n.id).unwrap_or(&0)))
                .collect();
            ranked.sort_by(|a, b| b.1.cmp(&a.1));
            let orphans = ranked.iter().filter(|(_, d)| *d == 0).count();

            let top_lines: Vec<String> = ranked
                .into_iter()
                .take(max_nodes)
                .map(|(name, d)| format!("- {name} ({d} connections)"))
                .collect();

            tool_ok(format!(
                "Knowledge Graph Summary:\n- Total nodes: {}\n- Total links: {}\n- Orphan notes: {}\n\nTop connected notes:\n{}",
                graph.nodes.len(),
                graph.links.len(),
                orphans,
                top_lines.join("\n")
            ))
        }

        "lumina_list_tags" => {
            let scan = scan_vault(vault_str, None);
            let mut counts: BTreeMap<String, usize> = BTreeMap::new();
            for n in &scan.notes {
                for raw in n.tags.split(',') {
                    let t = raw.trim().trim_start_matches('#');
                    if !t.is_empty() {
                        *counts.entry(t.to_string()).or_insert(0) += 1;
                    }
                }
            }
            if counts.is_empty() {
                tool_ok("No tags found in your Lumina workspace.".to_string())
            } else {
                let mut pairs: Vec<(String, usize)> = counts.into_iter().collect();
                pairs.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
                let lines: Vec<String> = pairs
                    .into_iter()
                    .map(|(tag, c)| format!("- #{tag} ({c})"))
                    .collect();
                tool_ok(format!("Tags ({}):\n{}", lines.len(), lines.join("\n")))
            }
        }

        "lumina_create_note" => {
            if options.read_only {
                return Ok(tool_err("Lumina MCP Server is running in --read-only mode."));
            }
            let rel = args
                .get("path")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            let content = args
                .get("content")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if rel.is_empty() {
                return Ok(tool_err("Missing required 'path' parameter."));
            }
            if content.len() > MAX_NOTE_BYTES {
                return Ok(tool_err("Note content exceeds maximum allowed size (5 MiB)."));
            }
            let final_rel = if rel.to_ascii_lowercase().ends_with(".md")
                || rel.to_ascii_lowercase().ends_with(".markdown")
            {
                rel.to_string()
            } else {
                format!("{rel}.md")
            };
            let target = match validate_vault_note_path(&vault_path, &final_rel) {
                Ok(p) => p,
                Err(e) => return Ok(tool_err(format!("Invalid path: {e}"))),
            };
            if target.exists() {
                return Ok(tool_err(format!(
                    "Note already exists at '{final_rel}'. Use lumina_update_note instead."
                )));
            }
            let normalized = normalize_external_markdown(content);
            match write_string_atomic(&target, &normalized) {
                Ok(_) => tool_ok(format!("Created note '{final_rel}'.")),
                Err(e) => tool_err(format!("Failed to write note: {e}")),
            }
        }

        "lumina_update_note" => {
            if options.read_only {
                return Ok(tool_err("Lumina MCP Server is running in --read-only mode."));
            }
            let rel = args
                .get("path")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            let content = args
                .get("content")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let mode = args
                .get("mode")
                .and_then(|v| v.as_str())
                .unwrap_or("replace");
            if rel.is_empty() {
                return Ok(tool_err("Missing required 'path' parameter."));
            }
            if mode != "replace" && mode != "append" {
                return Ok(tool_err(format!(
                    "Invalid mode '{mode}': expected 'replace' or 'append'."
                )));
            }
            if content.len() > MAX_NOTE_BYTES {
                return Ok(tool_err("Note content exceeds maximum allowed size (5 MiB)."));
            }
            let target = match validate_vault_note_path(&vault_path, rel) {
                Ok(p) => p,
                Err(e) => return Ok(tool_err(format!("Invalid path: {e}"))),
            };
            if !target.is_file() {
                return Ok(tool_err(format!("Note not found at '{rel}'.")));
            }
            let normalized_incoming = normalize_external_markdown(content);
            let next_content = if mode == "append" {
                let existing = match read_bounded_note(&target) {
                    Ok(s) => s,
                    Err(e) => return Ok(tool_err(e)),
                };
                if existing.len() + normalized_incoming.len() > MAX_NOTE_BYTES {
                    return Ok(tool_err("Updated note would exceed maximum allowed size (5 MiB)."));
                }
                if existing.ends_with('\n') || existing.is_empty() {
                    format!("{existing}{normalized_incoming}")
                } else {
                    format!("{existing}\n{normalized_incoming}")
                }
            } else {
                // Preserve existing Lumina YAML frontmatter (id, title, createdAt, tags, etc.)
                // if the external agent replaced the note body without including frontmatter.
                let existing = read_bounded_note(&target).unwrap_or_default();
                preserve_existing_frontmatter(&existing, &normalized_incoming)
            };
            match write_string_atomic(&target, &next_content) {
                Ok(_) => tool_ok(format!("Updated note '{rel}' ({mode}).")),
                Err(e) => tool_err(format!("Failed to update note: {e}")),
            }
        }

        _ => return Err((-32602, format!("Unknown tool: {name}"))),
    };

    Ok(result)
}

/// Normalizes Markdown written by external MCP agents so it matches Lumina's native editor format:
/// - Normalizes CRLF/CR line endings to LF
/// - Strips `%%{init: ...}%%` overrides inside ```mermaid blocks (Lumina applies its own theme)
/// - Ensures clean blank-line separation around fenced code blocks and `---` horizontal rules
/// - Collapses runs of 3+ consecutive blank lines outside fenced blocks
fn normalize_external_markdown(raw: &str) -> String {
    let lf = raw.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = lf.split('\n').collect();
    let mut out: Vec<String> = Vec::with_capacity(lines.len());

    let mut in_fence = false;
    let mut in_mermaid = false;
    let mut fence_char = '`';
    let mut fence_len = 0usize;
    let mut blank_run = 0usize;

    // Detect leading YAML frontmatter so we don't insert blank lines inside it
    let mut i = 0usize;
    if lines.first().map(|l| l.trim()) == Some("---") {
        if let Some(close_rel) = lines[1..].iter().position(|l| l.trim() == "---") {
            let close_idx = close_rel + 1;
            let looks_like_yaml = lines[1..close_idx].iter().any(|l| {
                let t = l.trim();
                !t.is_empty() && !t.starts_with('#') && t.contains(':')
            }) && lines[1..close_idx].iter().all(|l| {
                let t = l.trim();
                t.is_empty()
                    || t.starts_with('#')
                    || l.starts_with(' ')
                    || l.starts_with('\t')
                    || t.contains(':')
            });
            if looks_like_yaml {
                for l in &lines[..=close_idx] {
                    out.push((*l).to_string());
                }
                i = close_idx + 1;
            }
        }
    }

    while i < lines.len() {
        let line = lines[i];
        let trimmed = line.trim();

        if !in_fence {
            if let Some((ch, len, lang)) = parse_fence_open(trimmed) {
                if let Some(prev) = out.last() {
                    if !prev.trim().is_empty() {
                        out.push(String::new());
                    }
                }
                in_fence = true;
                in_mermaid = lang.eq_ignore_ascii_case("mermaid");
                fence_char = ch;
                fence_len = len;
                blank_run = 0;
                out.push(line.trim_end().to_string());
                i += 1;
                continue;
            }

            if trimmed.is_empty() {
                blank_run += 1;
                if blank_run <= 2 {
                    out.push(String::new());
                }
                i += 1;
                continue;
            }

            blank_run = 0;

            // Ensure clean blank line before/after horizontal rules (`---`)
            if trimmed == "---" {
                if let Some(prev) = out.last() {
                    if !prev.trim().is_empty() {
                        out.push(String::new());
                    }
                }
                out.push("---".to_string());
                if i + 1 < lines.len() && !lines[i + 1].trim().is_empty() {
                    out.push(String::new());
                }
                i += 1;
                continue;
            }

            out.push(line.to_string());
        } else {
            // Check for matching closing fence
            let is_closing = trimmed.len() >= fence_len
                && trimmed.chars().all(|c| c == fence_char);
            if is_closing {
                in_fence = false;
                in_mermaid = false;
                out.push(line.trim_end().to_string());
                if i + 1 < lines.len() && !lines[i + 1].trim().is_empty() {
                    out.push(String::new());
                }
                i += 1;
                continue;
            }

            // Inside ```mermaid blocks, strip `%%{init: ...}%%` overrides so Lumina's studio theme wins
            if in_mermaid && trimmed.starts_with("%%{init:") && trimmed.ends_with("}%%") {
                i += 1;
                continue;
            }

            out.push(line.to_string());
        }

        i += 1;
    }

    out.join("\n")
}

fn parse_fence_open(trimmed: &str) -> Option<(char, usize, &str)> {
    let first = trimmed.chars().next()?;
    if first != '`' && first != '~' {
        return None;
    }
    let count = trimmed.chars().take_while(|&c| c == first).count();
    if count < 3 {
        return None;
    }
    let rest = trimmed[count..].trim();
    let lang = rest.split_whitespace().next().unwrap_or("");
    Some((first, count, lang))
}

fn preserve_existing_frontmatter(existing: &str, incoming: &str) -> String {
    let incoming_trimmed = incoming.trim_start();
    if incoming_trimmed.starts_with("---\n") || incoming_trimmed.starts_with("---\r\n") {
        return incoming.to_string();
    }
    let existing_lf = existing.replace("\r\n", "\n");
    if let Some(after_open) = existing_lf.strip_prefix("---\n") {
        if let Some(close_pos) = after_open.find("\n---") {
            let block = &after_open[..close_pos];
            let has_lumina_meta = block.lines().any(|l| {
                let k = l.split(':').next().unwrap_or("").trim().to_ascii_lowercase();
                matches!(k.as_str(), "id" | "title" | "createdat" | "timestamp" | "tags")
            });
            if has_lumina_meta {
                let fm_header = format!("---\n{}\n---\n\n", block);
                return format!("{}{}", fm_header, incoming.trim_start_matches('\n'));
            }
        }
    }
    incoming.to_string()
}

fn collect_markdown_resource_paths(root: &Path, limit: usize) -> Vec<(String, String)> {
    let mut results = Vec::new();
    let mut stack = vec![root.to_path_buf()];

    while let Some(dir) = stack.pop() {
        if results.len() >= limit {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        let mut children: Vec<_> = entries.filter_map(|e| e.ok()).collect();
        children.sort_by_key(|e| e.file_name());

        for entry in children {
            if results.len() >= limit {
                break;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name == "node_modules" {
                continue;
            }
            let path = entry.path();
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_dir() {
                stack.push(path);
            } else if ft.is_file() {
                let lower = name.to_ascii_lowercase();
                if lower.ends_with(".md") || lower.ends_with(".markdown") {
                    if let Ok(rel) = path.strip_prefix(root) {
                        let rel_str = rel.to_string_lossy().replace('\\', "/");
                        let title = path
                            .file_stem()
                            .and_then(|s| s.to_str())
                            .unwrap_or(&name)
                            .to_string();
                        results.push((rel_str, title));
                    }
                }
            }
        }
    }

    results
}

fn handle_resources_list(options: &McpServerOptions) -> Value {
    let vault_path = options.effective_vault_path();
    let mut resources = vec![json!({
        "uri": "lumina://vault/summary",
        "name": "Workspace Summary",
        "description": "Overview of notes and folders in the active Lumina workspace",
        "mimeType": "text/plain"
    })];

    for (rel_path, title) in collect_markdown_resource_paths(&vault_path, 100) {
        resources.push(json!({
            "uri": format!("lumina://note/{rel_path}"),
            "name": title,
            "mimeType": "text/markdown"
        }));
    }

    json!({ "resources": resources })
}

fn handle_resources_read(options: &McpServerOptions, params: &Value) -> Result<Value, (i32, String)> {
    let uri = params
        .get("uri")
        .and_then(|v| v.as_str())
        .ok_or_else(|| (-32602, "Missing resource uri".to_string()))?;

    let vault_path = options.effective_vault_path();

    if uri == "lumina://vault/summary" {
        let vault_str = vault_path.to_string_lossy().to_string();
        let scan = scan_vault(vault_str, None);
        let workspace_name = vault_path
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Lumina");
        let text = format!(
            "Lumina Workspace: {}\nNotes: {}\nFolders: {}",
            workspace_name,
            scan.notes.len(),
            scan.folders.len()
        );
        return Ok(json!({
            "contents": [{ "uri": uri, "mimeType": "text/plain", "text": text }]
        }));
    }

    if let Some(rel) = uri.strip_prefix("lumina://note/") {
        let target = validate_vault_note_path(&vault_path, rel)
            .map_err(|e| (-32602, format!("Invalid resource path: {e}")))?;
        let text = read_bounded_note(&target).map_err(|e| (-32603, e))?;
        return Ok(json!({
            "contents": [{ "uri": uri, "mimeType": "text/markdown", "text": truncate_chars(&text, 24_000) }]
        }));
    }

    Err((-32602, format!("Unknown resource URI: {uri}")))
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max_chars).collect();
    out.push_str("\n\n*(Truncated for context efficiency)*");
    out
}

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

fn standalone_mcp_exe_path(home: &Path) -> PathBuf {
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
    // Best-effort copy: if an external MCP client (Claude/Antigravity/Codex) currently
    // holds the binary open on Windows, keep the existing standalone binary untouched.
    let _ = fs::copy(src, dst);
}

/// Sync a standalone copy of the Lumina binary to `~/.lumina/bin/lumina-mcp(.exe)`
/// so closing Lumina, rebuilding in dev mode, or updating the app NEVER terminates
/// Claude's, Antigravity's, or Codex's running MCP server process (and never locks
/// `target/debug/app.exe` or `WebView2Loader.dll`).
fn sync_standalone_mcp_executable(current_exe: &Path, home: &Path) -> PathBuf {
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
/// workspace switches immediately without restarting Claude, Antigravity, or Codex.
fn active_workspace_pointer_path() -> PathBuf {
    user_home_dir().join(".lumina").join("active_workspace")
}

fn write_active_workspace_pointer_to(pointer_path: &Path, vault_path: &Path) {
    let raw = vault_path.to_string_lossy();
    if !raw.trim().is_empty() {
        let _ = write_string_atomic(pointer_path, raw.trim());
    }
}

fn read_active_workspace_pointer(pointer_path: &Path) -> Option<PathBuf> {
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

fn host_app_config_path(app_id: &str) -> Option<(&'static str, PathBuf)> {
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
    // Also keep Claude Code / Claude Desktop Code tab (`~/.claude.json`) in sync.
    let claude_code = claude_code_config_path(&home);
    if claude_code != primary && !paths.contains(&claude_code) {
        paths.push(claude_code);
    }
    paths
}

fn is_lumina_configured_in_json_file(path: &Path) -> bool {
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
    if without_comment.starts_with('[') && without_comment.ends_with(']') && without_comment.len() >= 2 {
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

fn is_lumina_configured_in_toml(raw: &str) -> bool {
    raw.lines()
        .filter_map(is_toml_section_header)
        .any(|h| h == "mcp_servers.lumina" || h == "mcp_servers.\"lumina\"" || h == "mcp_servers.'lumina'")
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
                // Array-of-tables header `[[...]]` ends any previous table.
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

fn upsert_lumina_in_toml_config(path: &Path, exe: &str, args: &[String]) -> Result<(), String> {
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

fn remove_lumina_from_toml_config(path: &Path) -> Result<(), String> {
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

fn upsert_lumina_in_host_config(path: &Path, exe: &str, args: &[String]) -> Result<(), String> {
    let mut root: Value = if path.is_file() {
        let raw = fs::read_to_string(path).unwrap_or_default();
        if raw.trim().is_empty() {
            json!({})
        } else {
            serde_json::from_str(&raw)
                .map_err(|e| format!("Existing config at {} is not valid JSON: {e}", path.display()))?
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

pub fn install_host_app(app_id: &str, vault_path: &Path, read_only: bool) -> Result<McpHostAppStatus, String> {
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

    // Keep all Claude config locations (Claude Desktop MSIX/classic + Claude Code `~/.claude.json`)
    // synchronized so both Chat and Code modes recognize the active Lumina workspace.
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

fn remove_lumina_from_host_config(path: &Path) -> Result<(), String> {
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

pub fn uninstall_host_app(app_id: &str) -> Result<McpHostAppStatus, String> {
    let (name, path) =
        host_app_config_path(app_id).ok_or_else(|| format!("Unsupported host app: {app_id}"))?;

    if app_id == "codex" {
        remove_lumina_from_toml_config(&path)?;
    } else {
        remove_lumina_from_host_config(&path)?;
    }

    // Clean up all secondary Claude config paths (MSIX, classic, `~/.claude.json`).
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
/// already-connected host app configs (Claude, Antigravity, Codex) in sync.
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
            return Err(format!("Config folder does not exist yet: {}", parent.display()));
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

#[cfg(test)]
mod tests {
    use super::*;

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

        // Block dotfiles, hidden dirs, non-markdown, and traversal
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
        upsert_lumina_in_toml_config(&cfg, "C:\\Program Files\\Lumina\\lumina.exe", &args).unwrap();

        let after_add = fs::read_to_string(&cfg).unwrap();
        assert!(is_lumina_configured_in_toml(&after_add));
        assert!(after_add.contains("[mcp_servers.node_repl]"));
        assert!(after_add.contains("[features]"));
        assert!(after_add.contains("daemon_auto_start = false"));
        assert!(after_add.contains("[mcp_servers.lumina]"));
        assert!(after_add.contains("C:\\\\Program Files\\\\Lumina\\\\lumina.exe"));
        assert!(after_add.contains("C:\\\\Users\\\\Test\\\\Documents\\\\lumina"));

        // Updating again must replace cleanly without duplicating [mcp_servers.lumina]
        let rw_args = vec!["--mcp".to_string(), "--vault".to_string(), "D:\\Notes".to_string()];
        upsert_lumina_in_toml_config(&cfg, "lumina.exe", &rw_args).unwrap();
        let after_update = fs::read_to_string(&cfg).unwrap();
        assert_eq!(after_update.matches("[mcp_servers.lumina]").count(), 1);
        assert!(!after_update.contains("--read-only"));
        assert!(after_update.contains("D:\\\\Notes"));

        // Removing must drop only [mcp_servers.lumina] and keep other sections intact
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

        // Graceful handling of optional client methods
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

        // Removing the original dev binary must not affect the standalone MCP executable
        fs::remove_file(&src_exe).unwrap();
        assert!(synced.is_file());

        let _ = fs::remove_dir_all(&dir);
    }
}
