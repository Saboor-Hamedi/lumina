/**
 * Zustand Store for Lumina MCP Server & AI App connections (Claude, Antigravity, Codex).
 */
import { create } from 'zustand'
import type { McpConfig, McpHostAppStatus, McpServerSnippet } from './types'

interface McpStoreState {
  config: McpConfig
  hostApps: McpHostAppStatus[]
  busyHostAppId: string | null
  snippet: McpServerSnippet | null
  hydrated: boolean
  loading: boolean

  hydrate: () => Promise<void>
  saveConfig: (next: McpConfig) => Promise<void>
  setLocalServerReadOnly: (readOnly: boolean) => Promise<void>
  refreshSnippet: (readOnlyOverride?: boolean) => Promise<void>
  refreshHostApps: () => Promise<void>
  installHostApp: (appId: string) => Promise<boolean>
  uninstallHostApp: (appId: string) => Promise<boolean>
}

const DEFAULT_CONFIG: McpConfig = {
  localServer: { readOnly: true }
}

const getApi = () => (typeof window !== 'undefined' ? (window as any).api : null)

export const useMcpStore = create<McpStoreState>((set, get) => ({
  config: DEFAULT_CONFIG,
  hostApps: [],
  busyHostAppId: null,
  snippet: null,
  hydrated: false,
  loading: false,

  hydrate: async () => {
    if (get().hydrated || get().loading) return
    const api = getApi()
    if (!api?.mcpGetConfig) {
      set({ hydrated: true })
      return
    }
    set({ loading: true })
    try {
      const [cfg, snippet, hostApps] = await Promise.all([
        api.mcpGetConfig() as Promise<McpConfig>,
        api.mcpGetServerSnippet() as Promise<McpServerSnippet>,
        api.mcpListHostApps
          ? (api.mcpListHostApps() as Promise<McpHostAppStatus[]>)
          : Promise.resolve([])
      ])

      set({
        config: cfg || DEFAULT_CONFIG,
        hostApps: hostApps || [],
        snippet: snippet || null,
        hydrated: true,
        loading: false
      })
    } catch {
      set({ hydrated: true, loading: false })
    }
  },

  saveConfig: async (next: McpConfig) => {
    const api = getApi()
    set({ config: next })
    if (!api?.mcpSaveConfig) return
    try {
      const saved = (await api.mcpSaveConfig(next)) as McpConfig
      set({ config: saved || next })
    } catch (err) {
      console.error('[MCP] Failed to save config:', err)
    }
  },

  setLocalServerReadOnly: async (readOnly: boolean) => {
    const curr = get().config
    await get().saveConfig({
      ...curr,
      localServer: { ...curr.localServer, readOnly }
    })
    await get().refreshSnippet(readOnly)

    // Keep any already-connected host apps (Claude, Antigravity, Codex)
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
            message: `Connected Brinsharp to ${updated.name} — restart or start a new chat to use your workspace`,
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
  }
}))
