/**
 * Model Context Protocol (MCP) Types
 * Mirrors `src-tauri/src/mcp/types.rs`.
 */

export interface McpLocalServerSettings {
  readOnly: boolean
}

export interface McpConfig {
  localServer: McpLocalServerSettings
}

export interface McpServerSnippet {
  executablePath: string
  vaultPath: string
  readOnly: boolean
  configJson: string
}

export interface McpHostAppStatus {
  id: string
  name: string
  configPath: string
  detected: boolean
  connected: boolean
}
