//! MCP Client runtime managing Stdio and Streamable HTTP MCP server connections.
//!
//! - Uses newline-delimited JSON-RPC 2.0 over stdin/stdout for `stdio` servers
//!   with a dedicated stdout reader thread and real per-request timeouts.
//! - Validates commands, arguments, working directories, and environment variables
//!   to prevent shell/loader injection (including Windows `cmd /C` shims).
//! - Applies `CREATE_NO_WINDOW` on Windows so spawned tools never flash a console.
//! - Uses `lumina_core::mcp_http_post_json` for `http` (Streamable HTTP) servers.
//! - Uses per-server locks so slow connects or tool calls on one server never
//!   block other servers or UI status queries.

use crate::mcp::types::{
    McpCallResult, McpServerConfig, McpServerStatus, McpToolAnnotations, McpToolInfo,
    McpTransport, MCP_PROTOCOL_VERSION,
};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const STDIO_INIT_TIMEOUT_SECS: u64 = 30;
const STDIO_CALL_TIMEOUT_SECS: u64 = 45;

const BLOCKED_ENV_KEYS: &[&str] = &[
    "LD_PRELOAD",
    "LD_LIBRARY_PATH",
    "DYLD_INSERT_LIBRARIES",
    "DYLD_LIBRARY_PATH",
];

static NEXT_RPC_ID: AtomicU64 = AtomicU64::new(1);

fn next_id() -> u64 {
    NEXT_RPC_ID.fetch_add(1, Ordering::SeqCst)
}

#[cfg(any(target_os = "windows", test))]
fn needs_windows_cmd_shim(cmd_name: &str) -> bool {
    let lower = cmd_name.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "npx" | "npm" | "pnpm" | "yarn" | "uvx" | "bunx"
    ) || lower.ends_with(".cmd")
        || lower.ends_with(".bat")
}

#[cfg(any(target_os = "windows", test))]
fn contains_cmd_metachar(s: &str) -> bool {
    s.chars()
        .any(|c| matches!(c, '&' | '|' | '<' | '>' | '^' | '%' | '!' | '\r' | '\n' | '\0'))
}

fn validate_env_var(key: &str, value: &str) -> Result<(), String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    if trimmed
        .chars()
        .any(|c| c == '=' || c == '\0' || c == '\r' || c == '\n')
    {
        return Err(format!("Invalid environment variable name: '{trimmed}'"));
    }
    if value.contains('\0') {
        return Err(format!(
            "Environment variable '{trimmed}' contains null bytes"
        ));
    }
    let upper = trimmed.to_ascii_uppercase();
    if BLOCKED_ENV_KEYS.contains(&upper.as_str()) {
        return Err(format!(
            "Environment variable '{trimmed}' is blocked for security"
        ));
    }
    Ok(())
}

fn validate_stdio_config(cfg: &McpServerConfig) -> Result<&str, String> {
    let cmd_name = cfg
        .command
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("MCP server '{}' is missing a command", cfg.name))?;

    if cmd_name.chars().any(|c| c == '\0' || c == '\r' || c == '\n') {
        return Err("MCP server command contains invalid control characters".to_string());
    }

    for arg in &cfg.args {
        if arg.chars().any(|c| c == '\0' || c == '\r' || c == '\n') {
            return Err("MCP server arguments contain invalid control characters".to_string());
        }
    }

    #[cfg(target_os = "windows")]
    if needs_windows_cmd_shim(cmd_name) {
        if cmd_name.chars().any(char::is_whitespace) || contains_cmd_metachar(cmd_name) {
            return Err(format!(
                "Command '{cmd_name}' contains disallowed shell characters"
            ));
        }
        for arg in &cfg.args {
            if contains_cmd_metachar(arg) {
                return Err(format!(
                    "Argument '{arg}' contains disallowed shell metacharacters for Windows command shim"
                ));
            }
        }
    }

    if let Some(cwd) = cfg.cwd.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if cwd.chars().any(|c| c == '\0' || c == '\r' || c == '\n') {
            return Err("MCP server working directory contains invalid characters".to_string());
        }
        if !Path::new(cwd).is_dir() {
            return Err(format!(
                "MCP server working directory does not exist: {cwd}"
            ));
        }
    }

    for (k, v) in &cfg.env {
        validate_env_var(k, v)?;
    }

    Ok(cmd_name)
}

enum StdioEvent {
    Json(Value),
    Eof,
    IoError(String),
}

struct StdioTransport {
    child: Child,
    stdin: ChildStdin,
    stdout_rx: mpsc::Receiver<StdioEvent>,
    stderr_tail: Arc<Mutex<Vec<String>>>,
}

impl StdioTransport {
    fn spawn(cfg: &McpServerConfig) -> Result<Self, String> {
        let cmd_name = validate_stdio_config(cfg)?;

        let mut cmd = build_platform_command(cmd_name, &cfg.args);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        if let Some(cwd) = cfg.cwd.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            cmd.current_dir(cwd);
        }
        for (k, v) in &cfg.env {
            let key = k.trim();
            if !key.is_empty() {
                cmd.env(key, v);
            }
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start '{cmd_name}': {e}"))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Failed to attach stdin to MCP server".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed to attach stdout to MCP server".to_string())?;

        let stderr_tail = Arc::new(Mutex::new(Vec::<String>::new()));
        if let Some(stderr) = child.stderr.take() {
            let tail_clone = Arc::clone(&stderr_tail);
            std::thread::spawn(move || {
                let reader = BufReader::new(stderr);
                for line in reader.lines().map_while(Result::ok) {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    if let Ok(mut buf) = tail_clone.lock() {
                        buf.push(trimmed.to_string());
                        if buf.len() > 25 {
                            let excess = buf.len() - 25;
                            buf.drain(0..excess);
                        }
                    }
                }
            });
        }

        let (tx, rx) = mpsc::channel::<StdioEvent>();
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            let mut line_buf = String::new();
            loop {
                line_buf.clear();
                match reader.read_line(&mut line_buf) {
                    Ok(0) => {
                        let _ = tx.send(StdioEvent::Eof);
                        break;
                    }
                    Ok(_) => {
                        let trimmed = line_buf.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                            if tx.send(StdioEvent::Json(val)).is_err() {
                                break;
                            }
                        }
                    }
                    Err(e) => {
                        let _ = tx.send(StdioEvent::IoError(e.to_string()));
                        break;
                    }
                }
            }
        });

        Ok(Self {
            child,
            stdin,
            stdout_rx: rx,
            stderr_tail,
        })
    }

    fn is_alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    fn recent_stderr(&self) -> String {
        self.stderr_tail
            .lock()
            .map(|buf| {
                buf.iter()
                    .rev()
                    .take(4)
                    .rev()
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(" | ")
            })
            .unwrap_or_default()
    }

    fn send_notification(&mut self, method: &str, params: Value) -> Result<(), String> {
        let msg = json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params
        });
        let line = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
        self.stdin
            .write_all(line.as_bytes())
            .and_then(|_| self.stdin.write_all(b"\n"))
            .and_then(|_| self.stdin.flush())
            .map_err(|e| format!("Failed to write MCP notification: {e}"))
    }

    fn request(
        &mut self,
        method: &str,
        params: Value,
        timeout_secs: u64,
    ) -> Result<Value, String> {
        let id = next_id();
        let msg = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params
        });
        let line = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
        self.stdin
            .write_all(line.as_bytes())
            .and_then(|_| self.stdin.write_all(b"\n"))
            .and_then(|_| self.stdin.flush())
            .map_err(|e| {
                let err_tail = self.recent_stderr();
                if err_tail.is_empty() {
                    format!("Failed to write MCP request '{method}': {e}")
                } else {
                    format!("Failed to write MCP request '{method}': {e} ({err_tail})")
                }
            })?;

        let deadline = Instant::now() + Duration::from_secs(timeout_secs);
        loop {
            let now = Instant::now();
            if now >= deadline {
                return Err(format!(
                    "Timed out after {timeout_secs}s waiting for MCP response to '{method}'"
                ));
            }
            let remaining = deadline - now;
            match self.stdout_rx.recv_timeout(remaining) {
                Ok(StdioEvent::Json(val)) => {
                    let matches_id = val
                        .get("id")
                        .and_then(|v| v.as_u64())
                        .map(|v| v == id)
                        .unwrap_or(false);
                    if !matches_id {
                        continue;
                    }
                    if let Some(err) = val.get("error") {
                        let err_msg = err
                            .get("message")
                            .and_then(|m| m.as_str())
                            .unwrap_or("Unknown MCP error");
                        return Err(err_msg.to_string());
                    }
                    return Ok(val.get("result").cloned().unwrap_or(Value::Null));
                }
                Ok(StdioEvent::Eof) | Err(mpsc::RecvTimeoutError::Disconnected) => {
                    let err_tail = self.recent_stderr();
                    return Err(if err_tail.is_empty() {
                        "MCP server closed stdout unexpectedly".to_string()
                    } else {
                        format!("MCP server exited: {err_tail}")
                    });
                }
                Ok(StdioEvent::IoError(e)) => {
                    return Err(format!("Failed reading MCP stdout: {e}"));
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    return Err(format!(
                        "Timed out after {timeout_secs}s waiting for MCP response to '{method}'"
                    ));
                }
            }
        }
    }
}

impl Drop for StdioTransport {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// On Windows, `.cmd` / `.bat` shims like `npx`, `npm`, `pnpm` need `cmd /C`
/// to resolve cleanly without flashing a console window.
fn build_platform_command(cmd_name: &str, args: &[String]) -> Command {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = if needs_windows_cmd_shim(cmd_name) {
            let mut c = Command::new("cmd");
            c.arg("/C").arg(cmd_name).args(args);
            c
        } else {
            let mut c = Command::new(cmd_name);
            c.args(args);
            c
        };
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd
    }

    #[cfg(not(target_os = "windows"))]
    {
        let mut cmd = Command::new(cmd_name);
        cmd.args(args);
        cmd
    }
}

struct HttpTransport {
    url: String,
    headers: HashMap<String, String>,
    session_id: Option<String>,
}

impl HttpTransport {
    fn new(cfg: &McpServerConfig) -> Result<Self, String> {
        let url = cfg
            .url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| format!("MCP HTTP server '{}' is missing a URL", cfg.name))?
            .to_string();
        Ok(Self {
            url,
            headers: cfg.headers.clone(),
            session_id: None,
        })
    }

    fn send_notification(&mut self, method: &str, params: Value) -> Result<(), String> {
        let payload = json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params
        });
        let _ = lumina_core::mcp_http_post_json(
            &self.url,
            &payload,
            &self.headers,
            self.session_id.as_deref(),
            15,
        );
        Ok(())
    }

    fn request(
        &mut self,
        method: &str,
        params: Value,
        timeout_secs: u64,
    ) -> Result<Value, String> {
        let id = next_id();
        let payload = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params
        });
        let resp = lumina_core::mcp_http_post_json(
            &self.url,
            &payload,
            &self.headers,
            self.session_id.as_deref(),
            timeout_secs,
        )?;
        if let Some(sid) = resp.session_id {
            self.session_id = Some(sid);
        }
        if let Some(err) = resp.body.get("error") {
            let msg = err
                .get("message")
                .and_then(|m| m.as_str())
                .unwrap_or("Unknown MCP HTTP error");
            return Err(msg.to_string());
        }
        Ok(resp.body.get("result").cloned().unwrap_or(Value::Null))
    }
}

enum ActiveTransport {
    Stdio(StdioTransport),
    Http(HttpTransport),
}

impl ActiveTransport {
    fn request(
        &mut self,
        method: &str,
        params: Value,
        timeout_secs: u64,
    ) -> Result<Value, String> {
        match self {
            Self::Stdio(t) => t.request(method, params, timeout_secs),
            Self::Http(t) => t.request(method, params, timeout_secs),
        }
    }

    fn send_notification(&mut self, method: &str, params: Value) -> Result<(), String> {
        match self {
            Self::Stdio(t) => t.send_notification(method, params),
            Self::Http(t) => t.send_notification(method, params),
        }
    }

    fn is_alive(&mut self) -> bool {
        match self {
            Self::Stdio(t) => t.is_alive(),
            Self::Http(_) => true,
        }
    }
}

pub struct ConnectedServer {
    transport: ActiveTransport,
    config_snapshot: McpServerConfig,
    server_info: Option<String>,
    tools: Vec<McpToolInfo>,
}

#[derive(Default)]
pub struct McpClientManager {
    connections: HashMap<String, Arc<Mutex<ConnectedServer>>>,
    last_errors: HashMap<String, String>,
}

static CLIENT_MANAGER: OnceLock<Mutex<McpClientManager>> = OnceLock::new();

pub fn client_manager() -> &'static Mutex<McpClientManager> {
    CLIENT_MANAGER.get_or_init(|| Mutex::new(McpClientManager::default()))
}

fn parse_tools_list(result: &Value) -> Vec<McpToolInfo> {
    let Some(arr) = result.get("tools").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| {
            let name = item.get("name")?.as_str()?.trim().to_string();
            if name.is_empty() {
                return None;
            }
            let description = item
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let input_schema = item
                .get("inputSchema")
                .cloned()
                .unwrap_or_else(|| json!({ "type": "object", "properties": {} }));
            let annotations = item
                .get("annotations")
                .and_then(|a| serde_json::from_value::<McpToolAnnotations>(a.clone()).ok());
            Some(McpToolInfo {
                name,
                description,
                input_schema,
                annotations,
            })
        })
        .collect()
}

fn format_call_result(result: &Value) -> McpCallResult {
    let is_error = result
        .get("isError")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let raw_content = result
        .get("content")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut parts = Vec::new();
    for block in &raw_content {
        if let Some(txt) = block.get("text").and_then(|v| v.as_str()) {
            parts.push(txt.to_string());
        } else if let Some(res) = block.get("resource") {
            if let Some(txt) = res.get("text").and_then(|v| v.as_str()) {
                parts.push(txt.to_string());
            } else if let Some(uri) = res.get("uri").and_then(|v| v.as_str()) {
                parts.push(format!("[Resource: {uri}]"));
            }
        } else {
            parts.push(block.to_string());
        }
    }

    let text = if parts.is_empty() {
        serde_json::to_string_pretty(result).unwrap_or_default()
    } else {
        parts.join("\n")
    };

    McpCallResult {
        success: !is_error,
        is_error,
        text,
    }
}

/// Establish an MCP connection and perform `initialize` + `tools/list`
/// without holding the global `McpClientManager` lock.
pub fn establish_connection(cfg: McpServerConfig) -> Result<(ConnectedServer, McpServerStatus), String> {
    let mut transport = match cfg.transport {
        McpTransport::Stdio => ActiveTransport::Stdio(StdioTransport::spawn(&cfg)?),
        McpTransport::Http => ActiveTransport::Http(HttpTransport::new(&cfg)?),
    };

    let init_val = transport.request(
        "initialize",
        json!({
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "capabilities": {
                "roots": { "listChanged": false }
            },
            "clientInfo": {
                "name": "Lumina",
                "version": env!("CARGO_PKG_VERSION")
            }
        }),
        STDIO_INIT_TIMEOUT_SECS,
    )?;

    let _ = transport.send_notification("notifications/initialized", json!({}));

    let server_info = init_val.get("serverInfo").map(|info| {
        let name = info
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(&cfg.name);
        let ver = info.get("version").and_then(|v| v.as_str()).unwrap_or("");
        if ver.is_empty() {
            name.to_string()
        } else {
            format!("{name} v{ver}")
        }
    });

    let advertises_tools = init_val
        .get("capabilities")
        .and_then(|c| c.get("tools"))
        .is_some();

    let tools = match transport.request("tools/list", json!({}), STDIO_INIT_TIMEOUT_SECS) {
        Ok(val) => parse_tools_list(&val),
        Err(err) if advertises_tools => {
            return Err(format!("Connected, but failed to list tools: {err}"));
        }
        Err(_) => Vec::new(),
    };

    let status = McpServerStatus {
        id: cfg.id.clone(),
        name: cfg.name.clone(),
        transport: cfg.transport.clone(),
        enabled: cfg.enabled,
        connected: true,
        server_info: server_info.clone(),
        tools: tools.clone(),
        error: None,
    };

    let connected = ConnectedServer {
        transport,
        config_snapshot: cfg,
        server_info,
        tools,
    };

    Ok((connected, status))
}

impl McpClientManager {
    pub fn insert_connection(&mut self, server_id: String, conn: ConnectedServer) {
        self.last_errors.remove(&server_id);
        self.connections
            .insert(server_id, Arc::new(Mutex::new(conn)));
    }

    pub fn record_error(&mut self, server_id: String, error: String) {
        self.connections.remove(&server_id);
        self.last_errors.insert(server_id, error);
    }

    pub fn disconnect(&mut self, server_id: &str) {
        self.connections.remove(server_id);
        self.last_errors.remove(server_id);
    }

    /// Disconnect any servers that were removed, disabled, or had their
    /// connection configuration modified.
    pub fn sync_with_config(&mut self, configs: &[McpServerConfig]) {
        let config_by_id: HashMap<&str, &McpServerConfig> =
            configs.iter().map(|c| (c.id.as_str(), c)).collect();

        let to_drop: Vec<String> = self
            .connections
            .iter()
            .filter_map(|(id, conn_arc)| {
                let Some(next_cfg) = config_by_id.get(id.as_str()) else {
                    return Some(id.clone());
                };
                if !next_cfg.enabled {
                    return Some(id.clone());
                }
                if let Ok(conn) = conn_arc.lock() {
                    if conn.config_snapshot != **next_cfg {
                        return Some(id.clone());
                    }
                }
                None
            })
            .collect();

        for id in to_drop {
            self.disconnect(&id);
        }
    }

    pub fn get_connection(&self, server_id: &str) -> Option<Arc<Mutex<ConnectedServer>>> {
        self.connections.get(server_id).cloned()
    }

    pub fn list_statuses(&mut self, configs: &[McpServerConfig]) -> Vec<McpServerStatus> {
        let mut dead_ids = Vec::new();
        let mut out = Vec::with_capacity(configs.len());

        for cfg in configs {
            if let Some(conn_arc) = self.connections.get(&cfg.id) {
                if let Ok(mut conn) = conn_arc.try_lock() {
                    if !conn.transport.is_alive() {
                        dead_ids.push(cfg.id.clone());
                        out.push(McpServerStatus {
                            id: cfg.id.clone(),
                            name: cfg.name.clone(),
                            transport: cfg.transport.clone(),
                            enabled: cfg.enabled,
                            connected: false,
                            server_info: None,
                            tools: Vec::new(),
                            error: Some("MCP server process exited unexpectedly".to_string()),
                        });
                        continue;
                    }
                    out.push(McpServerStatus {
                        id: cfg.id.clone(),
                        name: cfg.name.clone(),
                        transport: cfg.transport.clone(),
                        enabled: cfg.enabled,
                        connected: true,
                        server_info: conn.server_info.clone(),
                        tools: conn.tools.clone(),
                        error: None,
                    });
                    continue;
                }
                // Connection is currently busy executing a tool call; still connected.
                out.push(McpServerStatus {
                    id: cfg.id.clone(),
                    name: cfg.name.clone(),
                    transport: cfg.transport.clone(),
                    enabled: cfg.enabled,
                    connected: true,
                    server_info: None,
                    tools: Vec::new(),
                    error: None,
                });
            } else {
                out.push(McpServerStatus {
                    id: cfg.id.clone(),
                    name: cfg.name.clone(),
                    transport: cfg.transport.clone(),
                    enabled: cfg.enabled,
                    connected: false,
                    server_info: None,
                    tools: Vec::new(),
                    error: self.last_errors.get(&cfg.id).cloned(),
                });
            }
        }

        for id in dead_ids {
            self.connections.remove(&id);
            self.last_errors
                .insert(id, "MCP server process exited unexpectedly".to_string());
        }

        out
    }
}

pub fn call_tool_on_connection(
    conn_arc: &Arc<Mutex<ConnectedServer>>,
    tool_name: &str,
    arguments: Value,
) -> Result<McpCallResult, String> {
    let mut conn = conn_arc
        .lock()
        .map_err(|_| "MCP server connection lock poisoned".to_string())?;

    if !conn.transport.is_alive() {
        return Err("MCP server process is no longer running. Please reconnect.".to_string());
    }

    let args = if arguments.is_object() {
        arguments
    } else {
        json!({})
    };

    let result = conn.transport.request(
        "tools/call",
        json!({
            "name": tool_name,
            "arguments": args
        }),
        STDIO_CALL_TIMEOUT_SECS,
    )?;

    Ok(format_call_result(&result))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_stdio_cfg(command: &str, args: Vec<&str>) -> McpServerConfig {
        McpServerConfig {
            id: "test".to_string(),
            name: "Test".to_string(),
            transport: McpTransport::Stdio,
            enabled: true,
            auto_connect: false,
            command: Some(command.to_string()),
            args: args.into_iter().map(String::from).collect(),
            env: HashMap::new(),
            cwd: None,
            url: None,
            headers: HashMap::new(),
        }
    }

    #[test]
    fn test_validate_env_var_blocks_dangerous_keys_and_control_chars() {
        assert!(validate_env_var("GITHUB_PERSONAL_ACCESS_TOKEN", "ghp_abc").is_ok());
        assert!(validate_env_var("LD_PRELOAD", "/tmp/evil.so").is_err());
        assert!(validate_env_var("dyld_insert_libraries", "/tmp/evil.dylib").is_err());
        assert!(validate_env_var("BAD=KEY", "val").is_err());
        assert!(validate_env_var("GOOD", "val\0null").is_err());
    }

    #[test]
    fn test_validate_stdio_config_blocks_injection() {
        let ok_cfg = sample_stdio_cfg("npx", vec!["-y", "@modelcontextprotocol/server-github"]);
        assert!(validate_stdio_config(&ok_cfg).is_ok());

        let newline_arg = sample_stdio_cfg("node", vec!["server.js\ncalc.exe"]);
        assert!(validate_stdio_config(&newline_arg).is_err());

        #[cfg(target_os = "windows")]
        {
            let cmd_inject = sample_stdio_cfg("npx", vec!["-y", "pkg & calc.exe"]);
            assert!(validate_stdio_config(&cmd_inject).is_err());

            let pipe_inject = sample_stdio_cfg("npx", vec!["-y", "pkg | whoami"]);
            assert!(validate_stdio_config(&pipe_inject).is_err());
        }
    }

    #[test]
    fn test_parse_tools_list_and_format_result() {
        let list_val = json!({
            "tools": [
                {
                    "name": "list_issues",
                    "description": "List repo issues",
                    "inputSchema": { "type": "object", "properties": {} },
                    "annotations": { "readOnlyHint": true }
                },
                { "name": "   " }
            ]
        });
        let tools = parse_tools_list(&list_val);
        assert_eq!(tools.len(), 1);
        assert_eq!(tools[0].name, "list_issues");
        assert_eq!(tools[0].annotations.as_ref().unwrap().read_only_hint, Some(true));

        let call_val = json!({
            "isError": false,
            "content": [
                { "type": "text", "text": "hello" },
                { "type": "resource", "resource": { "uri": "file:///a", "text": "world" } }
            ]
        });
        let formatted = format_call_result(&call_val);
        assert!(formatted.success);
        assert!(!formatted.is_error);
        assert_eq!(formatted.text, "hello\nworld");
    }
}
