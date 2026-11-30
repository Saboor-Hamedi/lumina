import { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { buildShortcutGroups, DEFAULT_SHORTCUTS, ShortcutItem, ShortcutGroup } from '../../../core/shortcuts/defaultShortcuts'
import { useSettingsStore } from '../../../core/store/SettingStore'
import {
  normalizeCombo,
  findConflict,
  formatDisplayCombo,
  getModifiers,
  getMainKey
} from '../../../core/shortcuts/components/ShortcutRenameBox'

export { normalizeCombo, findConflict, formatDisplayCombo, getModifiers, getMainKey }

interface WindowApiWithShortcuts {
  pauseGlobalShortcuts?: () => Promise<void>
  resumeGlobalShortcuts?: () => Promise<void>
  syncGlobalSpotlightShortcut?: (shortcut?: string) => Promise<void>
}

/**
 * Custom hook to manage keyboard shortcut groups, search filtering, inline key combo recording,
 * conflict validation, and persistence to SettingStore.
 */
export function useShortcutManager() {
  const [filterQuery, setFilterQuery] = useState('')
  const [editingShortcutId, setEditingShortcutId] = useState<string | null>(null)
  const [recordingDisplay, setRecordingDisplay] = useState('')
  const [committedKey, setCommittedKey] = useState('')
  const [isComplete, setIsComplete] = useState(false)
  const [isTaken, setIsTaken] = useState(false)

  const isCompleteRef = useRef(isComplete)
  const committedKeyRef = useRef(committedKey)
  const isTakenRef = useRef(isTaken)
  const editingIdRef = useRef<string | null>(editingShortcutId)
  const inlineInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    isCompleteRef.current = isComplete
  }, [isComplete])

  useEffect(() => {
    committedKeyRef.current = committedKey
  }, [committedKey])

  useEffect(() => {
    isTakenRef.current = isTaken
  }, [isTaken])

  useEffect(() => {
    editingIdRef.current = editingShortcutId
  }, [editingShortcutId])

  const shortcuts = useSettingsStore((state) => state.settings.shortcuts) || {}
  const updateSetting = useSettingsStore((state) => state.updateSetting)

  // Build groups using stored custom shortcuts
  const groups: ShortcutGroup[] = useMemo(() => buildShortcutGroups(shortcuts), [shortcuts])

  // Flatten all items for conflict checking
  const allShortcuts: ShortcutItem[] = useMemo(() => {
    return groups.flatMap((g) => g.items)
  }, [groups])

  // Save updated shortcut (cleans up app_config.json if restored to default)
  const handleSaveShortcut = useCallback(
    (shortcutId: string, newKey: string) => {
      const updated = { ...shortcuts }
      const defaultDef = DEFAULT_SHORTCUTS.find((s) => s.id === shortcutId)
      if (defaultDef && newKey === defaultDef.defaultKey) {
        delete updated[shortcutId]
      } else {
        updated[shortcutId] = newKey
      }
      updateSetting('shortcuts', updated)
      if (shortcutId === 'spotlight') {
        const api = (window as unknown as { api?: WindowApiWithShortcuts }).api
        const resolved = updated.spotlight || defaultDef?.defaultKey || 'Ctrl + Space'
        api?.syncGlobalSpotlightShortcut?.(resolved).catch(() => {})
      }
    },
    [shortcuts, updateSetting]
  )

  // Cancel inline editing
  const cancelEditing = useCallback(() => {
    setEditingShortcutId(null)
    setRecordingDisplay('')
    setCommittedKey('')
    setIsComplete(false)
    setIsTaken(false)
    editingIdRef.current = null
    if (typeof window !== 'undefined') {
      ;(window as unknown as { __isRecordingShortcut?: boolean }).__isRecordingShortcut = false
    }

    const api = (window as unknown as { api?: WindowApiWithShortcuts }).api
    if (api?.resumeGlobalShortcuts) {
      api.resumeGlobalShortcuts().catch(() => {})
    }
  }, [])

  // Start editing a shortcut inline
  const startEditing = useCallback(
    (item: ShortcutItem) => {
      // Mark recording immediately (synchronously) before React commits so no keydown races
      if (typeof window !== 'undefined') {
        ;(window as unknown as { __isRecordingShortcut?: boolean }).__isRecordingShortcut = true
      }
      editingIdRef.current = item.id

      const api = (window as unknown as { api?: WindowApiWithShortcuts }).api
      if (api?.pauseGlobalShortcuts) {
        api.pauseGlobalShortcuts().catch(() => {})
      }

      const currentKey = item.key || item.defaultKey || ''
      setEditingShortcutId(item.id)
      setRecordingDisplay(currentKey)
      setCommittedKey(currentKey)
      setIsComplete(Boolean(currentKey))
      setIsTaken(false)

      requestAnimationFrame(() => {
        if (inlineInputRef.current) {
          inlineInputRef.current.focus()
        }
      })
      setTimeout(() => {
        if (inlineInputRef.current) {
          inlineInputRef.current.focus()
        }
      }, 20)
    },
    []
  )

  // Ensure global hotkeys always resume if Settings unmounts while recording
  useEffect(() => {
    return () => {
      if (editingIdRef.current) {
        if (typeof window !== 'undefined') {
          ;(window as unknown as { __isRecordingShortcut?: boolean }).__isRecordingShortcut = false
        }
        const api = (window as unknown as { api?: WindowApiWithShortcuts }).api
        api?.resumeGlobalShortcuts?.().catch(() => {})
      }
    }
  }, [])

  // Click outside listener to cancel editing
  useEffect(() => {
    if (!editingShortcutId) return

    const handleOutsideClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.shortcut-inline-container')) {
        cancelEditing()
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [editingShortcutId, cancelEditing])

  // Key recording listener while inline editing is active
  useEffect(() => {
    if (!editingShortcutId) return

    if (typeof window !== 'undefined') {
      ;(window as unknown as { __isRecordingShortcut?: boolean }).__isRecordingShortcut = true
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()

      if (e.repeat) {
        return
      }

      const hasAnyModifier = e.ctrlKey || e.altKey || e.shiftKey || e.metaKey

      // 1. Bare Esc cancels
      if (e.key === 'Escape' && !hasAnyModifier) {
        cancelEditing()
        return
      }

      // 2. Bare Enter saves if valid
      if (e.key === 'Enter' && !hasAnyModifier) {
        if (isCompleteRef.current && !isTakenRef.current && committedKeyRef.current) {
          handleSaveShortcut(editingShortcutId, committedKeyRef.current)
          cancelEditing()
        }
        return
      }

      // 3. Bare Backspace/Delete resets to default (only if no modifiers pressed)
      if ((e.key === 'Backspace' || e.key === 'Delete') && !hasAnyModifier) {
        const def = DEFAULT_SHORTCUTS.find((s) => s.id === editingShortcutId)
        if (def) {
          setRecordingDisplay(def.defaultKey)
          setCommittedKey(def.defaultKey)
          setIsComplete(true)
          const conflict = findConflict(def.defaultKey, editingShortcutId, allShortcuts)
          setIsTaken(conflict)
        }
        return
      }

      const mainKey = getMainKey(e)
      const modifiers = getModifiers(e)

      if (!mainKey) {
        if (modifiers.length > 0) {
          setRecordingDisplay(modifiers.join(' + '))
          setIsComplete(false)
          setIsTaken(false)
        }
        return
      }

      const combo = [...modifiers, mainKey].join(' + ')
      setRecordingDisplay(combo)
      setCommittedKey(combo)
      setIsComplete(true)

      const conflict = findConflict(combo, editingShortcutId, allShortcuts)
      setIsTaken(conflict)
    }

    const handleKeyUp = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()

      if (!isCompleteRef.current) {
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          if (committedKeyRef.current) {
            setRecordingDisplay(committedKeyRef.current)
            setIsComplete(true)
            const conflict = findConflict(committedKeyRef.current, editingShortcutId, allShortcuts)
            setIsTaken(conflict)
          } else {
            setRecordingDisplay('')
            setIsComplete(false)
            setIsTaken(false)
          }
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true })
    window.addEventListener('keyup', handleKeyUp, { capture: true })

    return () => {
      if (typeof window !== 'undefined') {
        ;(window as unknown as { __isRecordingShortcut?: boolean }).__isRecordingShortcut = false
      }
      window.removeEventListener('keydown', handleKeyDown, { capture: true })
      window.removeEventListener('keyup', handleKeyUp, { capture: true })
    }
  }, [editingShortcutId, allShortcuts, cancelEditing, handleSaveShortcut])

  // Filter shortcuts based on user search query
  const filteredGroups = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return groups

    return groups
      .map((group) => {
        const matchingItems = group.items.filter(
          (item: ShortcutItem) =>
            item.label.toLowerCase().includes(q) ||
            item.key.toLowerCase().includes(q)
        )
        return {
          ...group,
          items: matchingItems
        }
      })
      .filter((group) => group.items.length > 0)
  }, [filterQuery, groups])

  return {
    filterQuery,
    setFilterQuery,
    editingShortcutId,
    recordingDisplay,
    committedKey,
    isTaken,
    inlineInputRef,
    filteredGroups,
    startEditing,
    cancelEditing,
    handleSaveShortcut
  }
}
