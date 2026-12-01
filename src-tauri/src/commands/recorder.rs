//! Native screen recording save dialog & chunked binary file writer.
//!
//! Streams large recordings (e.g. 2–60 minute captures) to disk in 2MB chunks
//! so JS/IPC memory stays flat and saves never fail on WebView2/WKWebView/WebKitGTK.

use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;

    for &b in bytes {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' | b'\r' | b'\n' | b' ' | b'\t' => continue,
            _ => return Err("Invalid base64 byte in recording chunk".to_string()),
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

#[tauri::command]
pub async fn pick_recording_save_path(
    window: tauri::WebviewWindow,
    default_name: String,
    extension: String,
) -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    let parent_hwnd = window.hwnd().ok().map(|h| h.0 as isize);
    #[cfg(not(target_os = "windows"))]
    let parent_hwnd: Option<isize> = {
        let _ = &window;
        None
    };

    let ext_clean = extension.trim_start_matches('.').to_lowercase();
    let extensions = if ext_clean == "mp4" {
        vec!["mp4".to_string(), "webm".to_string()]
    } else {
        vec!["webm".to_string(), "mp4".to_string()]
    };

    tauri::async_runtime::spawn_blocking(move || {
        crate::export::pick_save_path_native(
            parent_hwnd,
            "Save Lumina Recording".to_string(),
            default_name,
            "Video Recording".to_string(),
            extensions,
        )
    })
    .await
    .map_err(|e| format!("Save dialog task failed: {e}"))?
}

#[tauri::command]
pub async fn write_recording_chunk(
    path: String,
    chunk_base64: String,
    append: bool,
) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = PathBuf::from(&path);
        if let Some(parent) = target.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create target directory: {e}"))?;
            }
        }

        let data = decode_base64(&chunk_base64)?;
        let mut opts = OpenOptions::new();
        opts.create(true).write(true);
        if append {
            opts.append(true);
        } else {
            opts.truncate(true);
        }

        let mut file = opts
            .open(&target)
            .map_err(|e| format!("Failed to open recording file for writing: {e}"))?;
        file.write_all(&data)
            .map_err(|e| format!("Failed to write recording chunk: {e}"))?;

        Ok(data.len())
    })
    .await
    .map_err(|e| format!("Write task failed: {e}"))?
}
