//! MCP & Tauri Media Tools: Native Rust GIF Creator, Image Reader & Media Saver (`media_tools.rs`).
//!
//! Enables external MCP agents (Claude, Antigravity, Codex) and Lumina's in-app AI agent to:
//! - `lumina_read_image` — Inspect images from `.lumina/assets/` as native MCP image blocks.
//! - `lumina_create_gif` — Build looping animated `.gif` files directly in Rust from workspace
//!   images (zero FFmpeg, zero manual re-upload) and embed them into notes.
//! - `lumina_save_media` — Save generated videos (`.mp4`, `.webm`, `.mov`, `.m4v`), `.gif`s,
//!   or images (via `base64Data` or `sourceFilePath`) directly into `.lumina/assets/` and
//!   optionally embed them into a note with clean portable Markdown.

use crate::commands::common::write_string_atomic;
use crate::mcp::image_tools::{collect_vault_images_pub, parse_note_image_urls, resolve_existing_note_pub};
use crate::mcp::resources::{read_bounded_note, MAX_NOTE_BYTES};
use base64::Engine as _;
use gif::{Encoder, Frame, Repeat};
use image::imageops::FilterType;
use image::GenericImageView;
use serde_json::{json, Value};
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};

const MAX_MEDIA_BYTES: usize = 50 * 1024 * 1024; // 50 MiB for HD videos & GIFs
const ALLOWED_MEDIA_EXTS: &[&str] = &[
    "mp4", "webm", "mov", "m4v", "ogv", "gif", "png", "jpg", "jpeg", "webp", "svg", "avif",
];
const VIDEO_EXTS: &[&str] = &["mp4", "webm", "mov", "m4v", "ogv"];

/// Returns JSON Schemas for Lumina's MCP media tools.
pub(crate) fn list_media_tools_schema(read_only: bool) -> Vec<Value> {
    let mut tools = vec![json!({
        "name": "lumina_read_image",
        "description": "Read an image from the Brinsharp workspace (.lumina/assets/) so you can visually inspect it. Returns a native MCP image block (auto-resized if very large for fast transfer).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Relative asset path (e.g. '.lumina/assets/photo.png' or 'photo.png')."
                },
                "maxWidth": {
                    "type": "number",
                    "description": "Optional max dimension in pixels for preview (default 1024, max 1600)."
                }
            },
            "required": ["path"]
        },
        "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
    })];

    if !read_only {
        tools.push(json!({
            "name": "lumina_create_gif",
            "description": "Create an animated looping GIF natively inside Brinsharp from existing workspace images (.lumina/assets/), save it to .lumina/assets/<name>.gif, and optionally embed it into a note. No manual file attachment required.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "outputName": {
                        "type": "string",
                        "description": "Output filename (e.g. 'product-showcase' or 'product-showcase.gif'). Saved to .lumina/assets/."
                    },
                    "images": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "Ordered list of workspace image paths (e.g. ['.lumina/assets/a.jpg', '.lumina/assets/b.jpg']). If omitted and notePath is provided, uses all images in that note."
                    },
                    "notePath": {
                        "type": "string",
                        "description": "Optional note path or title. If images is omitted, reads images from this note. When embedInNote is true (default), embeds the new GIF into this note."
                    },
                    "embedInNote": {
                        "type": "boolean",
                        "description": "Whether to append the new GIF Markdown embed into notePath (default: true when notePath is provided)."
                    },
                    "delayMs": {
                        "type": "number",
                        "description": "Duration per frame in milliseconds (default: 900, range: 50-5000)."
                    },
                    "maxWidth": {
                        "type": "number",
                        "description": "Maximum GIF width in pixels (default: 720, range: 160-1280)."
                    },
                    "loopCount": {
                        "type": "number",
                        "description": "Number of loops (0 = infinite loop, default: 0)."
                    },
                    "width": {
                        "type": "string",
                        "description": "Optional Markdown display width (e.g. '560px' or '70%')."
                    },
                    "align": {
                        "type": "string",
                        "enum": ["left", "center", "right"],
                        "description": "Optional Markdown alignment (default: 'center')."
                    }
                },
                "required": ["outputName"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false, "openWorldHint": false }
        }));

        tools.push(json!({
            "name": "lumina_save_media",
            "description": "Save a generated video (.mp4, .webm, .mov, .m4v), animated GIF (.gif), or image (.png, .jpg, .webp, .svg) directly into .lumina/assets/ from base64Data or a local sourceFilePath, and optionally embed it in a Brinsharp note. Ideal for saving 3D animations, marketing videos, or GIFs.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "filename": {
                        "type": "string",
                        "description": "Target filename with extension (e.g. 'hero-3d-loop.mp4', 'demo.webm', 'showcase.gif')."
                    },
                    "base64Data": {
                        "type": "string",
                        "description": "Base64-encoded file bytes (raw base64 or data:...;base64,... URI). Provide either base64Data or sourceFilePath."
                    },
                    "sourceFilePath": {
                        "type": "string",
                        "description": "Absolute local file path to copy into .lumina/assets/ (useful when a local agent rendered an MP4/WebM/GIF to disk)."
                    },
                    "notePath": {
                        "type": "string",
                        "description": "Optional note path or title to embed the saved media into."
                    },
                    "embedInNote": {
                        "type": "boolean",
                        "description": "Whether to embed the saved media into notePath (default: true when notePath is provided)."
                    },
                    "alt": {
                        "type": "string",
                        "description": "Optional caption/alt text for the embedded media."
                    },
                    "width": {
                        "type": "string",
                        "description": "Optional display width (e.g. '640px', '80%')."
                    },
                    "align": {
                        "type": "string",
                        "enum": ["left", "center", "right"],
                        "description": "Optional alignment (default: 'center')."
                    },
                    "loopVideo": {
                        "type": "boolean",
                        "description": "For videos (.mp4/.webm): when true, adds the '|loop' flag so it auto-plays and loops silently like an HD GIF."
                    }
                },
                "required": ["filename"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false, "openWorldHint": false }
        }));
    }

    tools
}

fn sanitize_media_filename(raw: &str, force_ext: Option<&str>) -> Result<(String, String), String> {
    let base = raw
        .trim()
        .replace('\\', "/")
        .rsplit('/')
        .next()
        .unwrap_or("")
        .trim()
        .to_string();
    if base.is_empty() || base.contains("..") {
        return Err("Invalid filename.".to_string());
    }

    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else if c.is_whitespace() {
                '-'
            } else {
                '_'
            }
        })
        .collect();

    let (stem, ext) = if let Some(ext_override) = force_ext {
        let s = cleaned
            .rsplit_once('.')
            .map(|(st, ex)| {
                if ex.eq_ignore_ascii_case(ext_override) {
                    st.to_string()
                } else {
                    cleaned.clone()
                }
            })
            .unwrap_or_else(|| cleaned.clone());
        (s.trim_matches('.').to_string(), ext_override.to_ascii_lowercase())
    } else {
        let Some((st, ex)) = cleaned.rsplit_once('.') else {
            return Err("Filename must include a valid media extension (e.g. .mp4, .webm, .gif, .png).".to_string());
        };
        (st.trim_matches('.').to_string(), ex.to_ascii_lowercase())
    };

    if stem.is_empty() {
        return Err("Filename stem cannot be empty.".to_string());
    }
    if !ALLOWED_MEDIA_EXTS.contains(&ext.as_str()) {
        return Err(format!(
            "Unsupported media extension '.{ext}'. Allowed: {}",
            ALLOWED_MEDIA_EXTS.join(", ")
        ));
    }
    Ok((format!("{stem}.{ext}"), ext))
}

fn resolve_asset_file(vault_path: &Path, raw: &str) -> Result<(PathBuf, String), String> {
    let trimmed = raw.trim().replace('\\', "/");
    if trimmed.is_empty() || trimmed.contains("..") {
        return Err(format!("Invalid asset path: '{raw}'"));
    }
    let clean = trimmed.trim_start_matches("./");
    if clean.starts_with(".lumina/assets/") || clean.starts_with("assets/") {
        let candidate = vault_path.join(clean);
        if candidate.is_file() {
            return Ok((candidate, clean.to_string()));
        }
    }
    let needle = clean.to_lowercase();
    for (rel, _) in collect_vault_images_pub(vault_path) {
        let rl = rel.to_lowercase();
        if rl == needle || rl.ends_with(&format!("/{needle}")) {
            let p = vault_path.join(&rel);
            if p.is_file() {
                return Ok((p, rel));
            }
        }
    }
    Err(format!(
        "Image not found in .lumina/assets/: '{raw}'. Call lumina_list_images first."
    ))
}

fn format_media_markdown(
    rel_path: &str,
    alt: &str,
    width: Option<&str>,
    align: Option<&str>,
    loop_video: bool,
) -> String {
    let mut parts = vec![alt.trim().to_string()];
    if let Some(w) = width.map(str::trim).filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("auto")) {
        parts.push(w.to_string());
    }
    if let Some(a) = align.map(|s| s.trim().to_ascii_lowercase()) {
        if a == "left" || a == "right" {
            parts.push(a);
        }
    }
    if loop_video {
        parts.push("loop".to_string());
    }
    let encoded = rel_path.replace(' ', "%20");
    format!("![{}]({})", parts.join("|"), encoded)
}

fn append_embed_to_note(vault_path: &Path, note_query: &str, embed_md: &str) -> Result<String, String> {
    let (note_file, rel_note) = resolve_existing_note_pub(vault_path, note_query)?;
    let existing = read_bounded_note(&note_file)?;
    let sep = if existing.trim().is_empty() { "" } else { "\n\n" };
    let next = format!("{}{sep}{embed_md}\n", existing.trim_end());
    if next.len() > MAX_NOTE_BYTES {
        return Err("Updated note exceeds maximum allowed size (5 MiB).".to_string());
    }
    write_string_atomic(&note_file, &next)
        .map_err(|e| format!("Failed to update note '{rel_note}': {e}"))?;
    Ok(rel_note)
}

/// Core pure-Rust GIF builder shared by MCP (`lumina_create_gif`) and Tauri (`mcp_create_gif`).
pub(crate) fn build_gif_from_assets(
    vault_path: &Path,
    image_inputs: &[String],
    output_name: &str,
    delay_ms: u32,
    max_width: u32,
    loop_count: u16,
) -> Result<(String, usize, u16, u16, usize), String> {
    if image_inputs.len() < 2 {
        return Err("Creating an animated GIF requires at least 2 images.".to_string());
    }
    let (final_name, _) = sanitize_media_filename(output_name, Some("gif"))?;

    let clamped_w = max_width.clamp(160, 1280);
    let delay_cs = ((delay_ms.clamp(50, 5000) + 5) / 10).max(5) as u16; // GIF delay is in 1/100s

    let mut decoded = Vec::with_capacity(image_inputs.len());
    for raw in image_inputs {
        let (path, _) = resolve_asset_file(vault_path, raw)?;
        let img = image::open(&path)
            .map_err(|e| format!("Failed to decode image '{}': {e}", path.display()))?;
        decoded.push(img);
    }

    let (first_w, first_h) = decoded[0].dimensions();
    let scale = if first_w > clamped_w {
        clamped_w as f32 / first_w as f32
    } else {
        1.0
    };
    let canvas_w = ((first_w as f32 * scale).round() as u32).clamp(16, 1280) as u16;
    let canvas_h = ((first_h as f32 * scale).round() as u32).clamp(16, 1280) as u16;

    let mut gif_buf: Vec<u8> = Vec::new();
    {
        let mut encoder = Encoder::new(&mut gif_buf, canvas_w, canvas_h, &[])
            .map_err(|e| format!("Failed to initialize GIF encoder: {e}"))?;
        let repeat = if loop_count == 0 {
            Repeat::Infinite
        } else {
            Repeat::Finite(loop_count)
        };
        encoder
            .set_repeat(repeat)
            .map_err(|e| format!("Failed to set GIF loop mode: {e}"))?;

        for img in &decoded {
            let (iw, ih) = img.dimensions();
            let cw = canvas_w as u32;
            let ch = canvas_h as u32;
            // Aspect-preserving contain fit on dark neutral letterbox if dimensions differ
            let resized = if iw == cw && ih == ch {
                img.to_rgba8()
            } else {
                let fit = img.resize(cw, ch, FilterType::Triangle).to_rgba8();
                let mut canvas = image::RgbaImage::from_pixel(cw, ch, image::Rgba([18, 18, 22, 255]));
                let ox = (cw.saturating_sub(fit.width())) / 2;
                let oy = (ch.saturating_sub(fit.height())) / 2;
                image::imageops::overlay(&mut canvas, &fit, ox as i64, oy as i64);
                canvas
            };
            let mut raw_rgba = resized.into_raw();
            let mut frame = Frame::from_rgba_speed(canvas_w, canvas_h, &mut raw_rgba, 10);
            frame.delay = delay_cs;
            encoder
                .write_frame(&frame)
                .map_err(|e| format!("Failed to encode GIF frame: {e}"))?;
        }
    }

    if gif_buf.len() > MAX_MEDIA_BYTES {
        return Err("Generated GIF exceeds 50 MiB limit. Reduce maxWidth or frame count.".to_string());
    }

    let assets_dir = vault_path.join(".lumina").join("assets");
    fs::create_dir_all(&assets_dir)
        .map_err(|e| format!("Failed to create .lumina/assets directory: {e}"))?;
    let out_path = assets_dir.join(&final_name);
    fs::write(&out_path, &gif_buf)
        .map_err(|e| format!("Failed to save GIF to '{}': {e}", out_path.display()))?;

    let rel_path = format!(".lumina/assets/{final_name}");
    Ok((rel_path, decoded.len(), canvas_w, canvas_h, gif_buf.len()))
}

/// Handles MCP `lumina_read_image` — returns an MCP image + text content response.
pub(crate) fn handle_read_image(vault_path: &Path, args: &Value) -> Value {
    let raw_path = args.get("path").and_then(|v| v.as_str()).unwrap_or("").trim();
    let max_w = args
        .get("maxWidth")
        .and_then(|v| v.as_u64())
        .unwrap_or(1024)
        .clamp(128, 1600) as u32;

    let (file_path, rel_path) = match resolve_asset_file(vault_path, raw_path) {
        Ok(v) => v,
        Err(e) => {
            return json!({ "content": [{ "type": "text", "text": e }], "isError": true });
        }
    };

    let Ok(img) = image::open(&file_path) else {
        return json!({
            "content": [{ "type": "text", "text": format!("Failed to decode image '{rel_path}'.") }],
            "isError": true
        });
    };

    let (orig_w, orig_h) = img.dimensions();
    let preview = if orig_w > max_w || orig_h > max_w {
        img.resize(max_w, max_w, FilterType::Triangle)
    } else {
        img
    };

    let mut jpeg_bytes = Vec::new();
    let rgb = preview.to_rgb8();
    if let Err(e) = rgb.write_to(&mut Cursor::new(&mut jpeg_bytes), image::ImageFormat::Jpeg) {
        return json!({
            "content": [{ "type": "text", "text": format!("Failed to encode preview: {e}") }],
            "isError": true
        });
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(&jpeg_bytes);

    json!({
        "content": [
            {
                "type": "image",
                "data": b64,
                "mimeType": "image/jpeg"
            },
            {
                "type": "text",
                "text": format!("Image `{rel_path}` ({orig_w}x{orig_h}px)")
            }
        ],
        "isError": false
    })
}

/// Handles MCP `lumina_create_gif`.
pub(crate) fn handle_create_gif(vault_path: &Path, args: &Value) -> Result<String, String> {
    let output_name = args
        .get("outputName")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    if output_name.is_empty() {
        return Err("Missing required 'outputName' parameter.".to_string());
    }

    let note_query = args
        .get("notePath")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut image_urls: Vec<String> = args
        .get("images")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(String::from))
                .collect()
        })
        .unwrap_or_default();

    if image_urls.is_empty() {
        if let Some(nq) = note_query {
            let (note_file, _) = resolve_existing_note_pub(vault_path, nq)?;
            let content = read_bounded_note(&note_file)?;
            image_urls = parse_note_image_urls(&content);
        }
    }

    let delay_ms = args.get("delayMs").and_then(|v| v.as_u64()).unwrap_or(900) as u32;
    let max_width = args.get("maxWidth").and_then(|v| v.as_u64()).unwrap_or(720) as u32;
    let loop_count = args.get("loopCount").and_then(|v| v.as_u64()).unwrap_or(0) as u16;

    let (rel_path, frame_count, w, h, bytes) =
        build_gif_from_assets(vault_path, &image_urls, output_name, delay_ms, max_width, loop_count)?;

    let embed_in_note = args
        .get("embedInNote")
        .and_then(|v| v.as_bool())
        .unwrap_or(note_query.is_some());
    let alt = output_name
        .trim_end_matches(".gif")
        .replace(['-', '_'], " ");
    let width = args.get("width").and_then(|v| v.as_str());
    let align = args.get("align").and_then(|v| v.as_str());
    let embed_md = format_media_markdown(&rel_path, &alt, width, align, false);

    let mut note_msg = String::new();
    if embed_in_note {
        if let Some(nq) = note_query {
            let rel_note = append_embed_to_note(vault_path, nq, &embed_md)?;
            note_msg = format!(" Embedded into `{rel_note}`.");
        }
    }

    let kb = bytes as f64 / 1024.0;
    Ok(format!(
        "Created animated GIF `{rel_path}` ({frame_count} frames, {w}x{h}px, {delay_ms}ms/frame, {kb:.1} KB).{note_msg}\nMarkdown: `{embed_md}`"
    ))
}

/// Handles MCP `lumina_save_media`.
pub(crate) fn handle_save_media(vault_path: &Path, args: &Value) -> Result<String, String> {
    let raw_name = args
        .get("filename")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let (final_name, ext) = sanitize_media_filename(raw_name, None)?;

    let bytes: Vec<u8> = if let Some(b64_raw) = args.get("base64Data").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
        let payload = b64_raw
            .split_once(";base64,")
            .map(|(_, data)| data)
            .unwrap_or(b64_raw);
        let clean: String = payload.chars().filter(|c| !c.is_ascii_whitespace()).collect();
        base64::engine::general_purpose::STANDARD
            .decode(clean.as_bytes())
            .map_err(|e| format!("Invalid base64Data: {e}"))?
    } else if let Some(src) = args.get("sourceFilePath").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
        let src_path = PathBuf::from(src);
        let meta = fs::metadata(&src_path)
            .map_err(|e| format!("Could not read sourceFilePath '{src}': {e}"))?;
        if !meta.is_file() {
            return Err("sourceFilePath must point to a file.".to_string());
        }
        if meta.len() as usize > MAX_MEDIA_BYTES {
            return Err("Source media file exceeds 50 MiB limit.".to_string());
        }
        fs::read(&src_path).map_err(|e| format!("Failed to read sourceFilePath: {e}"))?
    } else {
        return Err("Provide either 'base64Data' or 'sourceFilePath'.".to_string());
    };

    if bytes.is_empty() {
        return Err("Media file is empty.".to_string());
    }
    if bytes.len() > MAX_MEDIA_BYTES {
        return Err("Media file exceeds 50 MiB limit.".to_string());
    }

    let assets_dir = vault_path.join(".lumina").join("assets");
    fs::create_dir_all(&assets_dir)
        .map_err(|e| format!("Failed to create .lumina/assets: {e}"))?;
    let out_path = assets_dir.join(&final_name);
    fs::write(&out_path, &bytes)
        .map_err(|e| format!("Failed to save media file: {e}"))?;

    let rel_path = format!(".lumina/assets/{final_name}");
    let is_video = VIDEO_EXTS.contains(&ext.as_str());
    let loop_video = is_video
        && args
            .get("loopVideo")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
    let default_alt = final_name
        .rsplit_once('.')
        .map(|(s, _)| s)
        .unwrap_or(&final_name)
        .replace(['-', '_'], " ");
    let alt = args
        .get("alt")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&default_alt);
    let width = args.get("width").and_then(|v| v.as_str());
    let align = args.get("align").and_then(|v| v.as_str());
    let embed_md = format_media_markdown(&rel_path, alt, width, align, loop_video);

    let note_query = args
        .get("notePath")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let embed_in_note = args
        .get("embedInNote")
        .and_then(|v| v.as_bool())
        .unwrap_or(note_query.is_some());

    let mut note_msg = String::new();
    if embed_in_note {
        if let Some(nq) = note_query {
            let rel_note = append_embed_to_note(vault_path, nq, &embed_md)?;
            note_msg = format!(" Embedded into `{rel_note}`.");
        }
    }

    let kb = bytes.len() as f64 / 1024.0;
    Ok(format!(
        "Saved media `{rel_path}` ({kb:.1} KB).{note_msg}\nMarkdown: `{embed_md}`"
    ))
}
