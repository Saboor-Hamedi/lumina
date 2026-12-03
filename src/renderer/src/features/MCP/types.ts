/**
 * Model Context Protocol (MCP) Types
 * Mirrors `src-tauri/src/mcp/types.rs` cleanly.
 */

export type McpTransport = 'stdio' | 'http'

export interface McpServerConfig {
  id: string
  name: string
  transport: McpTransport
  enabled: boolean
  autoConnect: boolean
  command?: string
  args: string[]
  env: Record<string, string>
  cwd?: string
  url?: string
  headers: Record<string, string>
}

export interface McpLocalServerSettings {
  readOnly: boolean
}

export interface McpConfig {
  servers: McpServerConfig[]
  localServer: McpLocalServerSettings
}

export interface McpToolAnnotations {
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

export interface McpToolInfo {
  name: string
  description: string
  inputSchema: Record<string, any>
  annotations?: McpToolAnnotations | null
}

export interface McpServerStatus {
  id: string
  name: string
  transport: McpTransport
  enabled: boolean
  connected: boolean
  serverInfo?: string | null
  tools: McpToolInfo[]
  error?: string | null
}

export interface McpCallResult {
  success: boolean
  isError: boolean
  text: string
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

export interface McpApprovalRequest {
  id: string
  serverId: string
  serverName: string
  toolName: string
  argsPreview: string
  destructive: boolean
  resolve: (decision: 'allow' | 'always' | 'deny') => void
}
