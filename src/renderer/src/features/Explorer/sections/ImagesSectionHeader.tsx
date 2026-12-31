/**
 * ImagesSectionHeader.tsx
 *
 * Topbar (album back button / total count, search toggle, grid density toggle,
 * new album button, import button) and collapsible search input for ImagesSection.
 */
import React from 'react'
import { ArrowLeft, FolderPlus, Grid2x2, Grid3x3, Plus, Search, X } from 'lucide-react'
import { useI18n } from '../../../core/i18n'

export interface ImagesSectionHeaderProps {
  activeAlbum: string | null
  totalCount: number
  displayedCount: number
  searchOpen: boolean
  searchQuery: string
  gridCols: 2 | 3
  onBackToRoot: () => void
  onToggleSearch: () => void
  onSearchChange: (q: string) => void
  onCloseSearch: () => void
  onToggleGridCols: () => void
  onNewAlbum: () => void
  onImport: (e: React.MouseEvent) => void
}

export const ImagesSectionHeader: React.FC<ImagesSectionHeaderProps> = React.memo(
  ({
    activeAlbum,
    totalCount,
    displayedCount,
    searchOpen,
    searchQuery,
    gridCols,
    onBackToRoot,
    onToggleSearch,
    onSearchChange,
    onCloseSearch,
    onToggleGridCols,
    onNewAlbum,
    onImport
  }) => {
    const { t } = useI18n()

    return (
      <>
        <div className="explorer-images-topbar">
          {activeAlbum ? (
            <button
              type="button"
              className="explorer-album-back-btn"
              data-image-album-drop="__root__"
              data-lumina-tooltip={t('explorer.backToAlbums')}
              onClick={onBackToRoot}
            >
              <ArrowLeft size={12} strokeWidth={2.2} />
              <span className="explorer-album-back-title">{activeAlbum}</span>
              <span className="explorer-album-back-count">{displayedCount}</span>
            </button>
          ) : (
            <span className="explorer-images-topbar-count">
              {totalCount === 1
                ? t('explorer.itemCountSingle', { count: totalCount })
                : t('explorer.itemCountPlural', { count: totalCount })}
            </span>
          )}
          <div className="explorer-images-topbar-actions">
            <button
              type="button"
              className={`explorer-images-icon-btn ${searchOpen || searchQuery ? 'is-active' : ''}`}
              data-lumina-tooltip={t('explorer.searchAllMedia')}
              aria-label={t('explorer.searchAllMedia')}
              onClick={onToggleSearch}
            >
              <Search size={12} />
            </button>
            <button
              type="button"
              className="explorer-images-icon-btn"
              data-lumina-tooltip={
                gridCols === 2 ? t('explorer.compactGrid') : t('explorer.comfortableGrid')
              }
              aria-label={
                gridCols === 2 ? t('explorer.compactGrid') : t('explorer.comfortableGrid')
              }
              onClick={onToggleGridCols}
            >
              {gridCols === 2 ? <Grid3x3 size={12} /> : <Grid2x2 size={12} />}
            </button>
            {!activeAlbum && (
              <button
                type="button"
                className="explorer-images-icon-btn"
                data-lumina-tooltip={t('explorer.newAlbum')}
                aria-label={t('explorer.newAlbum')}
                onClick={onNewAlbum}
              >
                <FolderPlus size={12} />
              </button>
            )}
            <button
              type="button"
              className="explorer-images-import-btn"
              data-lumina-tooltip={
                activeAlbum
                  ? t('explorer.importIntoAlbum', { album: activeAlbum })
                  : t('explorer.importImages')
              }
              aria-label={t('explorer.importImages')}
              onClick={onImport}
            >
              <Plus size={11} strokeWidth={2.2} />
              <span>{t('explorer.import')}</span>
            </button>
          </div>
        </div>

        {(searchOpen || searchQuery) && (
          <div className="explorer-images-search-row">
            <div className="explorer-images-search-wrap">
              <Search size={11} className="explorer-images-search-icon" />
              <input
                type="text"
                autoFocus
                className="explorer-images-search-input"
                placeholder={t('explorer.searchAllMedia')}
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onCloseSearch()
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="explorer-images-search-clear"
                  aria-label="Clear search"
                  onClick={() => onSearchChange('')}
                >
                  <X size={10} />
                </button>
              )}
            </div>
          </div>
        )}
      </>
    )
  }
)

ImagesSectionHeader.displayName = 'ImagesSectionHeader'
