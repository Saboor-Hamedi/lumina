//! Bounded, read-only local filesystem exploration commands for Lumina AI.
//!
//! Security model:
//! - Strictly read-only (list drives, list directory, search files, read UTF-8 text preview).
//! - Hard-blocks sensitive credential/secret/system paths regardless of frontend permission mode.
//! - Enforces entry, depth, and byte caps so large drives never freeze Lumina or blow AI context.

use super::common::run_blocking;
use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const DEFAULT_MAX_DIR_ENTRIES: usize = 120;
const HARD_MAX_DIR_ENTRIES: usize = 300;
const DEFAULT_MAX_SEARCH_RESULTS: usize = 60;
const HARD_MAX_SEARCH_RESULTS: usize = 150;
const DEFAULT_MAX_SEARCH_DEPTH: usize = 5;
const HARD_MAX_SEARCH_DEPTH: usize = 8;
const MAX_VISITED_DIRS: usize = 2500;
const DEFAULT_MAX_READ_BYTES: usize = 32 * 1024;
const HARD_MAX_READ_BYTES: usize = 128 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFsEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalListDirResult {
    pub path: String,
    pub entries: Vec<LocalFsEntry>,
    pub truncated: bool,
    pub total_entries: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSearchResult {
    pub root: String,
    pub query: String,
    pub matches: Vec<LocalFsEntry>,
    pub truncated: bool,
    pub scanned_dirs: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalReadFileResult {
    pub path: String,
    pub content: String,
    pub total_bytes: u64,
    pub truncated: bool,
}

/// Hard security denylist that cannot be bypassed even in Turbo mode.
fn is_blocked_secret_path(path: &Path) -> bool {
    let lower = path.to_string_lossy().replace('\\', "/").to_ascii_lowercase();

    const BLOCKED_SEGMENTS: &[&str] = &[
        "/.ssh/",
        "/.aws/",
        "/.gnupg/",
        "/.kube/",
        "/.azure/",
        "/.docker/",
        "/windows/system32/config",
        "/windows/system32/drivers",
        "/etc/shadow",
        "/etc/sudoers",
        "/appdata/local/google/chrome/user data",
        "/appdata/local/microsoft/edge/user data",
        "/appdata/local/bravesoftware/brave-browser/user data",
        "/appdata/roaming/mozilla/firefox/profiles",
        "/appdata/local/microsoft/credentials",
        "/appdata/roaming/microsoft/protect",
        "/appdata/roaming/microsoft/credentials",
        "/library/keychains",
        "/library/application support/google/chrome",
        "/library/application support/bravesoftware",
        "/library/application support/microsoft edge",
        "/library/application support/firefox/profiles",
        "/.config/google-chrome",
        "/.config/chromium",
        "/.config/bravesoftware",
        "/.mozilla/firefox",
        "/.local/share/keyrings",
    ];
    if BLOCKED_SEGMENTS.iter().any(|seg| lower.contains(seg)) {
        return true;
    }

    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
        let name_lower = name.to_ascii_lowercase();
        const BLOCKED_FILES: &[&str] = &[
            ".env",
            ".env.local",
            ".env.production",
            ".env.development",
            "id_rsa",
            "id_ed25519",
            "id_ecdsa",
            "id_dsa",
            "credentials.json",
            "wallet.dat",
            "ntuser.dat",
            "cookies",
            "login data",
            "web data",
            ".npmrc",
            ".pypirc",
            ".netrc",
            ".git-credentials",
        ];
        if BLOCKED_FILES.contains(&name_lower.as_str()) {
            return true;
        }
        if name_lower.ends_with(".pem")
            || name_lower.ends_with(".key")
            || name_lower.ends_with(".pfx")
            || name_lower.ends_with(".p12")
            || name_lower.ends_with(".jks")
            || name_lower.ends_with(".kdbx")
        {
            return true;
        }
    }

    false
}

fn should_skip_search_dir(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "node_modules"
            | ".git"
            | "target"
            | ".next"
            | ".nuxt"
            | ".venv"
            | "venv"
            | "__pycache__"
            | "$recycle.bin"
            | "system volume information"
            | "windows"
            | "programdata"
            | ".ssh"
            | ".aws"
            | ".gnupg"
            | ".trash"
            | "proc"
            | "sys"
            | "dev"
            | "snap"
            | "private"
    )
}

fn normalize_input_path(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Path cannot be empty".to_string());
    }
    // Expand leading `~` / `~/` to the user's home directory on macOS, Linux, and Windows
    let expanded = if trimmed == "~" || trimmed.starts_with("~/") || trimmed.starts_with("~\\") {
        let home = std::env::var("HOME")
            .or_else(|_| std::env::var("USERPROFILE"))
            .unwrap_or_default();
        if !home.is_empty() {
            if trimmed == "~" {
                home
            } else {
                format!("{}{}", home.trim_end_matches(['/', '\\']), &trimmed[1..])
            }
        } else {
            trimmed.to_string()
        }
    } else if trimmed.len() == 2 && trimmed.as_bytes()[1] == b':' {
        // Support shorthand like "B:" or "b:" on Windows -> "B:\\"
        format!("{}\\", trimmed)
    } else {
        trimmed.to_string()
    };
    let candidate = PathBuf::from(expanded);
    if !candidate.exists() {
        return Err(format!("Path does not exist: {}", candidate.display()));
    }
    if is_blocked_secret_path(&candidate) {
        return Err("Access blocked: protected credential or system path".to_string());
    }
    let canonical = fs::canonicalize(&candidate).unwrap_or(candidate);
    // Strip Windows extended-length prefix \\?\ for clean display
    let clean_str = canonical.to_string_lossy();
    let display_path = if let Some(stripped) = clean_str.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        canonical
    };
    if is_blocked_secret_path(&display_path) {
        return Err("Access blocked: protected credential or system path".to_string());
    }
    Ok(display_path)
}

fn entry_from_path(path: &Path) -> Option<LocalFsEntry> {
    let meta = fs::metadata(path).ok()?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string());
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Some(LocalFsEntry {
        name,
        path: path.to_string_lossy().to_string(),
        is_dir: meta.is_dir(),
        size: if meta.is_dir() { 0 } else { meta.len() },
        modified_ms,
    })
}

/// Lists available drives on Windows (e.g. `C:\`, `B:\`) or `/` on Unix.
#[tauri::command]
pub async fn local_list_drives() -> Result<Vec<String>, String> {
    run_blocking(|| {
        #[cfg(target_os = "windows")]
        {
            let mut drives = Vec::new();
            for letter in b'A'..=b'Z' {
                let root = format!("{}:\\", letter as char);
                if Path::new(&root).exists() {
                    drives.push(root);
                }
            }
            Ok(drives)
        }
        #[cfg(target_os = "macos")]
        {
            let mut roots = Vec::new();
            if let Ok(home) = std::env::var("HOME") {
                if Path::new(&home).exists() {
                    roots.push(home);
                }
            }
            if let Ok(entries) = fs::read_dir("/Volumes") {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_dir() {
                        roots.push(p.to_string_lossy().to_string());
                    }
                }
            }
            roots.push("/".to_string());
            Ok(roots)
        }
        #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
        {
            let mut roots = Vec::new();
            if let Ok(home) = std::env::var("HOME") {
                if Path::new(&home).exists() {
                    roots.push(home);
                }
            }
            for mount_base in ["/mnt", "/media", "/run/media"] {
                if let Ok(entries) = fs::read_dir(mount_base) {
                    for entry in entries.flatten() {
                        let p = entry.path();
                        if p.is_dir() {
                            roots.push(p.to_string_lossy().to_string());
                        }
                    }
                }
            }
            roots.push("/".to_string());
            Ok(roots)
        }
    })
    .await
}

/// Lists directories and files inside a local directory path (read-only, bounded).
#[tauri::command]
pub async fn local_list_dir(
    path: String,
    max_entries: Option<usize>,
) -> Result<LocalListDirResult, String> {
    run_blocking(move || {
        let dir = normalize_input_path(&path)?;
        if !dir.is_dir() {
            return Err(format!("Path is not a directory: {}", dir.display()));
        }
        let cap = max_entries
            .unwrap_or(DEFAULT_MAX_DIR_ENTRIES)
            .clamp(1, HARD_MAX_DIR_ENTRIES);

        let read_dir = fs::read_dir(&dir)
            .map_err(|e| format!("Failed to read directory '{}': {}", dir.display(), e))?;

        let mut all_entries: Vec<LocalFsEntry> = Vec::new();
        for item in read_dir.flatten() {
            let p = item.path();
            if is_blocked_secret_path(&p) {
                continue;
            }
            if let Some(entry) = entry_from_path(&p) {
                all_entries.push(entry);
            }
        }

        // Folders first, then alphabetical
        all_entries.sort_by(|a, b| {
            b.is_dir
                .cmp(&a.is_dir)
                .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
        });

        let total_entries = all_entries.len();
        let truncated = total_entries > cap;
        if truncated {
            all_entries.truncate(cap);
        }

        Ok(LocalListDirResult {
            path: dir.to_string_lossy().to_string(),
            entries: all_entries,
            truncated,
            total_entries,
        })
    })
    .await
}

/// Recursively searches a local drive or folder for file/folder names matching `query`.
#[tauri::command]
pub async fn local_search_files(
    root: String,
    query: String,
    max_results: Option<usize>,
    max_depth: Option<usize>,
) -> Result<LocalSearchResult, String> {
    run_blocking(move || {
        let root_path = normalize_input_path(&root)?;
        if !root_path.is_dir() {
            return Err(format!("Search root is not a directory: {}", root_path.display()));
        }
        let q = query.trim().to_ascii_lowercase();
        if q.is_empty() {
            return Err("Search query cannot be empty".to_string());
        }

        let cap = max_results
            .unwrap_or(DEFAULT_MAX_SEARCH_RESULTS)
            .clamp(1, HARD_MAX_SEARCH_RESULTS);
        let depth_cap = max_depth
            .unwrap_or(DEFAULT_MAX_SEARCH_DEPTH)
            .clamp(1, HARD_MAX_SEARCH_DEPTH);

        let mut matches: Vec<LocalFsEntry> = Vec::new();
        let mut queue: Vec<(PathBuf, usize)> = vec![(root_path.clone(), 0)];
        let mut scanned_dirs: usize = 0;
        let mut truncated = false;

        while let Some((curr_dir, depth)) = queue.pop() {
            if scanned_dirs >= MAX_VISITED_DIRS || matches.len() >= cap {
                truncated = true;
                break;
            }
            scanned_dirs += 1;

            let Ok(rd) = fs::read_dir(&curr_dir) else {
                continue;
            };
            for item in rd.flatten() {
                let p = item.path();
                if is_blocked_secret_path(&p) {
                    continue;
                }
                let name = item.file_name().to_string_lossy().to_string();
                let Ok(ft) = item.file_type() else {
                    continue;
                };
                // Never follow symlinks/junctions during recursive search (prevents loops & escape)
                if ft.is_symlink() {
                    continue;
                }
                let is_dir = ft.is_dir();

                if name.to_ascii_lowercase().contains(&q) {
                    if let Some(entry) = entry_from_path(&p) {
                        matches.push(entry);
                        if matches.len() >= cap {
                            truncated = true;
                            break;
                        }
                    }
                }

                if is_dir && depth < depth_cap && !should_skip_search_dir(&name) {
                    queue.push((p, depth + 1));
                }
            }
        }

        Ok(LocalSearchResult {
            root: root_path.to_string_lossy().to_string(),
            query,
            matches,
            truncated,
            scanned_dirs,
        })
    })
    .await
}

/// Reads a bounded UTF-8 text preview of a local file (rejects binaries and protected secrets).
#[tauri::command]
pub async fn local_read_file(
    path: String,
    max_bytes: Option<usize>,
) -> Result<LocalReadFileResult, String> {
    run_blocking(move || {
        let file_path = normalize_input_path(&path)?;
        if !file_path.is_file() {
            return Err(format!("Path is not a file: {}", file_path.display()));
        }
        let meta = fs::metadata(&file_path)
            .map_err(|e| format!("Failed to stat file '{}': {}", file_path.display(), e))?;
        let total_bytes = meta.len();
        let cap = max_bytes
            .unwrap_or(DEFAULT_MAX_READ_BYTES)
            .clamp(512, HARD_MAX_READ_BYTES);

        let mut file = fs::File::open(&file_path)
            .map_err(|e| format!("Failed to open file '{}': {}", file_path.display(), e))?;
        let mut buf = vec![0u8; (total_bytes as usize).min(cap)];
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Failed to read file '{}': {}", file_path.display(), e))?;
        buf.truncate(n);

        // Quick binary check (NUL byte in first 4 KB)
        if buf.iter().take(4096).any(|&b| b == 0) {
            return Err("Binary file cannot be displayed as text".to_string());
        }

        let content = String::from_utf8_lossy(&buf).to_string();
        let truncated = total_bytes > n as u64;

        Ok(LocalReadFileResult {
            path: file_path.to_string_lossy().to_string(),
            content,
            total_bytes,
            truncated,
        })
    })
    .await
}

/// Rejects executable / script file extensions so `local_open_file` can only open documents & media.
fn is_blocked_executable_ext(path: &Path) -> bool {
    let ext = match path.extension().and_then(|e| e.to_str()) {
        Some(e) => e.to_ascii_lowercase(),
        None => return false,
    };
    matches!(
        ext.as_str(),
        "exe"
            | "msi"
            | "bat"
            | "cmd"
            | "com"
            | "scr"
            | "ps1"
            | "psm1"
            | "vbs"
            | "vbe"
            | "jse"
            | "wsf"
            | "wsh"
            | "hta"
            | "reg"
            | "cpl"
            | "lnk"
            | "sh"
            | "command"
            | "app"
            | "dmg"
            | "pkg"
            | "dll"
            | "sys"
    )
}

/// Strips Windows verbatim `\\?\` prefix from canonicalized paths so Explorer / ShellExecute open cleanly.
fn clean_os_path(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        path.to_path_buf()
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBinaryFileResult {
    pub path: String,
    pub file_name: String,
    pub size: u64,
    pub base64: String,
}

const MAX_BINARY_SEND_BYTES: u64 = 25 * 1024 * 1024; // 25 MB safety cap for Telegram uploads

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

/// Reads a local file (e.g. PDF, image, doc) as base64 for safe bot upload.
/// Enforces the same secret-path denylist as `local_read_file` and a 25 MB size cap.
#[tauri::command]
pub async fn local_read_file_base64(path: String) -> Result<LocalBinaryFileResult, String> {
    run_blocking(move || {
        let target = normalize_input_path(&path)?;
        if !target.is_file() {
            return Err(format!("Path is not a file: {}", target.display()));
        }
        let meta = fs::metadata(&target)
            .map_err(|e| format!("Failed to read file metadata '{}': {}", target.display(), e))?;
        let size = meta.len();
        if size > MAX_BINARY_SEND_BYTES {
            return Err(format!(
                "File is too large to send ({:.1} MB). Limit is 25 MB.",
                size as f64 / (1024.0 * 1024.0)
            ));
        }
        let bytes = fs::read(&target)
            .map_err(|e| format!("Failed to read file '{}': {}", target.display(), e))?;
        let file_name = target
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file")
            .to_string();
        Ok(LocalBinaryFileResult {
            path: clean_os_path(&target).to_string_lossy().to_string(),
            file_name,
            size,
            base64: encode_base64(&bytes),
        })
    })
    .await
}

/// Opens a local document/file with the OS default application (strictly rejects secrets & executables).
#[tauri::command]
pub async fn local_open_file(path: String) -> Result<(), String> {
    run_blocking(move || {
        let target = normalize_input_path(&path)?;
        if is_blocked_executable_ext(&target) {
            return Err("Opening executable or script files is blocked for safety.".to_string());
        }
        let launch_path = clean_os_path(&target);
        open::that(&launch_path)
            .map_err(|e| format!("Failed to open '{}': {}", launch_path.display(), e))
    })
    .await
}

/// Reveals a local file or folder in the OS file manager (Windows Explorer / Finder / Files).
#[tauri::command]
pub async fn local_reveal_in_folder(path: String) -> Result<(), String> {
    run_blocking(move || {
        let target = normalize_input_path(&path)?;
        let launch_path = clean_os_path(&target);
        #[cfg(target_os = "windows")]
        {
            std::process::Command::new("explorer")
                .arg(format!("/select,{}", launch_path.display()))
                .spawn()
                .map_err(|e| format!("Failed to reveal '{}': {}", launch_path.display(), e))?;
            Ok(())
        }
        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .args(["-R", &launch_path.to_string_lossy()])
                .spawn()
                .map_err(|e| format!("Failed to reveal '{}': {}", launch_path.display(), e))?;
            Ok(())
        }
        #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
        {
            let dir = if launch_path.is_dir() {
                launch_path.as_path()
            } else {
                launch_path.parent().unwrap_or(launch_path.as_path())
            };
            open::that(dir).map_err(|e| format!("Failed to reveal '{}': {}", dir.display(), e))
        }
    })
    .await
}"