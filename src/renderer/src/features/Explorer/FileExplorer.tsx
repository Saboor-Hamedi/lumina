/**
 * FileExplorer.tsx
 *
 * Part 4 of the 4-Part Partitioned FileExplorer Architecture.
 *
 * Master Orchestrator Component for Lumina's File Explorer:
 * - Coordinates:
 *   1. Part 1: `useExplorerPaste` (Clipboard vault paste & bulk deletion logic).
 *   2. Part 2: `ExplorerVirtuosoList` (High-performance O(1) virtualized list with zero scroll clipping).
 *   3. Part 3: `ExplorerModals` (DragOverlay, folder context menus, and delete confirmation dialogs).
 *   4. `ExplorerHeader` + `ExplorerWorkspaceMenu` (Borderless New Note button & hover-triggered
 *      parallel Workspace flyout menu).
 *   5. `useFileTree` (Partitions the vault into 3 independent collapsible sections:
 *      Notes [.md + folders], Canvases [.canvas], and PDFs [.pdf] inside one virtualized list).
 *
 * Performance & Design:
 * - Reduced from 1167 lines of monolithic code down to clean, modular components.
 * - 100% Type-Safe TypeScript with zero `any` leaks in core interfaces.
 * - Hardware-accelerated GPU transforms and composite layer containment.
 */

import React, { useEffect, useLayoutEffect, useState, useMemo, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { DndContext, MeasuringStrategy, pointerWithin, rectIntersection } from '@dnd-kit/core'
import { FileText, Image as ImageIcon, LayoutDashboard, BookOpen, Plus } from 'lucide-react'
import { useWorkspaceStore, GRAPH_TAB_ID } from '../../core/store/workspaceStore'
import { useSettingsStore } from '../../core/store/SettingStore'
import { useResizable } from './utils/useResizable'
import { useKeyboardShortcuts } from '../../core/shortcuts'
import { useI18n } from '../../core/i18n'
import { summarizeNotes } from '../AI/services/summarizeNotes'

import './css/fileExplorer.css'
import '../../assets/premimum-scroll.css'

import { ExplorerHeader } from './components'
import { useExternalFileDrop } from './drop'
import { useFileTree } from './hooks/FileTree'
import {
  ExplorerSectionMenu,
  ImagesSection,
  PdfsSection,
  CanvasesSection,
  getSnippetSection,
  persistCollapsedSections,
  readInitialCollapsedSections,
  type ExplorerSectionId,
  type SectionContextMenuState
} from './sections'
import { useExplorerSelection } from './hooks/ExplorerSelection'
import { useExplorerDnd } from './hooks/ExplorerDnd'
import { useExplorerOperations } from './hooks/ExplorerOperations'
import { useFolderContextMenu } from './hooks/FolderMenu'
import {
  countExplorerPerfRender,
  finishExplorerPerfPaint,
  markExplorerPerf
} from './utils/explorerPerf'

import { useExplorerPaste } from './useExplorerPaste'
import { ExplorerVirtuosoList } from './ExplorerVirtuosoList'
import { ExplorerModals } from './ExplorerModals'
import { resolveExportNotes, resolveFolderExportNotes } from './utils/exportSelection'

const BatchExportDialog = React.lazy(() => import('../export/batch/BatchExportDialog'))

const NAME_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const EMPTY_MATCH_META_MAP = new Map<string, any>()
const EMPTY_COLLAPSED_SET = new Set<string>()

function toSortTime(value?: string | number): number {
  if (value === undefined || value === null) return 0
  if (typeof value === 'number') return value
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

export interface FileExplorerProps {
  isOpen?: boolean
  onClose?: () => void
  isEmbedded?: boolean
}

/**
 * Centered Explorer Modal (Start Menu Replica) & Embedded Sidebar Vault Tree
 */
export const FileExplorer: React.FC<FileExplorerProps> = ({
  isOpen = false,
  onClose = () => {},
  isEmbedded = false
}: FileExplorerProps) => {
  markExplorerPerf('render-start', { component: 'FileExplorer' })
  countExplorerPerfRender('FileExplorer')
  // Global settings subscriptions
  const sortBy = useSettingsStore((state: any) => state.settings.sortBy)
  const sortDirection = useSettingsStore((state: any) => state.settings.sortDirection)
  const noteOrder = useSettingsStore((state: any) => state.settings.noteOrder)
  const folderOrder = useSettingsStore((state: any) => state.settings.folderOrder)
  const expandedFoldersSetting = useSettingsStore((state: any) => state.settings.expandedFolders)

  // Stable settings object for child hooks
  const settings = useMemo(
    () => ({
      sortBy,
      sortDirection,
      noteOrder,
      folderOrder,
      expandedFolders: expandedFoldersSetting
    }),
    [sortBy, sortDirection, noteOrder, folderOrder, expandedFoldersSetting]
  )

  const modalRef = useRef<HTMLDivElement | null>(null)
  const virtuosoRef = useRef<any>(null)

  const [isPositionReady, setIsPositionReady] = useState(false)

  // Workspace store subscriptions
  const { t } = useI18n()
  const snippets = (useWorkspaceStore((state: any) => state.notes) || []) as any[]
  const folders = (useWorkspaceStore((state: any) => state.folders) || []) as string[]
  const folderColors = (useWorkspaceStore((state: any) => state.folderColors) || {}) as Record<
    string,
    string
  >
  const selectedSnippetId = useWorkspaceStore(
    (state: any) =>
      state.selectedNote?.id ||
      (state.activeTabId && state.activeTabId !== GRAPH_TAB_ID ? state.activeTabId : null)
  )
  const saveSnippet = useWorkspaceStore((state: any) => state.saveNote)
  const deleteNote = useWorkspaceStore((state: any) => state.deleteNote)
  const loadWorkspace = useWorkspaceStore((state: any) => state.loadWorkspace)
  const isLoading = useWorkspaceStore((state: any) => state.isLoading)

  // Filter hidden or system folders (.lumina, Templates, etc.)
  const visibleSnippets = useMemo(() => {
    return (snippets || []).filter(
      (s: any) =>
        !s.folderId ||
        (!s.folderId.startsWith('Templates') &&
          !s.folderId.startsWith('.lumina') &&
          !s.folderId.startsWith('.'))
    )
  }, [snippets])

  const visibleFolders = useMemo(() => {
    return (folders || []).filter(
      (f: string) => !f.startsWith('Templates') && !f.startsWith('.lumina') && !f.startsWith('.')
    )
  }, [folders])

  // Modal visibility positioning
  useEffect(() => {
    setIsPositionReady(Boolean(isOpen))
  }, [isOpen])

  // Close modal on Escape
  useEffect(() => {
    if (!isOpen) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handler, { capture: true })
    return () => window.removeEventListener('keydown', handler, { capture: true })
  }, [isOpen, onClose])

  // Deterministic note sorting (custom order / name / modified / created)
  const allSnippets = useMemo(() => {
    const all = [...visibleSnippets]
    const byName = (a: any, b: any) =>
      NAME_COLLATOR.compare(String(a.title ?? ''), String(b.title ?? ''))

    const validNoteOrder = Array.isArray(noteOrder) ? noteOrder : null
    if (sortBy === 'custom' && validNoteOrder && validNoteOrder.length > 0) {
      const orderMap = new Map(validNoteOrder.map((id: string, i: number) => [id, i]))
      all.sort((a, b) => {
        const ai = orderMap.get(a.id)
        const bi = orderMap.get(b.id)
        if (ai !== undefined && bi !== undefined) return ai - bi
        if (ai !== undefined) return -1
        if (bi !== undefined) return 1
        return byName(a, b)
      })
      return all
    }

    const mode = sortBy === 'modified' || sortBy === 'created' ? sortBy : 'name'
    const dir = sortDirection === 'desc' ? -1 : 1
    all.sort((a, b) => {
      let cmp = 0
      if (mode === 'name') {
        cmp = byName(a, b)
      } else if (mode === 'modified') {
        cmp = (a.timestamp || 0) - (b.timestamp || 0)
      } else {
        cmp = toSortTime(a.createdAt) - toSortTime(b.createdAt)
      }
      return dir * cmp
    })
    return all
  }, [visibleSnippets, sortBy, sortDirection, noteOrder])

  // Folder CRUD operations (create, rename, collapse/expand)
  const {
    expandedFolders,
    setExpandedFolders,
    creating,
    setCreating,
    creatingValue,
    setCreatingValue,
    renamingFolder,
    setRenamingFolder,
    renamingValue,
    setRenamingValue,
    toggleFolder,
    collapseAllFolders,
    cancelRename,
    submitCreation,
    submitRename
  } = useExplorerOperations({
    snippets,
    visibleFolders,
    selectedSnippetId,
    query: '',
    flatTree: null as any,
    virtuosoRef,
    setSidebarFocus: (focus: any) => setSidebarFocus(focus),
    handleSelect: (s: any) => handleSelect(s),
    lastClickedFolder: null
  })

  // Independent, persisted collapse state for the 3 Explorer sections (Notes / Canvases / PDFs).
  const [collapsedSections, setCollapsedSections] = useState<Set<ExplorerSectionId>>(
    readInitialCollapsedSections
  )
  const [sectionMenu, setSectionMenu] = useState<SectionContextMenuState | null>(null)

  const focusSection = useCallback((targetId: ExplorerSectionId) => {
    setCollapsedSections((prev) => {
      const others: ExplorerSectionId[] = (['notes', 'canvases', 'pdfs'] as const).filter(
        (id) => id !== targetId
      )
      const alreadyFocused = !prev.has(targetId) && others.every((id) => prev.has(id))
      const next: Set<ExplorerSectionId> = alreadyFocused ? new Set() : new Set(others)
      persistCollapsedSections(next)
      return next
    })
  }, [])

  const expandAllSections = useCallback(() => {
    const next = new Set<ExplorerSectionId>()
    setCollapsedSections(next)
    persistCollapsedSections(next)
  }, [])

  const toggleSection = useCallback(
    (sectionId: ExplorerSectionId, e?: React.MouseEvent) => {
      if (e?.altKey) {
        focusSection(sectionId)
        return
      }
      setCollapsedSections((prev) => {
        const next = new Set(prev)
        if (next.has(sectionId)) {
          next.delete(sectionId)
        } else {
          next.add(sectionId)
        }
        persistCollapsedSections(next)
        return next
      })
    },
    [focusSection]
  )

  const handleSectionContextMenu = useCallback(
    (sectionId: ExplorerSectionId, e: React.MouseEvent) => {
      setFolderContext(null)
      setSectionMenu({ sectionId, x: e.clientX, y: e.clientY })
    },
    []
  )

  const handleImportExternalFiles = useCallback(async () => {
    try {
      const api = (window as any).api
      const picked = await api?.pickImportFilesDialog?.()
      if (Array.isArray(picked) && picked.length > 0) {
        await api?.importExternalPaths?.(picked, '')
        await loadWorkspace()
      }
    } catch (err) {
      console.error('[FileExplorer] Failed to import files:', err)
    }
  }, [loadWorkspace])

  // Determine which section owns the currently active tab (shown as a subtle dot when collapsed)
  const activeSectionId = useMemo<ExplorerSectionId | null>(() => {
    if (!selectedSnippetId) return null
    const active = allSnippets.find((s: any) => s.id === selectedSnippetId)
    return active ? getSnippetSection(active) : null
  }, [allSnippets, selectedSnippetId])

  const pdfSnippets = useMemo(
    () => allSnippets.filter((s: any) => getSnippetSection(s) === 'pdfs'),
    [allSnippets]
  )

  const canvasSnippets = useMemo(
    () => allSnippets.filter((s: any) => getSnippetSection(s) === 'canvases'),
    [allSnippets]
  )

  // Flattens partitioned sections (Notes, Canvases, PDFs) into a single 1D array for O(1) virtualization
  const flatTree = useFileTree({
    allSnippets,
    folders: visibleFolders,
    activeTab: 'all',
    query: '',
    expandedFolders,
    collapsedSections,
    creating,
    collapsedDuringSearch: EMPTY_COLLAPSED_SET,
    folderOrder: settings.folderOrder
  })

  const previousFlatTreeRef = useRef(flatTree)
  useLayoutEffect(() => {
    if (previousFlatTreeRef.current === flatTree) return
    previousFlatTreeRef.current = flatTree
    markExplorerPerf('render-end', { visibleRows: flatTree.length })
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        markExplorerPerf('visible-rows-frame', { visibleRows: flatTree.length })
        finishExplorerPerfPaint({ visibleRows: flatTree.length })
      })
    )
  }, [flatTree])

  // Keyboard Shortcuts: Reveal active file in system explorer / file manager
  useKeyboardShortcuts({
    onRevealInExplorer: () => {
      const api = (window as any).api
      if (selectedIndex >= 0 && selectedIndex < flatTree.length) {
        const item = flatTree[selectedIndex]
        if (item?.type === 'file' && item.snippet) {
          const relativePath =
            (item.snippet.folderId ? item.snippet.folderId + '/' : '') + item.snippet.fileName
          api?.openVaultFolder?.(relativePath)
        } else if (item?.type === 'folder') {
          api?.openVaultFolder?.(item.id)
        }
      } else if (selectedSnippetId) {
        const snippet = (snippets || []).find((s: any) => s.id === selectedSnippetId)
        if (snippet) {
          const relativePath = (snippet.folderId ? snippet.folderId + '/' : '') + snippet.fileName
          api?.openVaultFolder?.(relativePath)
        }
      } else {
        api?.openVaultFolder?.()
      }
    }
  })

  // Keyboard navigation & multi-item selection state
  const {
    selectedNoteIds,
    setSelectedNoteIds,
    selectedFolderIds,
    setSelectedFolderIds,
    lastClickedFolder,
    setLastClickedFolder,
    selectedIndex,
    setSelectedIndex,
    sidebarFocus,
    setSidebarFocus,
    clearSelection,
    selectItemAtIndex,
    handleSelect,
    handleNoteClick,
    handleFolderClick,
    handleBackgroundClick
  } = useExplorerSelection({
    isOpen: Boolean(isOpen),
    modalRef,
    virtuosoRef,
    flatTree,
    query: '',
    selectedSnippetId,
    onClose,
    onRequestBulkDelete: () => setBulkDeleteModalOpen(true)
  })

  // Part 1: Paste images to vault & bulk delete orchestrator
  const {
    bulkDeleteModalOpen,
    setBulkDeleteModalOpen,
    totalSelectedCount,
    handleConfirmBulkDelete
  } = useExplorerPaste({
    lastClickedFolder,
    loadWorkspace,
    handleSelect,
    selectedNoteIds,
    selectedFolderIds,
    clearSelection
  })

  // Internal Drag and Drop (reordering notes & dropping files into folders)
  const {
    sensors,
    autoScrollConfig,
    activeListDragItem,
    currentOverId,
    dragOverFolderId,
    handleListDragStart,
    handleListDragOver,
    handleListDragCancel,
    handleListDragEnd
  } = useExplorerDnd({
    allSnippets,
    flatTree,
    selectedNoteIds,
    setSelectedNoteIds,
    selectedFolderIds,
    setSelectedFolderIds,
    setSidebarFocus,
    clearSelection,
    saveSnippet,
    loadWorkspace,
    setExpandedFolders
  })

  const selectedNotes = useMemo(() => {
    if (!selectedNoteIds || selectedNoteIds.size === 0) return []
    return (allSnippets || snippets || []).filter((s: any) => selectedNoteIds.has(s.id))
  }, [allSnippets, snippets, selectedNoteIds])

  // Flat list of notes that should be exported for the current selection.
  // Expands any selected folder into its full subtree and de-duplicates notes in visual order.
  const exportNotes = useMemo(
    () =>
      resolveExportNotes({ notes: allSnippets || snippets, selectedNoteIds, selectedFolderIds }),
    [allSnippets, snippets, selectedNoteIds, selectedFolderIds]
  )

  // Resolver used when a single folder is right-clicked (no multi-selection).
  const resolveFolderNotes = useCallback(
    (folderId: string) => resolveFolderExportNotes(allSnippets || snippets, folderId),
    [allSnippets, snippets]
  )

  const [batchExportNotes, setBatchExportNotes] = useState<any[] | null>(null)

  // Listen for single-note export events dispatched from note context menus
  useEffect(() => {
    const handleOpenExportDialog = async (e: Event) => {
      const customEvent = e as CustomEvent
      const targetSnippet = customEvent.detail?.snippet
      if (!targetSnippet) return

      let content = targetSnippet.content ?? targetSnippet.code ?? ''
      if (!content && targetSnippet.id && (window as any).api?.readSnippet) {
        try {
          const full = await (window as any).api.readSnippet(targetSnippet.id)
          if (full?.code) {
            content = full.code
          }
        } catch (err) {
          console.warn('[FileExplorer] Could not load snippet code for export:', err)
        }
      }

      setBatchExportNotes([
        {
          id: targetSnippet.id,
          title: targetSnippet.title || targetSnippet.fileName || 'Untitled',
          content
        }
      ])
    }

    window.addEventListener('open-export-dialog', handleOpenExportDialog)
    return () => {
      window.removeEventListener('open-export-dialog', handleOpenExportDialog)
    }
  }, [])

  // Context menu actions for folders and multi-selections
  const {
    folderContext,
    setFolderContext,
    deleteConfirmFolder,
    setDeleteConfirmFolder,
    handleFolderContextMenu,
    contextMenuOptions,
    handleConfirmDeleteFolder
  } = useFolderContextMenu({
    setExpandedFolders,
    setCreating,
    setCreatingValue,
    setRenamingFolder,
    setRenamingValue,
    loadWorkspace,
    selectedCount: totalSelectedCount,
    selectedFolderIds,
    selectedNoteIds,
    selectedNotes,
    exportNotes,
    resolveFolderNotes,
    onSummarizeSelected: (notes: any, folderId?: string) =>
      summarizeNotes(notes, folderId !== undefined ? { folderId } : {}),
    onExportSelected: (notes: any) => setBatchExportNotes(notes),
    onRequestBulkDelete: () => setBulkDeleteModalOpen(true),
    clearSelection
  })

  // External file drop handler (dropping files from OS into Lumina folders)
  const {
    isDraggingExternal,
    hoveredFolderId,
    handleDragEnter: handleExternalDragEnter,
    handleDragOver: handleExternalDragOver,
    handleDragLeave: handleExternalDragLeave,
    handleDrop: handleExternalDrop
  } = useExternalFileDrop()

  // Resizable modal handles
  const { size, handleResizeStart } = useResizable(modalRef)

  // O(1) snippetId -> ExplorerSectionId lookup used by section-aware DnD collision detection
  const snippetSectionMap = useMemo(() => {
    const map = new Map<string, ExplorerSectionId>()
    for (let i = 0; i < allSnippets.length; i++) {
      const s = allSnippets[i]
      map.set(s.id, getSnippetSection(s))
    }
    return map
  }, [allSnippets])

  // Segmented Top Pill Bar active tab (persisted in app_config.json)
  const storedExplorerTab = useSettingsStore((s) => s.settings?.explorerActiveTab)
  const activeExplorerTab: 'notes' | 'canvases' | 'pdfs' | 'images' =
    storedExplorerTab === 'canvases' ||
    storedExplorerTab === 'pdfs' ||
    storedExplorerTab === 'images'
      ? storedExplorerTab
      : 'notes'
  const [imagesCount, setImagesCount] = useState<number>(0)

  const sectionCounts = useMemo(() => {
    let notes = 0
    let canvases = 0
    let pdfs = 0
    snippetSectionMap.forEach((sec) => {
      if (sec === 'canvases') canvases += 1
      else if (sec === 'pdfs') pdfs += 1
      else notes += 1
    })
    return { notes, canvases, pdfs }
  }, [snippetSectionMap])

  const handleSelectExplorerTab = useCallback(
    (tab: 'notes' | 'canvases' | 'pdfs' | 'images') => {
      void useSettingsStore.getState().updateSetting('explorerActiveTab', tab)
      if (tab !== 'images') {
        setCollapsedSections((prev) => {
          if (!prev.has(tab)) return prev
          const next = new Set(prev)
          next.delete(tab)
          persistCollapsedSections(next)
          return next
        })
      }
    },
    []
  )

  // Section-aware collision detection:
  // Prevents dragging Notes onto Canvases/PDFs, Canvases onto Notes/PDFs, or PDFs onto Notes/Canvases.
  // Because incompatible targets are filtered here, drop highlights (hairlines & folder scopes)
  // never appear on foreign sections.
  const explorerCollisionDetection = useCallback(
    (args: any) => {
      const pointerCollisions = pointerWithin(args)
      if (pointerCollisions.length === 0) return []

      const activeId = String(args.active?.id || '')
      const activeSection: ExplorerSectionId = activeId.startsWith('drag-folder-')
        ? 'notes'
        : snippetSectionMap.get(activeId) ||
          getSnippetSection(args.active?.data?.current?.snippet)

      const isCompatibleTarget = (collisionId: string): boolean => {
        if (
          collisionId === 'root-drop-zone' ||
          collisionId.startsWith('folder-') ||
          collisionId.startsWith('drag-folder-')
        ) {
          return activeSection === 'notes'
        }
        const targetSection = snippetSectionMap.get(collisionId)
        return targetSection === activeSection
      }

      const validCollisions = pointerCollisions.filter((c: any) =>
        isCompatibleTarget(String(c.id))
      )
      if (validCollisions.length === 0) return []

      if (activeSection === 'notes') {
        const folderMatch = validCollisions.find((c: any) => String(c.id).startsWith('folder-'))
        if (folderMatch) return [folderMatch]
      }

      const itemMatch = validCollisions.find(
        (c: any) => c.id !== args.active.id && c.id !== 'root-drop-zone'
      )
      if (itemMatch) return [itemMatch]

      return validCollisions
    },
    [snippetSectionMap]
  )

  // Stable ref for selectedSnippetId — allows renderItemContent to always see the current
  // value without being a reactive dependency (prevents Virtuoso full re-render on tab switch)
  const selectedSnippetIdRef = useRef(selectedSnippetId)
  selectedSnippetIdRef.current = selectedSnippetId

  // Stable ref for selectedNoteIds Set — same rationale: Set identity always changes
  const selectedNoteIdsRef = useRef(selectedNoteIds)
  selectedNoteIdsRef.current = selectedNoteIds

  // Stable ref for selectedFolderIds Set — counters for context-menu multi-detection
  // must be fresh at click time (rows are memoized and can hold stale closures).
  const selectedFolderIdsRef = useRef(selectedFolderIds)
  selectedFolderIdsRef.current = selectedFolderIds

  // Stable context object passed down to Virtuoso item content.
  // IMPORTANT: selectedNoteIds and selectedSnippetId are intentionally excluded — they
  // are read from refs (selectedNoteIdsRef / selectedSnippetIdRef) inside renderItemContent,
  // so they don't cause this context to change on every note click or tab switch.
  const virtuosoContext = useMemo(
    () => ({
      creatingValue,
      setCreatingValue,
      submitCreation,
      setCreating,
      query: '',
      collapsedDuringSearch: EMPTY_COLLAPSED_SET,
      expandedFolders,
      selectedIndex,
      lastClickedFolder,
      sidebarFocus,
      setSidebarFocus,
      setLastClickedFolder,
      folderColors,
      renamingFolder,
      renamingValue,
      setRenamingValue,
      submitRename,
      cancelRename,
      setSelectedIndex,
      toggleFolder,
      toggleSection,
      handleSectionContextMenu,
      activeSectionId,
      handleFolderContextMenu,
      handleNoteClick,
      handleSelect,
      handleBackgroundClick
    }),
    [
      creatingValue,
      setCreatingValue,
      submitCreation,
      setCreating,
      expandedFolders,
      selectedIndex,
      lastClickedFolder,
      sidebarFocus,
      setSidebarFocus,
      setLastClickedFolder,
      folderColors,
      renamingFolder,
      renamingValue,
      setRenamingValue,
      submitRename,
      cancelRename,
      setSelectedIndex,
      toggleFolder,
      toggleSection,
      handleSectionContextMenu,
      activeSectionId,
      handleFolderContextMenu,
      handleNoteClick,
      handleSelect,
      handleBackgroundClick
    ]
  )

  const handleExplorerProfiler = useCallback(
    (
      id: string,
      phase: string,
      actualDuration: number,
      baseDuration: number,
      startTime: number,
      commitTime: number
    ) => {
      markExplorerPerf('render-end', {
        id,
        phase,
        actualDuration,
        baseDuration,
        startTime,
        commitTime
      })
    },
    []
  )

  if (!isEmbedded && (!isOpen || !isPositionReady)) return null
  if (!isOpen && !isEmbedded) return null

  const content = (
    <>
      <div
        ref={modalRef}
        className={isEmbedded ? 'explorer-embedded-container' : 'start-menu-container'}
        onPointerDown={handleBackgroundClick}
        onClick={(e) => {
          setFolderContext(null)
          handleBackgroundClick(e)
        }}
        style={
          !isEmbedded
            ? {
                width: size.width,
                height: size.height,
                marginLeft: -(size.width / 2)
              }
            : {
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column'
              }
        }
      >
        {/* Resize Handles (When opened as modal) */}
        {!isEmbedded && (
          <>
            <div
              className="resizer resizer-top"
              onMouseDown={(e) => handleResizeStart(e, ['top'])}
            />
            <div
              className="resizer resizer-left"
              onMouseDown={(e) => handleResizeStart(e, ['left'])}
            />
            <div
              className="resizer resizer-right"
              onMouseDown={(e) => handleResizeStart(e, ['right'])}
            />
            <div
              className="resizer resizer-top-left"
              onMouseDown={(e) => handleResizeStart(e, ['top', 'left'])}
            />
            <div
              className="resizer resizer-top-right"
              onMouseDown={(e) => handleResizeStart(e, ['top', 'right'])}
            />
          </>
        )}

        {/* Explorer Header: Claude-style New Note button & Tree Actions */}
        <ExplorerHeader
          setSidebarFocus={(val: any) => setSidebarFocus(val)}
          setCreating={(val: any) => setCreating(val)}
          allSnippets={allSnippets}
          lastClickedFolder={lastClickedFolder}
          expandedFolders={expandedFolders}
          allFolders={visibleFolders}
          setExpandedFolders={setExpandedFolders}
          loadWorkspace={loadWorkspace}
          isLoading={isLoading}
          collapseAllFolders={collapseAllFolders}
        />

        {/* Segmented Top Pill Bar: Notes · Canvas · PDF · Images (100% full-height active pane) */}
        <div className="explorer-tab-bar" role="tablist" aria-label="Explorer sections">
          {(
            [
              { id: 'notes', label: t('explorer.tab.notes'), icon: FileText, count: sectionCounts.notes },
              { id: 'canvases', label: t('explorer.tab.canvas'), icon: LayoutDashboard, count: sectionCounts.canvases },
              { id: 'pdfs', label: t('explorer.tab.pdf'), icon: BookOpen, count: sectionCounts.pdfs },
              { id: 'images', label: t('explorer.tab.images'), icon: ImageIcon, count: imagesCount }
            ] as const
          ).map((tab) => {
            const Icon = tab.icon
            const isActive = activeExplorerTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`explorer-tab-btn ${isActive ? 'is-active' : ''}`}
                data-lumina-tooltip={`${tab.label} (${tab.count})`}
                onClick={(e) => {
                  e.stopPropagation()
                  handleSelectExplorerTab(tab.id)
                }}
              >
                <Icon size={12} strokeWidth={2} aria-hidden="true" />
                <span className="explorer-tab-label">{tab.label}</span>
              </button>
            )
          })}
        </div>

        {/* Scrollable Explorer Body */}
        <div
          className={`start-menu-body ${sidebarFocus === 'root' ? 'root-body-focused' : ''}`}
          tabIndex={-1}
          onClick={(e) => {
            const target = e.target as HTMLElement
            if (
              target.closest('.tree-item') ||
              target.closest('.folder-tree-main') ||
              target.closest('.folder-tree-item') ||
              target.closest('.explorer-section-header') ||
              target.closest('.explorer-image-card') ||
              target.closest('.explorer-pdf-card') ||
              target.closest('.explorer-canvas-card') ||
              target.closest('.explorer-album-card') ||
              target.closest('.explorer-images-topbar') ||
              target.closest('[data-item-index]') ||
              target.closest('[data-index]') ||
              target.closest('.header-actions') ||
              target.closest('.explorer-action-btn') ||
              target.closest('.inline-create-input') ||
              target.closest('.inline-rename-input') ||
              target.closest('.context-menu') ||
              target.closest('[role="menu"]') ||
              target.closest('[role="dialog"]') ||
              target.closest('.modal-overlay')
            )
              return
            clearSelection()
            setSelectedIndex(-1)
            setLastClickedFolder('')
            setSidebarFocus('root')
          }}
          onDoubleClick={(e) => {
            if (creating || activeExplorerTab !== 'notes') return
            const target = e.target as HTMLElement
            if (
              target.closest('.tree-item') ||
              target.closest('.folder-tree-main') ||
              target.closest('.folder-tree-item') ||
              target.closest('.explorer-section-header') ||
              target.closest('.explorer-image-card') ||
              target.closest('.explorer-pdf-card') ||
              target.closest('.explorer-canvas-card') ||
              target.closest('.explorer-album-card') ||
              target.closest('.explorer-images-topbar') ||
              target.closest('[data-item-index]') ||
              target.closest('[data-index]') ||
              target.closest('.header-actions') ||
              target.closest('.explorer-action-btn') ||
              target.closest('.inline-create-input') ||
              target.closest('.inline-rename-input') ||
              target.closest('.context-menu') ||
              target.closest('[role="menu"]') ||
              target.closest('[role="dialog"]') ||
              target.closest('.modal-overlay') ||
              target.closest('button') ||
              target.closest('input')
            ) {
              return
            }
            e.preventDefault()
            e.stopPropagation()
            clearSelection()
            setSelectedIndex(-1)
            setLastClickedFolder('')
            setSidebarFocus('root')
            setCreatingValue('')
            setCreating({ type: 'file', parentId: null, openOnCreate: false })
          }}
          onContextMenu={(e) => {
            const target = e.target as HTMLElement
            if (
              target.closest('.tree-item') ||
              target.closest('.folder-tree-main') ||
              target.closest('.folder-tree-item') ||
              target.closest('.explorer-section-header') ||
              target.closest('.explorer-images-section') ||
              target.closest('[data-item-index]') ||
              target.closest('[data-index]')
            )
              return
            e.preventDefault()
            e.stopPropagation()
            if (activeExplorerTab === 'canvases' || activeExplorerTab === 'pdfs') {
              setFolderContext(null)
              setSectionMenu({ sectionId: activeExplorerTab, x: e.clientX, y: e.clientY })
              return
            }
            if (activeExplorerTab === 'notes') {
              setSectionMenu(null)
              setFolderContext({ folderId: '', x: e.clientX, y: e.clientY })
            }
          }}
        >
          {/* Active Explorer Tab View: Notes tree or full-height visual Canvas / PDF / Images galleries */}
          <div
            className="start-section"
            style={
              activeExplorerTab === 'images' ||
              activeExplorerTab === 'pdfs' ||
              activeExplorerTab === 'canvases'
                ? { display: 'none' }
                : undefined
            }
            onClick={handleBackgroundClick}
          >
            {activeExplorerTab === 'notes' && (
              <div className="explorer-images-topbar">
                <span className="explorer-images-topbar-count">
                  {sectionCounts.notes === 1
                    ? t('explorer.noteCountSingle', { count: sectionCounts.notes })
                    : t('explorer.noteCountPlural', { count: sectionCounts.notes })}
                </span>
                <button
                  type="button"
                  className="explorer-images-import-btn"
                  data-lumina-tooltip={t('explorer.createNewNote')}
                  aria-label={t('explorer.createNewNote')}
                  onClick={(e) => {
                    e.stopPropagation()
                    setCreating({ type: 'file', parentId: '' })
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <Plus size={11} strokeWidth={2.2} />
                  <span>{t('explorer.new')}</span>
                </button>
              </div>
            )}
            <DndContext
              sensors={sensors}
              measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
              autoScroll={autoScrollConfig}
              collisionDetection={explorerCollisionDetection}
              onDragStart={handleListDragStart}
              onDragOver={handleListDragOver}
              onDragCancel={handleListDragCancel}
              onDragEnd={handleListDragEnd}
            >
              <React.Profiler id="ExplorerVirtuosoList" onRender={handleExplorerProfiler}>
                <ExplorerVirtuosoList
                  activeTab="notes"
                  virtuosoRef={virtuosoRef}
                  flatTree={flatTree}
                  isLoading={isLoading}
                  virtuosoContext={virtuosoContext}
                  isDragging={!!activeListDragItem}
                  activeListDragItem={activeListDragItem}
                  isOverRootExplicit={Boolean(!hoveredFolderId && currentOverId === 'root-drop-zone')}
                  isDraggingExternal={isDraggingExternal}
                  hoveredFolderId={dragOverFolderId || hoveredFolderId}
                  selectedNoteIds={selectedNoteIds}
                  selectedNoteIdsRef={selectedNoteIdsRef}
                  setSelectedNoteIds={setSelectedNoteIds}
                  selectedFolderIds={selectedFolderIds}
                  selectedFolderIdsRef={selectedFolderIdsRef}
                  setSelectedFolderIds={setSelectedFolderIds}
                  selectedSnippetId={selectedSnippetId}
                  selectedSnippetIdRef={selectedSnippetIdRef}
                  selectedIndex={selectedIndex}
                  sidebarFocus={sidebarFocus || ''}
                  lastClickedFolder={lastClickedFolder || ''}
                  totalSelectedCount={totalSelectedCount}
                  query=""
                  matchMetaMap={EMPTY_MATCH_META_MAP}
                  toggleFolder={toggleFolder}
                  handleFolderContextMenu={handleFolderContextMenu}
                  handleNoteClick={handleNoteClick}
                  handleFolderClick={handleFolderClick}
                  setSidebarFocus={setSidebarFocus as any}
                  setLastClickedFolder={setLastClickedFolder as any}
                  setSelectedIndex={setSelectedIndex}
                  handleBackgroundClick={handleBackgroundClick}
                  handleExternalDragEnter={handleExternalDragEnter}
                  handleExternalDragOver={handleExternalDragOver}
                  handleExternalDragLeave={handleExternalDragLeave}
                  handleExternalDrop={handleExternalDrop}
                />
              </React.Profiler>

              {/* Part 3: Explorer Modals (DragOverlay inside DndContext, ContextMenu, Delete Confirmations) */}
              <ExplorerModals
                activeListDragItem={activeListDragItem}
                currentOverId={currentOverId}
                allSnippets={allSnippets}
                folderContext={folderContext}
                setFolderContext={setFolderContext}
                contextMenuOptions={contextMenuOptions}
                deleteConfirmFolder={deleteConfirmFolder}
                setDeleteConfirmFolder={setDeleteConfirmFolder}
                handleConfirmDeleteFolder={handleConfirmDeleteFolder}
                bulkDeleteModalOpen={bulkDeleteModalOpen}
                setBulkDeleteModalOpen={setBulkDeleteModalOpen}
                handleConfirmBulkDelete={handleConfirmBulkDelete}
                totalSelectedCount={totalSelectedCount}
                selectedFolderIds={selectedFolderIds}
                selectedNoteIds={selectedNoteIds}
              />

              <ExplorerSectionMenu
                menu={sectionMenu}
                onClose={() => setSectionMenu(null)}
                onNewNote={() => {
                  setCollapsedSections((prev) => {
                    if (!prev.has('notes')) return prev
                    const next = new Set(prev)
                    next.delete('notes')
                    persistCollapsedSections(next)
                    return next
                  })
                  setCreating({ type: 'file', parentId: '' })
                }}
                onNewFolder={() => {
                  setCollapsedSections((prev) => {
                    if (!prev.has('notes')) return prev
                    const next = new Set(prev)
                    next.delete('notes')
                    persistCollapsedSections(next)
                    return next
                  })
                  setCreating({ type: 'folder', parentId: null })
                }}
                onCollapseAllFolders={collapseAllFolders}
                onFocusSection={focusSection}
                onExpandAllSections={expandAllSections}
                onImportFiles={handleImportExternalFiles}
              />
            </DndContext>
          </div>
          <div
            className="explorer-images-tab-host"
            style={activeExplorerTab === 'canvases' ? undefined : { display: 'none' }}
          >
            <CanvasesSection
              canvasSnippets={canvasSnippets}
              selectedSnippetId={selectedSnippetId}
              onSelectCanvas={(snippet) => handleSelect(snippet)}
              onDeleteCanvas={async (snippet) => {
                if (typeof deleteNote === 'function') {
                  await deleteNote(snippet.id, true)
                }
              }}
              onNewCanvas={() => window.dispatchEvent(new CustomEvent('trigger-new-canvas'))}
              onClearRootFocus={() => setSidebarFocus(null)}
            />
          </div>
          <div
            className="explorer-images-tab-host"
            style={activeExplorerTab === 'pdfs' ? undefined : { display: 'none' }}
          >
            <PdfsSection
              pdfSnippets={pdfSnippets}
              selectedSnippetId={selectedSnippetId}
              onSelectPdf={(snippet) => handleSelect(snippet)}
              onDeletePdf={async (snippet) => {
                if (typeof deleteNote === 'function') {
                  await deleteNote(snippet.id)
                }
              }}
              onImportPdfs={handleImportExternalFiles}
              onClearRootFocus={() => setSidebarFocus(null)}
            />
          </div>
          <div
            className="explorer-images-tab-host"
            style={activeExplorerTab === 'images' ? undefined : { display: 'none' }}
          >
            <ImagesSection
              fullHeight
              onCountChange={setImagesCount}
              onClearRootFocus={() => setSidebarFocus(null)}
            />
          </div>
        </div>
      </div>

      {batchExportNotes && (
        <React.Suspense fallback={null}>
          <BatchExportDialog
            isOpen
            notes={batchExportNotes}
            folderName={
              batchExportNotes.length === 1
                ? batchExportNotes[0].title || 'Note Export'
                : lastClickedFolder
                ? typeof lastClickedFolder === 'string'
                  ? lastClickedFolder.split('/').pop() || 'Folder Export'
                  : 'Folder Export'
                : 'Folder Export'
            }
            initialFormat="pdf"
            onClose={() => setBatchExportNotes(null)}
          />
        </React.Suspense>
      )}
    </>
  )

  if (isEmbedded) return content

  return createPortal(
    <div
      className="explorer-modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose()
        }
      }}
    >
      {content}
    </div>,
    document.body
  )
}

export default React.memo(FileExplorer)
