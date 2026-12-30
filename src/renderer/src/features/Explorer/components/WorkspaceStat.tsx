import React, { useMemo, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Folder, HardDrive, FileCode, Image, Layers, X } from 'lucide-react'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { useI18n } from '../../../core/i18n'
import { collectWorkspaceFolders } from '../../AI/services/prompt/mentionResolver'
import '../css/workspacestat.css'

export interface WorkspaceStatProps {
  isOpen: boolean
  onClose: () => void
  anchorRef: React.RefObject<HTMLElement | null>
}

export const WorkspaceStat: React.FC<WorkspaceStatProps> = ({ isOpen, onClose, anchorRef }) => {
  const { t } = useI18n()
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const notes = (useWorkspaceStore((state: any) => state.notes) || []) as any[]
  const folders = (useWorkspaceStore((state: any) => state.folders) || []) as string[]
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null)

  const stats = useMemo(() => {
    const noteItems = notes.filter(
      (s) => s.type !== 'image' && s.type !== 'pdf' && s.type !== 'canvas'
    )
    const canvasItems = notes.filter((s) => s.type === 'canvas')
    const imageItems = notes.filter((s) => s.type === 'image')
    const pdfItems = notes.filter((s) => s.type === 'pdf')

    const totalNotes = noteItems.length
    const totalImages = imageItems.length
    const totalPdfs = pdfItems.length
    const totalMediaFiles = totalImages + totalPdfs
    const totalFolders = collectWorkspaceFolders(notes, folders).length

    let pinnedCount = 0
    let learnedCount = 0
    let totalWords = 0
    let totalChars = 0
    let totalLines = 0
    let totalTextBytes = 0
    let totalMediaBytes = 0

    const encoder = new TextEncoder()

    noteItems.forEach((s) => {
      if (s.isPinned) pinnedCount++
      if (s.isLearned) learnedCount++

      const text = s.code || ''
      totalChars += text.length
      totalTextBytes += encoder.encode(text).length

      if (text.trim()) {
        const words = text.trim().split(/\s+/).filter(Boolean).length
        totalWords += words
        totalLines += text.split(/\r?\n/).length
      }
    })

    canvasItems.forEach((c) => {
      if (c.isPinned) pinnedCount++
    })

    imageItems.forEach((img) => {
      if (img.isPinned) pinnedCount++
      totalMediaBytes += img.size || 0
    })

    pdfItems.forEach((pdf) => {
      if (pdf.isPinned) pinnedCount++
      totalMediaBytes += pdf.size || 0
    })

    const formatBytes = (bytes: number) => {
      if (!bytes || bytes === 0) return '0 B'
      const k = 1024
      const sizes = ['B', 'KB', 'MB', 'GB']
      const i = Math.floor(Math.log(bytes) / Math.log(k))
      return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
    }

    const formatNumber = (num: number) => {
      return new Intl.NumberFormat('en-US').format(num)
    }

    const learnedPercent = totalNotes > 0 ? Math.round((learnedCount / totalNotes) * 100) : 0

    return {
      totalNotes: formatNumber(totalNotes),
      totalImages: formatNumber(totalImages),
      totalPdfs: formatNumber(totalPdfs),
      totalMediaFiles: formatNumber(totalMediaFiles),
      totalFolders: formatNumber(totalFolders),
      pinnedCount: formatNumber(pinnedCount),
      learnedCount: formatNumber(learnedCount),
      learnedPercent,
      totalWords: formatNumber(totalWords),
      totalChars: formatNumber(totalChars),
      totalLines: formatNumber(totalLines),
      storageSize: formatBytes(totalTextBytes),
      mediaStorageSize: formatBytes(totalMediaBytes)
    }
  }, [notes, folders])

  useEffect(() => {
    if (!isOpen || !anchorRef?.current) return

    const updatePosition = () => {
      if (!anchorRef.current) return
      const rect = anchorRef.current.getBoundingClientRect()
      const popoverWidth = 280
      const popoverHeight = 320

      let top = rect.bottom + 6
      let left = rect.left

      if (left + popoverWidth > window.innerWidth - 12) {
        left = window.innerWidth - popoverWidth - 12
      }
      if (left < 12) left = 12

      if (top + popoverHeight > window.innerHeight - 12) {
        top = Math.max(12, rect.top - popoverHeight - 6)
      }

      setCoords({
        top: Math.round(top),
        left: Math.round(left)
      })
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    return () => window.removeEventListener('resize', updatePosition)
  }, [isOpen, anchorRef])

  useEffect(() => {
    if (!isOpen) return

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        (!anchorRef?.current || !anchorRef.current.contains(target))
      ) {
        onClose()
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }

    document.addEventListener('pointerdown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose, anchorRef])

  if (!isOpen || !coords) return null

  return createPortal(
    <div
      ref={popoverRef}
      className="vault-stats-popover"
      style={{
        top: `${coords.top}px`,
        left: `${coords.left}px`
      }}
      role="dialog"
      aria-label={t('stats.title')}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="vault-stats-header">
        <div className="vault-stats-title-wrap">
          <Layers size={13} className="vault-stats-title-icon" />
          <span className="vault-stats-title">{t('stats.title')}</span>
        </div>
        <button className="vault-stats-close-btn" onClick={onClose} aria-label={t('common.close')}>
          <X size={12} />
        </button>
      </div>

      <div className="vault-stats-grid">
        <div className="vault-stats-card">
          <div className="vault-stats-card-icon">
            <FileText size={13} />
          </div>
          <div className="vault-stats-card-data">
            <span className="vault-stats-value">{stats.totalNotes}</span>
            <span className="vault-stats-label">{t('explorer.tab.notes')}</span>
          </div>
        </div>

        <div className="vault-stats-card">
          <div className="vault-stats-card-icon" style={{ color: '#38bdf8' }}>
            <Image size={13} />
          </div>
          <div className="vault-stats-card-data">
            <span className="vault-stats-value">{stats.totalImages}</span>
            <span className="vault-stats-label">{t('explorer.tab.images')}</span>
          </div>
        </div>

        <div className="vault-stats-card">
          <div className="vault-stats-card-icon">
            <Folder size={13} />
          </div>
          <div className="vault-stats-card-data">
            <span className="vault-stats-value">{stats.totalFolders}</span>
            <span className="vault-stats-label">{t('stats.folders')}</span>
          </div>
        </div>
      </div>

      <div className="vault-stats-section">
        <div className="vault-stats-section-title">{t('stats.contentVolume')}</div>
        <div className="vault-stats-row">
          <span className="vault-stats-row-label">
            <FileCode size={12} /> {t('stats.totalWords')}
          </span>
          <span className="vault-stats-row-value">{stats.totalWords}</span>
        </div>
        <div className="vault-stats-row">
          <span className="vault-stats-row-label">{t('stats.totalChars')}</span>
          <span className="vault-stats-row-value">{stats.totalChars}</span>
        </div>
        <div className="vault-stats-row">
          <span className="vault-stats-row-label">{t('stats.totalLines')}</span>
          <span className="vault-stats-row-value">{stats.totalLines}</span>
        </div>
      </div>

      <div className="vault-stats-section">
        <div className="vault-stats-section-title">{t('stats.storageMedia')}</div>
        <div className="vault-stats-row">
          <span className="vault-stats-row-label">
            <FileText size={12} /> {t('explorer.tab.pdf')}
          </span>
          <span className="vault-stats-row-value">{stats.totalPdfs}</span>
        </div>
        <div className="vault-stats-row">
          <span className="vault-stats-row-label">
            <HardDrive size={12} /> {t('stats.textSize')}
          </span>
          <span className="vault-stats-row-value">{stats.storageSize}</span>
        </div>
        <div className="vault-stats-row">
          <span className="vault-stats-row-label">
            <Image size={12} /> {t('stats.imagesMedia')}
          </span>
          <span className="vault-stats-row-value">
            {stats.totalMediaFiles} ({stats.mediaStorageSize})
          </span>
        </div>
      </div>
    </div>,
    document.body
  )
}

// Aliases for compatibility
export const WorkspaceState = WorkspaceStat
export const WorkspaceStats = WorkspaceStat
export const VaultStats = WorkspaceStat

export default React.memo(WorkspaceStat)
