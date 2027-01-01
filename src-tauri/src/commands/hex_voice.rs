//! Isolated, optional local Hex (anomalyco/hex) voice-dictation backend.
//!
//! All Lumina-managed Hex binaries, downloaded speech models, and caches live strictly
//! inside `<app_data_dir>/lumina-hex/`. Uninstalling deletes ONLY that directory so:
//! - Zero stale packages or models remain in Lumina's app data.
//! - Any pre-existing global Hex installation on the user's machine is never touched.

use super::common::{get_app_data_dir, now_epoch_ms, run_blocking};
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const HEX_DIR_NAME: &str = "lumina-hex";
const HEX_GITHUB_LATEST_API: &str = "https://api.github.com/repos/anomalyco/hex/releases/latest";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HexVoiceStatus {
    pub installed: bool,
    pub managed: bool,
    pub system_found: bool,
    pub binary_path: Option<String>,
    pub install_dir: String,
    pub size_bytes: u64,
    pub version: Option<String>,
}

fn hex_root_dir() -> PathBuf {
    get_app_data_dir().join(HEX_DIR_NAME)
}

fn hex_data_dir() -> PathBuf {
    hex_root_dir().join("data")
}

fn hex_managed_binary_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        hex_root_dir().join("bin").join("hex.exe")
    }
    #[cfg(not(target_os = "windows"))]
    {
        hex_root_dir().join("bin").join("hex")
    }
}

fn new_hidden_command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn new_hidden_command_str(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn dir_size_bytes(path: &Path) -> u64 {
    if !path.exists() {
        return 0;
    }
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    let mut total = 0u64;
    for entry in entries.flatten() {
        let p = entry.path();
        if let Ok(meta) = entry.metadata() {
            if meta.is_dir() {
                total = total.saturating_add(dir_size_bytes(&p));
            } else {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

fn find_system_hex_binary() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let candidate = PathBuf::from(appdata).join("hex").join("bin").join("hex.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        if let Ok(out) = new_hidden_command_str("where").arg("hex").output() {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                for line in text.lines() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        let p = PathBuf::from(trimmed);
                        if p.is_file() && !p.starts_with(hex_root_dir()) {
                            return Some(p);
                        }
                    }
                }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(out) = new_hidden_command_str("which").arg("hex").output() {
            if out.status.success() {
                let line = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !line.is_empty() {
                    let p = PathBuf::from(line);
                    if p.is_file() && !p.starts_with(hex_root_dir()) {
                        return Some(p);
                    }
                }
            }
        }
    }
    None
}

fn read_hex_version(bin: &Path, is_managed: bool) -> Option<String> {
    let mut cmd = new_hidden_command(bin);
    if is_managed {
        apply_managed_env(&mut cmd);
    }
    let out = cmd.arg("--version").output().ok()?;
    if !out.status.success() {
        return None;
    }
    let v = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if v.is_empty() {
        None
    } else {
        Some(v.lines().next().unwrap_or(&v).trim().to_string())
    }
}

fn apply_managed_env(cmd: &mut Command) {
    let data = hex_data_dir();
    let cache = hex_root_dir().join("cache");
    let config = hex_root_dir().join("config");
    let _ = fs::create_dir_all(&data);
    let _ = fs::create_dir_all(&cache);
    let _ = fs::create_dir_all(&config);
    cmd.env("HEX_HOME", &data);
    cmd.env("XDG_DATA_HOME", &data);
    cmd.env("XDG_CACHE_HOME", &cache);
    cmd.env("XDG_CONFIG_HOME", &config);
}

fn compute_hex_status() -> HexVoiceStatus {
    let root = hex_root_dir();
    let managed_bin = hex_managed_binary_path();
    let managed_exists = managed_bin.is_file();
    let system_bin = find_system_hex_binary();
    let system_found = system_bin.is_some();

    let (installed, managed, chosen) = if managed_exists {
        (true, true, Some(managed_bin))
    } else if let Some(sys) = system_bin {
        (true, false, Some(sys))
    } else {
        (false, false, None)
    };

    let version = chosen
        .as_deref()
        .and_then(|p| read_hex_version(p, managed));
    let size_bytes = if root.exists() {
        dir_size_bytes(&root)
    } else {
        0
    };

    HexVoiceStatus {
        installed,
        managed,
        system_found,
        binary_path: chosen.map(|p| p.to_string_lossy().to_string()),
        install_dir: root.to_string_lossy().to_string(),
        size_bytes,
        version,
    }
}

fn select_release_asset_url(release: &Value) -> Result<(String, String, u64), String> {
    let assets = release
        .get("assets")
        .and_then(|a| a.as_array())
        .ok_or_else(|| "GitHub release metadata contained no downloadable assets.".to_string())?;

    let (os_key, arch_key, forbid) = if cfg!(target_os = "windows") {
        let arch = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x64"
        };
        ("windows", arch, "setup")
    } else if cfg!(target_os = "macos") {
        let arch = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x64"
        };
        ("darwin", arch, "dmg")
    } else {
        let arch = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x64"
        };
        ("linux", arch, "appimage")
    };

    for asset in assets {
        let name = asset
            .get("name")
            .and_then(|n| n.as_str())
            .unwrap_or("")
            .to_lowercase();
        let url = asset
            .get("browser_download_url")
            .and_then(|u| u.as_str())
            .unwrap_or("");
        let size = asset
            .get("size")
            .and_then(|s| s.as_u64())
            .unwrap_or(0);
        if url.is_empty() || name.ends_with(".sha256") || name.ends_with(".sig") {
            continue;
        }
        if name.contains(os_key) && name.contains(arch_key) && !name.contains(forbid) {
            if cfg!(target_os = "windows") && name.ends_with(".exe") {
                return Ok((name, url.to_string(), size));
            }
            if !cfg!(target_os = "windows") {
                return Ok((name, url.to_string(), size));
            }
        }
    }

    Err(format!(
        "No compatible Hex binary found for {os_key}-{arch_key} in the latest release."
    ))
}

#[tauri::command]
pub async fn hex_voice_status() -> Result<HexVoiceStatus, String> {
    run_blocking(|| Ok(compute_hex_status())).await
}

#[tauri::command]
pub async fn hex_voice_install(app: AppHandle) -> Result<HexVoiceStatus, String> {
    run_blocking(move || {
        let _ = app.emit("hex-voice-progress", serde_json::json!({
            "stage": "fetching",
            "message": "Checking latest Hex release..."
        }));

        let curl_meta = new_hidden_command_str("curl")
            .args([
                "-fsSL",
                "-H",
                "User-Agent: Brinsharp-Desktop",
                "-H",
                "Accept: application/vnd.github+json",
                "--connect-timeout",
                "15",
                "--max-time",
                "30",
                HEX_GITHUB_LATEST_API,
            ])
            .output()
            .map_err(|e| format!("Failed to run curl to check Hex releases: {e}"))?;

        if !curl_meta.status.success() {
            let err = String::from_utf8_lossy(&curl_meta.stderr).trim().to_string();
            return Err(format!(
                "Could not fetch Hex release metadata. Check your internet connection. {}",
                err
            ));
        }

        let release: Value = serde_json::from_slice(&curl_meta.stdout)
            .map_err(|e| format!("Invalid Hex release metadata: {e}"))?;
        let (asset_name, download_url, total_bytes) = select_release_asset_url(&release)?;

        let managed_bin = hex_managed_binary_path();
        let bin_dir = managed_bin
            .parent()
            .ok_or_else(|| "Invalid Hex install path".to_string())?;
        fs::create_dir_all(bin_dir)
            .map_err(|e| format!("Could not create Brinsharp Hex directory: {e}"))?;
        let _ = fs::create_dir_all(hex_data_dir());

        let tmp_path = bin_dir.join(format!("download-{}.tmp", now_epoch_ms()));

        let _ = app.emit("hex-voice-progress", serde_json::json!({
            "stage": "downloading",
            "percent": 0,
            "downloadedBytes": 0,
            "totalBytes": total_bytes,
            "message": format!("Downloading {asset_name}... 0%")
        }));

        let mut child = new_hidden_command_str("curl")
            .args([
                "-fsSL",
                "-H",
                "User-Agent: Brinsharp-Desktop",
                "--connect-timeout",
                "20",
                "--max-time",
                "300",
                "--retry",
                "2",
                "-o",
                &tmp_path.to_string_lossy(),
                &download_url,
            ])
            .spawn()
            .map_err(|e| format!("Failed to start Hex download: {e}"))?;

        let exit_status = loop {
            if let Some(status) = child
                .try_wait()
                .map_err(|e| format!("Failed waiting for Hex download: {e}"))?
            {
                break status;
            }
            let downloaded = fs::metadata(&tmp_path).map(|m| m.len()).unwrap_or(0);
            let percent = if total_bytes > 0 {
                ((downloaded.saturating_mul(100)) / total_bytes).min(99)
            } else {
                0
            };
            let dl_mb = downloaded as f64 / (1024.0 * 1024.0);
            let msg = if total_bytes > 0 {
                let total_mb = total_bytes as f64 / (1024.0 * 1024.0);
                format!("Downloading... {percent}% ({dl_mb:.1} / {total_mb:.1} MB)")
            } else {
                format!("Downloading... ({dl_mb:.1} MB)")
            };
            let _ = app.emit("hex-voice-progress", serde_json::json!({
                "stage": "downloading",
                "percent": percent,
                "downloadedBytes": downloaded,
                "totalBytes": total_bytes,
                "message": msg
            }));
            std::thread::sleep(std::time::Duration::from_millis(250));
        };

        if !exit_status.success() {
            let _ = fs::remove_file(&tmp_path);
            return Err("Hex download failed. Check your connection and try again.".to_string());
        }

        let _ = app.emit("hex-voice-progress", serde_json::json!({
            "stage": "downloading",
            "percent": 100,
            "downloadedBytes": total_bytes,
            "totalBytes": total_bytes,
            "message": "Downloading... 100%"
        }));

        let meta = fs::metadata(&tmp_path)
            .map_err(|e| format!("Downloaded Hex file missing: {e}"))?;
        if meta.len() < 1024 {
            let _ = fs::remove_file(&tmp_path);
            return Err("Downloaded Hex file was unexpectedly empty.".to_string());
        }

        #[cfg(not(target_os = "windows"))]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut perms = meta.permissions();
            perms.set_mode(0o755);
            let _ = fs::set_permissions(&tmp_path, perms);
        }

        if managed_bin.exists() {
            let _ = fs::remove_file(&managed_bin);
        }
        fs::rename(&tmp_path, &managed_bin)
            .map_err(|e| {
                let _ = fs::remove_file(&tmp_path);
                format!("Failed to finalize Hex binary: {e}")
            })?;

        let _ = app.emit("hex-voice-progress", serde_json::json!({
            "stage": "ready",
            "message": "Hex is installed and isolated inside Brinsharp."
        }));

        Ok(compute_hex_status())
    })
    .await
}

#[tauri::command]
pub async fn hex_voice_uninstall() -> Result<HexVoiceStatus, String> {
    run_blocking(|| {
        let root = hex_root_dir();
        if root.exists() {
            fs::remove_dir_all(&root)
                .map_err(|e| format!("Failed to remove Brinsharp Hex files: {e}"))?;
        }
        // Best-effort cleanup of any leftover Lumina Hex temp audio files
        if let Ok(entries) = fs::read_dir(std::env::temp_dir()) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with("lumina-hex-") && name.ends_with(".wav") {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
        Ok(compute_hex_status())
    })
    .await
}

#[tauri::command]
pub async fn hex_voice_transcribe(wav_bytes: Vec<u8>) -> Result<String, String> {
    if wav_bytes.is_empty() {
        return Err("NO_SPEECH_DETECTED".to_string());
    }

    run_blocking(move || {
        let status = compute_hex_status();
        let bin = status
            .binary_path
            .map(PathBuf::from)
            .ok_or_else(|| "HEX_NOT_INSTALLED".to_string())?;

        let tmp_wav = std::env::temp_dir().join(format!(
            "lumina-hex-{}-{}.wav",
            std::process::id(),
            now_epoch_ms()
        ));

        fs::write(&tmp_wav, &wav_bytes)
            .map_err(|e| format!("Failed to write temp audio file: {e}"))?;

        let mut cmd = new_hidden_command(&bin);
        if status.managed {
            apply_managed_env(&mut cmd);
        }
        cmd.arg("transcribe").arg(&tmp_wav);

        let result = cmd.output();
        let _ = fs::remove_file(&tmp_wav);

        let output = result.map_err(|e| format!("Failed to launch Hex: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let detail = if !stderr.is_empty() { stderr } else { stdout };
            return Err(format!("Hex transcription failed: {detail}"));
        }

        let transcript = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(transcript)
    })
    .await
}
