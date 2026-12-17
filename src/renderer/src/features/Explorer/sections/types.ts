/**
 * sections/types.ts
 *
 * Shared types, file-section classification, and collapse-state persistence
 * for Lumina's 3-section File Explorer (Notes / Canvases / PDFs).
 */

export type ExplorerSectionId = 'notes' | 'canvases' | 'pdfs'

export interface SectionClassifiableItem {
  id?: string
  title?: string
  type?: string
  language?: string
  ext?: string
  fileName?: string
  relativePath?: string
}

export interface ExplorerSectionHeaderProps {
  count: number
  collapsed: boolean
  /** True when the currently active editor tab belongs to this section. */
  hasActiveItem?: boolean
  onToggle: (e: React.MouseEvent) => void
  onContextMenu?: (e: React.MouseEvent) => void
}

export const COLLAPSED_SECTIONS_STORAGE_KEY = 'lumina:explorer-collapsed-sections'

/**
 * Classifies a vault item into its dedicated FileExplorer section.
 * Used by `useFileTree`, `FileExplorer` collision detection, and `ExplorerDnd`
 * so `.md` notes, `.canvas` boards, and `.pdf` documents stay strictly isolated.
 */
export function getSnippetSection(
  snippet: SectionClassifiableItem | null | undefined
): ExplorerSectionId {
  if (!snippet) return 'notes'
  const id = String(snippet.id || '').toLowerCase()
  const type = String(snippet.type || '').toLowerCase()
  const lang = String(snippet.language || '').toLowerCase()
  const ext = String(snippet.ext || '').toLowerCase()
  const name = String(snippet.fileName || snippet.relativePath || snippet.title || '').toLowerCase()

  if (type === 'canvas' || lang === 'canvas' || ext === '.canvas' || name.endsWith('.canvas')) {
    return 'canvases'
  }
  if (
    type === 'pdf' ||
    lang === 'pdf' ||
    ext === '.pdf' ||
    id.startsWith('pdf-') ||
    name.endsWith('.pdf')
  ) {
    return 'pdfs'
  }
  return 'notes'
}

export function readInitialCollapsedSections(): Set<ExplorerSectionId> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_SECTIONS_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(
      parsed.filter(
        (id): id is ExplorerSectionId => id === 'notes' || id === 'canvases' || id === 'pdfs'
      )
    )
  } catch {
    return new Set()
  }
}

export function persistCollapsedSections(next: Set<ExplorerSectionId>): void {
  try {
    window.localStorage.setItem(
      COLLAPSED_SECTIONS_STORAGE_KEY,
      JSON.stringify(Array.from(next))
    )
  } catch {
    // Ignore storage quota or sandbox errors
  }
}
