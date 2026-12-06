/**
 * Lumina Model Context Protocol (`features/MCP/`)
 *
 * Exposes the user's Lumina workspace to Claude, Antigravity, and Codex via `lumina --mcp`.
 */
export * from './types'
export { useMcpStore } from './mcpStore'
export { McpSettingsPanel } from './McpSettingsPanel'
