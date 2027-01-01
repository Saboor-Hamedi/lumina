//! Workspace binary assets, image storage, external imports, orphan cleanup, and ZIP backups.

use super::common::{
    mark_internal_workspace_write, resolve_workspace_path, run_blocking, sanitize_filename,
};
use lumina_core::zip_util::{build_zip_bytes, ZipEntry};
use lumina_core::{canonicalize_or_normalize, safe_join_workspace};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

static BACKUP_CANCELLED: AtomicBool = AtomicBool::new(false);

const WORKSPACE_ASSETS_DIR: &str = ".lumina/assets";

#[tauri::command]
pub async fn save_workspace_image(
    bytes: Vec<u8>,
    target_folder: Option<String>,
    name: Option<String>,
) -> Result<String, String> {
    run_blocking(move || {
        let ws_path = resolve_workspace_path();
        let folder = target_folder
            .unwrap_or_else(|| WORKSPACE_ASSETS_DIR.to_string())
            .replace('\\', "/");
        let raw_name = name.unwrap_or_else(|| {
            format!(
                "image-{}.png",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_millis())
                    .unwrap_or(0)
            )
        });
        let safe_name = sanitize_filename(&raw_name);
        let trimmed_folder = folder.trim().trim_matches('/');
        let target_dir = if trimmed_folder.is_empty() {
            ws_path.clone()
        } else {
            safe_join_workspace(&ws_path, trimmed_folder)?
        };
        fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
        let dst = dedup_dest_path(&target_dir, &safe_name);
        let final_name = dst
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or_else(|| "Invalid destination image name".to_string())?
            .to_string();
        let rel_path = if trimmed_folder.is_empty() {
            final_name
        } else {
            format!("{trimmed_folder}/{final_name}")
        };
        let full_path = safe_join_workspace(&ws_path, &rel_path)?;
        fs::write(&full_path, bytes).map_err(|e| e.to_string())?;
        mark_internal_workspace_write();
        Ok(rel_path)
    })
    .await
}

fn validate_downloaded_media_file(path: &Path, filename: &str) -> Result<(), String> {
    let meta = fs::metadata(path).map_err(|e| format!("Failed to inspect downloaded file: {e}"))?;
    if meta.len() == 0 {
        let _ = fs::remove_file(path);
        return Err("Download failed: server returned an empty file.".to_string());
    }
    if meta.len() > 150 * 1024 * 1024 {
        let _ = fs::remove_file(path);
        return Err("Download rejected: file exceeds the 150 MB safety limit.".to_string());
    }

    let mut file = fs::File::open(path).map_err(|e| format!("Failed to open downloaded file: {e}"))?;
    let mut header = [0u8; 32];
    let n = std::io::Read::read(&mut file, &mut header).unwrap_or(0);
    let head = &header[..n];
    let head_lower = String::from_utf8_lossy(head).trim_start().to_ascii_lowercase();

    // Reject HTML/JSON error pages that some CDNs serve with HTTP 200
    let ext = Path::new(filename)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if ext != "svg"
        && (head_lower.starts_with("<!doctype")
            || head_lower.starts_with("<html")
            || head_lower.starts_with("<head")
            || head_lower.starts_with("{\"error"))
    {
        let _ = fs::remove_file(path);
        return Err(
            "Server returned a webpage instead of a media file (link may require login or be unavailable)."
                .to_string(),
        );
    }

    // Verify binary container signatures for common video & image formats
    let valid_sig = match ext.as_str() {
        "mp4" | "mov" | "m4v" => n >= 12 && (&head[4..8] == b"ftyp" || &head[4..8] == b"moov" || &head[4..8] == b"mdat"),
        "webm" => n >= 4 && head[0..4] == [0x1A, 0x45, 0xDF, 0xA3],
        "ogv" => n >= 4 && &head[0..4] == b"OggS",
        "png" => n >= 8 && head[0..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A],
        "jpg" | "jpeg" => n >= 3 && head[0..3] == [0xFF, 0xD8, 0xFF],
        "gif" => n >= 4 && (&head[0..4] == b"GIF8"),
        "webp" => n >= 12 && &head[0..4] == b"RIFF" && &head[8..12] == b"WEBP",
        _ => true,
    };

    if !valid_sig {
        let _ = fs::remove_file(path);
        return Err(format!(
            "Downloaded file is not a valid {} media file.",
            ext.to_uppercase()
        ));
    }
    Ok(())
}

/// Downloads a remote media file straight to `.lumina/assets/` via native `curl`
/// with browser User-Agent, CDN Referer headers, 150 MB cap, and magic-byte verification.
fn download_url_to_workspace_asset(trimmed: &str, name: &str) -> Result<String, String> {
    let ws_path = resolve_workspace_path();
    let target_dir = safe_join_workspace(&ws_path, WORKSPACE_ASSETS_DIR)?;
    fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
    let safe_name = sanitize_filename(name);
    let dst = dedup_dest_path(&target_dir, &safe_name);
    let final_name = dst
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "Invalid destination file name".to_string())?
        .to_string();
    let rel_path = format!("{WORKSPACE_ASSETS_DIR}/{final_name}");
    let full_path = safe_join_workspace(&ws_path, &rel_path)?;

    let lower_url = trimmed.to_ascii_lowercase();
    let mut cmd = std::process::Command::new("curl");
    cmd.args([
        "-fsSL",
        "-4",
        "--connect-timeout",
        "15",
        "--max-time",
        "180",
        "--max-filesize",
        "157286400",
        "--retry",
        "2",
        "--retry-delay",
        "1",
        "-A",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    ]);
    if lower_url.contains("pinimg.com") {
        cmd.args(["-H", "Referer: https://www.pinterest.com/"]);
    } else if lower_url.contains("twimg.com") {
        cmd.args(["-H", "Referer: https://x.com/"]);
    }
    cmd.arg("-o").arg(&full_path).arg(trimmed);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let output = cmd.output().map_err(|e| format!("Failed to run curl: {e}"))?;
    if !output.status.success() {
        let _ = fs::remove_file(&full_path);
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "Download failed: {}",
            stderr.trim().chars().take(160).collect::<String>()
        ));
    }
    validate_downloaded_media_file(&full_path, &final_name)?;
    mark_internal_workspace_write();
    Ok(rel_path)
}

/// so WebView2 CORS rules on `api.telegram.org/file/bot...` never block incoming attachments.
#[tauri::command]
pub async fn download_telegram_asset(url: String, name: String) -> Result<String, String> {
    run_blocking(move || {
        let trimmed = url.trim();
        if !trimmed.starts_with("https://api.telegram.org/file/bot") {
            return Err("Only Telegram Bot file URLs are permitted.".to_string());
        }
        download_url_to_workspace_asset(trimmed, &name)
    })
    .await
}

/// Downloads a remote HTTPS image (X/Twitter, Pinterest, or any public link thumbnail)
/// directly into `.lumina/assets/` for offline viewing, blocking local/private hosts.
#[tauri::command]
pub async fn download_remote_image_asset(url: String, name: String) -> Result<String, String> {
    run_blocking(move || {
        let trimmed = url.trim();
        let lower = trimmed.to_ascii_lowercase();
        let without_scheme = lower
            .strip_prefix("https://")
            .ok_or_else(|| "Only HTTPS image URLs are permitted.".to_string())?;
        let host = without_scheme
            .split('/')
            .next()
            .unwrap_or("")
            .split(':')
            .next()
            .unwrap_or("");
        if host.is_empty()
            || host == "localhost"
            || host == "127.0.0.1"
            || host == "0.0.0.0"
            || host == "::1"
            || host.starts_with("10.")
            || host.starts_with("192.168.")
            || host.starts_with("169.254.")
            || host.ends_with(".local")
            || host.ends_with(".internal")
        {
            return Err("Blocked private or local image host.".to_string());
        }
        download_url_to_workspace_asset(trimmed, &name)
    })
    .await
}

#[tauri::command]
pub async fn read_asset_bytes(relative_path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = run_blocking(move || {
        let ws_path = resolve_workspace_path();
        let full_path = safe_join_workspace(&ws_path, &relative_path)?;
        if full_path.exists() {
            return fs::read(full_path).map_err(|e| e.to_string());
        }
        let norm = relative_path.replace('\\', "/");
        let trimmed = norm.trim_start_matches("./").trim_start_matches('/');
        let mut fallback_candidates: Vec<String> = Vec::new();
        if let Some(rest) = trimmed.strip_prefix("assets/") {
            fallback_candidates.push(format!("{WORKSPACE_ASSETS_DIR}/{rest}"));
        } else if let Some(rest) = trimmed.strip_prefix(".lumina/assets/") {
            fallback_candidates.push(format!("assets/{rest}"));
        } else if !trimmed.is_empty() && !trimmed.contains('/') {
            fallback_candidates.push(format!("{WORKSPACE_ASSETS_DIR}/{trimmed}"));
            fallback_candidates.push(format!("assets/{trimmed}"));
        }
        for fb in fallback_candidates {
            if let Ok(fb_path) = safe_join_workspace(&ws_path, &fb) {
                if fb_path.exists() {
                    return fs::read(fb_path).map_err(|e| e.to_string());
                }
            }
        }
        fs::read(full_path).map_err(|e| e.to_string())
    })
    .await?;
    Ok(tauri::ipc::Response::new(bytes))
}

fn dedup_dest_path(dir: &Path, raw_filename: &str) -> PathBuf {
    let candidate = dir.join(raw_filename);
    if !candidate.exists() {
        return candidate;
    }
    let p = Path::new(raw_filename);
    let stem = p
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("");
    let mut counter: usize = 1;
    loop {
        let next_name = if ext.is_empty() {
            format!("{stem} ({counter})")
        } else {
            format!("{stem} ({counter}).{ext}")
        };
        let next = dir.join(next_name);
        if !next.exists() {
            return next;
        }
        counter += 1;
    }
}

fn is_supported_import_ext(ext: &str) -> bool {
    matches!(
        ext,
        "md" | "markdown"
            | "txt"
            | "canvas"
            | "pdf"
            | "png"
            | "jpg"
            | "jpeg"
            | "gif"
            | "webp"
            | "bmp"
            | "avif"
            | "svg"
    )
}

fn is_note_import_ext(ext: &str) -> bool {
    matches!(ext, "md" | "markdown" | "txt" | "canvas" | "pdf")
}

fn import_external_entry(
    src: &Path,
    dst_dir: &Path,
    ws_canon: &Path,
    imported: &mut usize,
    note_ids: &mut Vec<String>,
    folder_ids: &mut Vec<String>,
) {
    // Silently ignore files or folders that are already inside the active Lumina workspace
    let src_canon = canonicalize_or_normalize(src);
    if src_canon.starts_with(ws_canon) {
        return;
    }

    if src.is_dir() {
        let Some(folder_name) = src.file_name().and_then(|s| s.to_str()) else {
            return;
        };
        if folder_name.starts_with('.') || folder_name == "node_modules" {
            return;
        }
        let safe_folder = sanitize_filename(folder_name);
        let sub_dir = dedup_dest_path(dst_dir, &safe_folder);
        if fs::create_dir_all(&sub_dir).is_err() {
            return;
        }
        if let Ok(rel) = sub_dir.strip_prefix(ws_canon) {
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            if !rel_str.is_empty() {
                folder_ids.push(rel_str);
            }
        }
        if let Ok(entries) = fs::read_dir(src) {
            for entry in entries.flatten() {
                import_external_entry(&entry.path(), &sub_dir, ws_canon, imported, note_ids, folder_ids);
            }
        }
        return;
    }

    if !src.is_file() {
        return;
    }
    let ext = src
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !is_supported_import_ext(&ext) {
        return;
    }
    let Some(raw_name) = src.file_name().and_then(|s| s.to_str()) else {
        return;
    };
    let safe_name = sanitize_filename(raw_name);
    let dest = dst_dir.join(&safe_name);
    // Silently ignore if a file with the same name already exists in the target folder
    if dest.exists() {
        return;
    }
    if fs::copy(src, &dest).is_ok() {
        *imported += 1;
        if is_note_import_ext(&ext) {
            if let Ok(rel) = dest.strip_prefix(ws_canon) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                if !rel_str.is_empty() {
                    note_ids.push(rel_str);
                }
            }
        }
    }
}

#[tauri::command]
pub async fn open_file_dialog(window: tauri::WebviewWindow) -> Result<Value, String> {
    let _ = &window;
    #[cfg(target_os = "windows")]
    let parent_hwnd: Option<isize> = window.hwnd().ok().map(|h| h.0 as isize);
    #[cfg(not(target_os = "windows"))]
    let parent_hwnd: Option<isize> = None;

    let paths = tauri::async_runtime::spawn_blocking(move || {
        crate::export::pick_open_files_native(
            parent_hwnd,
            "Open Note File".to_string(),
            false,
            "Markdown & Text Files".to_string(),
            vec!["md".to_string(), "markdown".to_string(), "txt".to_string()],
        )
    })
    .await
    .map_err(|e| e.to_string())??;

    let Some(path_str) = paths.into_iter().next() else {
        return Ok(Value::Null);
    };
    run_blocking(move || {
        let path = Path::new(&path_str);
        let bytes = fs::read(path).map_err(|e| e.to_string())?;
        let content = String::from_utf8_lossy(&bytes).to_string();
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled.md")
            .to_string();
        Ok(json!({
            "name": name,
            "path": path_str,
            "content": content
        }))
    })
    .await
}

#[tauri::command]
pub async fn pick_import_files_dialog(window: tauri::WebviewWindow) -> Result<Vec<String>, String> {
    let _ = &window;
    #[cfg(target_os = "windows")]
    let parent_hwnd: Option<isize> = window.hwnd().ok().map(|h| h.0 as isize);
    #[cfg(not(target_os = "windows"))]
    let parent_hwnd: Option<isize> = None;

    tauri::async_runtime::spawn_blocking(move || {
        crate::export::pick_open_files_native(
            parent_hwnd,
            "Import Files into Brinsharp".to_string(),
            true,
            "Notes, PDFs, Images & Videos".to_string(),
            vec![
                "md".to_string(),
                "markdown".to_string(),
                "txt".to_string(),
                "canvas".to_string(),
                "pdf".to_string(),
                "png".to_string(),
                "jpg".to_string(),
                "jpeg".to_string(),
                "gif".to_string(),
                "webp".to_string(),
                "bmp".to_string(),
                "avif".to_string(),
                "svg".to_string(),
                "mp4".to_string(),
                "webm".to_string(),
                "mov".to_string(),
                "m4v".to_string(),
                "ogv".to_string(),
            ],
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn import_external_paths(
    paths: Vec<String>,
    target_folder: Option<String>,
) -> Result<Value, String> {
    run_blocking(move || {
        let ws_path = resolve_workspace_path();
        let ws_canon = canonicalize_or_normalize(&ws_path);
        let rel_target = target_folder.unwrap_or_default().replace('\\', "/");
        let dest_dir = safe_join_workspace(&ws_path, rel_target.trim())?;
        if !dest_dir.exists() {
            fs::create_dir_all(&dest_dir).map_err(|e| e.to_string())?;
        }

        let mut imported = 0usize;
        let mut note_ids = Vec::new();
        let mut folder_ids = Vec::new();

        for raw in paths {
            let src = PathBuf::from(&raw);
            if src.exists() {
                import_external_entry(
                    &src,
                    &dest_dir,
                    &ws_canon,
                    &mut imported,
                    &mut note_ids,
                    &mut folder_ids,
                );
            }
        }

        if imported > 0 || !folder_ids.is_empty() {
            mark_internal_workspace_write();
        }

        Ok(json!({
            "imported": imported,
            "importedNoteIds": note_ids,
            "importedSnippetIds": note_ids,
            "importedFolderIds": folder_ids
        }))
    })
    .await
}

#[tauri::command]
pub async fn save_image_from_path(
    file_path: String,
    filename: Option<String>,
) -> Result<Option<String>, String> {
    run_blocking(move || {
        let src = Path::new(&file_path);
        if !src.exists() || !src.is_file() {
            return Ok(None);
        }
        let ext = src
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !matches!(
            ext.as_str(),
            "png"
                | "jpg"
                | "jpeg"
                | "gif"
                | "webp"
                | "bmp"
                | "avif"
                | "svg"
                | "mp4"
                | "webm"
                | "mov"
                | "m4v"
                | "ogv"
        ) {
            return Ok(None);
        }
        let meta = fs::metadata(src).map_err(|e| e.to_string())?;
        if meta.len() > 100 * 1024 * 1024 {
            return Err("Media file exceeds 100 MB limit".to_string());
        }

        let ws_path = resolve_workspace_path();
        let assets_dir = safe_join_workspace(&ws_path, WORKSPACE_ASSETS_DIR)?;
        fs::create_dir_all(&assets_dir).map_err(|e| e.to_string())?;

        let raw_name = filename
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| src.file_name().and_then(|s| s.to_str()))
            .unwrap_or("image.png");
        let mut safe_name = sanitize_filename(raw_name);
        if Path::new(&safe_name).extension().is_none() && !ext.is_empty() {
            safe_name = format!("{safe_name}.{ext}");
        }
        let dst = dedup_dest_path(&assets_dir, &safe_name);
        let final_name = dst
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or_else(|| "Invalid destination image name".to_string())?
            .to_string();
        let rel_path = format!("{WORKSPACE_ASSETS_DIR}/{final_name}");
        let checked_dst = safe_join_workspace(&ws_path, &rel_path)?;
        fs::copy(src, &checked_dst).map_err(|e| e.to_string())?;
        mark_internal_workspace_write();
        Ok(Some(rel_path))
    })
    .await
}

#[tauri::command]
pub async fn clean_orphans() -> Result<Value, String> {
    run_blocking(move || {
        let ws_path = resolve_workspace_path();
        let asset_dirs: Vec<PathBuf> = [
            ws_path.join(".lumina").join("assets"),
            ws_path.join("assets"),
        ]
        .into_iter()
        .filter(|d| d.exists() && d.is_dir())
        .collect();
        if asset_dirs.is_empty() {
            return Ok(json!({ "deleted": 0 }));
        }

        let mut note_bodies = String::new();
        let mut stack = vec![ws_path.clone()];
        while let Some(dir) = stack.pop() {
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('.') || name == "node_modules" {
                    continue;
                }
                let p = entry.path();
                if p.is_dir() {
                    stack.push(p);
                } else if matches!(
                    p.extension()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_lowercase()
                        .as_str(),
                    "md" | "markdown" | "canvas" | "txt"
                ) {
                    if let Ok(text) = fs::read_to_string(&p) {
                        note_bodies.push('\n');
                        note_bodies.push_str(&text.to_lowercase());
                    }
                }
            }
        }

        let mut deleted = 0usize;
        let mut asset_stack = asset_dirs;
        while let Some(dir) = asset_stack.pop() {
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    asset_stack.push(p);
                    continue;
                }
                let rel = p
                    .strip_prefix(&ws_path)
                    .map(|r| r.to_string_lossy().replace('\\', "/").to_lowercase())
                    .unwrap_or_default();
                let fname = p
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                if fname.is_empty() {
                    continue;
                }
                let encoded_fname = fname.replace(' ', "%20");
                let encoded_rel = rel.replace(' ', "%20");
                let referenced = note_bodies.contains(&fname)
                    || note_bodies.contains(&encoded_fname)
                    || (!rel.is_empty()
                        && (note_bodies.contains(&rel) || note_bodies.contains(&encoded_rel)));
                if !referenced && fs::remove_file(&p).is_ok() {
                    deleted += 1;
                }
            }
        }

        if deleted > 0 {
            mark_internal_workspace_write();
        }
        Ok(json!({ "deleted": deleted }))
    })
    .await
}

#[tauri::command]
pub fn cancel_backup() -> Result<bool, String> {
    BACKUP_CANCELLED.store(true, Ordering::SeqCst);
    Ok(true)
}

fn collect_workspace_backup_files(root: &Path) -> Vec<(PathBuf, String)> {
    const IGNORED_NAMES: [&str; 7] = [
        ".git",
        ".obsidian",
        ".lumina",
        ".trash",
        "node_modules",
        ".DS_Store",
        "Thumbs.db",
    ];

    let root_canon = canonicalize_or_normalize(root);
    let mut results: Vec<(PathBuf, String)> = Vec::new();
    let mut stack = vec![root_canon.clone()];

    while let Some(dir) = stack.pop() {
        let Ok(read) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in read.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || IGNORED_NAMES.contains(&name.as_str()) {
                continue;
            }
            let p = entry.path();
            if p.is_dir() {
                stack.push(p);
            } else if p.is_file() {
                if let Ok(rel) = p.strip_prefix(&root_canon) {
                    let rel_str = rel.to_string_lossy().replace('\\', "/");
                    if !rel_str.is_empty() {
                        results.push((p, rel_str));
                    }
                }
            }
        }
    }

    let lumina_assets_dir = root_canon.join(".lumina").join("assets");
    if lumina_assets_dir.exists() && lumina_assets_dir.is_dir() {
        let mut assets_stack = vec![lumina_assets_dir];
        while let Some(dir) = assets_stack.pop() {
            let Ok(read) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in read.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('.') || name == "Thumbs.db" {
                    continue;
                }
                let p = entry.path();
                if p.is_dir() {
                    assets_stack.push(p);
                } else if p.is_file() {
                    if let Ok(rel) = p.strip_prefix(&root_canon) {
                        let rel_str = rel.to_string_lossy().replace('\\', "/");
                        if !rel_str.is_empty() {
                            results.push((p, rel_str));
                        }
                    }
                }
            }
        }
    }

    results.sort_by(|a, b| a.1.cmp(&b.1));
    results
}

#[tauri::command]
pub async fn list_workspace_files() -> Result<Vec<String>, String> {
    run_blocking(move || {
        let ws_path = resolve_workspace_path();
        if !ws_path.exists() {
            return Err("Workspace directory does not exist".to_string());
        }
        let files = collect_workspace_backup_files(&ws_path);
        Ok(files.into_iter().map(|(_, rel)| rel).collect())
    })
    .await
}

#[tauri::command]
pub async fn build_workspace_zip_bytes() -> Result<tauri::ipc::Response, String> {
    let zip_bytes = run_blocking(move || {
        BACKUP_CANCELLED.store(false, Ordering::SeqCst);
        let ws_path = resolve_workspace_path();
        if !ws_path.exists() {
            return Err("Workspace directory does not exist".to_string());
        }

        let files = collect_workspace_backup_files(&ws_path);
        let mut entries: Vec<ZipEntry> = Vec::with_capacity(files.len());
        for (full_path, rel_str) in files {
            if BACKUP_CANCELLED.load(Ordering::SeqCst) {
                return Err("Backup cancelled".to_string());
            }
            if let Ok(bytes) = fs::read(&full_path) {
                entries.push(ZipEntry {
                    name: rel_str,
                    data: bytes,
                });
            }
        }

        if BACKUP_CANCELLED.load(Ordering::SeqCst) {
            return Err("Backup cancelled".to_string());
        }

        build_zip_bytes(&entries)
    })
    .await?;

    Ok(tauri::ipc::Response::new(zip_bytes))
}
