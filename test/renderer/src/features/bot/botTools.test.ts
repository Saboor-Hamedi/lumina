import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSettingsStore } from '../../../../../src/renderer/src/core/store/SettingStore'
import { useWorkspaceStore } from '../../../../../src/renderer/src/core/store/workspaceStore'
import {
  clearPendingActions,
  consumePendingAction,
  executeBotTool
} from '../../../../../src/renderer/src/features/bot/botTools'

describe('botTools CRUD & diagram creation', () => {
  const saveNote = vi.fn()
  const deleteNote = vi.fn()
  const updateSetting = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    clearPendingActions()
    saveNote.mockImplementation(async (n: any) => n)
    deleteNote.mockImplementation(async () => undefined)
    updateSetting.mockImplementation(async (key: string, value: any) => {
      useSettingsStore.setState((s: any) => ({
        settings: { ...s.settings, [key]: value }
      }))
    })
    useSettingsStore.setState((s: any) => ({
      settings: {
        ...s.settings,
        telegramBot: { enabled: true, token: 'tok', allowedUserIds: '42', aiReplies: true, reminders: [] }
      },
      updateSetting
    }))
    useWorkspaceStore.setState({
      notes: [
        {
          id: 'note-1',
          title: 'Supabase Proxy',
          code: 'initial body',
          folderId: 'Dev',
          language: 'markdown',
          timestamp: 100
        }
      ],
      snippets: [
        {
          id: 'note-1',
          title: 'Supabase Proxy',
          code: 'initial body',
          folderId: 'Dev',
          language: 'markdown',
          timestamp: 100
        }
      ],
      folders: ['Dev', 'Personal'],
      drafts: { 'note-1': 'live draft body' },
      saveNote,
      saveSnippet: saveNote,
      deleteNote
    } as any)
  })

  it('reads live draft content before saved code', async () => {
    const res = JSON.parse(await executeBotTool('read_note', { title: 'Supabase Proxy' }))
    expect(res.ok).toBe(true)
    expect(res.content).toBe('live draft body')
  })

  it('updates and clears a note in both saveNote and live drafts', async () => {
    const upd = JSON.parse(
      await executeBotTool('update_note', { title: 'Supabase Proxy', content: 'updated!' })
    )
    expect(upd.ok).toBe(true)
    expect(saveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'note-1', code: 'updated!' }))
    expect(useWorkspaceStore.getState().drafts['note-1']).toBe('updated!')

    const clr = JSON.parse(await executeBotTool('clear_note', { title: 'Supabase Proxy' }))
    expect(clr.ok).toBe(true)
    expect(saveNote).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'note-1', code: '' }))
    expect(useWorkspaceStore.getState().drafts['note-1']).toBe('')
  })

  it('creates a native .canvas diagram via buildCanvasSceneFromText', async () => {
    const res = JSON.parse(
      await executeBotTool('create_diagram', {
        title: 'Auth Flow',
        content: 'User -> API -> Database',
        folder: 'Dev'
      })
    )
    expect(res.ok).toBe(true)
    expect(res.fileName).toBe('Auth Flow.canvas')
    expect(res.elements).toBeGreaterThan(0)
    expect(saveNote).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Auth Flow',
        fileName: 'Auth Flow.canvas',
        language: 'canvas',
        type: 'canvas',
        folderId: 'Dev'
      })
    )
  })

  it('renames, moves, and deletes a note cleanly', async () => {
    const ren = JSON.parse(
      await executeBotTool('rename_note', { oldTitle: 'Supabase Proxy', newTitle: 'Edge Proxy' })
    )
    expect(ren.ok).toBe(true)
    expect(saveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'note-1', title: 'Edge Proxy' }))

    const mv = JSON.parse(
      await executeBotTool('move_note', { title: 'Supabase Proxy', folder: 'Personal' })
    )
    expect(mv.ok).toBe(true)
    expect(saveNote).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'note-1', folderId: 'Personal' })
    )

    const del = JSON.parse(await executeBotTool('delete_note', { title: 'Supabase Proxy' }))
    expect(del.ok).toBe(true)
    expect(deleteNote).toHaveBeenCalledWith('note-1', true)
    expect(useWorkspaceStore.getState().drafts['note-1']).toBeUndefined()
  })

  it('queues destructive actions for confirmation when requireConfirmation is true', async () => {
    const onConfirmRequest = vi.fn().mockResolvedValue(undefined)
    const pendingRaw = await executeBotTool(
      'delete_note',
      { title: 'Supabase Proxy' },
      { chatId: 99, requireConfirmation: true, onConfirmRequest }
    )
    const pending = JSON.parse(pendingRaw)
    expect(pending.ok).toBe(false)
    expect(pending.pendingConfirmation).toBe(true)
    expect(deleteNote).not.toHaveBeenCalled()
    expect(onConfirmRequest).toHaveBeenCalledTimes(1)

    const consumed = consumePendingAction(pending.actionId)
    expect(consumed?.action).toBe('delete_note')
    expect(consumed?.noteId).toBe('note-1')

    const clearPending = JSON.parse(
      await executeBotTool(
        'clear_note',
        { title: 'Supabase Proxy' },
        { chatId: 99, requireConfirmation: true, onConfirmRequest }
      )
    )
    expect(clearPending.pendingConfirmation).toBe(true)
    expect(saveNote).not.toHaveBeenCalled()
  })

  it('schedules, lists, and cancels reminders in app_config settings', async () => {
    const sched = JSON.parse(
      await executeBotTool(
        'schedule_reminder',
        { message: 'Check deploy', when: '15m' },
        { chatId: 777 }
      )
    )
    expect(sched.ok).toBe(true)
    expect(sched.recurrence).toBe('once')

    const listed = JSON.parse(await executeBotTool('list_reminders', {}))
    expect(listed.ok).toBe(true)
    expect(listed.count).toBe(1)
    expect(listed.reminders[0].message).toBe('Check deploy')

    const canceled = JSON.parse(await executeBotTool('cancel_reminder', { query: 'deploy' }))
    expect(canceled.ok).toBe(true)
    expect(canceled.removed).toBe(1)
    expect(canceled.remaining).toBe(0)
  })

  it('embeds a newly created diagram inside a target note when embedInNote is set', async () => {
    const res = JSON.parse(
      await executeBotTool('create_diagram', {
        title: 'Sync Flow',
        content: 'Phone -> Bot -> Vault',
        embedInNote: 'Supabase Proxy'
      })
    )
    expect(res.ok).toBe(true)
    expect(res.embeddedIn).toBe('Supabase Proxy')
    expect(useWorkspaceStore.getState().drafts['note-1']).toContain('![[Sync Flow.canvas]]')
  })

  it('updates both existing .canvas diagrams and in-note Mermaid blocks via update_diagram', async () => {
    // 1. Update Mermaid block inside a Markdown note
    const mdRes = JSON.parse(
      await executeBotTool('update_diagram', {
        title: 'Supabase Proxy',
        content: 'graph TD\nClient --> Edge --> DB'
      })
    )
    expect(mdRes.ok).toBe(true)
    expect(mdRes.type).toBe('mermaid-in-note')
    expect(useWorkspaceStore.getState().drafts['note-1']).toContain('Client --> Edge --> DB')

    // 2. Update existing .canvas diagram (replace + append)
    useWorkspaceStore.setState((s: any) => ({
      notes: [
        ...s.notes,
        {
          id: 'canvas-1',
          title: 'System Map',
          fileName: 'System Map.canvas',
          code: JSON.stringify({ type: 'lumina-draw', version: 2, elements: [] }),
          language: 'canvas',
          type: 'canvas',
          folderId: 'Dev',
          timestamp: 200
        }
      ]
    }))

    const replaced = JSON.parse(
      await executeBotTool('update_diagram', {
        title: 'System Map',
        content: 'User -> API -> DB',
        mode: 'replace'
      })
    )
    expect(replaced.ok).toBe(true)
    expect(replaced.type).toBe('canvas')
    expect(replaced.elements).toBeGreaterThan(0)

    const appended = JSON.parse(
      await executeBotTool('update_diagram', {
        title: 'System Map',
        content: 'Cache -> Queue',
        mode: 'append'
      })
    )
    expect(appended.ok).toBe(true)
    expect(appended.elements).toBeGreaterThan(replaced.elements)
  })

  it('blocks destructive and PC file tools when strictPrivacyLock is on and allowlist is empty', async () => {
    useSettingsStore.setState((s: any) => ({
      settings: {
        ...s.settings,
        telegramBot: {
          enabled: true,
          token: 'tok',
          allowedUserIds: '',
          strictPrivacyLock: true,
          aiReplies: true
        }
      }
    }))

    const delBlocked = JSON.parse(await executeBotTool('delete_note', { title: 'Supabase Proxy' }))
    expect(delBlocked.ok).toBe(false)
    expect(delBlocked.blockedByPrivacyLock).toBe(true)
    expect(deleteNote).not.toHaveBeenCalled()

    const pcBlocked = JSON.parse(await executeBotTool('search_pc_files', { query: 'invoice' }))
    expect(pcBlocked.ok).toBe(false)
    expect(pcBlocked.blockedByPrivacyLock).toBe(true)

    // Non-sensitive read still works
    const readOk = JSON.parse(await executeBotTool('read_note', { title: 'Supabase Proxy' }))
    expect(readOk.ok).toBe(true)
  })
})
