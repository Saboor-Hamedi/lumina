/**
 * useImageLibrary.ts
 *
 * Manages workspace media state, persistence (albums, custom names, custom order),
 * search/album filtering, pagination, and multi-selection for ImagesSection.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { reconcileWorkspaceAssets } from '../../media/hooks/imageExtension'
import { useSettingsStore } from '../../../core/store/SettingStore'
import {
  applySavedImageOrder,
  getFiledPathSet,
  normalizeImageFolders,
  reorderByRelPath,
  toImageItem,
  type ImageFolderMap,
  type WorkspaceImageItem
} from '../utils/imageCollections'
import { PAGE_SIZE, type AlbumEntry } from './imagesSectionTypes'

export interface UseImageLibraryParams {
  activeAlbum: string | null
  searchQuery: string
  onCountChange?: (count: number) => void
  onClearRootFocus?: () => void
  listRef: React.RefObject<HTMLDivElement | null>
}

export function useImageLibrary({
  activeAlbum,
  searchQuery,
  onCountChange,
  onClearRootFocus,
  listRef
}: UseImageLibraryParams) {
  const [items, setItems] = useState<WorkspaceImageItem[]>([])
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set())
  const [multiSelectActive, setMultiSelectActive] = useState(false)
  const lastSelectedIdxRef = useRef<number | null>(null)
  const [folders, setFolders] = useState<ImageFolderMap>(() =>
    normalizeImageFolders(useSettingsStore.getState().settings?.imageFolders)
  )
  const [assetNames, setAssetNames] = useState<Record<string, string>>(
    () => useSettingsStore.getState().settings?.assetNames || {}
  )
  const [gridCols, setGridCols] = useState<2 | 3>(() =>
    useSettingsStore.getState().settings?.imageGridColumns === 3 ? 3 : 2
  )
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const persistFolders = useCallback((next: ImageFolderMap) => {
    setFolders(next)
    void useSettingsStore.getState().updateSettings({ imageFolders: next })
  }, [])

  const persistAssetName = useCallback((relPath: string, rawName: string) => {
    const trimmed = rawName.trim()
    setAssetNames((prev) => {
      const next = { ...prev }
      if (trimmed) next[relPath] = trimmed
      else delete next[relPath]
      void useSettingsStore.getState().updateSettings({ assetNames: next })
      return next
    })
  }, [])

  const persistOrder = useCallback((nextItems: WorkspaceImageItem[]) => {
    void useSettingsStore
      .getState()
      .updateSettings({ imageOrder: nextItems.map((it) => it.relPath) })
  }, [])

  const reorderByPaths = useCallback(
    (fromRelPath: string, toRelPath: string) => {
      setItems((prev) => {
        const next = reorderByRelPath(prev, fromRelPath, toRelPath)
        if (next !== prev) persistOrder(next)
        return next
      })
    },
    [persistOrder]
  )

  const toggleGridCols = useCallback(() => {
    setGridCols((prev) => {
      const next = prev === 2 ? 3 : 2
      void useSettingsStore.getState().updateSettings({ imageGridColumns: next })
      return next
    })
  }, [])

  const clearSelection = useCallback(() => {
    setSelectedPaths(new Set())
    setMultiSelectActive(false)
    lastSelectedIdxRef.current = null
  }, [])

  useEffect(() => {
    onCountChange?.(items.length)
  }, [items.length, onCountChange])

  const refresh = useCallback(async () => {
    const isTauri = Boolean(
      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
    )
    if (!isTauri) return
    try {
      const files = await invoke<string[]>('list_workspace_files')
      const raw = (files || [])
        .map(toImageItem)
        .filter((item): item is WorkspaceImageItem => item !== null)
      const savedOrder = useSettingsStore.getState().settings?.imageOrder
      const next = applySavedImageOrder(raw, savedOrder)
      setItems(next)
      reconcileWorkspaceAssets(next.map((it) => it.relPath))
    } catch {
      // Keep previous list on transient error
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onAssetsUpdated = (e: Event) => {
      const existingAssets = (e as CustomEvent<{ existingAssets?: string[] }>)?.detail
        ?.existingAssets
      if (Array.isArray(existingAssets)) reconcileWorkspaceAssets(existingAssets)
      void refresh()
    }
    const onWindowFocus = () => void refresh()
    window.addEventListener('lumina-assets-updated', onAssetsUpdated)
    window.addEventListener('workspace-switched', onAssetsUpdated)
    window.addEventListener('focus', onWindowFocus)
    return () => {
      window.removeEventListener('lumina-assets-updated', onAssetsUpdated)
      window.removeEventListener('workspace-switched', onAssetsUpdated)
      window.removeEventListener('focus', onWindowFocus)
    }
  }, [refresh])

  useEffect(() => {
    return useSettingsStore.subscribe((state) => {
      const nextFolders = normalizeImageFolders(state.settings?.imageFolders)
      setFolders((prev) =>
        JSON.stringify(prev) === JSON.stringify(nextFolders) ? prev : nextFolders
      )
    })
  }, [])

  const existingSet = useMemo(() => new Set(items.map((it) => it.relPath)), [items])
  const albumNames = useMemo(() => Object.keys(folders), [folders])

  const albumEntries = useMemo<AlbumEntry[]>(() => {
    const byPath = new Map(items.map((it) => [it.relPath, it]))
    return albumNames.map((name) => {
      const validPaths = (folders[name] || []).filter((p) => existingSet.has(p))
      const ordered = items.filter((it) => validPaths.includes(it.relPath)).map((it) => it.relPath)
      const paths = ordered.length > 0 ? ordered : validPaths.filter((p) => byPath.has(p))
      return { name, paths, count: paths.length }
    })
  }, [albumNames, folders, existingSet, items])

  const displayedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (q) {
      return items.filter(
        (it) => it.name.toLowerCase().includes(q) || it.alt.toLowerCase().includes(q)
      )
    }
    if (activeAlbum) {
      const set = new Set(folders[activeAlbum] || [])
      return items.filter((it) => set.has(it.relPath))
    }
    const filed = getFiledPathSet(folders)
    return items.filter((it) => !filed.has(it.relPath))
  }, [items, activeAlbum, folders, searchQuery])

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE)
    clearSelection()
  }, [activeAlbum, searchQuery, clearSelection])

  useEffect(() => {
    if (!multiSelectActive && selectedPaths.size === 0) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clearSelection()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [multiSelectActive, selectedPaths.size, clearSelection])

  const visibleItems = useMemo(
    () => displayedItems.slice(0, visibleLimit),
    [displayedItems, visibleLimit]
  )
  const hasMore = visibleLimit < displayedItems.length

  useEffect(() => {
    if (!hasMore || !sentinelRef.current || typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(displayedItems.length, prev + PAGE_SIZE))
        }
      },
      { root: listRef.current, rootMargin: '200px' }
    )
    obs.observe(sentinelRef.current)
    return () => obs.disconnect()
  }, [hasMore, displayedItems.length, listRef])

  const applySelectionToggle = useCallback(
    (e: React.MouseEvent, item: WorkspaceImageItem, index: number) => {
      onClearRootFocus?.()
      if (e.shiftKey && lastSelectedIdxRef.current !== null) {
        const start = Math.min(lastSelectedIdxRef.current, index)
        const end = Math.max(lastSelectedIdxRef.current, index)
        const rangePaths = displayedItems.slice(start, end + 1).map((it) => it.relPath)
        setSelectedPaths((prev) => {
          const next = new Set(prev)
          rangePaths.forEach((p) => next.add(p))
          return next
        })
        setMultiSelectActive(true)
        return
      }
      lastSelectedIdxRef.current = index
      setSelectedPaths((prev) => {
        const next = new Set(prev)
        if (next.has(item.relPath)) next.delete(item.relPath)
        else next.add(item.relPath)
        setMultiSelectActive(next.size > 0)
        return next
      })
    },
    [displayedItems, onClearRootFocus]
  )

  return {
    items,
    setItems,
    selectedPaths,
    setSelectedPaths,
    multiSelectActive,
    setMultiSelectActive,
    lastSelectedIdxRef,
    folders,
    persistFolders,
    assetNames,
    persistAssetName,
    gridCols,
    toggleGridCols,
    reorderByPaths,
    refresh,
    albumNames,
    albumEntries,
    displayedItems,
    visibleItems,
    hasMore,
    sentinelRef,
    applySelectionToggle,
    clearSelection
  }
}
