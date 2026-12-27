/**
 * Project Structure Standard: features/Explorer/utils/imageCollections.ts
 * Pure utilities for workspace media classification, virtual folders/collections,
 * search/filter/sort, and path-based reordering (never breaks Markdown asset links).
 */

export const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg|avif|bmp|mp4|webm|mov|m4v|ogv)$/i
export const VIDEO_EXT_RE = /\.(?:mp4|webm|mov|m4v|ogv)$/i
export const GIF_EXT_RE = /\.gif$/i
const VOICE_WEBM_RE = /(?:^|\/)(?:voice|audio|telegram)[^/]*\.webm$/i

export type MediaKind = 'image' | 'gif' | 'video'
export type MediaKindFilter = 'all' | MediaKind
export type ImageSortMode = 'custom' | 'name'

export interface WorkspaceImageItem {
  relPath: string
  name: string
  alt: string
  kind: MediaKind
}

export type ImageFolderMap = Record<string, string[]>

export function getMediaKind(relPath: string): MediaKind {
  if (VIDEO_EXT_RE.test(relPath)) return 'video'
  if (GIF_EXT_RE.test(relPath)) return 'gif'
  return 'image'
}

export function toImageItem(rawPath: string): WorkspaceImageItem | null {
  const norm = rawPath.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!IMAGE_EXT_RE.test(norm) || VOICE_WEBM_RE.test(norm)) return null
  if (!norm.startsWith('.lumina/assets/') && !norm.startsWith('assets/')) return null
  const name = norm.split('/').pop() || norm
  const alt = name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Image'
  return { relPath: norm, name, alt, kind: getMediaKind(norm) }
}

export function applySavedImageOrder(
  rawItems: WorkspaceImageItem[],
  savedOrder: string[] | null | undefined
): WorkspaceImageItem[] {
  const defaultSorted = rawItems.slice().sort((a, b) => b.name.localeCompare(a.name))
  if (!Array.isArray(savedOrder) || savedOrder.length === 0) return defaultSorted
  const orderMap = new Map<string, number>()
  savedOrder.forEach((p, idx) => orderMap.set(p, idx))
  const inOrder: WorkspaceImageItem[] = []
  const fresh: WorkspaceImageItem[] = []
  for (const it of defaultSorted) {
    if (orderMap.has(it.relPath)) inOrder.push(it)
    else fresh.push(it)
  }
  inOrder.sort((a, b) => (orderMap.get(a.relPath) ?? 0) - (orderMap.get(b.relPath) ?? 0))
  return [...fresh, ...inOrder]
}

export function normalizeImageFolders(raw: unknown): ImageFolderMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: ImageFolderMap = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const name = k.trim()
    if (!name || !Array.isArray(v)) continue
    out[name] = Array.from(new Set(v.filter((p): p is string => typeof p === 'string' && p.length > 0)))
  }
  return out
}

export function createImageFolder(folders: ImageFolderMap, rawName: string): ImageFolderMap {
  const name = rawName.trim()
  if (!name || folders[name]) return folders
  return { ...folders, [name]: [] }
}

export function deleteImageFolder(folders: ImageFolderMap, name: string): ImageFolderMap {
  if (!(name in folders)) return folders
  const next = { ...folders }
  delete next[name]
  return next
}

export function renameImageFolder(
  folders: ImageFolderMap,
  oldName: string,
  rawNewName: string
): ImageFolderMap {
  const newName = rawNewName.trim()
  if (!newName || newName === oldName || !(oldName in folders) || newName in folders) {
    return folders
  }
  const next: ImageFolderMap = {}
  for (const [k, v] of Object.entries(folders)) {
    next[k === oldName ? newName : k] = v
  }
  return next
}

export function assignImagesToFolder(
  folders: ImageFolderMap,
  folderName: string,
  relPaths: string[]
): ImageFolderMap {
  if (!folderName || relPaths.length === 0) return folders
  const pathSet = new Set(relPaths)
  const next: ImageFolderMap = {}
  for (const [k, list] of Object.entries(folders)) {
    next[k] = list.filter((p) => !pathSet.has(p))
  }
  const existing = next[folderName] || []
  next[folderName] = Array.from(new Set([...relPaths, ...existing]))
  return next
}

export function removeImagesFromAllFolders(
  folders: ImageFolderMap,
  relPaths: string[]
): ImageFolderMap {
  if (relPaths.length === 0) return folders
  const pathSet = new Set(relPaths)
  const next: ImageFolderMap = {}
  for (const [k, list] of Object.entries(folders)) {
    next[k] = list.filter((p) => !pathSet.has(p))
  }
  return next
}

export function getFiledPathSet(folders: ImageFolderMap): Set<string> {
  const set = new Set<string>()
  for (const list of Object.values(folders)) {
    for (const p of list) set.add(p)
  }
  return set
}

export function getFolderForImage(folders: ImageFolderMap, relPath: string): string | null {
  for (const [name, list] of Object.entries(folders)) {
    if (list.includes(relPath)) return name
  }
  return null
}

/**
 * Reorders `allItems` by moving `fromRelPath` to the position of `toRelPath`.
 * Works accurately regardless of active search, kind filter, folder, or lightbox subset.
 */
export function reorderByRelPath(
  allItems: WorkspaceImageItem[],
  fromRelPath: string,
  toRelPath: string
): WorkspaceImageItem[] {
  if (!fromRelPath || !toRelPath || fromRelPath === toRelPath) return allItems
  const fromIdx = allItems.findIndex((it) => it.relPath === fromRelPath)
  const toIdx = allItems.findIndex((it) => it.relPath === toRelPath)
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return allItems
  const next = allItems.slice()
  const [moved] = next.splice(fromIdx, 1)
  next.splice(toIdx, 0, moved)
  return next
}

export interface FilterImagesOptions {
  activeFolder: string // '__all__' | '__unfiled__' | folderName
  kind: MediaKindFilter
  query: string
  sortMode: ImageSortMode
  folders: ImageFolderMap
}

export function filterAndSortImages(
  items: WorkspaceImageItem[],
  opts: FilterImagesOptions
): WorkspaceImageItem[] {
  const { activeFolder, kind, query, sortMode, folders } = opts
  const q = query.trim().toLowerCase()
  const folderSet =
    activeFolder !== '__all__' && activeFolder !== '__unfiled__'
      ? new Set(folders[activeFolder] || [])
      : null
  const filedSet = activeFolder === '__unfiled__' ? getFiledPathSet(folders) : null

  const filtered = items.filter((it) => {
    if (folderSet && !folderSet.has(it.relPath)) return false
    if (filedSet && filedSet.has(it.relPath)) return false
    if (kind !== 'all' && it.kind !== kind) return false
    if (q && !it.name.toLowerCase().includes(q) && !it.alt.toLowerCase().includes(q)) {
      return false
    }
    return true
  })

  if (sortMode === 'name') {
    return filtered.slice().sort((a, b) => a.name.localeCompare(b.name))
  }
  return filtered
}
