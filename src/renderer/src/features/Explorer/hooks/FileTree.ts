/**
 * =========================================================================
 * File Tree Projection Hook (`FileTree.ts`)
 * =========================================================================
 *
 * VS Code-grade hierarchical tree model & virtualized flat projection for Lumina.
 *
 * Section Partitioning (Notes / Canvases / PDFs):
 * - Vault items are partitioned into three clean, independent sections so
 *   markdown notes, `.canvas` diagrams, and `.pdf` documents never interrupt
 *   each other in the sidebar:
 *   1. `notes`    — Folders + `.md` (and general) notes in a full nested tree.
 *   2. `canvases` — `.canvas` diagrams in their own flat, sorted section.
 *   3. `pdfs`     — `.pdf` documents in their own flat, sorted section.
 * - All three sections are projected into a single 1D `FlatTreeItem[]` array
 *   delimited by collapsible `FlatTreeSection` header rows, so `ExplorerVirtuosoList`
 *   renders everything inside one O(1) virtualized scroller with zero nested scrollbars.
 *
 * Architecture & Performance:
 * 1. Two-Stage Separation:
 *    - Stage 1 (`partitionedTree`): Partitions raw snippets into `notesRoot`,
 *      `canvasItems`, and `pdfItems`, pre-calculates recursive folder counts,
 *      pre-sorts folder names, and caches stable `FlatTreeItem` object references.
 *      Runs ONLY when vault files/folders change.
 *    - Stage 2 (`flatTree`): Instant O(visible rows) linear projection. Runs on
 *      folder or section expand/collapse. Zero string splitting, zero regex,
 *      zero sorting, and zero count recalculations.
 * 2. Stable Object Identity:
 *    - Row items preserve reference equality (`prev.item === next.item`) across
 *      collapse/expand toggles, allowing `React.memo` on sibling rows to skip
 *      re-rendering completely for 120 FPS smooth animations.
 * =========================================================================
 */

import { useMemo } from 'react'
import { isExplorerPerfEnabled, markExplorerPerf } from '../utils/explorerPerf'
import { getSnippetSection, type ExplorerSectionId } from '../sections/types'

export { getSnippetSection, type ExplorerSectionId }

export interface Snippet {
  id: string
  title?: string
  folderId?: string
  type?: string
  language?: string
  ext?: string
  fileName?: string
  relativePath?: string
  [key: string]: unknown
}

export interface CreatingState {
  type?: string
  kind?: string
  parentId?: string | null
}

export interface FlatTreeSection {
  type: 'section'
  id: ExplorerSectionId
  label: string
  count: number
  collapsed: boolean
  depth: 0
  [key: string]: unknown
}

export interface FlatTreeFolder {
  type: 'folder'
  id: string
  name: string
  depth: number
  count: number
  [key: string]: unknown
}

export interface FlatTreeFile {
  type: 'file'
  snippet: Snippet
  depth: number
  [key: string]: unknown
}

export interface FlatTreeInput {
  type: 'input'
  kind: string
  parentId: string
  depth: number
  [key: string]: unknown
}

export interface FlatTreeRootDrop {
  type: 'root-drop'
  [key: string]: unknown
}

export type FlatTreeItem =
  | FlatTreeSection
  | FlatTreeFolder
  | FlatTreeFile
  | FlatTreeInput
  | FlatTreeRootDrop

interface TreeNode {
  id: string
  name: string
  depth: number
  children: Record<string, TreeNode>
  sortedChildren: TreeNode[]
  files: Snippet[]
  fileItems: FlatTreeFile[]
  count: number
  folderItem?: FlatTreeFolder
}

interface RootNode {
  children: Record<string, TreeNode>
  sortedChildren: TreeNode[]
  files: Snippet[]
  fileItems: FlatTreeFile[]
  count: number
}

export interface UseFileTreeParams {
  allSnippets: Snippet[]
  folders: string[]
  activeTab: string
  query: string
  expandedFolders: Set<string>
  /** Optional set of collapsed top-level Explorer sections (`notes` | `canvases` | `pdfs`). */
  collapsedSections?: Set<ExplorerSectionId>
  creating: CreatingState | null
  activeListDragItem?: unknown
  collapsedDuringSearch: Set<string>
  folderOrder?: string[] | null
}

interface PartitionedTree {
  notesRoot: RootNode
  canvasItems: FlatTreeFile[]
  pdfItems: FlatTreeFile[]
}

const EMPTY_COLLAPSED_SECTIONS = new Set<ExplorerSectionId>()

const FOLDER_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * Recursively computes and caches nested file counts.
 */
function calculateCounts(node: RootNode | TreeNode): number {
  let count = node.files.length
  for (const child of Object.values(node.children)) {
    count += calculateCounts(child)
  }
  node.count = count
  if ('folderItem' in node && node.folderItem) {
    node.folderItem.count = count
  }
  return count
}

/**
 * Pre-sorts children and creates stable FlatTreeItem objects.
 */
function finalizeTree(node: RootNode | TreeNode): void {
  const childNodes = Object.values(node.children)
  childNodes.sort((a, b) => FOLDER_COLLATOR.compare(a.name, b.name))
  node.sortedChildren = childNodes

  // Pre-instantiate stable FlatTreeFile objects for all direct files
  const depth = 'depth' in node ? node.depth + 1 : 0
  node.fileItems = node.files.map((file) => ({
    type: 'file',
    snippet: file,
    depth
  }))

  for (const child of childNodes) {
    finalizeTree(child)
  }
}

export function useFileTree({
  allSnippets,
  folders,
  activeTab,
  query,
  expandedFolders,
  collapsedSections = EMPTY_COLLAPSED_SECTIONS,
  creating,
  collapsedDuringSearch,
  folderOrder
}: UseFileTreeParams): FlatTreeItem[] {
  const q = query.trim().toLowerCase()

  // STAGE 1: Partition snippets into Notes (hierarchical), Canvases (flat), and PDFs (flat).
  // Runs ONLY when vault files or folder metadata change.
  const partitionedTree = useMemo((): PartitionedTree => {
    const buildStartedAt = isExplorerPerfEnabled() ? performance.now() : 0
    if (isExplorerPerfEnabled()) {
      markExplorerPerf('tree-build-start', {
        totalNotes: allSnippets.length,
        folderRecords: folders.length
      })
    }

    const notesRoot: RootNode = {
      children: {},
      sortedChildren: [],
      files: [],
      fileItems: [],
      count: 0
    }
    const canvasItems: FlatTreeFile[] = []
    const pdfItems: FlatTreeFile[] = []

    // 1. Ingest all visible folders into the Notes hierarchy
    for (let i = 0; i < folders.length; i++) {
      const folderPath = folders[i]
      const cleanPath = (folderPath || '').replace(/\\/g, '/')
      if (cleanPath.startsWith('.lumina') || cleanPath.startsWith('.')) continue
      const parts = cleanPath.split('/').filter(Boolean)
      let current: RootNode | TreeNode = notesRoot
      let currentPath = ''
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p]
        currentPath = currentPath ? `${currentPath}/${part}` : part
        if (!current.children[part]) {
          const depth = p
          const newFolderNode: TreeNode = {
            id: currentPath,
            name: part,
            depth,
            children: {},
            sortedChildren: [],
            files: [],
            fileItems: [],
            count: 0,
            folderItem: {
              type: 'folder',
              id: currentPath,
              name: part,
              depth,
              count: 0
            }
          }
          current.children[part] = newFolderNode
        }
        current = current.children[part]
      }
    }

    // 2. Partition all snippets into their dedicated section
    for (let i = 0; i < allSnippets.length; i++) {
      const snippet = allSnippets[i]
      const folderId = (snippet.folderId || '').replace(/\\/g, '/')
      if (folderId.startsWith('.lumina') || folderId.startsWith('.')) continue

      const section = getSnippetSection(snippet)
      if (section === 'canvases') {
        canvasItems.push({ type: 'file', snippet, depth: 0 })
        continue
      }
      if (section === 'pdfs') {
        pdfItems.push({ type: 'file', snippet, depth: 0 })
        continue
      }

      if (!folderId) {
        notesRoot.files.push(snippet)
      } else {
        const parts = folderId.split('/').filter(Boolean)
        let current: RootNode | TreeNode = notesRoot
        let currentPath = ''
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p]
          currentPath = currentPath ? `${currentPath}/${part}` : part
          if (!current.children[part]) {
            const depth = p
            const newFolderNode: TreeNode = {
              id: currentPath,
              name: part,
              depth,
              children: {},
              sortedChildren: [],
              files: [],
              fileItems: [],
              count: 0,
              folderItem: {
                type: 'folder',
                id: currentPath,
                name: part,
                depth,
                count: 0
              }
            }
            current.children[part] = newFolderNode
          }
          current = current.children[part]
        }
        current.files.push(snippet)
      }
    }

    // 3. Pre-calculate recursive counts and pre-sort all Notes folders
    calculateCounts(notesRoot)
    finalizeTree(notesRoot)

    if (isExplorerPerfEnabled()) {
      markExplorerPerf('tree-build-end', {
        totalNotes: allSnippets.length,
        folderRecords: folders.length,
        durationMs: Number((performance.now() - buildStartedAt).toFixed(2))
      })
    }

    return { notesRoot, canvasItems, pdfItems }
  }, [allSnippets, folders, folderOrder])

  // STAGE 2: Instant O(visible rows) projection on folder or section toggle.
  // Zero string splitting, zero regex, zero sorting, zero count calculations.
  const flatTree = useMemo((): FlatTreeItem[] => {
    const flattenStartedAt = isExplorerPerfEnabled() ? performance.now() : 0
    if (isExplorerPerfEnabled()) {
      markExplorerPerf('tree-flatten-start', {
        totalNotes: allSnippets.length,
        folderRecords: folders.length,
        previousVisibleRows: -1
      })
    }
    if (activeTab !== 'all') {
      if (isExplorerPerfEnabled()) {
        markExplorerPerf('tree-flatten-end', { visibleRows: 0, durationMs: 0 })
      }
      return []
    }

    const { notesRoot, canvasItems, pdfItems } = partitionedTree
    const flat: FlatTreeItem[] = []

    const isCreatingCanvas = Boolean(
      creating && (creating.type === 'canvas' || creating.kind === 'canvas')
    )
    const isCreatingCanvasAtRoot = isCreatingCanvas && !(creating?.parentId)
    const isCreatingNoteOrFolder = Boolean(creating && !isCreatingCanvasAtRoot)

    const traverseNotes = (node: RootNode | TreeNode, depth: number, parentId = '') => {
      // 1. Inline creation input for folder if active at this level
      if (
        creating &&
        (creating.parentId || '') === parentId &&
        (creating.type === 'folder' || creating.kind === 'folder')
      ) {
        flat.push({ type: 'input', kind: 'folder', parentId, depth })
      }

      // 2. Walk pre-sorted child folders
      const children = node.sortedChildren
      for (let i = 0; i < children.length; i++) {
        const folder = children[i]

        // During search, skip empty folders that don't match the query
        if (q && !folder.name.toLowerCase().includes(q) && folder.count === 0) {
          continue
        }

        if (folder.folderItem) {
          flat.push(folder.folderItem)
        }

        const isExpanded = q
          ? !collapsedDuringSearch.has(folder.id)
          : expandedFolders.has(folder.id)

        if (isExpanded) {
          traverseNotes(folder, depth + 1, folder.id)
        }
      }

      // 3. Inline creation input for note (or subfolder canvas) if active at this level
      if (
        creating &&
        (creating.parentId || '') === parentId &&
        !isCreatingCanvasAtRoot &&
        (creating.type === 'note' ||
          creating.type === 'file' ||
          creating.type === 'canvas' ||
          creating.kind === 'note' ||
          creating.kind === 'file' ||
          creating.kind === 'canvas')
      ) {
        flat.push({
          type: 'input',
          kind: creating.type === 'canvas' || creating.kind === 'canvas' ? 'canvas' : 'note',
          parentId,
          depth
        })
      }

      // 4. Walk pre-instantiated file items (stable object references)
      const files = node.fileItems
      for (let i = 0; i < files.length; i++) {
        flat.push(files[i])
      }
    }

    const hasNotesContent =
      notesRoot.count > 0 || notesRoot.sortedChildren.length > 0 || isCreatingNoteOrFolder
    const hasCanvasesContent = canvasItems.length > 0 || isCreatingCanvasAtRoot
    const hasPdfsContent = pdfItems.length > 0

    // --- Section 1: Notes (.md + folders) ---
    if (hasNotesContent || hasCanvasesContent || hasPdfsContent) {
      const notesCollapsed = collapsedSections.has('notes') && !isCreatingNoteOrFolder
      flat.push({
        type: 'section',
        id: 'notes',
        label: 'Notes',
        count: notesRoot.count,
        collapsed: notesCollapsed,
        depth: 0
      })
      if (!notesCollapsed) {
        traverseNotes(notesRoot, 0)
      }
    }

    // --- Section 2: Canvases (.canvas) ---
    if (hasCanvasesContent) {
      const canvasesCollapsed = collapsedSections.has('canvases') && !isCreatingCanvasAtRoot
      flat.push({
        type: 'section',
        id: 'canvases',
        label: 'Canvases',
        count: canvasItems.length,
        collapsed: canvasesCollapsed,
        depth: 0
      })
      if (!canvasesCollapsed) {
        if (isCreatingCanvasAtRoot) {
          flat.push({ type: 'input', kind: 'canvas', parentId: '', depth: 0 })
        }
        for (let i = 0; i < canvasItems.length; i++) {
          flat.push(canvasItems[i])
        }
      }
    }

    // --- Section 3: PDFs (.pdf) ---
    if (hasPdfsContent) {
      const pdfsCollapsed = collapsedSections.has('pdfs')
      flat.push({
        type: 'section',
        id: 'pdfs',
        label: 'PDFs',
        count: pdfItems.length,
        collapsed: pdfsCollapsed,
        depth: 0
      })
      if (!pdfsCollapsed) {
        for (let i = 0; i < pdfItems.length; i++) {
          flat.push(pdfItems[i])
        }
      }
    }

    if (isExplorerPerfEnabled()) {
      markExplorerPerf('tree-flatten-end', {
        visibleRows: flat.length,
        totalNotes: allSnippets.length,
        folderRecords: folders.length,
        durationMs: Number((performance.now() - flattenStartedAt).toFixed(2))
      })
    }
    return flat
  }, [
    partitionedTree,
    activeTab,
    expandedFolders,
    collapsedSections,
    creating,
    collapsedDuringSearch,
    q
  ])

  return flatTree
}

export default useFileTree
