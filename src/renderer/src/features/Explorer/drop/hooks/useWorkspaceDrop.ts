import { useState, useEffect, useRef, useCallback, useMemo, type DragEvent as ReactDragEvent } from 'react'
import { useSettingsStore } from '../../../../core/store/SettingStore'
import { useWorkspaceStore } from '../../../../core/store/workspaceStore'
import { enqueueManyPdfs, isPdfSnippetOrPath, resolvePdfRelativePath } from '../../../media/pdf'
import { encodeMarkdownImageUrl } from '../../../media/utils/assetUrl'
import {
  clearEditorDropIndicator,
  updateEditorDropIndicator
} from '../../../media/hooks/editorDropIndicator'

const IMAGE_PATH_REGEX = /\.(png|jpe?g|gif|webp|bmp|avif|svg|mp4|webm|mov|m4v|ogv)$/i
const VIDEO_PATH_REGEX = /\.(mp4|webm|mov|m4v|ogv)$/i
const PDF_PATH_REGEX = /\.pdf$/i
const CANVAS_PATH_REGEX = /\.(canvas|excalidraw)$/i

function isImagePath(p: string): boolean {
  return IMAGE_PATH_REGEX.test(String(p || '').trim())
}

function isPdfPath(p: string): boolean {
  return PDF_PATH_REGEX.test(String(p || '').trim())
}

function isCanvasPath(p: string): boolean {
  return CANVAS_PATH_REGEX.test(String(p || '').trim())
}

function isLikelyFolderPath(p: string): boolean {
  const base = String(p || '').trim().replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ''
  return base.length > 0 && !/\.[a-z0-9]{1,8}$/i.test(base)
}

export type ExplorerDropSectionId = 'notes' | 'canvases' | 'pdfs'

export interface ExplorerSectionDropOverlayState {
  sectionId: ExplorerDropSectionId | null
  allowed: boolean
  label: string
  count: number
}

export const EXPLORER_SECTION_DROP_EVENT = 'lumina:explorer-section-drop-state'

function dispatchSectionDropState(detail: ExplorerSectionDropOverlayState): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(EXPLORER_SECTION_DROP_EVENT, { detail }))
}

function resolveExplorerSectionAtElement(el: Element | null): ExplorerDropSectionId | null {
  const pane = el?.closest?.('[data-explorer-section]') as HTMLElement | null
  const id = pane?.getAttribute('data-explorer-section')
  if (id === 'notes' || id === 'canvases' || id === 'pdfs') return id
  return null
}

function evaluateSectionDrop(
  paths: string[],
  sectionId: ExplorerDropSectionId
): { allowed: boolean; label: string } {
  if (paths.length === 0) {
    return { allowed: true, label: `Drop into ${sectionId}` }
  }
  const hasFolder = paths.some(isLikelyFolderPath)
  const allPdfs = paths.every(isPdfPath)
  const allCanvases = paths.every(isCanvasPath)
  const allImages = paths.every(isImagePath)

  // Smart auto-routing: never block a valid file just because you're viewing another tab!
  if (allImages) {
    return {
      allowed: true,
      label: paths.length > 1 ? `Save ${paths.length} images to Images` : 'Save image to Images'
    }
  }
  if (allPdfs) {
    return {
      allowed: true,
      label: paths.length > 1 ? `Import ${paths.length} PDFs → PDF` : 'Import PDF → PDF'
    }
  }
  if (allCanvases) {
    return {
      allowed: true,
      label: paths.length > 1 ? `Import ${paths.length} canvases → Canvas` : 'Import canvas → Canvas'
    }
  }
  if (hasFolder) {
    return { allowed: true, label: 'Drop folder to import' }
  }
  return {
    allowed: true,
    label: paths.length > 1 ? `Import ${paths.length} files` : 'Drop to import'
  }
}

function resolveElementAtTauriPos(pos?: { x?: number; y?: number } | null): {
  el: Element | null
  clientX: number
  clientY: number
} {
  if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') {
    return { el: null, clientX: 0, clientY: 0 }
  }
  const dpr = window.devicePixelRatio || 1
  const scaledX = pos.x / dpr
  const scaledY = pos.y / dpr
  const scaledEl = document.elementFromPoint(scaledX, scaledY)
  if (scaledEl) {
    return { el: scaledEl, clientX: scaledX, clientY: scaledY }
  }
  return { el: document.elementFromPoint(pos.x, pos.y), clientX: pos.x, clientY: pos.y }
}

function isElementInsideCanvas(el: Element | null): boolean {
  if (!el) return false
  return Boolean(el.closest?.('.lumina-draw-root, .lumina-canvas-container'))
}

function isElementInsideMarkdownEditor(el: Element | null): boolean {
  if (!el) return false
  if (el.closest?.('.shell-sidebar-left, .lumina-sidebar, .lumina-canvas-container, .lumina-draw-root')) {
    return false
  }
  return Boolean(el.closest?.('.editor-canvas-wrap, .cm-editor, .editor-scroller'))
}

export interface WorkspaceDropState {
  isOver: boolean
  isExternal: boolean
  title: string
  count: number
  label: string
}

export interface WorkspaceDropProps {
  onDragEnter: (e: ReactDragEvent) => void
  onDragOver: (e: ReactDragEvent) => void
  onDragLeave: (e: ReactDragEvent) => void
  onDrop: (e: ReactDragEvent) => Promise<void>
}

export function useWorkspaceDrop(): {
  workspaceDrop: WorkspaceDropState
  workspaceDropProps: WorkspaceDropProps
} {
  const [dropState, setDropState] = useState({
    isOver: false,
    isExternal: false,
    title: '',
    count: 1
  })

  const dragCounterRef = useRef(0)

  useEffect(() => {
    // ── Native Tauri v2 OS File Drag-and-Drop (PDFs, Markdown, Images, Folders) ──
    // Works everywhere in the window: over Notes, Lumina AI, Welcome, Canvas, or Explorer,
    // on Windows, macOS, and Linux (where HTML5 dataTransfer.files strips local file paths).
    let unlistenTauriDragDrop: (() => void) | null = null
    let isMounted = true

    const isTauriRuntime =
      typeof window !== 'undefined' &&
      Boolean((window as any).__TAURI_INTERNALS__ || (window as any).__TAURI__)

    if (isTauriRuntime) {
      import('@tauri-apps/api/webview')
        .then(({ getCurrentWebview }) => {
          if (!isMounted) return
          return getCurrentWebview().onDragDropEvent(async (event) => {
            if (!isMounted) return
            const payload = event.payload as any
            const type = payload?.type

            if (type === 'enter' || type === 'over') {
              document.documentElement.classList.add('is-dragging-active')
              const paths: string[] = Array.isArray(payload?.paths)
                ? payload.paths.filter((p: unknown): p is string => typeof p === 'string' && p.length > 0)
                : []
              const { el, clientY } = resolveElementAtTauriPos(payload?.position)
              const hoveredSection = resolveExplorerSectionAtElement(el)
              const count = paths.length > 0 ? paths.length : 1

              if (hoveredSection) {
                clearEditorDropIndicator()
                // Keep Editor/Canvas/Graph completely clean when hovering a sidebar section;
                // show a section-scoped allowed or blocked overlay inside that section only.
                const verdict = evaluateSectionDrop(paths, hoveredSection)
                dispatchSectionDropState({
                  sectionId: hoveredSection,
                  allowed: verdict.allowed,
                  label: verdict.label,
                  count
                })
                setDropState((prev) =>
                  prev.isOver ? { isOver: false, isExternal: false, title: '', count: 1 } : prev
                )
              } else {
                dispatchSectionDropState({ sectionId: null, allowed: true, label: '', count: 0 })
                const allImagesOverEditor =
                  paths.length > 0 && paths.every(isImagePath) && isElementInsideMarkdownEditor(el)
                const allPdfsOverWorkspace = paths.length > 0 && paths.every(isPdfPath)
                const overCanvas = isElementInsideCanvas(el)

                if (allImagesOverEditor || allPdfsOverWorkspace || overCanvas) {
                  // Do not cover Canvas/Editor/Graph with a full-pane placeholder for inline images/videos, PDFs, or canvas drops
                  setDropState((prev) =>
                    prev.isOver ? { isOver: false, isExternal: false, title: '', count: 1 } : prev
                  )
                  if (allImagesOverEditor) {
                    const editorEl = el?.closest?.('.cm-editor, .editor-scroller') as HTMLElement | null
                    if (editorEl) {
                      const hasVideo = paths.some((p) => VIDEO_PATH_REGEX.test(p))
                      const allGifs = paths.every((p) => /\.gif$/i.test(p))
                      const dropLabel = hasVideo
                        ? paths.length > 1
                          ? `Drop ${paths.length} videos here`
                          : 'Drop video here'
                        : allGifs
                          ? paths.length > 1
                            ? `Drop ${paths.length} GIFs here`
                            : 'Drop GIF here'
                          : paths.length > 1
                            ? `Drop ${paths.length} images here`
                            : 'Drop image here'
                      updateEditorDropIndicator(editorEl, clientY, dropLabel)
                    }
                  } else {
                    clearEditorDropIndicator()
                  }
                } else {
                  clearEditorDropIndicator()
                  const hasFolder = paths.some(isLikelyFolderPath)
                  const title = hasFolder ? 'Folder' : 'Files'
                  setDropState((prev) =>
                    prev.isOver && prev.isExternal && prev.count === count && prev.title === title
                      ? prev
                      : { isOver: true, isExternal: true, title, count }
                  )
                }
              }
            } else if (type === 'leave') {
              clearEditorDropIndicator()
              document.documentElement.classList.remove('is-dragging-active')
              dragCounterRef.current = 0
              dispatchSectionDropState({ sectionId: null, allowed: true, label: '', count: 0 })
              setDropState((prev) =>
                prev.isOver ? { isOver: false, isExternal: false, title: '', count: 1 } : prev
              )
            } else if (type === 'drop') {
              clearEditorDropIndicator()
              document.documentElement.classList.remove('is-dragging-active')
              dragCounterRef.current = 0
              dispatchSectionDropState({ sectionId: null, allowed: true, label: '', count: 0 })
              setDropState({ isOver: false, isExternal: false, title: '', count: 1 })

              const paths: string[] = Array.isArray(payload?.paths)
                ? payload.paths.filter((p: unknown): p is string => typeof p === 'string' && p.length > 0)
                : []
              if (paths.length === 0) return

              const { el, clientX, clientY } = resolveElementAtTauriPos(payload?.position)

              // Dropping image(s) directly onto the Markdown Editor inserts them inline into the note
              if (
                paths.every(isImagePath) &&
                isElementInsideMarkdownEditor(el) &&
                (window as any).api?.saveImageFromPath
              ) {
                try {
                  const savedImages: Array<{ alt: string; url: string }> = []
                  for (const imgPath of paths) {
                    const fileName = imgPath.split(/[\\/]/).pop() || 'image.png'
                    const relPath = await (window as any).api.saveImageFromPath(imgPath, fileName)
                    if (relPath) {
                      const cleanAlt =
                        fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || fileName
                      savedImages.push({
                        alt: cleanAlt,
                        url: encodeMarkdownImageUrl(relPath)
                      })
                    }
                  }
                  if (savedImages.length > 0) {
                    window.dispatchEvent(
                      new CustomEvent('lumina:insert-dropped-images', {
                        detail: { images: savedImages, clientX, clientY }
                      })
                    )
                  }
                } catch (err) {
                  console.error('[useWorkspaceDrop] Failed to insert dropped image into editor:', err)
                }
                return
              }

              // Smart auto-routing for OS files dropped onto the Explorer sidebar or workspace:
              // Images go directly to `.lumina/assets/` (Images tab); PDFs/Canvases/Notes import via
              // `importExternalPaths` and automatically appear in their dedicated tab.
              const imagePaths = paths.filter(isImagePath)
              const otherPaths = paths.filter((p) => !isImagePath(p))

              if (imagePaths.length > 0 && (window as any).api?.saveImageFromPath) {
                let savedCount = 0
                for (const imgPath of imagePaths) {
                  try {
                    const fileName = imgPath.split(/[\\/]/).pop() || 'image.png'
                    const relPath = await (window as any).api.saveImageFromPath(imgPath, fileName)
                    if (relPath) savedCount += 1
                  } catch {
                    // skip unreadable image
                  }
                }
                if (savedCount > 0) {
                  window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
                  if (otherPaths.length === 0) {
                    void useSettingsStore.getState().updateSetting('explorerActiveTab', 'images')
                    window.dispatchEvent(
                      new CustomEvent('show-toast', {
                        detail: {
                          message: `Saved ${savedCount} image${savedCount === 1 ? '' : 's'} to Images`,
                          type: 'success',
                          duration: 2000
                        }
                      })
                    )
                    return
                  }
                }
              }

              if (otherPaths.length === 0 || !(window as any).api?.importExternalPaths) return

              // Optional: detect if dropped directly onto a folder in the left Explorer sidebar
              let targetFolder = ''
              const folderEl = el?.closest?.('[data-folder-path], [data-folder-id]') as HTMLElement | null
              if (folderEl) {
                targetFolder =
                  folderEl.getAttribute('data-folder-path') ||
                  folderEl.getAttribute('data-folder-id') ||
                  ''
              }

              try {
                const res = await (window as any).api.importExternalPaths(otherPaths, targetFolder)
                await useWorkspaceStore.getState().loadWorkspace()
                if (otherPaths.every(isPdfPath)) {
                  void useSettingsStore.getState().updateSetting('explorerActiveTab', 'pdfs')
                } else if (otherPaths.every(isCanvasPath)) {
                  void useSettingsStore.getState().updateSetting('explorerActiveTab', 'canvases')
                }
                if (Array.isArray(res?.importedFolderIds) && res.importedFolderIds.length > 0) {
                  const currentExpanded = useSettingsStore.getState().settings.expandedFolders || []
                  const nextExpanded = Array.from(new Set([...currentExpanded, ...res.importedFolderIds]))
                  void useSettingsStore.getState().updateSetting('expandedFolders', nextExpanded)
                }
                const importedIds = res?.importedNoteIds || res?.importedSnippetIds || []
                if (importedIds.length > 0) {
                  const allNotes = useWorkspaceStore.getState().notes || []
                  const importedPdfPaths = importedIds
                    .map((id: string) => allNotes.find((n: any) => n.id === id))
                    .filter((n: any) => isPdfSnippetOrPath(n))
                    .map((n: any) => resolvePdfRelativePath(n))
                    .filter(Boolean)
                  if (importedPdfPaths.length > 0) {
                    void enqueueManyPdfs(importedPdfPaths)
                  }
                  const found = allNotes.find((n: any) => n.id === importedIds[0])
                  if (found) {
                    useWorkspaceStore.getState().setSelectedNote(found)
                  }
                }
              } catch (err) {
                console.error('[useWorkspaceDrop] Native Tauri file import failed:', err)
              }
            }
          })
        })
        .then((unlisten) => {
          if (typeof unlisten === 'function') {
            if (isMounted) {
              unlistenTauriDragDrop = unlisten
            } else {
              unlisten()
            }
          }
        })
        .catch(() => {
          // Non-Tauri environment (tests / browser)
        })
    }

    const handleWorkspaceDragHover = (e: Event) => {
      const detail = (e as CustomEvent).detail || {
        isOver: false,
        isExternal: false,
        title: '',
        count: 1
      }
      setDropState((prev) => {
        if (
          prev.isOver === detail.isOver &&
          prev.isExternal === detail.isExternal &&
          prev.title === detail.title &&
          prev.count === detail.count
        ) {
          return prev
        }
        return {
          isOver: Boolean(detail.isOver),
          isExternal: Boolean(detail.isExternal),
          title: detail.title || '',
          count: detail.count || 1
        }
      })
    }

    const handleWindowDragLeave = (e: DragEvent) => {
      if (
        !e.relatedTarget &&
        (e.clientX <= 0 ||
          e.clientX >= window.innerWidth ||
          e.clientY <= 0 ||
          e.clientY >= window.innerHeight)
      ) {
        dragCounterRef.current = 0
        setDropState((prev) =>
          prev.isOver ? { isOver: false, isExternal: false, title: '', count: 1 } : prev
        )
      }
    }

    const handleWindowDropOrEnd = () => {
      dragCounterRef.current = 0
      setDropState((prev) =>
        prev.isOver ? { isOver: false, isExternal: false, title: '', count: 1 } : prev
      )
    }

    window.addEventListener('lumina:workspace-drag-hover', handleWorkspaceDragHover)
    window.addEventListener('dragleave', handleWindowDragLeave)
    window.addEventListener('drop', handleWindowDropOrEnd)
    window.addEventListener('dragend', handleWindowDropOrEnd)

    return () => {
      isMounted = false
      if (unlistenTauriDragDrop) {
        try {
          unlistenTauriDragDrop()
        } catch {}
      }
      window.removeEventListener('lumina:workspace-drag-hover', handleWorkspaceDragHover)
      window.removeEventListener('dragleave', handleWindowDragLeave)
      window.removeEventListener('drop', handleWindowDropOrEnd)
      window.removeEventListener('dragend', handleWindowDropOrEnd)
    }
  }, [])

  const isHtml5ImageDragOverEditor = (e: ReactDragEvent): boolean => {
    const target = e.target as Element | null
    if (!isElementInsideMarkdownEditor(target)) return false
    const items = Array.from(e.dataTransfer?.items || [])
    return (
      items.length > 0 &&
      items.every(
        (it) =>
          it.kind === 'file' &&
          (it.type.startsWith('image/') || it.type.startsWith('video/') || it.type === '')
      )
    )
  }

  const onDragEnter = useCallback((e: ReactDragEvent) => {
    const types = Array.from(e.dataTransfer?.types || [])
    const isSnippet = types.includes('application/lumina-snippet')
    const isFile = types.includes('Files') && !types.includes('application/x-lumina-node')

    if ((isFile && isHtml5ImageDragOverEditor(e)) || isElementInsideCanvas(e.target as Element | null)) {
      setDropState((prev) => (prev.isOver ? { isOver: false, isExternal: false, title: '', count: 1 } : prev))
      return
    }

    if (isSnippet || isFile) {
      e.preventDefault()
      dragCounterRef.current += 1
      setDropState((prev) => {
        if (prev.isOver && prev.isExternal === isFile) return prev
        return { isOver: true, isExternal: isFile, title: isFile ? 'Files' : 'Note', count: 1 }
      })
    }
  }, [])

  const onDragOver = useCallback((e: ReactDragEvent) => {
    const types = Array.from(e.dataTransfer?.types || [])
    const isSnippet = types.includes('application/lumina-snippet')
    const isFile = types.includes('Files') && !types.includes('application/x-lumina-node')

    if ((isFile && isHtml5ImageDragOverEditor(e)) || isElementInsideCanvas(e.target as Element | null)) {
      setDropState((prev) => (prev.isOver ? { isOver: false, isExternal: false, title: '', count: 1 } : prev))
      return
    }

    if (isSnippet || isFile) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setDropState((prev) => {
        if (prev.isOver && prev.isExternal === isFile) return prev
        return { isOver: true, isExternal: isFile, title: isFile ? 'Files' : 'Note', count: 1 }
      })
    }
  }, [])

  const onDragLeave = useCallback((e: ReactDragEvent) => {
    const types = Array.from(e.dataTransfer?.types || [])
    const isSnippet = types.includes('application/lumina-snippet')
    const isFile = types.includes('Files') && !types.includes('application/x-lumina-node')

    if (isSnippet || isFile) {
      e.preventDefault()
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1)
      if (dragCounterRef.current === 0) {
        setDropState({ isOver: false, isExternal: false, title: '', count: 1 })
      }
    }
  }, [])

  const onDrop = useCallback(async (e: ReactDragEvent) => {
    dragCounterRef.current = 0
    const types = Array.from(e.dataTransfer?.types || [])
    const isSnippet = types.includes('application/lumina-snippet')
    const isFile = types.includes('Files') && !types.includes('application/x-lumina-node')

    if (isSnippet) {
      const raw = e.dataTransfer?.getData('application/lumina-snippet')
      if (raw) {
        e.preventDefault()
        e.stopPropagation()
        setDropState({ isOver: false, isExternal: false, title: '', count: 1 })
        try {
          const snippet = JSON.parse(raw)
          if (snippet && snippet.id) {
            const store = useWorkspaceStore.getState()
            store.setPaneActiveTabId(store.focusedPane || 'primary', snippet.id)
          }
        } catch (err) {
          console.error('[useWorkspaceDrop] Failed to parse dropped snippet:', err)
        }
      }
    } else if (isFile) {
      e.preventDefault()
      e.stopPropagation()
      setDropState({ isOver: false, isExternal: false, title: '', count: 1 })

      const files = Array.from(e.dataTransfer?.files || [])
      const paths = files
        .map((f) =>
          (window as any).api?.getPathForFile
            ? (window as any).api.getPathForFile(f)
            : (f as any).path
        )
        .filter(Boolean)

      if (paths.length > 0 && (window as any).api?.importExternalPaths) {
        try {
          const res = await (window as any).api.importExternalPaths(paths, '')
          await useWorkspaceStore.getState().loadWorkspace()
          const importedIds = res?.importedNoteIds || res?.importedSnippetIds || []
          if (importedIds.length > 0) {
            const allNotes = useWorkspaceStore.getState().notes || []
            const found = allNotes.find((n: any) => n.id === importedIds[0])
            if (found) {
              useWorkspaceStore.getState().setSelectedNote(found)
            }
          }
        } catch (err) {
          console.error('[useWorkspaceDrop] Failed to import external files:', err)
        }
      }
    }
  }, [])

  const label = useMemo(() => {
    if (dropState.isExternal) {
      return 'Drop files to import into Brinsharp'
    }
    if (dropState.count > 1) {
      return 'Open notes in tabs'
    }
    return `Open "${dropState.title || 'Note'}" in tab`
  }, [dropState.isExternal, dropState.count, dropState.title])

  const workspaceDrop: WorkspaceDropState = useMemo(
    () => ({
      ...dropState,
      label
    }),
    [dropState, label]
  )

  const workspaceDropProps: WorkspaceDropProps = useMemo(
    () => ({
      onDragEnter,
      onDragOver,
      onDragLeave,
      onDrop
    }),
    [onDragEnter, onDragOver, onDragLeave, onDrop]
  )

  return {
    workspaceDrop,
    workspaceDropProps
  }
}
