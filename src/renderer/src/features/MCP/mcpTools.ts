/**
 * Dynamic Vercel AI SDK Tool Bridge for Connected MCP Servers.
 *
 * Converts every tool discovered on connected MCP servers into a native
 * Lumina AI tool (`mcp_<serverId>__<toolName>`), enforcing:
 * - Automatic execution for read-only tools.
 * - Interactive user approval for mutating / destructive tools.
 * - Output size caps so large external responses never overflow context.
 */
import * as aiSdk from 'ai'
import type { AIToolExecutionResult } from '../AI/types/ai.types'
import { isReadOnlyMcpTool, useMcpStore } from './mcpStore'
import type { McpCallResult } from './types'

const MAX_MCP_OUTPUT_CHARS = 18_000

function sanitizeToolSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 32)
}

function normalizeJsonSchema(raw: Record<string, any> | undefined): Record<string, any> {
  if (!raw || typeof raw !== 'object') {
    return { type: 'object', properties: {} }
  }
  const cloned = { ...raw }
  if (!cloned.type) {
    cloned.type = 'object'
  }
  if (cloned.type === 'object' && !cloned.properties) {
    cloned.properties = {}
  }
  return cloned
}

/**
 * Returns all currently connected MCP server tools formatted for Vercel AI SDK.
 * Zero overhead when no MCP servers are connected (returns `{}`).
 */
export function getMcpTools(): Record<string, any> {
  const { statuses } = useMcpStore.getState()
  const tools: Record<string, any> = {}

  for (const status of Object.values(statuses)) {
    if (!status.connected || !status.enabled || !status.tools?.length) continue
    const safeServer = sanitizeToolSegment(status.id || status.name)

    for (const mcpTool of status.tools) {
      const safeTool = sanitizeToolSegment(mcpTool.name)
      let publicName = `mcp_${safeServer}__${safeTool}`
      let suffix = 2
      while (publicName in tools) {
        publicName = `mcp_${safeServer}__${safeTool}_${suffix}`
        suffix += 1
      }
      const readOnly = isReadOnlyMcpTool(mcpTool)
      const destructive = mcpTool.annotations?.destructiveHint === true

      tools[publicName] = aiSdk.tool({
        description: `[MCP: ${status.name}] ${mcpTool.description || mcpTool.name}`,
        inputSchema: aiSdk.jsonSchema<Record<string, any>>(
          normalizeJsonSchema(mcpTool.inputSchema) as any
        ),
        execute: async (args: Record<string, any>): Promise<AIToolExecutionResult & Record<string, any>> => {
          const api = (window as any).api
          if (!api?.mcpCallTool) {
            return {
              success: false,
              error: 'MCP runtime is unavailable. Please restart Lumina.'
            }
          }

          if (!readOnly) {
            const preview = (() => {
              try {
                const raw = JSON.stringify(args || {})
                return raw.length > 220 ? `${raw.slice(0, 220)}…` : raw
              } catch {
                return '{}'
              }
            })()
            const allowed = await useMcpStore.getState().requestToolApproval({
              serverId: status.id,
              serverName: status.name,
              toolName: mcpTool.name,
              argsPreview: preview,
              destructive
            })
            if (!allowed) {
              return {
                success: false,
                error: `User denied MCP tool '${mcpTool.name}' on '${status.name}'.`
              }
            }
          }

          try {
            const res = (await api.mcpCallTool(status.id, mcpTool.name, args || {})) as McpCallResult
            const text =
              res.text.length > MAX_MCP_OUTPUT_CHARS
                ? `${res.text.slice(0, MAX_MCP_OUTPUT_CHARS)}\n\n*(Truncated for context efficiency)*`
                : res.text

            return {
              success: res.success,
              server: status.name,
              tool: mcpTool.name,
              output: text,
              error: res.isError ? text : undefined,
              summary: `MCP ${status.name} · ${mcpTool.name}`
            }
          } catch (err: any) {
            return {
              success: false,
              error: typeof err === 'string' ? err : err?.message || 'MCP tool call failed'
            }
          }
        }
      })
    }
  }

  return tools
}
