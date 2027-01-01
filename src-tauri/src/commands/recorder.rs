//! Native screen recording save dialog, live-to-disk draft streaming,
//! WebM EBML duration patching (fixing Infinity seekbars), and crash recovery.
//!
//! During recording, chunks are streamed to `<app_data_dir>/recordings/draft-<id>.<ext>`
//! with a companion `draft-<id>.json` metadata sidecar. RAM stays flat even for
//! 60+ minute recordings, saves are instant native file copies, and if Lumina
//! crashes mid-recording the draft is automatically detected & repaired on restart.

use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

const RECORDINGS_DIR_NAME: &str = "recordings";
const WEBM_HEADER_SCAN_LIMIT: usize = 65_536;
const STREAM_COPY_BUF_SIZE: usize = 256 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingDraftMeta {
    pub session_id: String,
    pub file_path: String,
    pub filename: String,
    pub mime_type: String,
    pub duration_ms: u64,
    pub size_bytes: u64,
    pub started_at_ms: u64,
    pub updated_at_ms: u64,
    pub finalized: bool,
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn sanitize_session_id(raw: &str) -> Result<String, String> {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(64)
        .collect();
    if cleaned.is_empty() {
        return Err("Invalid recording session ID".to_string());
    }
    Ok(cleaned)
}

fn recordings_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    let dir = base.join(RECORDINGS_DIR_NAME);
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create recordings dir: {e}"))?;
    Ok(dir)
}

fn draft_meta_path(dir: &Path, session_id: &str) -> PathBuf {
    dir.join(format!("draft-{session_id}.json"))
}

fn extension_for_mime(mime_type: &str) -> &'static str {
    if mime_type.to_ascii_lowercase().contains("mp4") {
        "mp4"
    } else {
        "webm"
    }
}

fn write_meta_atomic(meta_path: &Path, meta: &RecordingDraftMeta) -> Result<(), String> {
    let json = serde_json::to_string_pretty(meta)
        .map_err(|e| format!("Failed to serialize draft metadata: {e}"))?;
    let tmp_path = meta_path.with_extension("json.tmp");
    fs::write(&tmp_path, json).map_err(|e| format!("Failed to write temp draft metadata: {e}"))?;
    fs::rename(&tmp_path, meta_path)
        .or_else(|_| {
            // Windows fallback if destination already exists
            let _ = fs::remove_file(meta_path);
            fs::rename(&tmp_path, meta_path)
        })
        .map_err(|e| format!("Failed to commit draft metadata: {e}"))
}

fn read_meta(meta_path: &Path) -> Result<RecordingDraftMeta, String> {
    let raw = fs::read_to_string(meta_path)
        .map_err(|e| format!("Failed to read draft metadata: {e}"))?;
    serde_json::from_str(&raw).map_err(|e| format!("Invalid draft metadata JSON: {e}"))
}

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

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    let mut i = 0;
    while i + 3 <= bytes.len() {
        let n = ((bytes[i] as u32) << 16) | ((bytes[i + 1] as u32) << 8) | (bytes[i + 2] as u32);
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 6) & 0x3F) as usize] as char);
        out.push(TABLE[(n & 0x3F) as usize] as char);
        i += 3;
    }
    let rem = bytes.len() - i;
    if rem == 1 {
        let n = (bytes[i] as u32) << 16;
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push('=');
        out.push('=');
    } else if rem == 2 {
        let n = ((bytes[i] as u32) << 16) | ((bytes[i + 1] as u32) << 8);
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 6) & 0x3F) as usize] as char);
        out.push('=');
    }
    out
}

// ============================================================================
// Pure-Rust WebM EBML Duration Patcher (fixes Chromium MediaRecorder Infinity)
// ============================================================================

/// Read an EBML Element ID starting at `buf[pos]`. Returns `(id, id_len)`.
fn read_ebml_id(buf: &[u8], pos: usize) -> Option<(u32, usize)> {
    let first = *buf.get(pos)?;
    if first == 0 {
        return None;
    }
    let len = first.leading_zeros() as usize + 1;
    if len > 4 || pos + len > buf.len() {
        return None;
    }
    let mut id: u32 = 0;
    for i in 0..len {
        id = (id << 8) | (buf[pos + i] as u32);
    }
    Some((id, len))
}

/// Read an EBML VINT data size starting at `buf[pos]`.
/// Returns `(value, byte_len, is_unknown_size)`.
fn read_ebml_vint(buf: &[u8], pos: usize) -> Option<(u64, usize, bool)> {
    let first = *buf.get(pos)?;
    if first == 0 {
        return None;
    }
    let len = first.leading_zeros() as usize + 1;
    if len > 8 || pos + len > buf.len() {
        return None;
    }
    let mask = 0xFFu8.checked_shr(len as u32).unwrap_or(0);
    let mut val = (first & mask) as u64;
    for i in 1..len {
        val = (val << 8) | (buf[pos + i] as u64);
    }
    let all_ones = (1u64 << (7 * len)) - 1;
    Some((val, len, val == all_ones))
}

/// Encode `value` into a VINT of exact byte width `width` (1..=8).
/// Returns `None` if `value` does not fit in `width` bytes.
fn encode_ebml_vint_fixed(value: u64, width: usize) -> Option<Vec<u8>> {
    if !(1..=8).contains(&width) {
        return None;
    }
    let max_val = (1u64 << (7 * width)) - 2; // reserve all-ones for unknown size
    if value > max_val {
        return None;
    }
    let mut out = vec![0u8; width];
    let mut rem = value;
    for i in (0..width).rev() {
        out[i] = (rem & 0xFF) as u8;
        rem >>= 8;
    }
    out[0] |= 1u8 << (8 - width);
    Some(out)
}

/// Encode `value` into the shortest valid EBML VINT (1..=8 bytes).
fn encode_ebml_vint_min(value: u64) -> Option<Vec<u8>> {
    for width in 1..=8 {
        if let Some(encoded) = encode_ebml_vint_fixed(value, width) {
            return Some(encoded);
        }
    }
    None
}

fn read_uint_be(bytes: &[u8]) -> u64 {
    let mut val = 0u64;
    for &b in bytes {
        val = (val << 8) | (b as u64);
    }
    val
}

#[derive(Debug)]
enum WebmPatchPlan {
    /// Overwrite an existing Duration element payload in-place (4 or 8 bytes).
    InPlace { offset: usize, bytes: Vec<u8> },
    /// Replace the first `prefix_len` bytes of the file with `new_prefix`.
    ReplacePrefix { prefix_len: usize, new_prefix: Vec<u8> },
}

/// Analyze the first chunk of a WebM file and produce a patch plan to write the exact
/// EBML `Duration` (Element ID `0x4489`) inside `Segment -> Info`.
fn compute_webm_duration_patch(header: &[u8], duration_ms: u64) -> Option<WebmPatchPlan> {
    if duration_ms == 0 || header.len() < 16 {
        return None;
    }

    const ID_EBML: u32 = 0x1A45_DFA3;
    const ID_SEGMENT: u32 = 0x1853_8067;
    const ID_INFO: u32 = 0x1549_A966;
    const ID_TIMECODE_SCALE: u32 = 0x2AD7_B1;
    const ID_DURATION: u32 = 0x4489;

    // 1. Verify EBML header and skip past it to locate Segment
    let (ebml_id, ebml_id_len) = read_ebml_id(header, 0)?;
    if ebml_id != ID_EBML {
        return None;
    }
    let (ebml_size, ebml_size_len, ebml_unknown) = read_ebml_vint(header, ebml_id_len)?;
    if ebml_unknown {
        return None;
    }
    let mut pos = ebml_id_len + ebml_size_len + (ebml_size as usize);
    if pos >= header.len() {
        return None;
    }

    // 2. Locate Segment element
    let (seg_id, seg_id_len) = read_ebml_id(header, pos)?;
    if seg_id != ID_SEGMENT {
        return None;
    }
    let seg_size_pos = pos + seg_id_len;
    let (seg_size, seg_size_len, seg_unknown) = read_ebml_vint(header, seg_size_pos)?;
    pos = seg_size_pos + seg_size_len;

    // 3. Scan top-level children of Segment for Info (0x1549A966)
    let mut info_size_pos = None;
    let mut info_size = 0u64;
    let mut info_size_len = 0usize;
    let mut info_unknown = false;
    let mut info_payload_start = 0usize;

    while pos < header.len() {
        let (child_id, child_id_len) = read_ebml_id(header, pos)?;
        let (child_size, child_size_len, child_unknown) =
            read_ebml_vint(header, pos + child_id_len)?;
        let payload_start = pos + child_id_len + child_size_len;

        if child_id == ID_INFO {
            info_size_pos = Some(pos + child_id_len);
            info_size = child_size;
            info_size_len = child_size_len;
            info_unknown = child_unknown;
            info_payload_start = payload_start;
            break;
        }
        if child_unknown {
            return None;
        }
        let next = payload_start.checked_add(child_size as usize)?;
        if next > header.len() {
            return None;
        }
        pos = next;
    }

    let info_size_pos = info_size_pos?;
    let info_payload_end = if info_unknown {
        header.len()
    } else {
        info_payload_start.checked_add(info_size as usize)?.min(header.len())
    };

    // 4. Scan Info children for TimecodeScale (default 1_000_000 ns) and existing Duration
    let mut timecode_scale: u64 = 1_000_000;
    let mut existing_duration: Option<(usize, usize)> = None;
    let mut cur = info_payload_start;

    while cur < info_payload_end {
        let Some((id, id_len)) = read_ebml_id(header, cur) else {
            break;
        };
        let Some((sz, sz_len, unknown)) = read_ebml_vint(header, cur + id_len) else {
            break;
        };
        if unknown {
            break;
        }
        let data_start = cur + id_len + sz_len;
        let Some(data_end) = data_start.checked_add(sz as usize) else {
            break;
        };
        if data_end > info_payload_end {
            break;
        }

        if id == ID_TIMECODE_SCALE && (1..=8).contains(&(sz as usize)) {
            let parsed = read_uint_be(&header[data_start..data_end]);
            if parsed > 0 {
                timecode_scale = parsed;
            }
        } else if id == ID_DURATION && (sz == 4 || sz == 8) {
            existing_duration = Some((data_start, sz as usize));
        }

        cur = data_end;
    }

    let duration_ticks = (duration_ms as f64) * 1_000_000.0 / (timecode_scale as f64);

    // Case A: Duration already exists -> overwrite in-place
    if let Some((dur_offset, dur_len)) = existing_duration {
        let bytes = if dur_len == 4 {
            (duration_ticks as f32).to_be_bytes().to_vec()
        } else {
            duration_ticks.to_be_bytes().to_vec()
        };
        return Some(WebmPatchPlan::InPlace {
            offset: dur_offset,
            bytes,
        });
    }

    // Case B: Duration missing -> insert 11-byte Duration (ID 0x4489 + VINT 8 + f64) at end of Info
    if info_unknown {
        return None;
    }
    let duration_elem: Vec<u8> = {
        let mut v = Vec::with_capacity(11);
        v.extend_from_slice(&[0x44, 0x89, 0x88]); // ID 0x4489, VINT size 8
        v.extend_from_slice(&duration_ticks.to_be_bytes());
        v
    };

    let new_info_size = info_size + (duration_elem.len() as u64);
    let new_info_vint = encode_ebml_vint_fixed(new_info_size, info_size_len)
        .or_else(|| encode_ebml_vint_min(new_info_size))?;
    let info_vint_delta = (new_info_vint.len() as isize) - (info_size_len as isize);
    let total_delta = (duration_elem.len() as isize) + info_vint_delta;

    // Build updated prefix up to `info_payload_end`
    let mut new_prefix = Vec::with_capacity(info_payload_end + (total_delta.max(0) as usize) + 8);
    if seg_unknown {
        new_prefix.extend_from_slice(&header[..info_size_pos]);
    } else {
        let new_seg_size = (seg_size as i64 + total_delta as i64).max(0) as u64;
        let new_seg_vint = encode_ebml_vint_fixed(new_seg_size, seg_size_len)
            .or_else(|| encode_ebml_vint_min(new_seg_size))?;
        new_prefix.extend_from_slice(&header[..seg_size_pos]);
        new_prefix.extend_from_slice(&new_seg_vint);
        new_prefix.extend_from_slice(&header[(seg_size_pos + seg_size_len)..info_size_pos]);
    }
    new_prefix.extend_from_slice(&new_info_vint);
    new_prefix.extend_from_slice(&header[info_payload_start..info_payload_end]);
    new_prefix.extend_from_slice(&duration_elem);

    Some(WebmPatchPlan::ReplacePrefix {
        prefix_len: info_payload_end,
        new_prefix,
    })
}

/// Patch a WebM file on disk with its exact EBML Duration so `<video>` players and
/// editors can seek smoothly instead of showing `Infinity` / jumping to the end.
pub fn patch_webm_duration_in_place(path: &Path, duration_ms: u64) -> Result<bool, String> {
    if duration_ms == 0 || !path.exists() {
        return Ok(false);
    }

    let mut file = File::open(path).map_err(|e| format!("Failed to open WebM for patching: {e}"))?;
    let mut header = vec![0u8; WEBM_HEADER_SCAN_LIMIT];
    let n = file
        .read(&mut header)
        .map_err(|e| format!("Failed to read WebM header: {e}"))?;
    header.truncate(n);
    drop(file);

    let Some(plan) = compute_webm_duration_patch(&header, duration_ms) else {
        return Ok(false);
    };

    match plan {
        WebmPatchPlan::InPlace { offset, bytes } => {
            let mut f = OpenOptions::new()
                .write(true)
                .open(path)
                .map_err(|e| format!("Failed to open WebM for in-place duration write: {e}"))?;
            f.seek(SeekFrom::Start(offset as u64))
                .map_err(|e| format!("Failed to seek WebM duration offset: {e}"))?;
            f.write_all(&bytes)
                .map_err(|e| format!("Failed to write WebM duration bytes: {e}"))?;
            f.flush()
                .map_err(|e| format!("Failed to flush WebM duration bytes: {e}"))?;
            Ok(true)
        }
        WebmPatchPlan::ReplacePrefix {
            prefix_len,
            new_prefix,
        } => {
            let tmp_path = path.with_extension("webm.patching");
            {
                let mut src = File::open(path)
                    .map_err(|e| format!("Failed to reopen WebM source: {e}"))?;
                src.seek(SeekFrom::Start(prefix_len as u64))
                    .map_err(|e| format!("Failed to seek past WebM prefix: {e}"))?;

                let mut dst = File::create(&tmp_path)
                    .map_err(|e| format!("Failed to create patched WebM temp file: {e}"))?;
                dst.write_all(&new_prefix)
                    .map_err(|e| format!("Failed to write patched WebM prefix: {e}"))?;

                let mut buf = vec![0u8; STREAM_COPY_BUF_SIZE];
                loop {
                    let read_n = src
                        .read(&mut buf)
                        .map_err(|e| format!("Failed reading WebM body: {e}"))?;
                    if read_n == 0 {
                        break;
                    }
                    dst.write_all(&buf[..read_n])
                        .map_err(|e| format!("Failed writing WebM body: {e}"))?;
                }
                dst.flush()
                    .map_err(|e| format!("Failed flushing patched WebM: {e}"))?;
            }

            fs::rename(&tmp_path, path)
                .or_else(|_| {
                    let _ = fs::remove_file(path);
                    fs::rename(&tmp_path, path)
                })
                .map_err(|e| format!("Failed replacing WebM with patched file: {e}"))?;
            Ok(true)
        }
    }
}

// ============================================================================
// Tauri Commands — Live Draft Streaming & Crash Recovery
// ============================================================================

#[tauri::command]
pub async fn start_recording_draft(
    app: tauri::AppHandle,
    session_id: String,
    filename: String,
    mime_type: String,
) -> Result<RecordingDraftMeta, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_id = sanitize_session_id(&session_id)?;
        let dir = recordings_dir(&app)?;
        let ext = extension_for_mime(&mime_type);
        let file_path = dir.join(format!("draft-{clean_id}.{ext}"));
        let meta_path = draft_meta_path(&dir, &clean_id);

        File::create(&file_path)
            .map_err(|e| format!("Failed to create recording draft file: {e}"))?;

        let now = now_epoch_ms();
        let meta = RecordingDraftMeta {
            session_id: clean_id,
            file_path: file_path.to_string_lossy().to_string(),
            filename,
            mime_type,
            duration_ms: 0,
            size_bytes: 0,
            started_at_ms: now,
            updated_at_ms: now,
            finalized: false,
        };
        write_meta_atomic(&meta_path, &meta)?;
        Ok(meta)
    })
    .await
    .map_err(|e| format!("Start recording draft task failed: {e}"))?
}

#[tauri::command]
pub async fn append_recording_draft_chunk(
    app: tauri::AppHandle,
    session_id: String,
    chunk_base64: String,
    duration_ms: u64,
) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_id = sanitize_session_id(&session_id)?;
        let dir = recordings_dir(&app)?;
        let meta_path = draft_meta_path(&dir, &clean_id);
        let mut meta = read_meta(&meta_path)?;
        let data = decode_base64(&chunk_base64)?;

        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&meta.file_path)
            .map_err(|e| format!("Failed to open draft file for append: {e}"))?;
        file.write_all(&data)
            .map_err(|e| format!("Failed to append draft chunk: {e}"))?;
        file.flush()
            .map_err(|e| format!("Failed to flush draft chunk: {e}"))?;

        let size_bytes = fs::metadata(&meta.file_path)
            .map(|m| m.len())
            .unwrap_or(meta.size_bytes + data.len() as u64);

        meta.duration_ms = duration_ms.max(meta.duration_ms);
        meta.size_bytes = size_bytes;
        meta.updated_at_ms = now_epoch_ms();
        write_meta_atomic(&meta_path, &meta)?;

        Ok(size_bytes)
    })
    .await
    .map_err(|e| format!("Append draft chunk task failed: {e}"))?
}

#[tauri::command]
pub async fn finalize_recording_draft(
    app: tauri::AppHandle,
    session_id: String,
    duration_ms: u64,
) -> Result<RecordingDraftMeta, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_id = sanitize_session_id(&session_id)?;
        let dir = recordings_dir(&app)?;
        let meta_path = draft_meta_path(&dir, &clean_id);
        let mut meta = read_meta(&meta_path)?;

        let final_duration = duration_ms.max(meta.duration_ms);
        let file_path = PathBuf::from(&meta.file_path);
        if extension_for_mime(&meta.mime_type) == "webm" && final_duration > 0 {
            let _ = patch_webm_duration_in_place(&file_path, final_duration);
        }

        meta.duration_ms = final_duration;
        meta.size_bytes = fs::metadata(&file_path).map(|m| m.len()).unwrap_or(meta.size_bytes);
        meta.updated_at_ms = now_epoch_ms();
        meta.finalized = true;
        write_meta_atomic(&meta_path, &meta)?;

        Ok(meta)
    })
    .await
    .map_err(|e| format!("Finalize recording draft task failed: {e}"))?
}

#[tauri::command]
pub async fn list_recoverable_recordings(
    app: tauri::AppHandle,
) -> Result<Vec<RecordingDraftMeta>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = recordings_dir(&app)?;
        let mut drafts = Vec::new();

        let entries = fs::read_dir(&dir)
            .map_err(|e| format!("Failed to read recordings directory: {e}"))?;

        for entry in entries.flatten() {
            let path = entry.path();
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !name.starts_with("draft-") || !name.ends_with(".json") {
                continue;
            }
            let Ok(mut meta) = read_meta(&path) else {
                continue;
            };
            let video_path = PathBuf::from(&meta.file_path);
            let actual_size = fs::metadata(&video_path).map(|m| m.len()).unwrap_or(0);
            if actual_size == 0 {
                // Clean up empty/aborted drafts automatically
                let _ = fs::remove_file(&video_path);
                let _ = fs::remove_file(&path);
                continue;
            }
            meta.size_bytes = actual_size;
            drafts.push(meta);
        }

        drafts.sort_by(|a, b| b.updated_at_ms.cmp(&a.updated_at_ms));
        Ok(drafts)
    })
    .await
    .map_err(|e| format!("List recoverable recordings task failed: {e}"))?
}

#[tauri::command]
pub async fn save_recording_draft_to_path(
    app: tauri::AppHandle,
    session_id: String,
    target_path: String,
) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_id = sanitize_session_id(&session_id)?;
        let dir = recordings_dir(&app)?;
        let meta_path = draft_meta_path(&dir, &clean_id);
        let mut meta = read_meta(&meta_path)?;
        let src_path = PathBuf::from(&meta.file_path);

        if !src_path.exists() {
            return Err("Recording draft file no longer exists on disk.".to_string());
        }

        // Auto-repair WebM duration if recovering from a crash
        if !meta.finalized && extension_for_mime(&meta.mime_type) == "webm" {
            let fallback_dur = if meta.duration_ms > 0 {
                meta.duration_ms
            } else {
                meta.updated_at_ms.saturating_sub(meta.started_at_ms)
            };
            if fallback_dur > 0 {
                let _ = patch_webm_duration_in_place(&src_path, fallback_dur);
                meta.duration_ms = fallback_dur;
            }
            meta.finalized = true;
            let _ = write_meta_atomic(&meta_path, &meta);
        }

        let dst_path = PathBuf::from(&target_path);
        if let Some(parent) = dst_path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create target directory: {e}"))?;
            }
        }

        let copied = fs::copy(&src_path, &dst_path)
            .map_err(|e| format!("Failed to save recording to destination: {e}"))?;
        Ok(copied)
    })
    .await
    .map_err(|e| format!("Save recording draft task failed: {e}"))?
}

#[tauri::command]
pub async fn discard_recording_draft(
    app: tauri::AppHandle,
    session_id: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_id = sanitize_session_id(&session_id)?;
        let dir = recordings_dir(&app)?;
        let meta_path = draft_meta_path(&dir, &clean_id);
        if let Ok(meta) = read_meta(&meta_path) {
            let _ = fs::remove_file(&meta.file_path);
        }
        let _ = fs::remove_file(&meta_path);
        Ok(())
    })
    .await
    .map_err(|e| format!("Discard recording draft task failed: {e}"))?
}

#[tauri::command]
pub async fn read_recording_draft_preview(
    app: tauri::AppHandle,
    session_id: String,
    max_bytes: u64,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_id = sanitize_session_id(&session_id)?;
        let dir = recordings_dir(&app)?;
        let meta_path = draft_meta_path(&dir, &clean_id);
        let meta = read_meta(&meta_path)?;
        let src_path = PathBuf::from(&meta.file_path);

        let size = fs::metadata(&src_path)
            .map_err(|e| format!("Failed to stat draft file: {e}"))?
            .len();
        if size == 0 || size > max_bytes {
            return Ok(None);
        }

        let bytes = fs::read(&src_path)
            .map_err(|e| format!("Failed to read draft preview bytes: {e}"))?;
        Ok(Some(encode_base64(&bytes)))
    })
    .await
    .map_err(|e| format!("Read draft preview task failed: {e}"))?
}

// ============================================================================
// Shorts Studio — Optional Native FFmpeg 9:16 MP4 Fast-Path
// ============================================================================

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortExportRequest {
    pub draft_session_id: Option<String>,
    pub source_path: Option<String>,
    pub target_path: String,
    /// "studio-frame" | "focus-crop"
    pub mode: String,
    pub start_sec: f64,
    pub end_sec: f64,
    pub zoom: f64,
    /// 0.0 (left) .. 1.0 (right)
    pub focus_x: f64,
    /// 0.0 (top) .. 1.0 (bottom)
    pub focus_y: f64,
    /// Hex color like "#121024" for studio-frame background
    pub bg_hex: String,
    #[serde(default)]
    pub remove_noise: bool,
    #[serde(default)]
    pub voice_clarity: bool,
    /// Linear gain multiplier (e.g. 1.0 = 100%, 2.0 = 200%)
    #[serde(default = "default_volume_gain")]
    pub volume_gain: f64,
}

fn default_volume_gain() -> f64 {
    1.0
}

fn new_silent_command(bin: &str) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(bin);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

#[tauri::command]
pub async fn check_ffmpeg_available() -> bool {
    tauri::async_runtime::spawn_blocking(|| {
        new_silent_command("ffmpeg")
            .arg("-version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    })
    .await
    .unwrap_or(false)
}

fn sanitize_hex_color(raw: &str) -> String {
    let hex: String = raw
        .trim()
        .trim_start_matches('#')
        .chars()
        .filter(|c| c.is_ascii_hexdigit())
        .take(6)
        .collect();
    if hex.len() == 6 {
        format!("0x{hex}")
    } else {
        "0x11101f".to_string()
    }
}

#[tauri::command]
pub async fn export_short_with_ffmpeg(
    app: tauri::AppHandle,
    request: ShortExportRequest,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let input_path = if let Some(ref sid) = request.draft_session_id {
            let clean_id = sanitize_session_id(sid)?;
            let dir = recordings_dir(&app)?;
            let meta = read_meta(&draft_meta_path(&dir, &clean_id))?;
            PathBuf::from(meta.file_path)
        } else if let Some(ref p) = request.source_path {
            PathBuf::from(p)
        } else {
            return Err("No source video path or draft session provided.".to_string());
        };

        if !input_path.exists() {
            return Err("Source video file does not exist on disk.".to_string());
        }

        let target_path = PathBuf::from(&request.target_path);
        if let Some(parent) = target_path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create target directory: {e}"))?;
            }
        }

        let start = request.start_sec.max(0.0);
        let duration = (request.end_sec - start).max(0.5);
        let zoom = request.zoom.clamp(1.0, 2.5);
        let fx = request.focus_x.clamp(0.0, 1.0);
        let fy = request.focus_y.clamp(0.0, 1.0);
        let bg = sanitize_hex_color(&request.bg_hex);

        // Build clean 1080x1920 9:16 video filter graph
        let vf = if request.mode == "focus-crop" {
            // Scale so height >= 1920 * zoom and width >= 1080 * zoom, then crop exact 1080x1920 at (fx, fy)
            let target_w = (1080.0 * zoom).round() as u32;
            let target_h = (1920.0 * zoom).round() as u32;
            format!(
                "scale={target_w}:{target_h}:force_original_aspect_ratio=increase,\
                 crop=1080:1920:(iw-1080)*{fx:.4}:(ih-1920)*{fy:.4},setsar=1"
            )
        } else {
            // Studio Frame: support interactive zoom & pan inside the Studio card
            if zoom > 1.01 {
                format!(
                    "crop=iw/{zoom:.4}:ih/{zoom:.4}:(iw-iw/{zoom:.4})*{fx:.4}:(ih-ih/{zoom:.4})*{fy:.4},\
                     scale=980:1360:force_original_aspect_ratio=decrease,\
                     pad=1080:1920:(ow-iw)/2:(oh-ih)/2-40:color={bg},setsar=1"
                )
            } else {
                format!(
                    "scale=980:1360:force_original_aspect_ratio=decrease,\
                     pad=1080:1920:(ow-iw)/2:(oh-ih)/2-40:color={bg},setsar=1"
                )
            }
        };

        let mut audio_filters: Vec<String> = Vec::new();
        if request.remove_noise {
            audio_filters.push("highpass=f=95".to_string());
            audio_filters.push("afftdn=nf=-25".to_string());
        }
        if request.voice_clarity {
            audio_filters.push("equalizer=f=3200:t=q:w=1.2:g=3.5".to_string());
            audio_filters.push("acompressor=threshold=-18dB:ratio=3:attack=8:release=120".to_string());
        }
        let gain = request.volume_gain.clamp(0.0, 2.5);
        if (gain - 1.0).abs() > 0.01 {
            audio_filters.push(format!("volume={gain:.3}"));
        }

        let mut cmd = new_silent_command("ffmpeg");
        cmd.args([
            "-y",
            "-ss",
            &format!("{start:.3}"),
            "-i",
            &input_path.to_string_lossy(),
            "-t",
            &format!("{duration:.3}"),
            "-vf",
            &vf,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-r",
            "30",
        ]);
        if !audio_filters.is_empty() {
            cmd.args(["-af", &audio_filters.join(",")]);
        }
        cmd.args([
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-movflags",
            "+faststart",
        ]);
        cmd.arg(&target_path);

        let output = cmd
            .output()
            .map_err(|e| format!("Failed to launch ffmpeg: {e}"))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let tail: String = stderr
                .lines()
                .rev()
                .take(4)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join(" | ");
            return Err(format!("FFmpeg export failed: {tail}"));
        }

        Ok(target_path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("FFmpeg export task failed: {e}"))?
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnhancedAudioExportRequest {
    pub draft_session_id: String,
    pub target_path: String,
    pub remove_noise: bool,
    pub voice_clarity: bool,
    /// Linear gain multiplier (e.g. 1.0 = 100%, 2.0 = 200%)
    pub volume_gain: f64,
}

#[tauri::command]
pub async fn export_enhanced_recording(
    app: tauri::AppHandle,
    request: EnhancedAudioExportRequest,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_id = sanitize_session_id(&request.draft_session_id)?;
        let dir = recordings_dir(&app)?;
        let meta = read_meta(&draft_meta_path(&dir, &clean_id))?;
        let input_path = PathBuf::from(&meta.file_path);

        if !input_path.exists() {
            return Err("Recording draft file does not exist on disk.".to_string());
        }

        let target_path = PathBuf::from(&request.target_path);
        if let Some(parent) = target_path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create target directory: {e}"))?;
            }
        }

        let mut filters: Vec<String> = Vec::new();
        if request.remove_noise {
            filters.push("highpass=f=95".to_string());
            filters.push("afftdn=nf=-25".to_string());
        }
        if request.voice_clarity {
            filters.push("equalizer=f=3200:t=q:w=1.2:g=3.5".to_string());
            filters.push("acompressor=threshold=-18dB:ratio=3:attack=8:release=120".to_string());
        }
        let gain = request.volume_gain.clamp(0.0, 2.5);
        if (gain - 1.0).abs() > 0.01 {
            filters.push(format!("volume={gain:.3}"));
        }

        let is_mp4 = target_path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("mp4"))
            .unwrap_or(false);

        let mut cmd = new_silent_command("ffmpeg");
        cmd.args(["-y", "-i", &input_path.to_string_lossy()]);
        // Lossless video stream copy when container matches; re-encode audio only with DSP chain
        if is_mp4 && extension_for_mime(&meta.mime_type) != "mp4" {
            cmd.args(["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"]);
        } else {
            cmd.args(["-c:v", "copy"]);
        }
        if !filters.is_empty() {
            cmd.args(["-af", &filters.join(",")]);
        }
        if is_mp4 {
            cmd.args(["-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart"]);
        } else {
            cmd.args(["-c:a", "libopus", "-b:a", "128k"]);
        }
        cmd.arg(&target_path);

        let output = cmd
            .output()
            .map_err(|e| format!("Failed to launch ffmpeg for audio enhancement: {e}"))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let tail: String = stderr
                .lines()
                .rev()
                .take(4)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join(" | ");
            return Err(format!("Audio enhancement export failed: {tail}"));
        }

        Ok(target_path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Audio enhancement task failed: {e}"))?
}

// ============================================================================
// Existing Save Picker & Fallback Chunk Writer
// ============================================================================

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
            "Save Brinsharp Recording".to_string(),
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
                fs::create_dir_all(parent)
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

#[cfg(test)]
mod tests {
    use super::*;

    /// Build a minimal Chromium-style WebM byte buffer (unknown Segment size,
    /// Info with TimecodeScale=1_000_000, NO Duration element, followed by dummy Cluster bytes).
    fn sample_chromium_webm(include_duration: bool) -> Vec<u8> {
        let mut out = Vec::new();
        // EBML header: ID 0x1A45DFA3, size 4, payload [0x42, 0x86, 0x81, 0x01]
        out.extend_from_slice(&[0x1A, 0x45, 0xDF, 0xA3, 0x84, 0x42, 0x86, 0x81, 0x01]);
        // Segment: ID 0x18538067, unknown size 0x01FFFFFFFFFFFFFF
        out.extend_from_slice(&[
            0x18, 0x53, 0x80, 0x67, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
        ]);
        // Info payload: TimecodeScale (0x2AD7B1, size 3, value 1_000_000 = 0x0F4240)
        let mut info_payload = vec![0x2A, 0xD7, 0xB1, 0x83, 0x0F, 0x42, 0x40];
        if include_duration {
            // Existing Duration (0x4489, size 8, value 1234.0)
            info_payload.extend_from_slice(&[0x44, 0x89, 0x88]);
            info_payload.extend_from_slice(&1234.0f64.to_be_bytes());
        }
        // Info header: ID 0x1549A966 + 1-byte VINT size
        out.extend_from_slice(&[0x15, 0x49, 0xA9, 0x66]);
        out.extend_from_slice(&encode_ebml_vint_min(info_payload.len() as u64).unwrap());
        out.extend_from_slice(&info_payload);
        // Trailing Cluster stub
        out.extend_from_slice(&[0x1F, 0x43, 0xB6, 0x75, 0x82, 0xAA, 0xBB]);
        out
    }

    #[test]
    fn patches_missing_webm_duration_and_preserves_cluster_bytes() {
        let raw = sample_chromium_webm(false);
        let plan = compute_webm_duration_patch(&raw, 600_000).expect("should produce patch plan");
        let patched = match plan {
            WebmPatchPlan::ReplacePrefix {
                prefix_len,
                mut new_prefix,
            } => {
                new_prefix.extend_from_slice(&raw[prefix_len..]);
                new_prefix
            }
            _ => panic!("expected ReplacePrefix when Duration is missing"),
        };

        // Re-running patch should now detect the inserted Duration and choose InPlace
        let second = compute_webm_duration_patch(&patched, 600_000).expect("should detect Duration");
        match second {
            WebmPatchPlan::InPlace { offset, bytes } => {
                assert_eq!(bytes.len(), 8);
                assert_eq!(&patched[offset..offset + 8], &600_000.0f64.to_be_bytes());
            }
            _ => panic!("expected InPlace on second pass"),
        }

        // Trailing Cluster bytes must remain completely intact
        assert!(patched.ends_with(&[0x1F, 0x43, 0xB6, 0x75, 0x82, 0xAA, 0xBB]));
    }

    #[test]
    fn overwrites_existing_webm_duration_in_place() {
        let raw = sample_chromium_webm(true);
        let plan = compute_webm_duration_patch(&raw, 42_500).expect("should patch in place");
        match plan {
            WebmPatchPlan::InPlace { offset, bytes } => {
                assert_eq!(bytes, 42_500.0f64.to_be_bytes().to_vec());
                assert!(offset + 8 <= raw.len());
            }
            _ => panic!("expected InPlace when Duration already exists"),
        }
    }

    #[test]
    fn base64_roundtrip() {
        let sample = b"lumina-screen-recorder-binary-payload-12345";
        let encoded = encode_base64(sample);
        let decoded = decode_base64(&encoded).unwrap();
        assert_eq!(decoded, sample);
    }
}
