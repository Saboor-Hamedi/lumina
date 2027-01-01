//! OpenRouter OAuth 2.0 PKCE loopback login command.
//!
//! Opens the user's default browser to OpenRouter's authorization page,
//! listens on an ephemeral local loopback port for the redirect (via Lumina's
//! branded HTTPS callback relay when deployed, or `http://localhost:<port>/callback`
//! fallback), validates the CSRF `state` token, responds immediately so the
//! browser tab never hangs, refocuses Lumina, and exchanges the authorization
//! code for the user's personal OpenRouter API key.

use crate::commands::common::run_blocking;
use lumina_core::{
    build_openrouter_auth_url_for_callback, exchange_openrouter_code, generate_pkce_pair,
    generate_state_token, parse_callback_request_line, probe_openrouter_relay,
};
use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tauri::Manager;

const LOGIN_TIMEOUT_SECS: u64 = 180;
const DEFAULT_RELAY_CALLBACK_BASE: &str = "https://share.luminatabula.com/auth/openrouter";

static ACTIVE_LOGIN_SESSION: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenRouterOAuthResult {
    pub ok: bool,
    pub key: Option<String>,
    pub cancelled: bool,
    pub error: Option<String>,
}

enum CallbackOutcome {
    Code(String),
    Cancelled(String),
    Error(String),
}

fn open_browser_url(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        // Use rundll32 so `&` query parameters are never split by cmd.exe.
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|e| format!("Failed to open browser: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        open::that(url).map_err(|e| format!("Failed to open browser: {e}"))
    }
}

fn focus_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn drain_http_headers(reader: &mut BufReader<&TcpStream>) {
    let mut header_line = String::new();
    for _ in 0..64 {
        header_line.clear();
        match reader.read_line(&mut header_line) {
            Ok(0) => break,
            Ok(_) => {
                if header_line == "\r\n" || header_line == "\n" {
                    break;
                }
            }
            Err(_) => break,
        }
    }
}

fn send_html_response(stream: &mut TcpStream, status: &str, title: &str, subtitle: &str) {
    let body = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{title}</title>\
         <style>body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;\
         font-family:system-ui,-apple-system,sans-serif;background:#111318;color:#eef1f6;}}\
         .card{{max-width:420px;padding:28px 32px;border-radius:14px;background:#181b22;\
         border:1px solid rgba(255,255,255,0.08);text-align:center;box-shadow:0 12px 32px rgba(0,0,0,0.35);}}\
         .badge{{width:40px;height:40px;margin:0 auto 14px;border-radius:50%;display:flex;align-items:center;\
         justify-content:center;background:rgba(34,197,94,0.14);color:#22c55e;font-size:20px;}}\
         h1{{margin:0 0 8px;font-size:18px;font-weight:600;}}\
         p{{margin:0 0 18px;font-size:13.5px;color:#9aa3b2;line-height:1.5;}}\
         button{{padding:9px 18px;border-radius:8px;border:none;background:#8b5cf6;color:#fff;font-size:13px;font-weight:600;cursor:pointer;}}</style></head>\
         <body><div class=\"card\"><div class=\"badge\">&#10003;</div><h1>{title}</h1><p>{subtitle}</p>\
         <button type=\"button\" onclick=\"window.close()\">Close Tab</button></div>\
         <script>setTimeout(function(){{try{{window.close()}}catch(e){{}}}},1200);</script></body></html>"
    );
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
    // Graceful half-close so the browser receives the full HTML without a TCP RST.
    let _ = stream.shutdown(Shutdown::Write);
}

fn handle_callback_connection(
    mut stream: TcpStream,
    expected_state: String,
    tx: mpsc::Sender<CallbackOutcome>,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));

    let request_line = {
        let mut reader = BufReader::new(&stream);
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() || line.trim().is_empty() {
            return;
        }
        drain_http_headers(&mut reader);
        line
    };

    let trimmed = request_line.trim();
    if trimmed.starts_with("OPTIONS ") {
        let _ = stream.write_all(
            b"HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, OPTIONS\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        );
        let _ = stream.flush();
        let _ = stream.shutdown(Shutdown::Write);
        return;
    }

    let Ok(params) = parse_callback_request_line(trimmed) else {
        send_html_response(
            &mut stream,
            "400 Bad Request",
            "Invalid request",
            "Please restart sign-in from Brinsharp.",
        );
        return;
    };

    // Ignore stray browser requests such as /favicon.ico.
    if params.path != "/callback" {
        let _ = stream.write_all(
            b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        );
        let _ = stream.flush();
        return;
    }

    if params.state.as_deref() != Some(expected_state.as_str()) {
        send_html_response(
            &mut stream,
            "400 Bad Request",
            "Sign-in verification failed",
            "State token mismatch. Please close this tab and try again from Brinsharp.",
        );
        let _ = tx.send(CallbackOutcome::Error(
            "OpenRouter sign-in state verification failed".to_string(),
        ));
        return;
    }

    if let Some(err) = params.error {
        send_html_response(
            &mut stream,
            "200 OK",
            "Sign-in cancelled",
            "You can close this tab and return to Brinsharp.",
        );
        let _ = tx.send(CallbackOutcome::Cancelled(format!(
            "OpenRouter returned error: {err}"
        )));
        return;
    }

    let Some(code) = params.code else {
        send_html_response(
            &mut stream,
            "400 Bad Request",
            "Missing authorization code",
            "Please close this tab and try signing in again from Brinsharp.",
        );
        let _ = tx.send(CallbackOutcome::Error(
            "OpenRouter callback did not contain a code".to_string(),
        ));
        return;
    };

    // Respond immediately (<1ms) BEFORE running the HTTPS token exchange so the
    // browser tab finishes loading instantaneously instead of spinning.
    send_html_response(
        &mut stream,
        "200 OK",
        "Connected to Brinsharp",
        "OpenRouter is now linked to your Brinsharp AI assistant. You can close this tab.",
    );
    let _ = tx.send(CallbackOutcome::Code(code));
}

fn resolve_callback_url(port: u16, state: &str) -> String {
    let relay_base = std::env::var("LUMINA_OPENROUTER_CALLBACK_BASE")
        .ok()
        .map(|v| v.trim().trim_end_matches('/').to_string())
        .filter(|v| v.starts_with("https://"))
        .unwrap_or_else(|| DEFAULT_RELAY_CALLBACK_BASE.to_string());

    if probe_openrouter_relay(&relay_base) {
        format!("{relay_base}?port={port}&state={state}")
    } else {
        format!("http://localhost:{port}/callback?state={state}")
    }
}

fn run_openrouter_oauth_login(app: tauri::AppHandle) -> OpenRouterOAuthResult {
    let session_id = ACTIVE_LOGIN_SESSION.fetch_add(1, Ordering::SeqCst) + 1;

    let pkce = match generate_pkce_pair() {
        Ok(p) => p,
        Err(e) => {
            return OpenRouterOAuthResult {
                ok: false,
                key: None,
                cancelled: false,
                error: Some(e),
            }
        }
    };
    let expected_state = match generate_state_token() {
        Ok(s) => s,
        Err(e) => {
            return OpenRouterOAuthResult {
                ok: false,
                key: None,
                cancelled: false,
                error: Some(e),
            }
        }
    };

    let listener = match TcpListener::bind("127.0.0.1:0") {
        Ok(l) => l,
        Err(e) => {
            return OpenRouterOAuthResult {
                ok: false,
                key: None,
                cancelled: false,
                error: Some(format!("Failed to start local sign-in listener: {e}")),
            }
        }
    };

    let port = match listener.local_addr() {
        Ok(addr) => addr.port(),
        Err(e) => {
            return OpenRouterOAuthResult {
                ok: false,
                key: None,
                cancelled: false,
                error: Some(format!("Failed to read local listener port: {e}")),
            }
        }
    };

    if let Err(e) = listener.set_nonblocking(true) {
        return OpenRouterOAuthResult {
            ok: false,
            key: None,
            cancelled: false,
            error: Some(format!("Failed to configure sign-in listener: {e}")),
        };
    }

    let callback_url = resolve_callback_url(port, &expected_state);
    let auth_url = match build_openrouter_auth_url_for_callback(&callback_url, &pkce.challenge) {
        Ok(u) => u,
        Err(e) => {
            return OpenRouterOAuthResult {
                ok: false,
                key: None,
                cancelled: false,
                error: Some(e),
            }
        }
    };

    if let Err(e) = open_browser_url(&auth_url) {
        return OpenRouterOAuthResult {
            ok: false,
            key: None,
            cancelled: false,
            error: Some(e),
        };
    }

    let (tx, rx) = mpsc::channel::<CallbackOutcome>();
    let deadline = Instant::now() + Duration::from_secs(LOGIN_TIMEOUT_SECS);
    let mut outcome: Option<CallbackOutcome> = None;

    while Instant::now() < deadline {
        if ACTIVE_LOGIN_SESSION.load(Ordering::SeqCst) != session_id {
            return OpenRouterOAuthResult {
                ok: false,
                key: None,
                cancelled: true,
                error: None,
            };
        }

        if let Ok(received) = rx.try_recv() {
            outcome = Some(received);
            break;
        }

        match listener.accept() {
            Ok((stream, _)) => {
                // Handle each socket on a short-lived thread so Chromium's idle speculative
                // preconnect sockets NEVER stall the accept loop waiting for a read timeout.
                let state_clone = expected_state.clone();
                let tx_clone = tx.clone();
                std::thread::spawn(move || {
                    handle_callback_connection(stream, state_clone, tx_clone);
                });
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                match rx.recv_timeout(Duration::from_millis(60)) {
                    Ok(received) => {
                        outcome = Some(received);
                        break;
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
            }
            Err(e) => {
                return OpenRouterOAuthResult {
                    ok: false,
                    key: None,
                    cancelled: false,
                    error: Some(format!("Sign-in listener error: {e}")),
                };
            }
        }
    }

    drop(listener);

    let Some(outcome) = outcome else {
        return OpenRouterOAuthResult {
            ok: false,
            key: None,
            cancelled: false,
            error: Some("Sign-in timed out. Please try again.".to_string()),
        };
    };

    match outcome {
        CallbackOutcome::Cancelled(err) => OpenRouterOAuthResult {
            ok: false,
            key: None,
            cancelled: true,
            error: Some(err),
        },
        CallbackOutcome::Error(err) => OpenRouterOAuthResult {
            ok: false,
            key: None,
            cancelled: false,
            error: Some(err),
        },
        CallbackOutcome::Code(code) => {
            focus_main_window(&app);
            match exchange_openrouter_code(&code, &pkce.verifier) {
                Ok(key) => OpenRouterOAuthResult {
                    ok: true,
                    key: Some(key),
                    cancelled: false,
                    error: None,
                },
                Err(err) => OpenRouterOAuthResult {
                    ok: false,
                    key: None,
                    cancelled: false,
                    error: Some(err),
                },
            }
        }
    }
}

#[tauri::command]
pub async fn openrouter_oauth_login(app: tauri::AppHandle) -> Result<OpenRouterOAuthResult, String> {
    run_blocking(move || Ok(run_openrouter_oauth_login(app))).await
}

#[tauri::command]
pub async fn openrouter_oauth_cancel() -> Result<bool, String> {
    ACTIVE_LOGIN_SESSION.fetch_add(1, Ordering::SeqCst);
    Ok(true)
}
