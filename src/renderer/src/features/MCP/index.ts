/**
 * Lumina Model Context Protocol (`features/MCP/`)
 *
 * Clean, modular MCP Client + MCP Server integration:
 * - Connects external Stdio & Streamable HTTP MCP servers to Lumina AI.
 * - Exposes the user's Lumina vault to external MCP clients via `lumina --mcp`.
 */
export * from './types'
export { useMcpStore, isReadOnlyMcpTool } from './mcpStore'
export { getMcpTools } from './mcpTools'
export { McpSettingsPanel } from './McpSettingsPanel'
export { McpApprovalBanner } from './McpApprovalBanner'
