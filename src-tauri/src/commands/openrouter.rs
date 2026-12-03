//! OpenRouter OAuth 2.0 PKCE loopback login command.
//!
//! Opens the user's default browser to OpenRouter's authorization page,
//! listens briefly on an ephemeral `127.0.0.1` loopback port for the redirect,
//! validates the CSRF `state` token, and exchanges the authorization code for
//! the user's personal OpenRouter API key.

use crate::commands::common::run_blocking;
use lumina_core::{
    build_openrouter_auth_url, exchange_openrouter_code, generate_pkce_pair, generate_state_token,
    parse_callback_request_line,
};
use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

const LOGIN_TIMEOUT_SECS: u64 = 180;

static ACTIVE_LOGIN_SESSION: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenRouterOAuthResult {
    pub ok: bool,
    pub key: Option<String>,
    pub cancelled: bool,
    pub error: Option<String>,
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
         p{{margin:0;font-size:13.5px;color:#9aa3b2;line-height:1.5;}}</style></head>\
         <body><div class=\"card\"><div class=\"badge\">&#10003;</div><h1>{title}</h1><p>{subtitle}</p></div>\
         <script>setTimeout(function(){{try{{window.close()}}catch(e){{}}}},1800);</script></body></html>"
    );
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
    // Graceful half-close so the browser receives the full HTML without a TCP RST.
    let _ = stream.shutdown(Shutdown::Write);
    std::thread::sleep(Duration::from_millis(150));
}

fn run_openrouter_oauth_login() -> OpenRouterOAuthResult {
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

    let auth_url = match build_openrouter_auth_url(port, &expected_state, &pkce.challenge) {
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

    let deadline = Instant::now() + Duration::from_secs(LOGIN_TIMEOUT_SECS);
    while Instant::now() < deadline {
        if ACTIVE_LOGIN_SESSION.load(Ordering::SeqCst) != session_id {
            return OpenRouterOAuthResult {
                ok: false,
                key: None,
                cancelled: true,
                error: None,
            };
        }

        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let request_line = {
                    let mut reader = BufReader::new(&stream);
                    let mut line = String::new();
                    if reader.read_line(&mut line).is_err() {
                        continue;
                    }
                    // Drain all remaining HTTP headers before responding so closing
                    // the socket never triggers a TCP RST (ERR_CONNECTION_RESET).
                    drain_http_headers(&mut reader);
                    line
                };

                let Ok(params) = parse_callback_request_line(request_line.trim()) else {
                    send_html_response(
                        &mut stream,
                        "400 Bad Request",
                        "Invalid request",
                        "Please restart sign-in from Lumina.",
                    );
                    continue;
                };

                // Ignore stray browser requests such as /favicon.ico.
                if params.path != "/callback" {
                    let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    continue;
                }

                if params.state.as_deref() != Some(expected_state.as_str()) {
                    send_html_response(
                        &mut stream,
                        "400 Bad Request",
                        "Sign-in verification failed",
                        "State token mismatch. Please close this tab and try again from Lumina.",
                    );
                    return OpenRouterOAuthResult {
                        ok: false,
                        key: None,
                        cancelled: false,
                        error: Some("OpenRouter sign-in state verification failed".to_string()),
                    };
                }

                if let Some(err) = params.error {
                    send_html_response(
                        &mut stream,
                        "200 OK",
                        "Sign-in cancelled",
                        "You can close this tab and return to Lumina.",
                    );
                    return OpenRouterOAuthResult {
                        ok: false,
                        key: None,
                        cancelled: true,
                        error: Some(format!("OpenRouter returned error: {err}")),
                    };
                }

                let Some(code) = params.code else {
                    send_html_response(
                        &mut stream,
                        "400 Bad Request",
                        "Missing authorization code",
                        "Please close this tab and try signing in again from Lumina.",
                    );
                    return OpenRouterOAuthResult {
                        ok: false,
                        key: None,
                        cancelled: false,
                        error: Some("OpenRouter callback did not contain a code".to_string()),
                    };
                };

                match exchange_openrouter_code(&code, &pkce.verifier) {
                    Ok(key) => {
                        send_html_response(
                            &mut stream,
                            "200 OK",
                            "Connected to Lumina",
                            "OpenRouter is now linked to your Lumina AI assistant. You can close this tab.",
                        );
                        return OpenRouterOAuthResult {
                            ok: true,
                            key: Some(key),
                            cancelled: false,
                            error: None,
                        };
                    }
                    Err(err) => {
                        send_html_response(
                            &mut stream,
                            "502 Bad Gateway",
                            "Could not finish sign-in",
                            "Please close this tab and try again from Lumina.",
                        );
                        return OpenRouterOAuthResult {
                            ok: false,
                            key: None,
                            cancelled: false,
                            error: Some(err),
                        };
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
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

    OpenRouterOAuthResult {
        ok: false,
        key: None,
        cancelled: false,
        error: Some("Sign-in timed out. Please try again.".to_string()),
    }
}

#[tauri::command]
pub async fn openrouter_oauth_login() -> Result<OpenRouterOAuthResult, String> {
    run_blocking(|| Ok(run_openrouter_oauth_login())).await
}

#[tauri::command]
pub async fn openrouter_oauth_cancel() -> Result<bool, String> {
    ACTIVE_LOGIN_SESSION.fetch_add(1, Ordering::SeqCst);
    Ok(true)
}
