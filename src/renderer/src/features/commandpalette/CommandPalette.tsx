/**
 * =========================================================================
 * High-Performance Universal Command Palette (`CommandPalette.tsx`)
 * =========================================================================
 *
 * Orchestrator and source of truth for Lumina commands, settings, notes,
 * and quick-open discovery.
 *
 * Modular Architecture:
 * - `commandPaletteTypes.ts`   — Shared types, pre-indexed registries & note indexer
 * - `commandPaletteFilter.ts`  — Pure filtering, ranking & option-picker engine
 * - `CommandPaletteRow.tsx`    — Command icon resolver, HighlightText & row renderer
 * - `CommandPalettePreview.tsx`— Right-hand command/setting/note preview column
 * =========================================================================
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Search, ChevronRight, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useTag } from '../../core/hooks/useTag'
import { useMention } from '../../core/hooks/useMention'
import { useKeyboardShortcuts } from '../../core/shortcuts'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { useSettingsStore } from '../../core/store/SettingStore'
import type { CommandContext } from './utils/commandsRegistry'
import type { LuminaSettingDefinition } from './utils/settingsRegistry'
import { useI18n } from '../../core/i18n'
import { indexNotes, type PaletteItem } from './commandPaletteTypes'
import { filterPaletteItems } from './commandPaletteFilter'
import { CommandPaletteRow } from './CommandPaletteRow'
import { CommandPalettePreview } from './CommandPalettePreview'
import './css/commandPalette.css'

export type { PaletteItem } from './commandPaletteTypes'

export interface CommandPaletteProps {
  isOpen: boolean
  onClose: () => void
  items: PaletteItem[]
  onSelect: (item: PaletteItem) => void
  onNew?: () => void
  onToggleSettings?: (tab?: string) => void
  onToggleGraph?: () => void
  onToggleChat?: () => void
  onToggleDocs?: () => void
  onRename?: () => void
  initialQuery?: string
}

export const CommandPalette: React.FC<CommandPaletteProps> = React.memo(
  ({
    isOpen,
    onClose,
    items,
    onSelect,
    onNew,
    onToggleSettings,
    onToggleGraph,
    onToggleChat,
    onToggleDocs,
    onRename,
    initialQuery = ''
  }) => {
    const { t } = useI18n()
    const [query, setQuery] = useState<string>('')
    const [paletteMode, setPaletteMode] = useState<'notes' | 'commands'>(() =>
      initialQuery.trim().startsWith('>') ? 'commands' : 'notes'
    )
    const [selectedIndex, setSelectedIndex] = useState<number>(0)
    const [splitRatio, setSplitRatio] = useState<number>(47)
    const [activePromptSetting, setActivePromptSetting] = useState<LuminaSettingDefinition | null>(null)
    const [isPreviewReady, setIsPreviewReady] = useState<boolean>(false)

    const queryRef = useRef(query)
    queryRef.current = query
    const paletteModeRef = useRef(paletteMode)
    paletteModeRef.current = paletteMode

    const inputRef = useRef<HTMLInputElement>(null)
    const listRef = useRef<HTMLDivElement>(null)
    const itemRefs = useRef<(HTMLDivElement | null)[]>([])
    const isDraggingRef = useRef<boolean>(false)
    const isKeyboardNavRef = useRef<boolean>(false)
    const previousFocusRef = useRef<Element | null>(null)
    const paletteRef = useRef<HTMLDivElement>(null)

    const { dirtySnippetIds } = useWorkspaceStore(
      useShallow((state) => ({
        dirtySnippetIds: state.dirtyNoteIds || []
      }))
    )

    const settingsSnapshot = useSettingsStore((state) => state.settings)
    const dirtySet = useMemo(() => new Set(dirtySnippetIds), [dirtySnippetIds])

    const { tags } = useTag()
    const { mentions } = useMention()

    const indexedNotes = useMemo(() => indexNotes(items), [items])

    useKeyboardShortcuts({
      onEscape: isOpen
        ? () => {
            if (activePromptSetting) {
              setActivePromptSetting(null)
              setPaletteMode('commands')
              setQuery('>')
              setSelectedIndex(0)
              return true
            }
            onClose()
            return true
          }
        : undefined
    })

    useEffect(() => {
      if (!isOpen) return
      const handlePaletteShortcut = (event: Event) => {
        const mode = (event as CustomEvent<{ mode?: 'notes' | 'commands' }>).detail?.mode
        if (mode === 'commands') {
          if (!queryRef.current.trimStart().startsWith('>')) {
            setPaletteMode('commands')
            setActivePromptSetting(null)
            setQuery((prev) => `>${prev.replace(/^>\s*/, '')}`)
            setSelectedIndex(0)
            inputRef.current?.focus()
          } else {
            onClose()
          }
        } else if (mode === 'notes') {
          if (queryRef.current.trimStart().startsWith('>') || paletteModeRef.current !== 'notes') {
            setPaletteMode('notes')
            setActivePromptSetting(null)
            setQuery((prev) => prev.replace(/^>\s*/, ''))
            setSelectedIndex(0)
            inputRef.current?.focus()
          } else {
            onClose()
          }
        }
      }
      window.addEventListener('lumina-palette-shortcut', handlePaletteShortcut)
      return () => window.removeEventListener('lumina-palette-shortcut', handlePaletteShortcut)
    }, [isOpen, onClose])

    useEffect(() => {
      if (isOpen) {
        previousFocusRef.current = document.activeElement
        const trimmedInit = initialQuery.trim()
        const startsInCommands = trimmedInit.startsWith('>')
        setPaletteMode(startsInCommands ? 'commands' : 'notes')
        setQuery(startsInCommands ? `>${trimmedInit.slice(1).trimStart()}` : initialQuery)
        setSelectedIndex(0)
        setActivePromptSetting(null)
        setIsPreviewReady(false)
        const focusRaf = requestAnimationFrame(() => inputRef.current?.focus())
        return () => cancelAnimationFrame(focusRaf)
      }
      setActivePromptSetting(null)
      setIsPreviewReady(false)
      if (
        previousFocusRef.current &&
        typeof (previousFocusRef.current as HTMLElement).focus === 'function'
      ) {
        setTimeout(() => (previousFocusRef.current as HTMLElement)?.focus(), 10)
      }
      return undefined
    }, [isOpen, initialQuery])

    const filtered: PaletteItem[] = useMemo(
      () =>
        filterPaletteItems({
          query,
          items,
          indexedNotes,
          tags,
          mentions,
          activePromptSetting,
          settings: settingsSnapshot
        }),
      [query, items, indexedNotes, tags, mentions, activePromptSetting, settingsSnapshot]
    )

    useEffect(() => {
      itemRefs.current.length = filtered.length
      if (selectedIndex >= filtered.length && filtered.length > 0) {
        setSelectedIndex(filtered.length - 1)
      }
    }, [filtered.length, selectedIndex])

    useEffect(() => {
      if (isKeyboardNavRef.current && filtered.length > 0 && itemRefs.current[selectedIndex]) {
        itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' })
      }
    }, [selectedIndex, filtered.length])

    const commandContext: CommandContext = useMemo(
      () => ({
        onToggleSettings,
        onToggleGraph,
        onToggleChat,
        onToggleDocs,
        onRename,
        onNew,
        onClose
      }),
      [onToggleSettings, onToggleGraph, onToggleChat, onToggleDocs, onRename, onNew, onClose]
    )

    const executeItem = useCallback(
      async (item: PaletteItem) => {
        if (!item || item.disabled) return

        if (item.action === 'filter') {
          setQuery((item.value || '') + ' ')
          inputRef.current?.focus()
          return
        }

        if (item.matchType === 'setting-option') {
          if (activePromptSetting) {
            await activePromptSetting.setValue(item.value)
            setActivePromptSetting(null)
            setQuery('')
            onClose()
          }
          return
        }

        if (item.matchType === 'command' && item.command) {
          await item.command.execute(commandContext)
          onClose()
          return
        }

        if (item.matchType === 'setting' && item.settingDef) {
          const settingDef = item.settingDef
          const curVal = settingDef.getValue(useSettingsStore.getState().settings)

          if (settingDef.type === 'boolean') {
            await settingDef.setValue(!curVal)
            onClose()
            return
          }

          if (settingDef.type === 'enum' || settingDef.type === 'number') {
            setActivePromptSetting(settingDef)
            setQuery('')
            setSelectedIndex(0)
            return
          }

          if (settingDef.settingsTab) {
            onToggleSettings?.(settingDef.settingsTab)
            onClose()
            return
          }

          if (typeof settingDef.setValue === 'function') {
            await settingDef.setValue(curVal)
            onClose()
          }
          return
        }

        if (item.matchType !== 'folder') {
          onSelect(item)
          onClose()
        }
      },
      [commandContext, activePromptSetting, onClose, onSelect, onToggleSettings]
    )

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
      e.stopPropagation()

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        (e.key === 'p' || e.key === 'P' || e.code === 'KeyP')
      ) {
        e.preventDefault()
        if (e.shiftKey) {
          if (!query.trimStart().startsWith('>')) {
            setPaletteMode('commands')
            setActivePromptSetting(null)
            setQuery((prev) => `>${prev.replace(/^>\s*/, '')}`)
            setSelectedIndex(0)
          } else {
            onClose()
          }
        } else {
          if (query.trimStart().startsWith('>') || paletteMode !== 'notes') {
            setPaletteMode('notes')
            setActivePromptSetting(null)
            setQuery((prev) => prev.replace(/^>\s*/, ''))
            setSelectedIndex(0)
          } else {
            onClose()
          }
        }
        return
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault()
        isKeyboardNavRef.current = true
        if (filtered.length > 0) {
          setSelectedIndex((prev) => (prev + 1) % filtered.length)
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        isKeyboardNavRef.current = true
        if (filtered.length > 0) {
          setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length)
        }
      } else if (e.key === 'PageDown') {
        e.preventDefault()
        isKeyboardNavRef.current = true
        if (filtered.length > 0) {
          setSelectedIndex((prev) => Math.min(filtered.length - 1, prev + 8))
        }
      } else if (e.key === 'PageUp') {
        e.preventDefault()
        isKeyboardNavRef.current = true
        if (filtered.length > 0) {
          setSelectedIndex((prev) => Math.max(0, prev - 8))
        }
      } else if (e.key === 'Home' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        isKeyboardNavRef.current = true
        setSelectedIndex(0)
      } else if (e.key === 'End' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        isKeyboardNavRef.current = true
        if (filtered.length > 0) setSelectedIndex(filtered.length - 1)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        const item = filtered[selectedIndex]
        if (item) void executeItem(item)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        if (activePromptSetting) {
          setActivePromptSetting(null)
          setPaletteMode('commands')
          setQuery('>')
          setSelectedIndex(0)
          return
        }
        onClose()
      } else if (e.key === 'Backspace' && !query && activePromptSetting) {
        setActivePromptSetting(null)
        setPaletteMode('commands')
        setQuery('>')
        setSelectedIndex(0)
      }
    }

    const handleResizerMouseDown = (e: React.MouseEvent): void => {
      e.preventDefault()
      isDraggingRef.current = true
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'

      const handleMouseMove = (moveEvent: MouseEvent): void => {
        if (!isDraggingRef.current) return
        const container = listRef.current?.closest('.palette-body')
        if (!container) return
        const rect = container.getBoundingClientRect()
        const ratio = Math.max(30, Math.min(70, ((moveEvent.clientX - rect.left) / rect.width) * 100))
        setSplitRatio(ratio)
      }

      const handleMouseUp = (): void => {
        isDraggingRef.current = false
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        window.removeEventListener('mousemove', handleMouseMove)
        window.removeEventListener('mouseup', handleMouseUp)
      }

      window.addEventListener('mousemove', handleMouseMove)
      window.addEventListener('mouseup', handleMouseUp)
    }

    const handleRowSelect = useCallback(
      (index: number, item: PaletteItem) => {
        setSelectedIndex(index)
        void executeItem(item)
      },
      [executeItem]
    )

    const handleRowHover = useCallback((index: number) => {
      isKeyboardNavRef.current = false
      setSelectedIndex(index)
    }, [])

    const registerRowRef = useCallback((index: number, el: HTMLDivElement | null) => {
      itemRefs.current[index] = el
    }, [])

    const selectedItem = filtered[selectedIndex] || null

    const previewContent = useMemo(() => {
      if (
        !selectedItem ||
        selectedItem.matchType === 'action' ||
        selectedItem.matchType === 'command' ||
        selectedItem.matchType === 'setting' ||
        selectedItem.matchType === 'setting-option'
      ) {
        return null
      }
      return selectedItem.code || selectedItem.content || selectedItem.body || null
    }, [selectedItem])

    // Show crisp 12px plain preview in 0ms while typing/backspacing; upgrade to full CodeMirror after 80ms pause
    useEffect(() => {
      if (!isOpen || !previewContent) {
        setIsPreviewReady(false)
        return
      }
      setIsPreviewReady(false)
      const timer = window.setTimeout(() => setIsPreviewReady(true), 80)
      return () => window.clearTimeout(timer)
    }, [isOpen, previewContent])

    useEffect(() => {
      if (!isOpen) return
      const dismissOutside = (event: PointerEvent) => {
        if (event.target instanceof Node && !paletteRef.current?.contains(event.target)) onClose()
      }
      document.addEventListener('pointerdown', dismissOutside, true)
      return () => document.removeEventListener('pointerdown', dismissOutside, true)
    }, [isOpen, onClose])

    if (!isOpen) return null

    const isCommandMode = query.trimStart().startsWith('>')
    const displayQuery = isCommandMode ? query.trimStart().slice(1).replace(/^\s*/, '') : query
    const activeHighlightQuery = isCommandMode ? displayQuery.trim() : query

    return createPortal(
      <div
        className="command-palette-overlay"
        onClick={onClose}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div
          className={`command-palette-container ${isCommandMode ? 'is-command-mode' : ''}`}
          ref={paletteRef}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="false"
          aria-label="Command Palette and Quick Open"
        >
          <div className="palette-input-wrap horizontal">
            <button
              type="button"
              className={`palette-mode-icon-btn${isCommandMode ? ' is-command' : ''}`}
              onClick={() => {
                isKeyboardNavRef.current = false
                if (isCommandMode) {
                  setPaletteMode('notes')
                  setQuery(displayQuery)
                } else {
                  setPaletteMode('commands')
                  setQuery(`>${displayQuery}`)
                }
                setSelectedIndex(0)
                inputRef.current?.focus()
              }}
              title={
                isCommandMode
                  ? 'Switch to Note Search (Ctrl+P)'
                  : 'Switch to Commands (Ctrl+Shift+P)'
              }
              aria-label={isCommandMode ? 'Switch to Note Search' : 'Switch to Commands'}
            >
              {isCommandMode ? (
                <ChevronRight size={16} strokeWidth={2.4} className="palette-search-icon" />
              ) : (
                <Search size={15} className="palette-search-icon" />
              )}
            </button>
            {!isCommandMode && query.startsWith('#') && (
              <span className="palette-mode-chip">{t('palette.tag')}</span>
            )}
            {!isCommandMode && query.startsWith('@') && (
              <span className="palette-mode-chip">{t('palette.mention')}</span>
            )}
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-label={isCommandMode ? t('palette.searchCommands') : t('palette.searchNotes')}
              aria-expanded="true"
              aria-controls="palette-results-list"
              aria-activedescendant={filtered.length ? `palette-result-${selectedIndex}` : undefined}
              placeholder={
                activePromptSetting
                  ? activePromptSetting.type === 'number'
                    ? `Type value (${activePromptSetting.min ?? 0} - ${activePromptSetting.max ?? 100}) or choose below...`
                    : t('palette.selectOption', { title: activePromptSetting.title })
                  : isCommandMode
                    ? t('palette.searchCommands')
                    : t('palette.searchNotes')
              }
              value={displayQuery}
              onChange={(e) => {
                isKeyboardNavRef.current = false
                const rawInput = e.target.value
                if (isCommandMode) {
                  setPaletteMode('commands')
                  setQuery(`>${rawInput.replace(/^>+/, '')}`)
                } else if (rawInput.trimStart().startsWith('>')) {
                  setPaletteMode('commands')
                  setQuery(`>${rawInput.trimStart().replace(/^>+/, '')}`)
                } else {
                  setPaletteMode('notes')
                  setQuery(rawInput)
                }
                setSelectedIndex(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && isCommandMode && displayQuery.length === 0) {
                  e.preventDefault()
                  isKeyboardNavRef.current = false
                  setPaletteMode('notes')
                  setQuery('')
                  setSelectedIndex(0)
                  return
                }
                handleKeyDown(e)
              }}
              autoFocus
            />
            {filtered.length > 0 && (
              <span className="palette-count-pill">
                {filtered.length} {filtered.length === 1 ? t('palette.item') : t('palette.items')}
              </span>
            )}
            {displayQuery && (
              <button
                type="button"
                className="palette-clear-btn"
                onClick={() => {
                  setQuery(isCommandMode ? '>' : '')
                  setSelectedIndex(0)
                  inputRef.current?.focus()
                }}
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {activePromptSetting && (
            <div className="setting-prompt-header">
              <span>Configuring: {activePromptSetting.title}</span>
              {activePromptSetting.type === 'number' && (
                <span style={{ opacity: 0.7, fontSize: '10.5px', marginLeft: 6 }}>
                  (Range: {activePromptSetting.min ?? 0} - {activePromptSetting.max ?? 100})
                </span>
              )}
              <span style={{ opacity: 0.6, fontSize: '10.5px', marginLeft: 'auto' }}>
                {t('palette.escBack')}
              </span>
            </div>
          )}

          <div className="palette-body">
            <div
              className="palette-results-col"
              style={{ width: `${splitRatio}%`, display: 'flex', flexDirection: 'column' }}
            >
              <div
                className="palette-results seamless-scrollbar"
                id="palette-results-list"
                role="listbox"
                aria-label="Search results"
                ref={listRef}
              >
                {filtered.length > 0 ? (
                  filtered.map((item, index) => (
                    <CommandPaletteRow
                      key={item.id || item.action || index}
                      index={index}
                      item={item}
                      isSelected={index === selectedIndex}
                      query={activeHighlightQuery}
                      isDirty={Boolean(item.id && dirtySet.has(item.id))}
                      settings={settingsSnapshot}
                      onSelectRow={handleRowSelect}
                      onHoverRow={handleRowHover}
                      registerRowRef={registerRowRef}
                    />
                  ))
                ) : (
                  <div
                    className="palette-zero-results"
                    style={{ padding: '32px 16px', textAlign: 'center' }}
                  >
                    <Search size={20} style={{ opacity: 0.3, marginBottom: '6px' }} />
                    <span>
                      {isCommandMode
                        ? t('palette.noMatchingCommands', { query: activeHighlightQuery })
                        : t('palette.noMatchingNotes', { query })}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="palette-resizer" onMouseDown={handleResizerMouseDown} />

            <CommandPalettePreview
              selectedItem={selectedItem}
              previewContent={previewContent}
              isPreviewReady={isPreviewReady}
              settingsSnapshot={settingsSnapshot}
              onClose={onClose}
              widthPercent={100 - splitRatio}
            />
          </div>

          <div className="palette-footer horizontal horizontal-top">
            <div className="footer-tip">
              <span>
                <kbd>↑</kbd> <kbd>↓</kbd> {t('palette.navigate')}
              </span>
              <span>
                <kbd>↵</kbd> {t('palette.select')}
              </span>
              <span>
                <kbd>esc</kbd> {t('palette.close')}
              </span>
            </div>
            <div className="footer-tip">
              {isCommandMode ? (
                <span>
                  <kbd>Ctrl+P</kbd> {t('palette.notes')}
                </span>
              ) : (
                <span>
                  <kbd>Ctrl+Shift+P</kbd> {t('palette.settingsCommands')}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>,
      document.body
    )
  }
)

CommandPalette.displayName = 'CommandPalette'
export default CommandPalette
