/**
 * Project Structure Standard: features/Explorer/sections/ImagesSection.tsx
 * Option A — Apple Photos / Eagle-inspired Visual Album Cards + Drill-In Sidebar Gallery.
 *
 * Modular Architecture:
 * - `imagesSectionTypes.ts`   — Shared types & DnD/pagination constants
 * - `useImageLibrary.ts`      — Media loading, persistence, filtering, pagination & selection
 * - `useImageDragAndDrop.ts`  — DnD sensors, collision detection & cross-surface drop handlers
 * - `useImageActions.tsx`     — Import, delete, insert, lightbox & context menu options
 * - `ImagesSectionHeader.tsx` — Topbar controls & collapsible media search bar
 */
import React, { useCallback, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DndContext, DragOverlay } from '@dnd-kit/core'
import { SortableContext, rectSortingStrategy } from '@dnd-kit/sortable'
import ContextMenu from '../../modals/ContextMenu'
import { ImageThumb, SortableImageCard } from './ImageCard'
import { AlbumCard, NewAlbumCard } from './AlbumCard'
import { ImagesBulkBar } from './ImagesBulkBar'
import {
  assignImagesToFolder,
  createImageFolder,
  removeImagesFromAllFolders,
  renameImageFolder,
  type WorkspaceImageItem
} from '../utils/imageCollections'
import {
  DND_MEASURING_CONFIG,
  type ImagesContextMenuState,
  type ImagesSectionProps
} from './imagesSectionTypes'
import { useImageLibrary } from './useImageLibrary'
import { useImageDragAndDrop } from './useImageDragAndDrop'
import { useImageActions } from './useImageActions'
import { ImagesSectionHeader } from './ImagesSectionHeader'
import '../css/imagesSection.css'

export type { ImagesSectionProps } from './imagesSectionTypes'

export const ImagesSection: React.FC<ImagesSectionProps> = React.memo(
  ({ fullHeight = true, onCountChange, onClearRootFocus }) => {
    const [activeAlbum, setActiveAlbum] = useState<string | null>(null)
    const [searchOpen, setSearchOpen] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [renamingAssetPath, setRenamingAssetPath] = useState<string | null>(null)
    const [isCreatingAlbum, setIsCreatingAlbum] = useState(false)
    const [renamingAlbum, setRenamingAlbum] = useState<string | null>(null)
    const [contextMenu, setContextMenu] = useState<ImagesContextMenuState | null>(null)
    const listRef = useRef<HTMLDivElement | null>(null)

    const library = useImageLibrary({
      activeAlbum,
      searchQuery,
      onCountChange,
      onClearRootFocus,
      listRef
    })

    const actions = useImageActions({
      items: library.items,
      setItems: library.setItems,
      displayedItems: library.displayedItems,
      folders: library.folders,
      persistFolders: library.persistFolders,
      assetNames: library.assetNames,
      persistAssetName: library.persistAssetName,
      selectedPaths: library.selectedPaths,
      setSelectedPaths: library.setSelectedPaths,
      setMultiSelectActive: library.setMultiSelectActive,
      activeAlbum,
      setActiveAlbum,
      albumNames: library.albumNames,
      reorderByPaths: library.reorderByPaths,
      refresh: library.refresh,
      contextMenu,
      setRenamingAlbum,
      setRenamingAssetPath,
      setIsCreatingAlbum
    })

    const dnd = useImageDragAndDrop({
      items: library.items,
      selectedPaths: library.selectedPaths,
      folders: library.folders,
      listRef,
      persistFolders: library.persistFolders,
      clearSelection: library.clearSelection,
      handleInsertGroupIntoEditor: actions.handleInsertGroupIntoEditor,
      reorderByPaths: library.reorderByPaths
    })

    const handleCardClick = useCallback(
      (e: React.MouseEvent, item: WorkspaceImageItem, index: number) => {
        onClearRootFocus?.()
        if (e.ctrlKey || e.metaKey || e.shiftKey || library.multiSelectActive) {
          library.applySelectionToggle(e, item, index)
          return
        }
        library.lastSelectedIdxRef.current = index
        library.setSelectedPaths(new Set([item.relPath]))
        actions.handleInsertIntoEditor(item)
      },
      [actions, library, onClearRootFocus]
    )

    const visibleIds = useMemo(
      () => library.visibleItems.map((it) => it.relPath),
      [library.visibleItems]
    )
    const activeItem = useMemo(
      () => (dnd.activeId ? library.items.find((it) => it.relPath === dnd.activeId) || null : null),
      [dnd.activeId, library.items]
    )
    const selectedItems = useMemo(
      () => library.items.filter((it) => library.selectedPaths.has(it.relPath)),
      [library.items, library.selectedPaths]
    )
    const showAlbumsAtRoot =
      !activeAlbum && !searchQuery.trim() && (library.albumEntries.length > 0 || isCreatingAlbum)

    return (
      <div
        className={`explorer-images-section ${fullHeight ? 'is-full-height' : ''}`}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement | null)?.closest('.explorer-image-card, .explorer-album-card')) {
            return
          }
          e.preventDefault()
          e.stopPropagation()
          setContextMenu({ x: e.clientX, y: e.clientY })
        }}
        onClick={(e) => {
          if (
            !(e.target as HTMLElement | null)?.closest(
              '.explorer-image-card, .explorer-images-bulk-bar'
            )
          ) {
            library.clearSelection()
          }
        }}
      >
        <ImagesSectionHeader
          activeAlbum={activeAlbum}
          totalCount={library.items.length}
          displayedCount={library.displayedItems.length}
          searchOpen={searchOpen}
          searchQuery={searchQuery}
          gridCols={library.gridCols}
          onBackToRoot={() => setActiveAlbum(null)}
          onToggleSearch={() =>
            setSearchOpen((v) => {
              if (v) setSearchQuery('')
              return !v
            })
          }
          onSearchChange={setSearchQuery}
          onCloseSearch={() => {
            setSearchQuery('')
            setSearchOpen(false)
          }}
          onToggleGridCols={library.toggleGridCols}
          onNewAlbum={() => setIsCreatingAlbum(true)}
          onImport={(e) => void actions.handleImportImages(e)}
        />

        <div className="explorer-images-list" ref={listRef}>
          <DndContext
            sensors={dnd.sensors}
            measuring={DND_MEASURING_CONFIG}
            collisionDetection={dnd.sidebarCollisionDetection}
            onDragStart={dnd.handleDragStart}
            onDragEnd={dnd.handleDragEnd}
            onDragCancel={dnd.handleDragCancel}
          >
            {showAlbumsAtRoot && (
              <>
                <div className="explorer-albums-grid">
                  {library.albumEntries.map((album) => (
                    <AlbumCard
                      key={album.name}
                      name={album.name}
                      previewPaths={album.paths}
                      count={album.count}
                      isRenaming={renamingAlbum === album.name}
                      onOpen={(name) => setActiveAlbum(name)}
                      onCommitRename={(oldName, newName) => {
                        library.persistFolders(renameImageFolder(library.folders, oldName, newName))
                        setRenamingAlbum(null)
                      }}
                      onCancelRename={() => setRenamingAlbum(null)}
                      onContextMenu={(e, name) =>
                        setContextMenu({ x: e.clientX, y: e.clientY, albumName: name })
                      }
                    />
                  ))}
                  {isCreatingAlbum && (
                    <NewAlbumCard
                      onCreate={(name) => {
                        library.persistFolders(createImageFolder(library.folders, name))
                        setIsCreatingAlbum(false)
                      }}
                      onCancel={() => setIsCreatingAlbum(false)}
                    />
                  )}
                </div>
                {library.displayedItems.length > 0 && <div className="explorer-albums-divider" />}
              </>
            )}

            {library.displayedItems.length === 0 ? (
              !showAlbumsAtRoot && (
                <div className="explorer-section-empty">
                  {activeAlbum
                    ? 'Empty album · Drag images here or click Import'
                    : searchQuery.trim()
                      ? 'No matching media'
                      : 'No saved images yet'}
                </div>
              )
            ) : (
              <SortableContext items={visibleIds} strategy={rectSortingStrategy}>
                <div className={`explorer-images-grid ${library.gridCols === 3 ? 'cols-3' : ''}`}>
                  {library.visibleItems.map((item, idx) => (
                    <SortableImageCard
                      key={item.relPath}
                      item={item}
                      displayName={library.assetNames[item.relPath]}
                      index={idx}
                      isSelected={library.selectedPaths.has(item.relPath)}
                      isMultiSelectActive={library.multiSelectActive}
                      isRenaming={renamingAssetPath === item.relPath}
                      onCardClick={handleCardClick}
                      onToggleSelect={library.applySelectionToggle}
                      onOpenLightbox={actions.handleOpenLightbox}
                      onCommitRename={(relPath, nextName) => {
                        library.persistAssetName(relPath, nextName)
                        setRenamingAssetPath(null)
                      }}
                      onCancelRename={() => setRenamingAssetPath(null)}
                      onCopyMarkdown={actions.handleCopyMarkdown}
                      onDeleteAsset={actions.handleDeleteAsset}
                      onContextMenu={(e, it, i) =>
                        setContextMenu({ x: e.clientX, y: e.clientY, item: it, index: i })
                      }
                    />
                  ))}
                  {library.hasMore && (
                    <div ref={library.sentinelRef} className="explorer-images-load-more">
                      Showing {library.visibleItems.length} of {library.displayedItems.length}…
                    </div>
                  )}
                </div>
              </SortableContext>
            )}

            {typeof document !== 'undefined' &&
              createPortal(
                <DragOverlay zIndex={9999} dropAnimation={null} style={{ pointerEvents: 'none' }}>
                  {activeItem ? (
                    <div
                      className={`explorer-image-card explorer-image-drag-overlay ${
                        library.selectedPaths.has(activeItem.relPath) &&
                        library.selectedPaths.size > 1
                          ? 'is-multi-drag'
                          : ''
                      }`}
                      style={dnd.activeCardWidth ? { width: `${dnd.activeCardWidth}px` } : undefined}
                    >
                      <div className="explorer-image-card-media">
                        <ImageThumb relPath={activeItem.relPath} />
                        {library.selectedPaths.has(activeItem.relPath) &&
                          library.selectedPaths.size > 1 && (
                            <span className="explorer-image-drag-count">
                              {library.selectedPaths.size}
                            </span>
                          )}
                      </div>
                    </div>
                  ) : null}
                </DragOverlay>,
                document.body
              )}
          </DndContext>
        </div>

        {(library.multiSelectActive || selectedItems.length >= 2) && selectedItems.length >= 1 && (
          <ImagesBulkBar
            selectedCount={selectedItems.length}
            totalVisibleCount={library.displayedItems.length}
            albumNames={library.albumNames}
            albumCounts={Object.fromEntries(library.albumEntries.map((a) => [a.name, a.count]))}
            activeAlbum={activeAlbum}
            insertLabel={selectedItems.length >= 2 ? 'Insert as Carousel' : 'Insert into Note'}
            onSelectAll={() => {
              library.setSelectedPaths(new Set(library.displayedItems.map((it) => it.relPath)))
              library.setMultiSelectActive(true)
            }}
            onMoveToAlbum={(albumName) => {
              const paths = selectedItems.map((it) => it.relPath)
              library.persistFolders(assignImagesToFolder(library.folders, albumName, paths))
              library.clearSelection()
              window.dispatchEvent(
                new CustomEvent('show-toast', {
                  detail: {
                    message: `Moved ${paths.length} item${paths.length === 1 ? '' : 's'} to "${albumName}"`,
                    type: 'success',
                    duration: 1500
                  }
                })
              )
            }}
            onCreateAlbumAndMove={(albumName) => {
              const paths = selectedItems.map((it) => it.relPath)
              const withFolder = createImageFolder(library.folders, albumName)
              library.persistFolders(assignImagesToFolder(withFolder, albumName, paths))
              library.clearSelection()
              window.dispatchEvent(
                new CustomEvent('show-toast', {
                  detail: {
                    message: `Created "${albumName}" with ${paths.length} item${paths.length === 1 ? '' : 's'}`,
                    type: 'success',
                    duration: 1600
                  }
                })
              )
            }}
            onMoveOutToRoot={() => {
              const paths = selectedItems.map((it) => it.relPath)
              library.persistFolders(removeImagesFromAllFolders(library.folders, paths))
              library.clearSelection()
            }}
            onInsertAll={() => {
              actions.handleInsertGroupIntoEditor(selectedItems)
              library.clearSelection()
            }}
            onDeleteAll={() => void actions.deleteAssetsBatch(selectedItems)}
            onClear={library.clearSelection}
          />
        )}

        {contextMenu && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            options={actions.contextMenuOptions}
            onClose={() => setContextMenu(null)}
          />
        )}
      </div>
    )
  }
)

ImagesSection.displayName = 'ImagesSection'
export default ImagesSection
