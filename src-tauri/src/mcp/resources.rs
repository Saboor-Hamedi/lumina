//! MCP Vault Resources, Path Security & Markdown Normalization.
//!
//! Project standard: please keep files under 700 lines (and never go beyond 800 lines).
//! Keep path sandboxing, bounded note reading, Markdown normalization, and
//! `resources/*` JSON-RPC handlers cleanly isolated here.

use crate::mcp::server::McpServerOptions;
use lumina_core::{ensure_not_workspace_root, safe_join_workspace, scan_vault};
use serde_json::{json, Value};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// Maximum note size accepted for reading or writing via MCP (5 MiB).
pub(crate) const MAX_NOTE_BYTES: usize = 5 * 1024 * 1024;

/// Validate that `rel` resolves strictly inside `vault_path`, does not traverse
/// hidden dotfiles/dotdirs (such as `.env`, `.git`, `.lumina`), and targets a
/// Markdown file (`.md` or `.markdown`).
pub(crate) fn validate_vault_note_path(vault_path: &Path, rel: &str) -> Result<PathBuf, String> {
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

/// Validate that `rel` resolves strictly inside `vault_path`, does not traverse
/// hidden dotfiles/dotdirs, and targets a `.canvas` diagram file.
pub(crate) fn validate_vault_canvas_path(vault_path: &Path, rel: &str) -> Result<PathBuf, String> {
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
    if ext != "canvas" {
        return Err("Only Brinsharp Canvas files (.canvas) can be created with this tool".to_string());
    }

    Ok(target)
}

/// Reads a Markdown note file while enforcing the `MAX_NOTE_BYTES` safety limit.
pub(crate) fn read_bounded_note(path: &Path) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Failed to stat note: {e}"))?;
    if !meta.is_file() {
        return Err("Target path is not a file".to_string());
    }
    if meta.len() as usize > MAX_NOTE_BYTES {
        return Err("Note exceeds maximum readable size (5 MiB)".to_string());
    }
    fs::read_to_string(path).map_err(|e| format!("Failed to read note: {e}"))
}

/// Normalizes Markdown written by external MCP agents so it matches Lumina's native editor format:
/// - Normalizes CRLF/CR line endings to LF
/// - Strips `%%{init: ...}%%` overrides inside ```mermaid blocks (Lumina applies its own theme)
/// - Ensures clean blank-line separation around fenced code blocks and `---` horizontal rules
/// - Collapses runs of 3+ consecutive blank lines outside fenced blocks
pub(crate) fn normalize_external_markdown(raw: &str) -> String {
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

/// Parses an opening Markdown code fence (` ```lang ` or ` ~~~lang `).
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

/// Preserves existing Lumina YAML frontmatter when an external MCP agent replaces a note body without it.
pub(crate) fn preserve_existing_frontmatter(existing: &str, incoming: &str) -> String {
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

/// Walks the workspace for visible Markdown files up to `limit` for MCP `resources/list`.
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

/// Handles MCP `resources/list`, returning the workspace summary plus up to 100 Markdown notes.
pub(crate) fn handle_resources_list(options: &McpServerOptions) -> Value {
    let vault_path = options.effective_vault_path();
    let mut resources = vec![json!({
        "uri": "lumina://vault/summary",
        "name": "Workspace Summary",
        "description": "Overview of notes and folders in the active Brinsharp workspace",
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

/// Handles MCP `resources/read` for `lumina://vault/summary` and `lumina://note/<rel>` URIs.
pub(crate) fn handle_resources_read(
    options: &McpServerOptions,
    params: &Value,
) -> Result<Value, (i32, String)> {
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
            .unwrap_or("Brinsharp");
        let text = format!(
            "Brinsharp Workspace: {}\nNotes: {}\nFolders: {}",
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

/// Truncates a string to at most `max_chars` Unicode scalar values for LLM context efficiency.
pub(crate) fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max_chars).collect();
    out.push_str("\n\n*(Truncated for context efficiency)*");
    out
}
