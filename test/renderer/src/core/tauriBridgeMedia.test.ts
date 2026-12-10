import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const hoisted = vi.hoisted(() => {
  const gmail = {
    listEmails: vi.fn(async () => 'listEmails'),
    getEmailDetails: vi.fn(async () => 'getEmailDetails'),
    sendEmail: vi.fn(async () => 'sendEmail'),
    modifyEmailLabels: vi.fn(async () => 'modifyEmailLabels'),
    trashEmail: vi.fn(async () => 'trashEmail'),
    getUnreadEmailCount: vi.fn(async () => 'getUnreadEmailCount'),
    listEmailLabels: vi.fn(async () => 'listEmailLabels'),
    pickEmailAttachments: vi.fn(async () => 'pickEmailAttachments'),
    showEmailNotification: vi.fn(async () => 'showEmailNotification')
  }
  const engine = {
    exportPreview: vi.fn(async (p: unknown) => ({ fn: 'exportPreview', p })),
    exportHTML: vi.fn(async (p: unknown) => ({ fn: 'exportHTML', p })),
    exportPDF: vi.fn(async (p: unknown) => ({ fn: 'exportPDF', p })),
    exportDocs: vi.fn(async (p: unknown) => ({ fn: 'exportDocs', p })),
    exportMarkdown: vi.fn(async (p: unknown) => ({ fn: 'exportMarkdown', p })),
    exportMarkdownBundle: vi.fn(async (p: unknown) => ({ fn: 'exportMarkdownBundle', p })),
    exportZip: vi.fn(async (p: unknown) => ({ fn: 'exportZip', p })),
    exportText: vi.fn(async (p: unknown) => ({ fn: 'exportText', p })),
    exportBatch: vi.fn(async (p: unknown) => ({ fn: 'exportBatch', p })),
    exportCombined: vi.fn(async (p: unknown) => ({ fn: 'exportCombined', p })),
    onBatchExportProgress: vi.fn()
  }
  const drive = {
    backupWorkspaceToDrive: vi.fn(async () => 'backupWorkspaceToDrive'),
    backupFileToDrive: vi.fn(async () => 'backupFileToDrive'),
    cancelGoogleDriveBackup: vi.fn(async () => 'cancelGoogleDriveBackup')
  }
  return { gmail, engine, drive, invoke: vi.fn(async () => undefined as unknown) }
})

vi.mock('@tauri-apps/api/core', () => ({ invoke: hoisted.invoke }))
vi.mock('../../../../src/renderer/src/core/gmailClient', () => hoisted.gmail)
vi.mock('../../../../src/renderer/src/features/export/exportEngine', () => hoisted.engine)
vi.mock('../../../../src/renderer/src/core/googleDriveClient', () => hoisted.drive)

import { createMediaAndServicesBridge } from '../../../../src/renderer/src/core/tauriBridgeMedia'

function makeBridge() {
  const settingsListeners = new Set<(s: never) => void>()
  const emitBackupProgress = vi.fn()
  const bridge = createMediaAndServicesBridge({
    settingsListeners: settingsListeners as never,
    emitBackupProgress
  })
  return { bridge, settingsListeners, emitBackupProgress }
}

beforeEach(() => {
  hoisted.invoke.mockReset()
  hoisted.invoke.mockResolvedValue(undefined)
  for (const fn of Object.values(hoisted.engine)) fn.mockClear()
  for (const fn of Object.values(hoisted.drive)) fn.mockClear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createMediaAndServicesBridge settings/memory', () => {
  it('getSetting defaults the key to null; getTheme targets the theme key', async () => {
    const { bridge } = makeBridge()
    await bridge.getSetting()
    expect(hoisted.invoke).toHaveBeenCalledWith('get_setting', { key: null })
    await bridge.getSetting('fontSize')
    expect(hoisted.invoke).toHaveBeenLastCalledWith('get_setting', { key: 'fontSize' })
    await bridge.getTheme()
    expect(hoisted.invoke).toHaveBeenLastCalledWith('get_setting', { key: 'theme' })
    await bridge.saveTheme('dark')
    expect(hoisted.invoke).toHaveBeenLastCalledWith('save_setting', {
      key: 'theme',
      value: 'dark'
    })
  })

  it('saveSetting notifies listeners, dispatches the saved event and returns the IPC result', async () => {
    hoisted.invoke.mockResolvedValueOnce('saved-ok')
    const { bridge } = makeBridge()
    const listener = vi.fn()
    bridge.onSettingsChanged(listener as never)
    const onSaved = vi.fn()
    window.addEventListener('lumina-setting-saved', onSaved)

    const res = await bridge.saveSetting('theme', 'dark')
    expect(res).toBe('saved-ok')
    expect(hoisted.invoke).toHaveBeenCalledWith('save_setting', { key: 'theme', value: 'dark' })
    expect(listener).toHaveBeenCalledWith({ theme: 'dark' })
    expect(onSaved).toHaveBeenCalledTimes(1)
    const detail = (onSaved.mock.calls[0][0] as CustomEvent).detail
    expect(detail).toEqual({ keys: ['theme'] })
    window.removeEventListener('lumina-setting-saved', onSaved)
  })

  it('saveSettings batch-notifies with the whole patch and all keys', async () => {
    const { bridge } = makeBridge()
    const listener = vi.fn()
    bridge.onSettingsChanged(listener as never)
    const onSaved = vi.fn()
    window.addEventListener('lumina-setting-saved', onSaved)

    await bridge.saveSettings({ fontSize: 18, dark: true })
    expect(hoisted.invoke).toHaveBeenCalledWith('save_settings', {
      newSettings: { fontSize: 18, dark: true }
    })
    expect(listener).toHaveBeenCalledWith({ fontSize: 18, dark: true })
    const detail = (onSaved.mock.calls[0][0] as CustomEvent).detail
    expect(detail).toEqual({ keys: ['fontSize', 'dark'] })
    window.removeEventListener('lumina-setting-saved', onSaved)
  })

  it('onSettingsChanged unsubscribe stops notifications', async () => {
    const { bridge } = makeBridge()
    const listener = vi.fn()
    const unsubscribe = bridge.onSettingsChanged(listener as never)
    unsubscribe()
    await bridge.saveSetting('theme', 'dark')
    expect(listener).not.toHaveBeenCalled()
  })

  it('memory commands map to load_memory/save_memory', async () => {
    const { bridge } = makeBridge()
    await bridge.loadMemory()
    await bridge.saveMemory({ user: {} })
    await bridge.getUserMemory()
    await bridge.saveUserMemory({ user: {} })
    expect(hoisted.invoke.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      'load_memory',
      'save_memory',
      'load_memory',
      'save_memory'
    ])
  })
})

describe('createMediaAndServicesBridge export pipeline', () => {
  it('delegates every export variant to the lazy export engine', async () => {
    const { bridge } = makeBridge()
    const payload = { id: 'x' }
    await expect(bridge.exportPreview(payload)).resolves.toEqual({ fn: 'exportPreview', p: payload })
    await expect(bridge.exportHTML(payload)).resolves.toMatchObject({ fn: 'exportHTML' })
    await expect(bridge.exportPDF(payload)).resolves.toMatchObject({ fn: 'exportPDF' })
    await expect(bridge.exportDocs(payload)).resolves.toMatchObject({ fn: 'exportDocs' })
    await expect(bridge.exportMarkdown(payload)).resolves.toMatchObject({ fn: 'exportMarkdown' })
    await expect(bridge.exportMarkdownBundle(payload)).resolves.toMatchObject({
      fn: 'exportMarkdownBundle'
    })
    await expect(bridge.exportZip(payload)).resolves.toMatchObject({ fn: 'exportZip' })
    await expect(bridge.exportText(payload)).resolves.toMatchObject({ fn: 'exportText' })
    await expect(bridge.exportBatch(payload)).resolves.toMatchObject({ fn: 'exportBatch' })
    await expect(bridge.exportCombined(payload)).resolves.toMatchObject({ fn: 'exportCombined' })
  })

  it('onBatchExportProgress binds the engine bridge once and fans out progress', async () => {
    const { bridge } = makeBridge()
    const first = vi.fn()
    const second = vi.fn()
    const unsubFirst = bridge.onBatchExportProgress(first)
    bridge.onBatchExportProgress(second)
    await vi.waitFor(() => expect(hoisted.engine.onBatchExportProgress).toHaveBeenCalledTimes(1))

    const engineCallback = hoisted.engine.onBatchExportProgress.mock.calls[0][0] as (
      p: unknown
    ) => void
    engineCallback({ percent: 50 })
    expect(first).toHaveBeenCalledWith({ percent: 50 })
    expect(second).toHaveBeenCalledWith({ percent: 50 })

    unsubFirst()
    engineCallback({ percent: 75 })
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(2)
  })
})

describe('createMediaAndServicesBridge drive/gmail/mcp/oauth', () => {
  it('backup commands delegate to the lazy Drive client with the progress emitter', async () => {
    const { bridge, emitBackupProgress } = makeBridge()
    await expect(bridge.backupWorkspace()).resolves.toBe('backupWorkspaceToDrive')
    expect(hoisted.drive.backupWorkspaceToDrive).toHaveBeenCalledWith('zip', emitBackupProgress)
    await bridge.backupWorkspace('folder')
    expect(hoisted.drive.backupWorkspaceToDrive).toHaveBeenLastCalledWith(
      'folder',
      emitBackupProgress
    )
    await bridge.backupFile({ id: 'n1' })
    expect(hoisted.drive.backupFileToDrive).toHaveBeenCalledWith({ id: 'n1' }, emitBackupProgress)
    await bridge.cancelBackup()
    expect(hoisted.drive.cancelGoogleDriveBackup).toHaveBeenCalledTimes(1)
  })

  it('exposes the gmail client functions by reference', () => {
    const { bridge } = makeBridge()
    expect(bridge.listEmails).toBe(hoisted.gmail.listEmails)
    expect(bridge.sendEmail).toBe(hoisted.gmail.sendEmail)
    expect(bridge.getUnreadEmailCount).toBe(hoisted.gmail.getUnreadEmailCount)
  })

  it('google login commands and MCP config commands map to IPC', async () => {
    const { bridge } = makeBridge()
    await bridge.loginWithGoogle('client-id')
    await bridge.getGoogleUser()
    await bridge.logoutFromGoogle()
    await bridge.mcpGetConfig()
    await bridge.mcpSaveConfig({ a: 1 })
    await bridge.mcpGetServerSnippet()
    await bridge.mcpGetServerSnippet(true)
    await bridge.mcpListHostApps()
    await bridge.mcpInstallHostApp('vscode')
    await bridge.mcpUninstallHostApp('vscode')
    await bridge.mcpOpenHostAppDir('vscode')
    expect(hoisted.invoke.mock.calls).toEqual([
      ['login_with_google', { clientId: 'client-id' }],
      ['get_google_user'],
      ['logout_from_google'],
      ['mcp_get_config'],
      ['mcp_save_config', { config: { a: 1 } }],
      ['mcp_get_server_snippet', { readOnly: null }],
      ['mcp_get_server_snippet', { readOnly: true }],
      ['mcp_list_host_apps'],
      ['mcp_install_host_app', { appId: 'vscode', readOnly: null }],
      ['mcp_uninstall_host_app', { appId: 'vscode' }],
      ['mcp_open_host_app_dir', { appId: 'vscode' }]
    ])
  })

  it('openrouter oauth commands map to IPC', async () => {
    const { bridge } = makeBridge()
    await bridge.openRouterOAuthLogin()
    await bridge.openRouterOAuthCancel()
    expect(hoisted.invoke.mock.calls).toEqual([
      ['openrouter_oauth_login'],
      ['openrouter_oauth_cancel']
    ])
  })
})
