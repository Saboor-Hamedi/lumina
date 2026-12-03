//! Streamable HTTP JSON-RPC helper for MCP Client connections.
//!
//! Supports both standard `application/json` responses and `text/event-stream`
//! (SSE) responses as specified by the MCP Streamable HTTP transport.

use serde_json::Value;
use std::collections::HashMap;
use std::io::Read;
use std::time::Duration;

/// Maximum response body size read from a remote MCP HTTP server (4 MiB).
const MAX_MCP_HTTP_BODY_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct McpHttpResponse {
    pub body: Value,
    pub session_id: Option<String>,
}

fn validate_mcp_http_url(url: &str) -> Result<reqwest::Url, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("MCP HTTP URL must not be empty".to_string());
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err("MCP HTTP URL must not contain control characters".to_string());
    }
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|e| format!("Invalid MCP HTTP URL: {e}"))?;
    match parsed.scheme() {
        "http" | "https" => {}
        other => {
            return Err(format!(
                "MCP HTTP URL must use http:// or https:// (got '{other}://')"
            ));
        }
    }
    if parsed.host_str().is_none() {
        return Err("MCP HTTP URL must include a valid host".to_string());
    }
    Ok(parsed)
}

fn validate_custom_header(key: &str, value: &str) -> Result<(), String> {
    let trimmed_key = key.trim();
    if trimmed_key.is_empty() {
        return Err("Header name must not be empty".to_string());
    }
    if trimmed_key
        .chars()
        .any(|c| c.is_control() || c.is_whitespace() || c == ':')
    {
        return Err(format!("Invalid HTTP header name: '{trimmed_key}'"));
    }
    if value.chars().any(|c| c == '\r' || c == '\n' || c == '\0') {
        return Err(format!(
            "HTTP header '{trimmed_key}' contains invalid control characters"
        ));
    }
    let lower = trimmed_key.to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "host" | "content-length" | "transfer-encoding" | "connection" | "content-type" | "accept"
    ) {
        return Err(format!(
            "HTTP header '{trimmed_key}' is managed automatically and cannot be overridden"
        ));
    }
    Ok(())
}

fn parse_sse_json_rpc(text: &str) -> Result<Value, String> {
    let mut last_json: Option<Value> = None;
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(data) = trimmed.strip_prefix("data:") {
            let data_str = data.trim();
            if data_str.is_empty() || data_str == "[DONE]" {
                continue;
            }
            if let Ok(parsed) = serde_json::from_str::<Value>(data_str) {
                if parsed.get("result").is_some() || parsed.get("error").is_some() {
                    last_json = Some(parsed);
                } else if last_json.is_none() {
                    last_json = Some(parsed);
                }
            }
        }
    }
    last_json.ok_or_else(|| "No JSON-RPC payload found in SSE stream".to_string())
}

/// Send a JSON-RPC 2.0 POST request to an MCP Streamable HTTP endpoint.
pub fn mcp_http_post_json(
    url: &str,
    payload: &Value,
    headers: &HashMap<String, String>,
    session_id: Option<&str>,
    timeout_secs: u64,
) -> Result<McpHttpResponse, String> {
    let parsed_url = validate_mcp_http_url(url)?;

    for (k, v) in headers {
        let key = k.trim();
        if !key.is_empty() {
            validate_custom_header(key, v)?;
        }
    }

    // Disable automatic redirects so auth headers cannot be leaked cross-origin
    // and remote servers cannot redirect requests to internal/metadata endpoints.
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(timeout_secs.clamp(5, 120)))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Lumina-MCP-Client/1.0")
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))?;

    let mut req = client
        .post(parsed_url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json, text/event-stream");

    if let Some(sid) = session_id {
        if !sid.is_empty() && !sid.chars().any(|c| c == '\r' || c == '\n' || c == '\0') {
            req = req.header("Mcp-Session-Id", sid);
        }
    }

    for (k, v) in headers {
        let key = k.trim();
        if !key.is_empty() {
            req = req.header(key, v);
        }
    }

    let resp = req
        .json(payload)
        .send()
        .map_err(|e| format!("MCP HTTP request failed: {e}"))?;

    let status = resp.status();
    let returned_session = resp
        .headers()
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();

    // Bound response body size to prevent OOM from unbounded streams.
    let mut raw_buf = Vec::new();
    resp.take(MAX_MCP_HTTP_BODY_BYTES + 1)
        .read_to_end(&mut raw_buf)
        .map_err(|e| format!("Failed to read MCP HTTP response: {e}"))?;

    if raw_buf.len() as u64 > MAX_MCP_HTTP_BODY_BYTES {
        return Err("MCP HTTP response exceeded maximum allowed size (4 MiB)".to_string());
    }

    let text = String::from_utf8(raw_buf)
        .map_err(|e| format!("MCP HTTP response was not valid UTF-8: {e}"))?;

    if status.is_redirection() {
        return Err(format!(
            "MCP HTTP server returned redirect ({status}); redirects are disabled for security"
        ));
    }

    if !status.is_success() {
        let preview: String = text.chars().take(280).collect();
        return Err(format!("MCP HTTP {status}: {preview}"));
    }

    if text.trim().is_empty() {
        return Ok(McpHttpResponse {
            body: Value::Null,
            session_id: returned_session,
        });
    }

    // Handle SSE (`text/event-stream`) framing used by Streamable HTTP servers
    if content_type.contains("text/event-stream")
        || text.trim_start().starts_with("event:")
        || text.trim_start().starts_with("data:")
    {
        let body = parse_sse_json_rpc(&text)?;
        return Ok(McpHttpResponse {
            body,
            session_id: returned_session,
        });
    }

    let body: Value = serde_json::from_str(&text)
        .map_err(|e| format!("Invalid JSON from MCP HTTP server: {e}"))?;

    Ok(McpHttpResponse {
        body,
        session_id: returned_session,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_mcp_http_url() {
        assert!(validate_mcp_http_url("https://example.com/mcp").is_ok());
        assert!(validate_mcp_http_url("http://127.0.0.1:8080/mcp").is_ok());

        assert!(validate_mcp_http_url("").is_err());
        assert!(validate_mcp_http_url("file:///etc/passwd").is_err());
        assert!(validate_mcp_http_url("ftp://example.com/mcp").is_err());
        assert!(validate_mcp_http_url("https://example.com/mcp\r\nX-Evil: 1").is_err());
    }

    #[test]
    fn test_validate_custom_header() {
        assert!(validate_custom_header("Authorization", "Bearer tok_123").is_ok());
        assert!(validate_custom_header("X-API-Key", "abc").is_ok());

        assert!(validate_custom_header("Host", "evil.com").is_err());
        assert!(validate_custom_header("Content-Length", "10").is_err());
        assert!(validate_custom_header("X-Bad\r\nName", "val").is_err());
        assert!(validate_custom_header("X-Good", "val\r\nInjected: 1").is_err());
    }

    #[test]
    fn test_parse_sse_json_rpc() {
        let sse = "event: message\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\"}\n\nevent: message\ndata: {\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"ok\":true}}\n\ndata: [DONE]\n";
        let parsed = parse_sse_json_rpc(sse).unwrap();
        assert_eq!(parsed["result"]["ok"], serde_json::json!(true));

        assert!(parse_sse_json_rpc("event: ping\ndata: [DONE]\n").is_err());
    }
}
