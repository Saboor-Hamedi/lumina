/**
 * Zustand Store for Lumina MCP Client & Server state.
 *
 * Manages configured MCP servers, live connection statuses, discovered tools,
 * local MCP server snippet settings, and interactive approval prompts for
 * mutating/destructive external tool calls.
 */
import { create } from 'zustand'
import type {
  McpApprovalRequest,
  McpConfig,
  McpHostAppStatus,
  McpServerConfig,
  McpServerSnippet,
  McpServerStatus,
  McpToolInfo
} from './types'

interface McpStoreState {
  config: McpConfig
  statuses: Record<string, McpServerStatus>
  connectingIds: Record<string, boolean>
  hostApps: McpHostAppStatus[]
  busyHostAppId: string | null
  snippet: McpServerSnippet | null
  hydrated: boolean
  loading: boolean
  /** Server IDs the user chose "Always allow this session" for non-destructive mutating tools */
  trustedServerIds: Record<string, boolean>
  /** Queue of pending approval requests shown sequentially in Lumina AI chat */
  approvalQueue: McpApprovalRequest[]
  /** Front of the approval queue */
  pendingApproval: McpApprovalRequest | null

  hydrate: () => Promise<void>
  refreshStatuses: () => Promise<void>
  saveConfig: (next: McpConfig) => Promise<void>
  upsertServer: (server: McpServerConfig) => Promise<void>
  removeServer: (serverId: string) => Promise<void>
  connectServer: (serverId: string) => Promise<McpServerStatus | null>
  disconnectServer: (serverId: string) => Promise<void>
  setLocalServerReadOnly: (readOnly: boolean) => Promise<void>
  refreshSnippet: (readOnlyOverride?: boolean) => Promise<void>
  refreshHostApps: () => Promise<void>
  installHostApp: (appId: string) => Promise<boolean>
  uninstallHostApp: (appId: string) => Promise<boolean>
  requestToolApproval: (params: {
    serverId: string
    serverName: string
    toolName: string
    argsPreview: string
    destructive: boolean
  }) => Promise<boolean>
  resolveApproval: (decision: 'allow' | 'always' | 'deny') => void
}

const DEFAULT_CONFIG: McpConfig = {
  servers: [],
  localServer: { readOnly: true }
}

const getApi = () => (typeof window !== 'undefined' ? (window as any).api : null)

/** Determine whether an MCP tool is safe to auto-run without an approval prompt. */
export function isReadOnlyMcpTool(tool: McpToolInfo): boolean {
  if (tool.annotations?.destructiveHint === true) return false
  if (tool.annotations?.readOnlyHint === true) return true
  if (tool.annotations?.readOnlyHint === false) return false

  const lower = tool.name.toLowerCase()
  const writeHints = [
    'write',
    'create',
    'update',
    'edit',
    'delete',
    'remove',
    'drop',
    'insert',
    'put',
    'post',
    'patch',
    'send',
    'exec',
    'eval',
    'run',
    'shell',
    'sql',
    'commit',
    'push',
    'merge',
    'move',
    'rename',
    'set_',
    'modify',
    'trigger',
    'publish',
    'deploy',
    'grant',
    'revoke',
    'invite',
    'share',
    'upload',
    'install',
    'uninstall',
    'kill',
    'stop',
    'start',
    'restart',
    'reset',
    'clear',
    'purge',
    'truncate',
    'archive',
    'close',
    'approve',
    'reject',
    'pay',
    'charge',
    'transfer',
    'book',
    'buy'
  ]
  if (writeHints.some((w) => lower.includes(w))) return false

  const readHints = [
    'get',
    'list',
    'read',
    'search',
    'find',
    'query',
    'fetch',
    'show',
    'inspect',
    'describe',
    'status',
    'info',
    'lookup',
    'count',
    'check'
  ]
  return readHints.some((r) => lower.startsWith(r) || lower.includes(`_${r}`) || lower.includes(`-${r}`))
}

export const useMcpStore = create<McpStoreState>((set, get) => ({
  config: DEFAULT_CONFIG,
  statuses: {},
  connectingIds: {},
  hostApps: [],
  busyHostAppId: null,
  snippet: null,
  hydrated: false,
  loading: false,
  trustedServerIds: {},
  approvalQueue: [],
  pendingApproval: null,

  hydrate: async () => {
    if (get().hydrated || get().loading) return
    const api = getApi()
    if (!api?.mcpGetConfig) {
      set({ hydrated: true })
      return
    }
    set({ loading: true })
    try {
      const [cfg, statusList, snippet, hostApps] = await Promise.all([
        api.mcpGetConfig() as Promise<McpConfig>,
        api.mcpListServers() as Promise<McpServerStatus[]>,
        api.mcpGetServerSnippet() as Promise<McpServerSnippet>,
        api.mcpListHostApps ? (api.mcpListHostApps() as Promise<McpHostAppStatus[]>) : Promise.resolve([])
      ])
      const statuses: Record<string, McpServerStatus> = {}
      for (const s of statusList || []) statuses[s.id] = s

      set({
        config: cfg || DEFAULT_CONFIG,
        statuses,
        hostApps: hostApps || [],
        snippet: snippet || null,
        hydrated: true,
        loading: false
      })

      // Auto-connect any enabled servers marked `autoConnect`
      const toAutoConnect = (cfg?.servers || []).filter(
        (s) => s.enabled && s.autoConnect && !statuses[s.id]?.connected
      )
      for (const srv of toAutoConnect) {
        void get().connectServer(srv.id)
      }
    } catch {
      set({ hydrated: true, loading: false })
    }
  },

  refreshStatuses: async () => {
    const api = getApi()
    if (!api?.mcpListServers) return
    try {
      const list = (await api.mcpListServers()) as McpServerStatus[]
      const statuses: Record<string, McpServerStatus> = {}
      for (const s of list || []) statuses[s.id] = s
      set({ statuses })
    } catch {
      // ignore transient errors
    }
  },

  saveConfig: async (next: McpConfig) => {
    const api = getApi()
    set({ config: next })
    if (!api?.mcpSaveConfig) return
    try {
      const saved = (await api.mcpSaveConfig(next)) as McpConfig
      set({ config: saved || next })
      await get().refreshStatuses()
    } catch (err) {
      console.error('[MCP] Failed to save config:', err)
    }
  },

  upsertServer: async (server: McpServerConfig) => {
    const curr = get().config
    const exists = curr.servers.some((s) => s.id === server.id)
    const servers = exists
      ? curr.servers.map((s) => (s.id === server.id ? server : s))
      : [...curr.servers, server]
    await get().saveConfig({ ...curr, servers })
  },

  removeServer: async (serverId: string) => {
    await get().disconnectServer(serverId)
    const curr = get().config
    const servers = curr.servers.filter((s) => s.id !== serverId)
    await get().saveConfig({ ...curr, servers })
  },

  connectServer: async (serverId: string) => {
    const api = getApi()
    if (!api?.mcpConnectServer) return null
    set((s) => ({ connectingIds: { ...s.connectingIds, [serverId]: true } }))
    try {
      const status = (await api.mcpConnectServer(serverId)) as McpServerStatus
      set((s) => {
        const nextConnecting = { ...s.connectingIds }
        delete nextConnecting[serverId]
        return {
          connectingIds: nextConnecting,
          statuses: { ...s.statuses, [serverId]: status }
        }
      })
      return status
    } catch (err: any) {
      const errMsg = typeof err === 'string' ? err : err?.message || 'Connection failed'
      const cfg = get().config.servers.find((s) => s.id === serverId)
      set((s) => {
        const nextConnecting = { ...s.connectingIds }
        delete nextConnecting[serverId]
        return {
          connectingIds: nextConnecting,
          statuses: {
            ...s.statuses,
            [serverId]: {
              id: serverId,
              name: cfg?.name || serverId,
              transport: cfg?.transport || 'stdio',
              enabled: cfg?.enabled ?? true,
              connected: false,
              serverInfo: null,
              tools: [],
              error: errMsg
            }
          }
        }
      })
      return null
    }
  },

  disconnectServer: async (serverId: string) => {
    const api = getApi()
    if (api?.mcpDisconnectServer) {
      try {
        await api.mcpDisconnectServer(serverId)
      } catch {
        // ignore
      }
    }
    set((s) => {
      if (!s.trustedServerIds[serverId]) return s
      const nextTrusted = { ...s.trustedServerIds }
      delete nextTrusted[serverId]
      return { trustedServerIds: nextTrusted }
    })
    await get().refreshStatuses()
  },

  setLocalServerReadOnly: async (readOnly: boolean) => {
    const curr = get().config
    await get().saveConfig({
      ...curr,
      localServer: { ...curr.localServer, readOnly }
    })
    await get().refreshSnippet(readOnly)

    // Keep any already-connected host apps (Antigravity, Claude Desktop, Cursor, Windsurf)
    // synchronized with the updated read-only setting.
    const api = getApi()
    const connectedApps = get().hostApps.filter((a) => a.connected)
    if (api?.mcpInstallHostApp && connectedApps.length > 0) {
      const syncedNames: string[] = []
      for (const app of connectedApps) {
        try {
          const updated = (await api.mcpInstallHostApp(app.id, readOnly)) as McpHostAppStatus
          set((s) => ({
            hostApps: s.hostApps.map((a) => (a.id === app.id ? updated : a))
          }))
          syncedNames.push(updated.name)
        } catch {
          // ignore individual sync errors
        }
      }
      if (syncedNames.length > 0) {
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: {
              message: `Updated ${syncedNames.join(', ')} (${readOnly ? 'Read-Only' : 'Read & Write'}) — restart app/chat to apply`,
              type: 'info',
              duration: 2800
            }
          })
        )
      }
    }
  },

  refreshSnippet: async (readOnlyOverride?: boolean) => {
    const api = getApi()
    if (!api?.mcpGetServerSnippet) return
    try {
      const snippet = (await api.mcpGetServerSnippet(readOnlyOverride)) as McpServerSnippet
      set({ snippet })
    } catch {
      // ignore
    }
  },

  refreshHostApps: async () => {
    const api = getApi()
    if (!api?.mcpListHostApps) return
    try {
      const hostApps = (await api.mcpListHostApps()) as McpHostAppStatus[]
      set({ hostApps: hostApps || [] })
    } catch {
      // ignore
    }
  },

  installHostApp: async (appId: string) => {
    const api = getApi()
    if (!api?.mcpInstallHostApp) return false
    set({ busyHostAppId: appId })
    try {
      const ro = get().config.localServer.readOnly
      const updated = (await api.mcpInstallHostApp(appId, ro)) as McpHostAppStatus
      set((s) => ({
        busyHostAppId: null,
        hostApps: s.hostApps.map((a) => (a.id === appId ? updated : a))
      }))
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: {
            message: `Connected Lumina to ${updated.name} — start a new chat to use your workspace`,
            type: 'success',
            duration: 2800
          }
        })
      )
      return true
    } catch (err: any) {
      set({ busyHostAppId: null })
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: {
            message: typeof err === 'string' ? err : err?.message || 'Failed to connect app',
            type: 'error',
            duration: 3000
          }
        })
      )
      return false
    }
  },

  uninstallHostApp: async (appId: string) => {
    const api = getApi()
    if (!api?.mcpUninstallHostApp) return false
    set({ busyHostAppId: appId })
    try {
      const updated = (await api.mcpUninstallHostApp(appId)) as McpHostAppStatus
      set((s) => ({
        busyHostAppId: null,
        hostApps: s.hostApps.map((a) => (a.id === appId ? updated : a))
      }))
      return true
    } catch {
      set({ busyHostAppId: null })
      return false
    }
  },

  requestToolApproval: ({ serverId, serverName, toolName, argsPreview, destructive }) => {
    // Never auto-bypass approval for destructive tools, even if the server is trusted.
    if (!destructive && get().trustedServerIds[serverId]) {
      return Promise.resolve(true)
    }
    return new Promise<boolean>((resolve) => {
      const id = `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const req: McpApprovalRequest = {
        id,
        serverId,
        serverName,
        toolName,
        argsPreview,
        destructive,
        resolve: (decision) => {
          const allow = decision === 'allow' || (decision === 'always' && !destructive)
          const autoApproved: McpApprovalRequest[] = []

          set((s) => {
            const nextTrusted =
              decision === 'always' && !destructive
                ? { ...s.trustedServerIds, [serverId]: true }
                : s.trustedServerIds

            const remaining: McpApprovalRequest[] = []
            for (const item of s.approvalQueue) {
              if (item.id === id) continue
              if (
                decision === 'always' &&
                !destructive &&
                item.serverId === serverId &&
                !item.destructive
              ) {
                autoApproved.push(item)
              } else {
                remaining.push(item)
              }
            }

            return {
              trustedServerIds: nextTrusted,
              approvalQueue: remaining,
              pendingApproval: remaining[0] ?? null
            }
          })

          resolve(allow)
          for (const item of autoApproved) {
            item.resolve('allow')
          }
        }
      }

      set((s) => {
        const nextQueue = [...s.approvalQueue, req]
        return {
          approvalQueue: nextQueue,
          pendingApproval: nextQueue[0] ?? null
        }
      })
    })
  },

  resolveApproval: (decision) => {
    const pending = get().pendingApproval
    if (!pending) return
    pending.resolve(decision)
  }
}))
