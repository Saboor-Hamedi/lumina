//! OpenRouter OAuth 2.0 PKCE (S256) helpers.
//!
//! Pure, side-effect-free PKCE generation, auth URL construction, loopback
//! callback parsing, and authorization-code exchange against
//! `https://openrouter.ai/api/v1/auth/keys`.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::Read;
use std::time::Duration;

const OPENROUTER_AUTH_BASE: &str = "https://openrouter.ai/auth";
const OPENROUTER_KEY_EXCHANGE_URL: &str = "https://openrouter.ai/api/v1/auth/keys";
const MAX_AUTH_RESPONSE_BYTES: u64 = 256 * 1024;

#[derive(Debug, Clone)]
pub struct PkcePair {
    pub verifier: String,
    pub challenge: String,
}

fn fill_random_bytes(buf: &mut [u8]) -> Result<(), String> {
    getrandom::fill(buf).map_err(|e| format!("OS random generator failed: {e}"))
}

/// Generate a cryptographically random PKCE verifier and S256 challenge.
pub fn generate_pkce_pair() -> Result<PkcePair, String> {
    let mut raw = [0u8; 32];
    fill_random_bytes(&mut raw)?;
    let verifier = URL_SAFE_NO_PAD.encode(raw);
    let challenge = compute_s256_challenge(&verifier);
    Ok(PkcePair {
        verifier,
        challenge,
    })
}

/// Compute `BASE64URL_NOPAD(SHA256(verifier))`.
pub fn compute_s256_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

/// Generate a random 128-bit hex CSRF state token for the loopback callback.
pub fn generate_state_token() -> Result<String, String> {
    let mut raw = [0u8; 16];
    fill_random_bytes(&mut raw)?;
    Ok(hex::encode(raw))
}

/// Build the OpenRouter browser authorization URL pointing back to `127.0.0.1:<port>/callback`.
pub fn build_openrouter_auth_url(
    callback_port: u16,
    state: &str,
    code_challenge: &str,
) -> Result<String, String> {
    let callback_url = format!("http://127.0.0.1:{callback_port}/callback?state={state}");
    build_openrouter_auth_url_for_callback(&callback_url, code_challenge)
}

/// Build the OpenRouter browser authorization URL using a custom callback URL
/// (e.g. a branded HTTPS relay `https://share.luminatabula.com/auth/openrouter?port=...&state=...`
/// or `http://localhost:<port>/callback?state=...`).
pub fn build_openrouter_auth_url_for_callback(
    callback_url: &str,
    code_challenge: &str,
) -> Result<String, String> {
    let mut url = reqwest::Url::parse(OPENROUTER_AUTH_BASE)
        .map_err(|e| format!("Failed to build OpenRouter auth URL: {e}"))?;
    url.query_pairs_mut()
        .append_pair("callback_url", callback_url)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256");
    Ok(url.to_string())
}

/// Checks quickly (1.2s timeout) whether the branded HTTPS OAuth callback relay
/// (e.g. `https://share.luminatabula.com/auth/openrouter`) is deployed and reachable.
pub fn probe_openrouter_relay(relay_base: &str) -> bool {
    let ping_url = if relay_base.contains('?') {
        format!("{relay_base}&ping=1")
    } else {
        format!("{relay_base}?ping=1")
    };
    let Ok(client) = reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_millis(900))
        .timeout(Duration::from_millis(1200))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Lumina-Desktop/1.0")
        .build()
    else {
        return false;
    };
    client
        .get(&ping_url)
        .send()
        .map(|r| r.status().is_success())
        .unwrap_or(false)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CallbackParams {
    pub path: String,
    pub code: Option<String>,
    pub state: Option<String>,
    pub error: Option<String>,
}

/// Parse an HTTP/1.1 request line (e.g. `GET /callback?state=abc&code=xyz HTTP/1.1`)
/// into its path and decoded query parameters.
pub fn parse_callback_request_line(request_line: &str) -> Result<CallbackParams, String> {
    let mut parts = request_line.split_whitespace();
    let method = parts
        .next()
        .ok_or_else(|| "Empty HTTP request line".to_string())?;
    if method != "GET" {
        return Err(format!("Unsupported HTTP method: {method}"));
    }
    let target = parts
        .next()
        .ok_or_else(|| "Missing request target".to_string())?;

    let dummy_base = format!("http://127.0.0.1{target}");
    let parsed = reqwest::Url::parse(&dummy_base)
        .map_err(|e| format!("Malformed callback URL: {e}"))?;

    let params: HashMap<String, String> = parsed
        .query_pairs()
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();

    Ok(CallbackParams {
        path: parsed.path().to_string(),
        code: params.get("code").cloned().filter(|s| !s.trim().is_empty()),
        state: params
            .get("state")
            .cloned()
            .filter(|s| !s.trim().is_empty()),
        error: params
            .get("error")
            .cloned()
            .filter(|s| !s.trim().is_empty()),
    })
}

/// Exchange an OpenRouter OAuth authorization `code` + PKCE `code_verifier`
/// for the user's personal OpenRouter API key.
pub fn exchange_openrouter_code(code: &str, code_verifier: &str) -> Result<String, String> {
    let trimmed_code = code.trim();
    if trimmed_code.is_empty() {
        return Err("Missing authorization code from OpenRouter".to_string());
    }

    let client = reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Lumina-Desktop/1.0")
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))?;

    let payload = json!({
        "code": trimmed_code,
        "code_verifier": code_verifier,
        "code_challenge_method": "S256"
    });

    let resp = client
        .post(OPENROUTER_KEY_EXCHANGE_URL)
        .header("Content-Type", "application/json")
        .json(&payload)
        .send()
        .map_err(|e| format!("OpenRouter token exchange failed: {e}"))?;

    let status = resp.status();
    let mut raw_buf = Vec::new();
    resp.take(MAX_AUTH_RESPONSE_BYTES + 1)
        .read_to_end(&mut raw_buf)
        .map_err(|e| format!("Failed to read OpenRouter response: {e}"))?;

    if raw_buf.len() as u64 > MAX_AUTH_RESPONSE_BYTES {
        return Err("OpenRouter auth response exceeded maximum allowed size".to_string());
    }

    let body_text = String::from_utf8_lossy(&raw_buf);
    if !status.is_success() {
        let preview: String = body_text.chars().take(240).collect();
        return Err(format!("OpenRouter auth failed ({status}): {preview}"));
    }

    let parsed: serde_json::Value = serde_json::from_str(&body_text)
        .map_err(|e| format!("Invalid JSON from OpenRouter auth endpoint: {e}"))?;

    let key = parsed
        .get("key")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "OpenRouter response did not include an API key".to_string())?;

    Ok(key.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pkce_s256_generation() {
        let pair = generate_pkce_pair().unwrap();
        assert!(pair.verifier.len() >= 43);
        assert_eq!(pair.challenge, compute_s256_challenge(&pair.verifier));
        assert!(!pair.challenge.contains('='));
        assert!(!pair.challenge.contains('+'));
        assert!(!pair.challenge.contains('/'));
    }

    #[test]
    fn test_build_auth_url_and_parse_callback() {
        let state = generate_state_token().unwrap();
        assert_eq!(state.len(), 32);

        let url = build_openrouter_auth_url(45123, &state, "challenge_123").unwrap();
        assert!(url.starts_with("https://openrouter.ai/auth?"));
        assert!(url.contains("code_challenge=challenge_123"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("127.0.0.1%3A45123%2Fcallback"));

        let parsed = parse_callback_request_line(&format!(
            "GET /callback?state={state}&code=auth_code_xyz HTTP/1.1"
        ))
        .unwrap();
        assert_eq!(parsed.path, "/callback");
        assert_eq!(parsed.state.as_deref(), Some(state.as_str()));
        assert_eq!(parsed.code.as_deref(), Some("auth_code_xyz"));
        assert_eq!(parsed.error, None);
    }

    #[test]
    fn test_parse_callback_rejects_non_get() {
        assert!(parse_callback_request_line("POST /callback?code=1 HTTP/1.1").is_err());
    }
}
