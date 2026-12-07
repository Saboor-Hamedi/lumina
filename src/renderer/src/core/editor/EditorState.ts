import { useState, useEffect, useRef, useCallback } from 'react'
import { computeMinimalChange } from './editorDiff'
import { useSettingsStore } from '../store/SettingStore'
import { useWorkspaceStore } from '../store/workspaceStore'
import { stripMarkdownFrontmatter } from '../../../../shared/frontmatter'
import type { UseEditorStateProps, UseEditorStateReturn, Snippet } from './types'

export interface ConflictPrompt {
  snippetCode?: string
  snippetTitle?: string
}

/**
 * Hardened Editor State Hook (`EditorState.ts`)
 *
 * Responsibilities:
 * - Manages active snippet synchronization and tab switching
 * - Manages dirty state, save state, and local code refs
 * - Handles debounced auto-saving (1500ms) and unmount auto-saving
 * - Detects external file conflicts (suppresses chokidar watcher echoes)
 * - Manages conflict overwrite modal state
 */
export function useEditorState({
  snippet,
  onSave,
  showToast,
  realViewRef,
  editorHandleRef
}: UseEditorStateProps): UseEditorStateReturn {
  const [title, setTitle] = useState<string>(snippet?.title || '')
  const titleStateRef = useRef<string>(title)
  useEffect(() => {
    titleStateRef.current = title
  }, [title])

  const [isDirty, setIsDirty] = useState<boolean>(false)
  const isDirtyRef = useRef<boolean>(false)
  useEffect(() => {
    isDirtyRef.current = isDirty
  }, [isDirty])
  const [isSaving, setIsSaving] = useState<boolean>(false)
  const [editorKey, setEditorKey] = useState<number>(Date.now())
  const [conflictPrompt, setConflictPrompt] = useState<ConflictPrompt | null>(null)

  const isMountedRef = useRef<boolean>(true)
  const isSavingRef = useRef<boolean>(false)
  const isSyncingExternalRef = useRef<boolean>(false)
  // Monotonic edit counter + follow-up queue prevent edits made during an in-flight
  // save from having their dirty flag cleared or losing an explicit Ctrl+S request.
  const editVersionRef = useRef<number>(0)
  const pendingSaveRef = useRef<{ queued: boolean; isManual: boolean }>({
    queued: false,
    isManual: false
  })
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null)
  const handleSaveRef = useRef<((isManual?: boolean) => Promise<void>) | null>(null)
  const snippetRef = useRef<Snippet | null>(snippet)
  const prevIncomingCodeRef = useRef<string>(snippet?.code ?? '')
  const latestCodeRef = useRef<string>(snippet?.code || '')
  const lastSavedCodeRef = useRef<string>(snippet?.code || '')
  const lastSaveTimeRef = useRef<number>(0)

  const setDirty = useWorkspaceStore((state: any) => state.setDirty)

  // --- Save Logic ---
  const handleSave = useCallback(async (isManual = false) => {
    if (
      !isMountedRef.current ||
      !snippetRef.current ||
      snippetRef.current.isOversized ||
      !snippet?.id ||
      !editorHandleRef.current
    ) {
      return
    }

    if (isSavingRef.current) {
      // Queue a follow-up save so manual Ctrl+S or edits during auto-save are never dropped.
      pendingSaveRef.current = {
        queued: true,
        isManual: pendingSaveRef.current.isManual || isManual
      }
      return
    }

    let shouldFlushFollowUp = false
    let followUpManual = false

    try {
      isSavingRef.current = true
      setIsSaving(true)
      const saveVersion = editVersionRef.current
      const code = editorHandleRef.current.getMarkdown()

      const snippetToSave: Snippet = {
        ...snippetRef.current,
        code: code ?? '',
        title: title.trim() || snippetRef.current.title || 'Untitled',
        timestamp: Date.now()
      }

      // Track save time and saved code before await to suppress file-watcher echoes
      lastSavedCodeRef.current = code ?? ''
      latestCodeRef.current = code ?? ''
      lastSaveTimeRef.current = Date.now()

      const updatedSnippet = await onSave(snippetToSave)

      if (isMountedRef.current) {
        // Keep prevIncomingCodeRef in sync with what we just saved so stale props never resurrect old content
        prevIncomingCodeRef.current = code ?? ''
        if (updatedSnippet && typeof updatedSnippet === 'object' && 'title' in updatedSnippet && updatedSnippet.title && updatedSnippet.title !== title) {
          setTitle(updatedSnippet.title)
        }

        // Only clear dirty state if no newer edits arrived while this save was in flight.
        if (editVersionRef.current === saveVersion) {
          setIsDirty(false)
          setDirty(snippet.id, false)
        } else {
          pendingSaveRef.current = {
            queued: true,
            isManual: pendingSaveRef.current.isManual || isManual
          }
        }

        // Only show "Saved" toast for explicit manual saves (Ctrl + S), never for background Auto-Save
        if (isManual && editVersionRef.current === saveVersion) {
          const currentSettings = (useSettingsStore.getState() as any).settings
          if (
            currentSettings?.notificationsEnabled !== false &&
            currentSettings?.notifyOnNoteSave !== false
          ) {
            showToast('Saved', 'success')
          }
        }
      }
    } catch (error) {
      console.error('[EditorState] Save failed:', error)
    } finally {
      isSavingRef.current = false
      if (isMountedRef.current) {
        setIsSaving(false)
        if (pendingSaveRef.current.queued) {
          shouldFlushFollowUp = true
          followUpManual = pendingSaveRef.current.isManual
          pendingSaveRef.current = { queued: false, isManual: false }
        }
      }
    }

    if (shouldFlushFollowUp && isMountedRef.current) {
      queueMicrotask(() => {
        if (isMountedRef.current && handleSaveRef.current) {
          void handleSaveRef.current(followUpManual)
        }
      })
    }
  }, [snippet?.id, title, onSave, setDirty, editorHandleRef, showToast])

  handleSaveRef.current = handleSave

  // --- Change Handler ---
  const handleMarkdownChange = useCallback(
    (newContent: string) => {
      if (snippet?.isOversized || isSyncingExternalRef.current) return

      editVersionRef.current += 1
      latestCodeRef.current = newContent
      setIsDirty(true)
      if (snippet?.id) {
        setDirty(snippet.id, true)
        useWorkspaceStore.getState().setDraft?.(snippet.id, newContent)
      }

      const settings = (useSettingsStore.getState() as any).settings
      if (settings?.autoSave) {
        if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = setTimeout(() => {
          if (
            isMountedRef.current &&
            snippetRef.current?.id === snippet?.id &&
            handleSaveRef.current
          ) {
            handleSaveRef.current()
          }
        }, 1500)
      }
    },
    [snippet?.id, snippet?.isOversized, setDirty]
  )

  // --- Snippet Sync & External Conflict Detection ---
  useEffect(() => {
    const previousSnippet = snippetRef.current
    snippetRef.current = snippet
    setTitle(snippet?.title || '')

    const isSameFile = previousSnippet?.id === snippet?.id

    if (!isSameFile) {
      // Tab switched: React key on AtomicCodeMirrorEditor handles remount
      const initialCode = snippet?.code ?? ''
      editVersionRef.current = 0
      pendingSaveRef.current = { queued: false, isManual: false }
      prevIncomingCodeRef.current = initialCode
      lastSavedCodeRef.current = initialCode
      latestCodeRef.current = initialCode
      setIsDirty(false)
      setConflictPrompt(null)
      return
    }

    if (editorHandleRef.current) {
      const incomingCode = snippet?.code ?? ''

      // Only react when `snippet.code` actually changed from the previous prop value.
      // Prevents local dirty-state transitions or stale props during/after save from
      // resurrecting deleted content or triggering false OverwriteModal conflicts.
      if (incomingCode === prevIncomingCodeRef.current) {
        return
      }
      prevIncomingCodeRef.current = incomingCode

      // Never overwrite or flag conflicts while a local save is in flight
      if (isSavingRef.current) {
        return
      }

      const currentCode = editorHandleRef.current.getMarkdown()

      // If store snippet content matches current editor text or latest edits, sync and do nothing
      if (incomingCode === currentCode || incomingCode === latestCodeRef.current) {
        lastSavedCodeRef.current = incomingCode
        return
      }

      // Normalize content to compare bodies without frontmatter formatting noise
      const incomingClean = stripMarkdownFrontmatter(incomingCode).content.trim()
      const lastSavedClean = stripMarkdownFrontmatter(lastSavedCodeRef.current).content.trim()
      const currentClean = stripMarkdownFrontmatter(currentCode).content.trim()

      // If what is on disk matches what Lumina last saved, it is Lumina's own save/chokidar echo!
      // This is NEVER an external modification conflict, regardless of how much time has passed.
      if (incomingClean === lastSavedClean || incomingCode === lastSavedCodeRef.current) {
        lastSavedCodeRef.current = incomingCode
        return
      }

      // If disk content already matches the current editor content (ignoring whitespace),
      // update our saved pointer and do nothing.
      if (incomingClean === currentClean) {
        lastSavedCodeRef.current = incomingCode
        return
      }

      // A genuine external conflict ONLY occurs if:
      // 1. The user has active unsaved local changes (isDirtyRef.current === true)
      // 2. The incoming disk content differs from what Lumina last saved
      // 3. The incoming disk content differs from what the user has typed
      const hasUnsavedEdits = isDirtyRef.current && currentClean !== lastSavedClean

      if (hasUnsavedEdits) {
        // True conflict from an external editor or process
        setConflictPrompt({
          snippetCode: incomingCode,
          snippetTitle: snippet?.title || 'Untitled'
        })
      } else {
        // Safe to sync external changes silently (e.g. git checkout, external edits when not dirty)
        setIsDirty(false)
        lastSavedCodeRef.current = incomingCode
        latestCodeRef.current = incomingCode

        if (realViewRef.current) {
          const view = realViewRef.current
          const currentDoc = view.state.doc.toString()
          // Only dispatch if the content actually changed non-trivially to avoid wiping intentional leading blank lines
          if (currentDoc !== incomingCode && currentDoc.trim() !== incomingCode.trim()) {
            const minimalChange = computeMinimalChange(currentDoc, incomingCode)
            if (minimalChange.from !== minimalChange.to || minimalChange.insert.length > 0) {
              isSyncingExternalRef.current = true
              try {
                view.dispatch({
                  changes: minimalChange
                })
              } finally {
                isSyncingExternalRef.current = false
              }
            }
          }
        } else {
          if (currentCode !== incomingCode && currentCode.trim() !== incomingCode.trim()) {
            setEditorKey((k) => k + 1)
          }
        }
      }
    }
  }, [snippet, editorHandleRef, realViewRef])

  // --- Auto-Save on State Change ---
  useEffect(() => {
    if (!snippet?.id || !isDirty) return
    const settings = (useSettingsStore.getState() as any).settings
    if (!settings?.autoSave) return

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
    const timer = setTimeout(() => {
      if (
        isMountedRef.current &&
        snippetRef.current?.id === snippet.id &&
        handleSaveRef.current
      ) {
        handleSaveRef.current()
      }
    }, 1500)
    autoSaveTimerRef.current = timer
    return () => clearTimeout(timer)
  }, [isDirty, title, snippet?.id])

  // --- Cleanup & Unmount Auto-Save ---
  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)

      const currentSettings = (useSettingsStore.getState() as any).settings
      const wsState = useWorkspaceStore.getState() as any
      const dirtyIds = wsState.dirtyNoteIds || []
      const liveNotes = wsState.notes || []

      // Only flush unmount auto-save if this note ID still exists in the live workspace store.
      // If the note was deleted or remapped by an external write (e.g. OpenCode / git rewriting
      // the file without Lumina's frontmatter id), NEVER clobber the external tool's new file!
      const stillExistsInStore =
        snippetRef.current &&
        liveNotes.some((n: any) => n.id === snippetRef.current?.id)

      if (
        currentSettings?.autoSave &&
        stillExistsInStore &&
        snippetRef.current &&
        dirtyIds.includes(snippetRef.current.id)
      ) {
        const codeToSave = latestCodeRef.current
        const snippetToSave: Snippet = {
          ...snippetRef.current,
          code: codeToSave ?? '',
          title: titleStateRef.current.trim() || snippetRef.current.title || 'Untitled',
          timestamp: Date.now()
        }
        const saveAction = wsState.saveNote || wsState.saveSnippet
        if (saveAction) {
          saveAction(snippetToSave).catch((err: any) => console.error('[Unmount AutoSave] Failed:', err))
        }
      }
    }
  }, [])

  // --- Conflict Modal Handlers ---
  const handleOverwriteClose = useCallback(() => {
    // User chose "Keep My Edits": preserve user's local edits and save them
    if (conflictPrompt) {
      lastSavedCodeRef.current = latestCodeRef.current
      if (handleSaveRef.current) {
        handleSaveRef.current()
      }
    }
    setConflictPrompt(null)
  }, [conflictPrompt])

  const handleOverwriteConfirm = useCallback(async () => {
    if (!conflictPrompt) return
    const code = conflictPrompt.snippetCode || ''
    setIsDirty(false)
    if (snippet?.id) {
      setDirty(snippet.id, false)
    }
    lastSavedCodeRef.current = code
    latestCodeRef.current = code
    if (realViewRef.current) {
      const view = realViewRef.current
      const currentDoc = view.state.doc.toString()
      if (currentDoc !== code) {
        const minimalChange = computeMinimalChange(currentDoc, code)
        if (minimalChange.from !== minimalChange.to || minimalChange.insert.length > 0) {
          // Guard with `isSyncingExternalRef` so accepting external content doesn't
          // trigger `handleMarkdownChange` and immediately re-mark the note as dirty.
          isSyncingExternalRef.current = true
          try {
            view.dispatch({
              changes: minimalChange
            })
          } finally {
            isSyncingExternalRef.current = false
          }
        }
      }
    } else {
      setEditorKey((k) => k + 1)
    }
    setConflictPrompt(null)
  }, [conflictPrompt, realViewRef, snippet?.id, setDirty])

  return {
    title,
    setTitle,
    isDirty,
    setIsDirty,
    isDirtyRef,
    isSaving,
    editorKey,
    conflictPrompt,
    setConflictPrompt,
    snippetRef,
    latestCodeRef,
    lastSavedCodeRef,
    lastSaveTimeRef,
    handleSave,
    handleMarkdownChange,
    handleOverwriteClose,
    handleOverwriteConfirm
  }
}

// Named alias and default export
export const EditorState = useEditorState
export default useEditorState
