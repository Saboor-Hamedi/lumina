import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { McpSettingsPanel, useMcpStore } from '../../../../../src/renderer/src/features/MCP'

describe('MCP Apps Settings (Claude, Antigravity, Codex)', () => {
  const mockHostApps = [
    { id: 'claude', name: 'Claude', configPath: 'C:/Claude/claude_desktop_config.json', detected: true, connected: false },
    { id: 'antigravity', name: 'Antigravity', configPath: 'C:/.gemini/config/mcp_config.json', detected: true, connected: true },
    { id: 'codex', name: 'Codex', configPath: 'C:/.codex/config.toml', detected: true, connected: false }
  ]

  let apiMock: Record<string, any>

  beforeEach(() => {
    vi.clearAllMocks()
    useMcpStore.setState({
      config: { localServer: { readOnly: true } },
      hostApps: [],
      busyHostAppId: null,
      snippet: null,
      hydrated: false,
      loading: false
    })

    apiMock = {
      mcpGetConfig: vi.fn().mockResolvedValue({ localServer: { readOnly: true } }),
      mcpSaveConfig: vi.fn().mockImplementation(async (cfg) => cfg),
      mcpGetServerSnippet: vi.fn().mockResolvedValue({
        executablePath: 'C:/lumina.exe',
        vaultPath: 'C:/workspace',
        readOnly: true,
        configJson: '{"mcpServers":{"lumina":{"command":"C:/lumina.exe","args":["--mcp"]}}}'
      }),
      mcpListHostApps: vi.fn().mockResolvedValue(mockHostApps),
      mcpInstallHostApp: vi.fn().mockImplementation(async (appId: string) => {
        const app = mockHostApps.find((a) => a.id === appId)!
        return { ...app, connected: true }
      }),
      mcpUninstallHostApp: vi.fn().mockImplementation(async (appId: string) => {
        const app = mockHostApps.find((a) => a.id === appId)!
        return { ...app, connected: false }
      }),
      mcpOpenHostAppDir: vi.fn().mockResolvedValue(true)
    }

    ;(window as any).api = apiMock
  })

  it('renders only Claude, Antigravity, and Codex without External Tools or removed apps', async () => {
    render(<McpSettingsPanel />)

    await waitFor(() => {
      expect(screen.getByText('Claude')).toBeTruthy()
      expect(screen.getByText('Antigravity')).toBeTruthy()
      expect(screen.getByText('Codex')).toBeTruthy()
    })

    expect(screen.queryByText(/External Tools/i)).toBeNull()
    expect(screen.queryByText(/GitHub/i)).toBeNull()
    expect(screen.queryByText(/Filesystem/i)).toBeNull()
    expect(screen.queryByText(/Cursor/i)).toBeNull()
    expect(screen.queryByText(/Windsurf/i)).toBeNull()
  })

  it('connects Claude and Codex and disconnects Antigravity', async () => {
    render(<McpSettingsPanel />)

    await waitFor(() => {
      expect(screen.getByTitle('Connect Claude')).toBeTruthy()
    })

    fireEvent.click(screen.getByTitle('Connect Claude'))
    await waitFor(() => {
      expect(apiMock.mcpInstallHostApp).toHaveBeenCalledWith('claude', true)
      expect(screen.getByTitle('Disconnect Claude')).toBeTruthy()
    })

    fireEvent.click(screen.getByTitle('Connect Codex'))
    await waitFor(() => {
      expect(apiMock.mcpInstallHostApp).toHaveBeenCalledWith('codex', true)
      expect(screen.getByTitle('Disconnect Codex')).toBeTruthy()
    })

    fireEvent.click(screen.getByTitle('Disconnect Antigravity'))
    await waitFor(() => {
      expect(apiMock.mcpUninstallHostApp).toHaveBeenCalledWith('antigravity')
      expect(screen.getByTitle('Connect Antigravity')).toBeTruthy()
    })
  })

  it('syncs connected host apps when Read-Only Mode is toggled', async () => {
    render(<McpSettingsPanel />)

    await waitFor(() => {
      expect(screen.getByText('Read-Only Mode')).toBeTruthy()
    })

    const toggle = screen.getByRole('checkbox')
    fireEvent.click(toggle)

    await waitFor(() => {
      expect(apiMock.mcpSaveConfig).toHaveBeenCalledWith({ localServer: { readOnly: false } })
      expect(apiMock.mcpInstallHostApp).toHaveBeenCalledWith('antigravity', false)
    })
  })
})
