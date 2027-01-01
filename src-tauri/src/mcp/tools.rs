//! MCP Tool Schemas & Vault Tool Execution Handlers.
//!
//! Project standard: please keep files under 700 lines (and never go beyond 800 lines).
//! Exposes read/search/graph/tag/create/update tools over the active Lumina workspace.

use crate::commands::common::write_string_atomic;
use crate::mcp::diagram_compiler::compile_lumina_draw_scene;
use crate::mcp::image_tools::{
    handle_list_images, handle_organize_images, list_image_tools_schema,
};
use crate::mcp::media_tools::{
    handle_create_gif, handle_read_image, handle_save_media, list_media_tools_schema,
};
use crate::mcp::resources::{
    normalize_external_markdown, preserve_existing_frontmatter, read_bounded_note, truncate_chars,
    validate_vault_canvas_path, validate_vault_note_path, MAX_NOTE_BYTES,
};
use crate::mcp::server::McpServerOptions;
use lumina_core::{build_graph_data, fuzzy_search, scan_vault, NoteInput, SearchIndexItem};
use serde_json::{json, Value};
use std::collections::BTreeMap;

/// Returns the JSON Schema definitions for all MCP tools (omitting write tools in read-only mode).
pub(crate) fn list_tools_schema(read_only: bool) -> Vec<Value> {
    let mut tools = vec![
        json!({
            "name": "lumina_vault_overview",
            "description": "Get an instant overview of the user's Brinsharp workspace (note count, folders, top tags, recent notes, and knowledge graph stats). Call this FIRST whenever the user asks about 'Brinsharp', 'my workspace', or 'my notes'. Omit local directory paths unless the user explicitly asks where the workspace is stored.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "includePath": {
                        "type": "boolean",
                        "description": "Set true ONLY if the user explicitly asks for the local directory path of their Brinsharp workspace (default: false)"
                    }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
        }),
        json!({
            "name": "lumina_list_notes",
            "description": "List notes in the user's Brinsharp workspace with optional folder or tag filter.",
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
            "description": "Fast native fuzzy search across note titles, tags, and markdown content in the Brinsharp workspace.",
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
            "description": "Read the full markdown content of a Brinsharp note by relative path or title.",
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
            "description": "Inspect the Brinsharp Knowledge Graph: hubs, orphans, and connections/backlinks for an optional note title.",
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
            "description": "List all tags used across the Brinsharp workspace along with note counts.",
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
            "description": "Create a new markdown note in the Brinsharp workspace.",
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
            "description": "Replace or append markdown content in an existing Brinsharp note.",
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
        tools.push(json!({
            "name": "lumina_create_diagram",
            "description": "Create or update an interactive native Brinsharp Draw `.canvas` diagram (flowchart, architecture, mindmap, concept-map, or timeline) from semantic nodes, edges, and optional frame groups. Brinsharp computes zero-overlap coordinates, native shapes, Knowledge Cards, Section Frames, and smart bound connectors matching Brinsharp's design language.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "Diagram title (e.g. 'RAG Architecture', without .canvas extension)" },
                    "folder": { "type": "string", "description": "Optional workspace-relative folder path" },
                    "layout": {
                        "type": "string",
                        "enum": ["flowchart", "architecture", "mindmap", "concept-map", "timeline"],
                        "description": "Visual layout strategy (default: flowchart)"
                    },
                    "direction": {
                        "type": "string",
                        "enum": ["TB", "LR"],
                        "description": "Flow direction: TB (top-to-bottom) or LR (left-to-right)"
                    },
                    "groups": {
                        "type": "array",
                        "description": "Optional Section Frame groups enclosing related nodeIds",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string" },
                                "label": { "type": "string" },
                                "color": { "type": "string", "enum": ["default", "red", "orange", "yellow", "green", "cyan", "purple", "blue", "pink"] },
                                "nodeIds": { "type": "array", "items": { "type": "string" } }
                            },
                            "required": ["id", "label", "nodeIds"]
                        }
                    },
                    "nodes": {
                        "type": "array",
                        "description": "Diagram nodes (max 60). Each node has a unique id and concise label.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string" },
                                "label": { "type": "string" },
                                "description": { "type": "string" },
                                "kind": { "type": "string", "enum": ["shape", "sticky", "text"] },
                                "shape": {
                                    "type": "string",
                                    "enum": ["rectangle", "rounded-rectangle", "circle", "diamond", "hexagon", "cylinder", "cloud", "pill", "document", "server", "browser", "terminal", "queue"]
                                },
                                "color": { "type": "string", "enum": ["default", "red", "orange", "yellow", "green", "cyan", "purple", "blue", "pink"] }
                            },
                            "required": ["id", "label"]
                        }
                    },
                    "edges": {
                        "type": "array",
                        "description": "Directional connectors linking node ids.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "from": { "type": "string" },
                                "to": { "type": "string" },
                                "label": { "type": "string" },
                                "color": { "type": "string", "enum": ["default", "red", "orange", "yellow", "green", "cyan", "purple", "blue", "pink"] },
                                "lineStyle": { "type": "string", "enum": ["curved", "step", "straight"] },
                                "strokeDash": { "type": "string", "enum": ["solid", "dashed", "dotted"] },
                                "bidirectional": { "type": "boolean" }
                            },
                            "required": ["from", "to"]
                        }
                    }
                },
                "required": ["title", "nodes"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
        }));
    }

    tools.extend(list_image_tools_schema(read_only));
    tools.extend(list_media_tools_schema(read_only));
    tools
}

/// Wraps a successful tool text response in MCP's `content` envelope.
fn tool_ok(text: String) -> Value {
    json!({
        "content": [{ "type": "text", "text": text }],
        "isError": false
    })
}

/// Wraps a tool-level error message in MCP's `content` envelope (`isError: true`).
fn tool_err(msg: impl Into<String>) -> Value {
    json!({
        "content": [{ "type": "text", "text": msg.into() }],
        "isError": true
    })
}

/// Dispatches an incoming MCP `tools/call` request against the active Lumina workspace.
pub(crate) fn handle_tool_call(
    options: &McpServerOptions,
    params: &Value,
) -> Result<Value, (i32, String)> {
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
                .unwrap_or("Brinsharp");

            let path_line = if include_path {
                format!("- Directory: {}\n", vault_path.display())
            } else {
                String::new()
            };

            tool_ok(format!(
                "Brinsharp Workspace Overview\n\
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
                tool_ok("No matching notes found in your Brinsharp workspace.".to_string())
            } else {
                tool_ok(format!(
                    "Showing {} note(s) in Brinsharp workspace:\n{}",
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
                tool_ok("No tags found in your Brinsharp workspace.".to_string())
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
                return Ok(tool_err("Brinsharp MCP Server is running in --read-only mode."));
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
                return Ok(tool_err("Brinsharp MCP Server is running in --read-only mode."));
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
                    return Ok(tool_err(
                        "Updated note would exceed maximum allowed size (5 MiB).",
                    ));
                }
                if existing.ends_with('\n') || existing.is_empty() {
                    format!("{existing}{normalized_incoming}")
                } else {
                    format!("{existing}\n{normalized_incoming}")
                }
            } else {
                let existing = read_bounded_note(&target).unwrap_or_default();
                preserve_existing_frontmatter(&existing, &normalized_incoming)
            };
            match write_string_atomic(&target, &next_content) {
                Ok(_) => tool_ok(format!("Updated note '{rel}' ({mode}).")),
                Err(e) => tool_err(format!("Failed to update note: {e}")),
            }
        }

        "lumina_create_diagram" => {
            if options.read_only {
                return Ok(tool_err("Brinsharp MCP Server is running in --read-only mode."));
            }
            let raw_title = args
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .trim_end_matches(".canvas")
                .trim();
            if raw_title.is_empty() {
                return Ok(tool_err("Missing required 'title' parameter."));
            }
            let raw_folder = args
                .get("folder")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .replace('\\', "/")
                .trim_matches('/')
                .to_string();
            let final_rel = if raw_folder.is_empty() {
                format!("{raw_title}.canvas")
            } else {
                format!("{raw_folder}/{raw_title}.canvas")
            };
            let target = match validate_vault_canvas_path(&vault_path, &final_rel) {
                Ok(p) => p,
                Err(e) => return Ok(tool_err(format!("Invalid diagram path: {e}"))),
            };
            let (scene, node_count, edge_count) = match compile_lumina_draw_scene(&args) {
                Ok(compiled) => compiled,
                Err(e) => return Ok(tool_err(e)),
            };
            let serialized = match serde_json::to_string_pretty(&scene) {
                Ok(s) => s,
                Err(e) => return Ok(tool_err(format!("Failed to serialize diagram: {e}"))),
            };
            match write_string_atomic(&target, &serialized) {
                Ok(_) => tool_ok(format!(
                    "Created native Brinsharp Draw diagram '{final_rel}' ({node_count} nodes, {edge_count} connectors)."
                )),
                Err(e) => tool_err(format!("Failed to write diagram: {e}")),
            }
        }

        "lumina_list_images" => match handle_list_images(&vault_path, &args) {
            Ok(text) => tool_ok(text),
            Err(e) => tool_err(e),
        },

        "lumina_organize_images" => {
            if options.read_only {
                return Ok(tool_err("Brinsharp MCP Server is running in --read-only mode."));
            }
            match handle_organize_images(&vault_path, &args) {
                Ok(text) => tool_ok(text),
                Err(e) => tool_err(e),
            }
        }

        "lumina_read_image" => handle_read_image(&vault_path, &args),

        "lumina_create_gif" => {
            if options.read_only {
                return Ok(tool_err("Brinsharp MCP Server is running in --read-only mode."));
            }
            match handle_create_gif(&vault_path, &args) {
                Ok(text) => tool_ok(text),
                Err(e) => tool_err(e),
            }
        }

        "lumina_save_media" => {
            if options.read_only {
                return Ok(tool_err("Brinsharp MCP Server is running in --read-only mode."));
            }
            match handle_save_media(&vault_path, &args) {
                Ok(text) => tool_ok(text),
                Err(e) => tool_err(e),
            }
        }

        _ => return Err((-32602, format!("Unknown tool: {name}"))),
    };

    Ok(result)
}
