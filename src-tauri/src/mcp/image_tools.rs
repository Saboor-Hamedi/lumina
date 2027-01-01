//! MCP Image Listing & Layout Organization Tools (`image_tools.rs`).
//!
//! Gives external MCP agents full, error-free control over Lumina's native image layouts:
//! - `lumina_list_images`     — Lists `.lumina/assets/` images and inspects a note's image blocks.
//! - `lumina_organize_images` — Organizes images into a **Carousel** (grouped album synced via
//!   `.lumina/settings.json` `groupedCarouselGroups`), **Columns** (` ```images [2|3|4] `),
//!   **Individual** standalone images (`![alt|width|align](url)`), or **Ungroup**.

use crate::commands::common::{read_json_file, settings_io_lock, write_string_atomic};
use crate::mcp::resources::{read_bounded_note, validate_vault_note_path, MAX_NOTE_BYTES};
use lumina_core::scan_vault;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const IMAGE_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "webp", "gif", "svg", "avif", "bmp", "mp4", "webm", "mov", "m4v", "ogv",
];

#[derive(Debug, Clone)]
struct ImageSpec {
    url: String,
    alt: String,
    width: String,
    align: String,
}

#[derive(Debug, Clone)]
struct ParsedBlock {
    kind: String, // "columns" | "carousel" | "individual"
    columns: Option<u8>,
    start_line: usize,
    end_line: usize, // inclusive
    images: Vec<ImageSpec>,
}

/// Returns JSON Schemas for Lumina's MCP image tools.
pub(crate) fn list_image_tools_schema(read_only: bool) -> Vec<Value> {
    let mut tools = vec![json!({
        "name": "lumina_list_images",
        "description": "List saved images in the user's Brinsharp workspace (.lumina/assets/) and optionally inspect how images are currently laid out inside a specific note (individual, carousel, or ```images column grid). Call this before organizing images so you always use real, verified asset paths.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "notePath": {
                    "type": "string",
                    "description": "Optional note relative path or title (e.g. 'Projects/Gallery.md' or 'Gallery') to inspect existing image blocks in that note."
                },
                "limit": {
                    "type": "number",
                    "description": "Max workspace images to list (default 100, max 500)."
                }
            }
        },
        "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
    })];

    if !read_only {
        tools.push(json!({
            "name": "lumina_organize_images",
            "description": "Organize images inside a Brinsharp note into a native Carousel (grouped album), Side-by-Side Columns (```images 2|3|4), Individual standalone images (with optional width & left/center/right alignment), or Ungroup existing groups back to stacked images. Automatically normalizes .lumina/assets/ paths, deduplicates, preserves surrounding prose/headings, and syncs groupedCarouselGroups live with the Brinsharp editor.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Relative path or title of the target note (e.g. 'Projects/Showcase.md' or 'Showcase')."
                    },
                    "layout": {
                        "type": "string",
                        "enum": ["carousel", "columns", "individual", "ungroup"],
                        "description": "Target visual layout: 'carousel' (swipeable grouped album), 'columns' (```images 2|3|4 side-by-side grid), 'individual' (separate standalone images with optional width/align), or 'ungroup' (flatten carousels/grids to individual images)."
                    },
                    "images": {
                        "type": "array",
                        "description": "Optional ordered list of images to organize. Each item may be a string path/URL (e.g. '.lumina/assets/a.png' or 'a.png') or an object { url, alt?, width?, align? }. Omit to automatically reorganize all existing images in the note.",
                        "items": {
                            "oneOf": [
                                { "type": "string" },
                                {
                                    "type": "object",
                                    "properties": {
                                        "url": { "type": "string" },
                                        "alt": { "type": "string" },
                                        "width": { "type": "string", "description": "Optional width like '480px', '60%', or 'auto'." },
                                        "align": { "type": "string", "enum": ["left", "center", "right"] }
                                    },
                                    "required": ["url"]
                                }
                            ]
                        }
                    },
                    "columns": {
                        "type": "number",
                        "description": "Column count (1-4, default 2) when layout is 'columns'."
                    },
                    "align": {
                        "type": "string",
                        "enum": ["left", "center", "right"],
                        "description": "Shared alignment for 'carousel' or 'individual' images (default: 'center')."
                    },
                    "width": {
                        "type": "string",
                        "description": "Shared width for 'carousel' or 'individual' images (e.g. '480px', '70%', 'auto')."
                    },
                    "mode": {
                        "type": "string",
                        "enum": ["replace_images", "append", "section"],
                        "description": "Where to apply the layout: 'replace_images' replaces existing image blocks in place while keeping prose; 'append' appends at the end; 'section' writes under sectionHeader."
                    },
                    "sectionHeader": {
                        "type": "string",
                        "description": "Markdown heading (e.g. '## Gallery') used when mode is 'section'."
                    }
                },
                "required": ["path", "layout"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
        }));
    }

    tools
}

fn is_image_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|s| IMAGE_EXTENSIONS.contains(&s.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn default_alt_from_url(url: &str) -> String {
    let base = url.rsplit('/').next().unwrap_or(url);
    let clean = base.split('?').next().unwrap_or(base);
    let stem = clean.rsplit_once('.').map(|(s, _)| s).unwrap_or(clean);
    let nice = stem.replace(['-', '_'], " ").trim().to_string();
    if nice.is_empty() {
        "Image".to_string()
    } else {
        nice
    }
}

fn normalize_width(raw: Option<&str>) -> String {
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return "auto".to_string();
    };
    let lower = s.to_ascii_lowercase();
    if lower == "auto" {
        return "auto".to_string();
    }
    if lower.ends_with("px") && lower[..lower.len() - 2].chars().all(|c| c.is_ascii_digit()) {
        return lower;
    }
    if lower.ends_with('%') && lower[..lower.len() - 1].chars().all(|c| c.is_ascii_digit()) {
        return lower;
    }
    if lower.chars().all(|c| c.is_ascii_digit()) {
        return format!("{lower}px");
    }
    "auto".to_string()
}

fn normalize_align(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("left") => "left".to_string(),
        Some("right") => "right".to_string(),
        _ => "center".to_string(),
    }
}

fn encode_md_url(raw: &str) -> String {
    raw.trim().replace(' ', "%20")
}

/// Canonical carousel group key — matches `buildGroupKey` in `imageFenceUtils.ts`.
pub(crate) fn build_group_key(urls: &[String]) -> String {
    let mut sorted = urls.to_vec();
    sorted.sort();
    sorted.join("|")
}

fn format_slide_markdown(img: &ImageSpec) -> String {
    let mut parts = vec![img.alt.trim().to_string()];
    if !img.width.is_empty() && img.width != "auto" {
        parts.push(img.width.clone());
    }
    if !img.align.is_empty() && img.align != "center" {
        parts.push(img.align.clone());
    }
    format!("![{}]({})", parts.join("|"), encode_md_url(&img.url))
}

/// Collects all image assets inside `<vault>/.lumina/assets/` and `<vault>/assets/`.
fn collect_vault_images(vault_path: &Path) -> Vec<(String, u64)> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let dirs = [
        (vault_path.join(".lumina").join("assets"), ".lumina/assets"),
        (vault_path.join("assets"), "assets"),
    ];
    for (dir, prefix) in dirs {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() || !is_image_ext(&path) {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let rel = format!("{prefix}/{name}");
            if seen.insert(rel.clone()) {
                let bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
                out.push((rel, bytes));
            }
        }
    }
    out.sort_by(|a, b| b.0.cmp(&a.0));
    out
}

/// Resolves a note path or title to an existing Markdown file inside the vault.
fn resolve_existing_note(vault_path: &Path, query: &str) -> Result<(PathBuf, String), String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("Missing required 'path' parameter.".to_string());
    }
    let with_ext = if trimmed.to_ascii_lowercase().ends_with(".md")
        || trimmed.to_ascii_lowercase().ends_with(".markdown")
    {
        trimmed.to_string()
    } else {
        format!("{trimmed}.md")
    };
    if let Ok(resolved) = validate_vault_note_path(vault_path, &with_ext) {
        if resolved.is_file() {
            return Ok((resolved, with_ext));
        }
    }
    let scan = scan_vault(vault_path.to_string_lossy().to_string(), None);
    let needle = trimmed
        .replace('\\', "/")
        .trim_end_matches(".md")
        .to_lowercase();
    if let Some(note) = scan.notes.iter().find(|n| {
        let rel = n.relative_path.replace('\\', "/").to_lowercase();
        let rel_no_ext = rel.trim_end_matches(".md");
        rel == needle || rel_no_ext == needle || n.title.to_lowercase() == needle
    }) {
        let resolved = validate_vault_note_path(vault_path, &note.relative_path)?;
        return Ok((resolved, note.relative_path.clone()));
    }
    Err(format!("Note not found: '{trimmed}'."))
}

/// Parses one or more `![alt|width|align](url)` tokens on an image-only line.
fn parse_image_only_line(line: &str) -> Option<Vec<ImageSpec>> {
    let s = line.trim();
    if !s.contains("![") || !s.contains("](") {
        return None;
    }
    let bytes = s.as_bytes();
    let mut i = 0usize;
    let mut specs = Vec::new();
    while i < bytes.len() {
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        if !s[i..].starts_with("![") {
            return None;
        }
        let alt_start = i + 2;
        let Some(alt_rel_end) = s[alt_start..].find("](") else {
            return None;
        };
        let alt_raw = &s[alt_start..alt_start + alt_rel_end];
        let url_start = alt_start + alt_rel_end + 2;
        let Some(url_rel_end) = s[url_start..].find(')') else {
            return None;
        };
        let url = s[url_start..url_start + url_rel_end].trim().to_string();
        if url.is_empty() {
            return None;
        }
        let parts: Vec<&str> = alt_raw.split('|').collect();
        let actual_alt = parts
            .first()
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty())
            .unwrap_or_else(|| default_alt_from_url(&url));
        let mut width = "auto".to_string();
        let mut align = "center".to_string();
        for p in parts.iter().skip(1) {
            let t = p.trim().to_ascii_lowercase();
            if t == "left" || t == "center" || t == "right" {
                align = t;
            } else {
                let w = normalize_width(Some(&t));
                if w != "auto" {
                    width = w;
                }
            }
        }
        specs.push(ImageSpec {
            url,
            alt: actual_alt,
            width,
            align,
        });
        i = url_start + url_rel_end + 1;
    }
    if specs.is_empty() {
        None
    } else {
        Some(specs)
    }
}

fn parse_fence_open_cols(line: &str) -> Option<u8> {
    let t = line.trim();
    let rest = t.strip_prefix("```")?;
    let trimmed = rest.trim_start_matches('`').trim();
    let mut parts = trimmed.split_whitespace();
    let lang = parts.next()?.to_ascii_lowercase();
    if lang != "images" && lang != "image" && lang != "gallery" {
        return None;
    }
    let cols = parts
        .next()
        .and_then(|n| n.parse::<u8>().ok())
        .map(|n| n.clamp(1, 4))
        .unwrap_or(2);
    Some(cols)
}

fn is_fence_close(line: &str) -> bool {
    let t = line.trim();
    t.len() >= 3 && t.chars().all(|c| c == '`')
}

fn parse_bare_asset_line(line: &str) -> Option<ImageSpec> {
    let t = line.trim();
    if t.is_empty() || t.contains(char::is_whitespace) {
        return None;
    }
    let looks_like_asset =
        t.starts_with(".lumina/assets/") || t.starts_with("assets/") || t.starts_with("http://") || t.starts_with("https://");
    if !looks_like_asset {
        return None;
    }
    Some(ImageSpec {
        url: t.to_string(),
        alt: default_alt_from_url(t),
        width: "auto".to_string(),
        align: "center".to_string(),
    })
}

fn read_grouped_carousel_keys(vault_path: &Path) -> HashSet<String> {
    let settings_path = vault_path.join(".lumina").join("settings.json");
    let val = read_json_file(&settings_path);
    val.get("groupedCarouselGroups")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

fn update_grouped_carousel_keys(
    vault_path: &Path,
    remove_keys: &[String],
    add_key: Option<&str>,
) -> Result<(), String> {
    let _guard = settings_io_lock()
        .lock()
        .map_err(|_| "Settings I/O lock poisoned".to_string())?;
    let settings_path = vault_path.join(".lumina").join("settings.json");
    let mut val = read_json_file(&settings_path);
    if !val.is_object() {
        val = Value::Object(Map::new());
    }
    let obj = val.as_object_mut().unwrap();
    let mut keys: Vec<String> = obj
        .get("groupedCarouselGroups")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();

    let remove_set: HashSet<&str> = remove_keys.iter().map(String::as_str).collect();
    keys.retain(|k| !remove_set.contains(k.as_str()));

    if let Some(new_key) = add_key {
        if !new_key.is_empty() && !keys.iter().any(|k| k == new_key) {
            keys.push(new_key.to_string());
        }
    }

    obj.insert(
        "groupedCarouselGroups".to_string(),
        Value::Array(keys.into_iter().map(Value::String).collect()),
    );

    if let Some(parent) = settings_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let serialized = serde_json::to_string_pretty(&val)
        .map_err(|e| format!("Failed to serialize settings.json: {e}"))?;
    write_string_atomic(&settings_path, &serialized)
        .map_err(|e| format!("Failed to write settings.json: {e}"))?;
    Ok(())
}

/// Scans a Markdown document for ` ```images ` blocks, carousels, and standalone image blocks.
fn parse_note_image_blocks(content: &str, grouped_keys: &HashSet<String>) -> Vec<ParsedBlock> {
    let lines: Vec<&str> = content.lines().collect();
    let mut blocks = Vec::new();
    let mut i = 0usize;

    while i < lines.len() {
        if let Some(cols) = parse_fence_open_cols(lines[i]) {
            let start = i;
            let mut imgs = Vec::new();
            let mut j = i + 1;
            let mut closed = false;
            while j < lines.len() {
                if is_fence_close(lines[j]) {
                    closed = true;
                    break;
                }
                if let Some(parsed) = parse_image_only_line(lines[j]) {
                    imgs.extend(parsed);
                } else if let Some(bare) = parse_bare_asset_line(lines[j]) {
                    imgs.push(bare);
                }
                j += 1;
            }
            if closed {
                blocks.push(ParsedBlock {
                    kind: "columns".to_string(),
                    columns: Some(cols),
                    start_line: start,
                    end_line: j,
                    images: imgs,
                });
                i = j + 1;
                continue;
            }
        }

        if let Some(first_imgs) = parse_image_only_line(lines[i]) {
            let start = i;
            let mut end = i;
            let mut imgs = first_imgs;
            let mut j = i + 1;
            while j < lines.len() {
                if lines[j].trim().is_empty() {
                    // Peek ahead for consecutive image lines across blank lines
                    let mut k = j + 1;
                    while k < lines.len() && lines[k].trim().is_empty() {
                        k += 1;
                    }
                    if k < lines.len() {
                        if let Some(next_imgs) = parse_image_only_line(lines[k]) {
                            imgs.extend(next_imgs);
                            end = k;
                            j = k + 1;
                            continue;
                        }
                    }
                    break;
                } else if let Some(next_imgs) = parse_image_only_line(lines[j]) {
                    imgs.extend(next_imgs);
                    end = j;
                    j += 1;
                } else {
                    break;
                }
            }

            let urls: Vec<String> = imgs.iter().map(|s| s.url.clone()).collect();
            let key = build_group_key(&urls);
            let is_carousel = imgs.len() >= 2 && grouped_keys.contains(&key);
            blocks.push(ParsedBlock {
                kind: if is_carousel {
                    "carousel".to_string()
                } else {
                    "individual".to_string()
                },
                columns: None,
                start_line: start,
                end_line: end,
                images: imgs,
            });
            i = end + 1;
            continue;
        }

        i += 1;
    }

    blocks
}

fn resolve_image_url(vault_path: &Path, raw: &str, vault_images: &[(String, u64)]) -> Result<String, String> {
    let trimmed = raw.trim().replace('\\', "/");
    if trimmed.is_empty() {
        return Err("Empty image URL.".to_string());
    }
    if trimmed.contains("..") {
        return Err(format!("Path traversal is not allowed in image URL: '{trimmed}'"));
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return Ok(trimmed);
    }
    let clean = trimmed.trim_start_matches("./");
    if clean.starts_with(".lumina/assets/") || clean.starts_with("assets/") {
        if vault_path.join(clean).is_file() {
            return Ok(clean.to_string());
        }
    }
    // Auto-resolve bare filename (e.g. "photo.png") against .lumina/assets/
    let needle = clean.to_lowercase();
    if let Some((matched, _)) = vault_images.iter().find(|(rel, _)| {
        let rel_l = rel.to_lowercase();
        rel_l == needle || rel_l.ends_with(&format!("/{needle}"))
    }) {
        return Ok(matched.clone());
    }
    Err(format!(
        "Image asset not found in workspace: '{trimmed}'. Call lumina_list_images to see available images."
    ))
}

/// Handles `lumina_list_images`.
pub(crate) fn handle_list_images(vault_path: &Path, args: &Value) -> Result<String, String> {
    let limit = args
        .get("limit")
        .and_then(|v| v.as_u64())
        .unwrap_or(100)
        .clamp(1, 500) as usize;
    let vault_images = collect_vault_images(vault_path);

    let mut out = Vec::new();
    out.push(format!(
        "Workspace Images (.lumina/assets): {} total (showing up to {limit})",
        vault_images.len()
    ));
    if vault_images.is_empty() {
        out.push("- (no saved images in workspace)".to_string());
    } else {
        for (rel, bytes) in vault_images.iter().take(limit) {
            let kb = (*bytes as f64 / 1024.0).max(0.1);
            out.push(format!("- `{rel}` ({kb:.1} KB)"));
        }
    }

    if let Some(note_query) = args
        .get("notePath")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let (note_file, rel_note) = resolve_existing_note(vault_path, note_query)?;
        let content = read_bounded_note(&note_file)?;
        let grouped_keys = read_grouped_carousel_keys(vault_path);
        let blocks = parse_note_image_blocks(&content, &grouped_keys);

        out.push(String::new());
        out.push(format!("Image Blocks in `{rel_note}` ({} block(s)):", blocks.len()));
        if blocks.is_empty() {
            out.push("- (no images currently in this note)".to_string());
        } else {
            for (idx, b) in blocks.iter().enumerate() {
                let col_info = b
                    .columns
                    .map(|c| format!(" ({c} cols)"))
                    .unwrap_or_default();
                let urls: Vec<&str> = b.images.iter().map(|im| im.url.as_str()).collect();
                out.push(format!(
                    "{}. **{}**{} — lines {}-{} ({} image(s)): {}",
                    idx + 1,
                    b.kind,
                    col_info,
                    b.start_line + 1,
                    b.end_line + 1,
                    b.images.len(),
                    urls.join(", ")
                ));
            }
        }
    }

    Ok(out.join("\n"))
}

/// Handles `lumina_organize_images`.
pub(crate) fn handle_organize_images(vault_path: &Path, args: &Value) -> Result<String, String> {
    let note_query = args
        .get("path")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let layout = args
        .get("layout")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();

    if !matches!(layout.as_str(), "carousel" | "columns" | "individual" | "ungroup") {
        return Err(
            "Invalid 'layout'. Expected one of: 'carousel', 'columns', 'individual', 'ungroup'."
                .to_string(),
        );
    }

    let (note_file, rel_note) = resolve_existing_note(vault_path, note_query)?;
    let existing = read_bounded_note(&note_file)?;
    let grouped_keys = read_grouped_carousel_keys(vault_path);
    let existing_blocks = parse_note_image_blocks(&existing, &grouped_keys);
    let vault_images = collect_vault_images(vault_path);

    let shared_align = args.get("align").and_then(|v| v.as_str()).map(|s| normalize_align(Some(s)));
    let shared_width = args.get("width").and_then(|v| v.as_str()).map(|s| normalize_width(Some(s)));
    let cols = args
        .get("columns")
        .and_then(|v| v.as_u64())
        .unwrap_or(2)
        .clamp(1, 4) as u8;

    let mut target_images: Vec<ImageSpec> = Vec::new();
    let mut explicit_images = false;
    if let Some(arr) = args.get("images").and_then(|v| v.as_array()) {
        if !arr.is_empty() {
            explicit_images = true;
            let mut seen = HashSet::new();
            for item in arr {
                let (raw_url, alt_opt, width_opt, align_opt) = if let Some(s) = item.as_str() {
                    (s, None, None, None)
                } else if let Some(obj) = item.as_object() {
                    let u = obj.get("url").and_then(|v| v.as_str()).unwrap_or("");
                    let a = obj.get("alt").and_then(|v| v.as_str());
                    let w = obj.get("width").and_then(|v| v.as_str());
                    let al = obj.get("align").and_then(|v| v.as_str());
                    (u, a, w, al)
                } else {
                    continue;
                };
                let resolved_url = resolve_image_url(vault_path, raw_url, &vault_images)?;
                if !seen.insert(resolved_url.clone()) {
                    continue;
                }
                let alt = alt_opt
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .unwrap_or_else(|| default_alt_from_url(&resolved_url));
                let width = width_opt
                    .map(|w| normalize_width(Some(w)))
                    .or_else(|| shared_width.clone())
                    .unwrap_or_else(|| "auto".to_string());
                let align = align_opt
                    .map(|a| normalize_align(Some(a)))
                    .or_else(|| shared_align.clone())
                    .unwrap_or_else(|| "center".to_string());
                target_images.push(ImageSpec {
                    url: resolved_url,
                    alt,
                    width,
                    align,
                });
            }
        }
    }

    if target_images.is_empty() {
        let mut seen = HashSet::new();
        for b in &existing_blocks {
            for im in &b.images {
                if seen.insert(im.url.clone()) {
                    let mut cloned = im.clone();
                    if let Some(ref w) = shared_width {
                        cloned.width = w.clone();
                    }
                    if let Some(ref a) = shared_align {
                        cloned.align = a.clone();
                    }
                    target_images.push(cloned);
                }
            }
        }
    }

    if target_images.is_empty() {
        return Err(format!(
            "No images found in '{rel_note}' and no 'images' array was provided."
        ));
    }

    if layout == "carousel" && target_images.len() < 2 {
        return Err(
            "A carousel requires at least 2 images. Use layout 'individual' for a single image."
                .to_string(),
        );
    }

    // Build formatted Markdown snippet for the target layout
    let formatted_block = match layout.as_str() {
        "columns" => {
            let inner: Vec<String> = target_images
                .iter()
                .map(|im| format!("![{}]({})", im.alt.trim(), encode_md_url(&im.url)))
                .collect();
            format!("```images {cols}\n{}\n```", inner.join("\n"))
        }
        "carousel" => target_images
            .iter()
            .map(format_slide_markdown)
            .collect::<Vec<_>>()
            .join("\n"),
        _ => target_images
            .iter()
            .map(format_slide_markdown)
            .collect::<Vec<_>>()
            .join("\n\n"),
    };

    let default_mode = if !existing_blocks.is_empty() && !explicit_images {
        "replace_images"
    } else if args.get("sectionHeader").and_then(|v| v.as_str()).is_some() {
        "section"
    } else if !existing_blocks.is_empty() {
        "replace_images"
    } else {
        "append"
    };
    let mode = args
        .get("mode")
        .and_then(|v| v.as_str())
        .unwrap_or(default_mode);

    let next_content = match mode {
        "replace_images" if !existing_blocks.is_empty() => {
            let lines: Vec<&str> = existing.lines().collect();
            let first_start = existing_blocks[0].start_line;
            let mut removed_lines = HashSet::new();
            for b in &existing_blocks {
                for l in b.start_line..=b.end_line {
                    removed_lines.insert(l);
                }
            }
            let mut out_lines: Vec<String> = Vec::with_capacity(lines.len() + 8);
            let mut inserted = false;
            for (idx, line) in lines.iter().enumerate() {
                if idx == first_start && !inserted {
                    if !out_lines.is_empty() && !out_lines.last().unwrap().trim().is_empty() {
                        out_lines.push(String::new());
                    }
                    out_lines.push(formatted_block.clone());
                    out_lines.push(String::new());
                    inserted = true;
                }
                if !removed_lines.contains(&idx) {
                    out_lines.push((*line).to_string());
                }
            }
            if !inserted {
                if !out_lines.is_empty() && !out_lines.last().unwrap().trim().is_empty() {
                    out_lines.push(String::new());
                }
                out_lines.push(formatted_block.clone());
            }
            collapse_excess_blank_lines(&out_lines.join("\n"))
        }
        "section" => {
            let header = args
                .get("sectionHeader")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("## Gallery");
            let normalized_header = if header.starts_with('#') {
                header.to_string()
            } else {
                format!("## {header}")
            };
            let needle = normalized_header.trim_start_matches('#').trim().to_lowercase();
            let lines: Vec<&str> = existing.lines().collect();
            if let Some(h_idx) = lines.iter().position(|l| {
                let t = l.trim();
                t.starts_with('#') && t.trim_start_matches('#').trim().to_lowercase() == needle
            }) {
                let mut out_lines: Vec<String> = Vec::with_capacity(lines.len() + 6);
                for (idx, line) in lines.iter().enumerate() {
                    out_lines.push((*line).to_string());
                    if idx == h_idx {
                        out_lines.push(String::new());
                        out_lines.push(formatted_block.clone());
                        out_lines.push(String::new());
                    }
                }
                collapse_excess_blank_lines(&out_lines.join("\n"))
            } else {
                let sep = if existing.trim().is_empty() { "" } else { "\n\n" };
                format!("{}{sep}{normalized_header}\n\n{formatted_block}\n", existing.trim_end())
            }
        }
        _ => {
            let sep = if existing.trim().is_empty() { "" } else { "\n\n" };
            format!("{}{sep}{formatted_block}\n", existing.trim_end())
        }
    };

    if next_content.len() > MAX_NOTE_BYTES {
        return Err("Updated note exceeds maximum allowed size (5 MiB).".to_string());
    }

    write_string_atomic(&note_file, &next_content)
        .map_err(|e| format!("Failed to write note '{rel_note}': {e}"))?;

    // Sync groupedCarouselGroups in <vault>/.lumina/settings.json
    let mut keys_to_remove: Vec<String> = existing_blocks
        .iter()
        .filter(|b| b.images.len() >= 2)
        .map(|b| {
            let urls: Vec<String> = b.images.iter().map(|im| im.url.clone()).collect();
            build_group_key(&urls)
        })
        .collect();
    let new_urls: Vec<String> = target_images.iter().map(|im| im.url.clone()).collect();
    let new_key = build_group_key(&new_urls);

    let add_key = if layout == "carousel" {
        Some(new_key.as_str())
    } else {
        keys_to_remove.push(new_key.clone());
        None
    };
    let _ = update_grouped_carousel_keys(vault_path, &keys_to_remove, add_key);

    let layout_desc = match layout.as_str() {
        "carousel" => format!("a swipeable Carousel ({} slides)", target_images.len()),
        "columns" => format!("a {cols}-column ```images grid ({} images)", target_images.len()),
        "ungroup" => format!("individual stacked images ({} images ungrouped)", target_images.len()),
        _ => format!("individual images ({} images)", target_images.len()),
    };

    Ok(format!(
        "Organized {} image(s) in '{rel_note}' as {layout_desc}.",
        target_images.len()
    ))
}

/// Public-within-crate wrappers for sibling `media_tools`.
pub(crate) fn collect_vault_images_pub(vault_path: &Path) -> Vec<(String, u64)> {
    collect_vault_images(vault_path)
}

pub(crate) fn resolve_existing_note_pub(vault_path: &Path, query: &str) -> Result<(PathBuf, String), String> {
    resolve_existing_note(vault_path, query)
}

pub(crate) fn parse_note_image_urls(content: &str) -> Vec<String> {
    let blocks = parse_note_image_blocks(content, &HashSet::new());
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for b in blocks {
        for im in b.images {
            if seen.insert(im.url.clone()) {
                out.push(im.url);
            }
        }
    }
    out
}

fn collapse_excess_blank_lines(input: &str) -> String {
    let mut out = Vec::new();
    let mut blanks = 0usize;
    for line in input.lines() {
        if line.trim().is_empty() {
            blanks += 1;
            if blanks <= 2 {
                out.push(String::new());
            }
        } else {
            blanks = 0;
            out.push(line.to_string());
        }
    }
    let mut joined = out.join("\n").trim_end().to_string();
    joined.push('\n');
    joined
}
