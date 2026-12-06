//! Shared types for Lumina's MCP Server subsystem.

use serde::{Deserialize, Serialize};

pub const MCP_PROTOCOL_VERSION: &str = "2024-11-05";

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpLocalServerSettings {
    #[serde(default = "default_true")]
    pub read_only: bool,
}

impl Default for McpLocalServerSettings {
    fn default() -> Self {
        Self { read_only: true }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpConfig {
    #[serde(default)]
    pub local_server: McpLocalServerSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerSnippet {
    pub executable_path: String,
    pub vault_path: String,
    pub read_only: bool,
    pub config_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpHostAppStatus {
    pub id: String,
    pub name: String,
    pub config_path: String,
    pub detected: bool,
    pub connected: bool,
}
