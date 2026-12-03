//! Lumina MCP Server (Stdio JSON-RPC 2.0).
//!
//! Launch via:
//!   `lumina --mcp [--vault <path>] [--read-only]`
//!
//! Exposes the user's Lumina vault (notes, fast Rust fuzzy search, tags,
//! Knowledge Graph, and optional note creation/updates) to any MCP-compatible
//! client such as Claude Desktop, Cursor, or Antigravity.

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
    pub vault_path: PathBuf,
    pub read_only: bool,
}

impl McpServerOptions {
    pub fn from_args(args: &[String]) -> Self {
        let mut vault_override: Option<PathBuf> = None;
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
                "--read-only" | "--readonly" => {
                    read_only = true;
                }
                _ => {}
            }
            i += 1;
        }

        let vault_path = vault_override.unwrap_or_else(resolve_workspace_path);
        Self {
            vault_path,
            read_only,
        }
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
                "2024-11-05" | "2025-03-26" | "2025-06-18" => requested_ver,
                _ => MCP_PROTOCOL_VERSION,
            };
            let instructions = if options.read_only {
                "Connected to the user's Lumina workspace (read-only). Lumina is a local-first Markdown note-taking and knowledge-graph workspace organized into folders, tags, and [[wikilinks]]. Always refer to it as the user's 'Lumina workspace' (never 'vault'). Do NOT mention or display local file-system paths or directories unless the user explicitly asks where the workspace is located (in which case call lumina_vault_overview with includePath: true). Start with lumina_vault_overview, or use lumina_list_notes, lumina_search_notes, lumina_read_note, lumina_get_graph, and lumina_list_tags whenever the user asks about Lumina, their workspace, notes, tags, or knowledge graph."
            } else {
                "Connected to the user's Lumina workspace (read & write). Lumina is a local-first Markdown note-taking and knowledge-graph workspace organized into folders, tags, and [[wikilinks]]. Always refer to it as the user's 'Lumina workspace' (never 'vault'). Do NOT mention or display local file-system paths or directories unless the user explicitly asks where the workspace is located (in which case call lumina_vault_overview with includePath: true). Start with lumina_vault_overview, or use lumina_list_notes, lumina_search_notes, lumina_read_note, lumina_get_graph, lumina_list_tags, lumina_create_note, and lumina_update_note."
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

    let vault_str = options.vault_path.to_string_lossy().to_string();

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

            let path_line = if include_path {
                format!("- Directory: {}\n", options.vault_path.display())
            } else {
                String::new()
            };

            tool_ok(format!(
                "Lumina Workspace Overview\n\
                 {}\
                 - Mode: {}\n\
                 - Notes: {} | Folders: {} | Graph Links: {}\n\
                 - Folders: {}\n\
                 - Top Tags: {}\n\n\
                 Recently Updated Notes:\n{}",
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
            if let Ok(resolved) = validate_vault_note_path(&options.vault_path, query_path) {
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
            let target = match validate_vault_note_path(&options.vault_path, &final_rel) {
                Ok(p) => p,
                Err(e) => return Ok(tool_err(format!("Invalid path: {e}"))),
            };
            if target.exists() {
                return Ok(tool_err(format!(
                    "Note already exists at '{final_rel}'. Use lumina_update_note instead."
                )));
            }
            match write_string_atomic(&target, content) {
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
            let target = match validate_vault_note_path(&options.vault_path, rel) {
                Ok(p) => p,
                Err(e) => return Ok(tool_err(format!("Invalid path: {e}"))),
            };
            if !target.is_file() {
                return Ok(tool_err(format!("Note not found at '{rel}'.")));
            }
            let next_content = if mode == "append" {
                let existing = match read_bounded_note(&target) {
                    Ok(s) => s,
                    Err(e) => return Ok(tool_err(e)),
                };
                if existing.len() + content.len() > MAX_NOTE_BYTES {
                    return Ok(tool_err("Updated note would exceed maximum allowed size (5 MiB)."));
                }
                if existing.ends_with('\n') || existing.is_empty() {
                    format!("{existing}{content}")
                } else {
                    format!("{existing}\n{content}")
                }
            } else {
                content.to_string()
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

fn handle_resources_list(options: &McpServerOptions) -> Value {
    let vault_str = options.vault_path.to_string_lossy().to_string();
    let scan = scan_vault(vault_str, None);
    let mut resources = vec![json!({
        "uri": "lumina://vault/summary",
        "name": "Workspace Summary",
        "description": "Overview of notes and folders in the active Lumina workspace",
        "mimeType": "text/plain"
    })];

    for n in scan.notes.iter().filter(|n| n.note_type == "snippet").take(100) {
        resources.push(json!({
            "uri": format!("lumina://note/{}", n.relative_path.replace('\\', "/")),
            "name": n.title,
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

    if uri == "lumina://vault/summary" {
        let vault_str = options.vault_path.to_string_lossy().to_string();
        let scan = scan_vault(vault_str, None);
        let text = format!(
            "Lumina Workspace\nNotes: {}\nFolders: {}",
            scan.notes.len(),
            scan.folders.len()
        );
        return Ok(json!({
            "contents": [{ "uri": uri, "mimeType": "text/plain", "text": text }]
        }));
    }

    if let Some(rel) = uri.strip_prefix("lumina://note/") {
        let target = validate_vault_note_path(&options.vault_path, rel)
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
    let exe = std::env::current_exe()
        .ok()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| "lumina".to_string());
    let vault_str = vault_path.to_string_lossy().to_string();

    let mut args = vec!["--mcp".to_string(), "--vault".to_string(), vault_str];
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

fn host_app_config_path(app_id: &str) -> Option<(&'static str, PathBuf)> {
    let home = user_home_dir();
    match app_id {
        "antigravity" => Some((
            "Antigravity",
            home.join(".gemini").join("config").join("mcp_config.json"),
        )),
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
            Some(("Claude Desktop", p))
        }
        "cursor" => Some(("Cursor", home.join(".cursor").join("mcp.json"))),
        "windsurf" => Some((
            "Windsurf",
            home.join(".codeium")
                .join("windsurf")
                .join("mcp_config.json"),
        )),
        _ => None,
    }
}

pub fn list_host_apps() -> Vec<McpHostAppStatus> {
    ["antigravity", "claude", "cursor", "windsurf"]
        .iter()
        .filter_map(|&id| {
            let (name, path) = host_app_config_path(id)?;
            let parent_exists = path.parent().map(|p| p.exists()).unwrap_or(false);
            let file_exists = path.is_file();
            let connected = if file_exists {
                fs::read_to_string(&path)
                    .ok()
                    .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                    .and_then(|v| v.get("mcpServers")?.get("lumina").cloned())
                    .is_some()
            } else {
                false
            };

            Some(McpHostAppStatus {
                id: id.to_string(),
                name: name.to_string(),
                config_path: path.to_string_lossy().to_string(),
                detected: parent_exists || file_exists,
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

#[cfg(target_os = "windows")]
fn claude_secondary_config_paths(primary: &Path) -> Vec<PathBuf> {
    let home = user_home_dir();
    let mut paths = Vec::new();
    if let Some(msix) = find_claude_msix_config_path(&home) {
        if msix != primary {
            paths.push(msix);
        }
    }
    let classic = claude_classic_config_path(&home);
    if classic != primary && !paths.contains(&classic) {
        paths.push(classic);
    }
    paths
}

pub fn install_host_app(app_id: &str, vault_path: &Path, read_only: bool) -> Result<McpHostAppStatus, String> {
    let (name, path) =
        host_app_config_path(app_id).ok_or_else(|| format!("Unsupported host app: {app_id}"))?;

    let exe = std::env::current_exe()
        .ok()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| "lumina".to_string());
    let vault_str = vault_path.to_string_lossy().to_string();

    let mut args = vec!["--mcp".to_string(), "--vault".to_string(), vault_str];
    if read_only {
        args.push("--read-only".to_string());
    }

    upsert_lumina_in_host_config(&path, &exe, &args)?;

    // On Windows, keep any secondary Claude Desktop config paths (MSIX / classic) in sync
    // by merging into each file individually so other MCP servers are preserved.
    #[cfg(target_os = "windows")]
    if app_id == "claude" {
        for secondary in claude_secondary_config_paths(&path) {
            if secondary.parent().map(|p| p.exists()).unwrap_or(false) {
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

    remove_lumina_from_host_config(&path)?;

    // On Windows, also clean up any secondary Claude Desktop config paths.
    #[cfg(target_os = "windows")]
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
            vault_path: vault.clone(),
            read_only: true,
        };

        let create_ro = handle_tool_call(
            &ro_opts,
            &json!({ "name": "lumina_create_note", "arguments": { "path": "Test.md", "content": "hi" } }),
        )
        .unwrap();
        assert_eq!(create_ro["isError"], json!(true));

        let rw_opts = McpServerOptions {
            vault_path: vault.clone(),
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
}
