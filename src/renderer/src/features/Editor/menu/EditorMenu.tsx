import React, { useRef, useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  MoreVertical,
  Copy,
  FileText,
  Download,
  Edit3,
  Network
} from 'lucide-react'
import { useToast } from '../../../core/notification'
import ToastNotification from '../../../core/notification'
import ToolTip from '../../../components/atoms/ToolTip'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { buildCanvasSceneFromText } from '../../lumina-draw/engine/textToCanvas'

export interface EditorMenuProps {
  title?: string
  snippet?: any
  setSelectedSnippet?: (snippet: any) => void
  isDirty?: boolean
  isSaving?: boolean
  onSave?: (snippet?: any) => Promise<any> | void
  onToggleInspector?: () => void
  onInlineAI?: () => void
  onOpenExportDialog?: () => void
}

export const EditorMenu: React.FC<EditorMenuProps> = ({
  snippet,
  onSave,
  onOpenExportDialog
}) => {
  const [showMoreMenu, setShowMoreMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const [menuPosition, setMenuPosition] = useState({ top: 0, right: 0 })
  const { toast, showToast, clearToast } = useToast()

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        showMoreMenu &&
        menuRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setShowMoreMenu(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside, true)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside, true)
    }
  }, [showMoreMenu])

  useEffect(() => {
    if (!showMoreMenu) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setShowMoreMenu(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [showMoreMenu])

  useEffect(() => {
    if (showMoreMenu && buttonRef.current) {
      const buttonRect = buttonRef.current.getBoundingClientRect()
      setMenuPosition({
        top: buttonRect.bottom + 6,
        right: Math.max(8, window.innerWidth - buttonRect.right)
      })
    }
  }, [showMoreMenu])

  useEffect(() => {
    if (!showMoreMenu) return
    const handleResize = () => setShowMoreMenu(false)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [showMoreMenu])

  return (
    <div className="editor-titlebar" style={{ display: 'inline-flex', alignItems: 'center', position: 'relative', top: 'auto', right: 'auto', zIndex: 20 }}>
      <div className="editor-controls" style={{ margin: 0, gap: 0 }}>
        <div className="menu-container">
          <ToolTip text="More Options (Ctrl+I)" position="bottom">
            <button
              type="button"
              className={`icon-btn menu-trigger editor-menu-trigger ${showMoreMenu ? 'active' : ''}`}
              ref={buttonRef}
              onClick={(e) => {
                e.stopPropagation()
                setShowMoreMenu(!showMoreMenu)
              }}
              aria-label="More Options"
            >
              <MoreVertical size={15} />
            </button>
          </ToolTip>

          {showMoreMenu &&
            createPortal(
              <div
                className="native-dropdown-menu"
                ref={menuRef}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  top: `${menuPosition.top}px`,
                  right: `${menuPosition.right}px`
                }}
              >
                <div
                  className="dropdown-item"
                  onClick={async () => {
                    try {
                      if (snippet?.code) {
                        await navigator.clipboard.writeText(snippet.code)
                        showToast('Markdown copied to clipboard', 'success')
                      }
                    } catch (error) {
                      console.error('Failed to copy markdown:', error)
                      showToast('Failed to copy markdown', 'error')
                    }
                    setShowMoreMenu(false)
                  }}
                >
                  <span className="menu-label">Copy as Plain Text</span>
                  <Copy size={12} className="menu-icon-right" />
                </div>
                <div
                  className="dropdown-item"
                  onClick={async () => {
                    setShowMoreMenu(false)
                    try {
                      const selection =
                        typeof window !== 'undefined' ? window.getSelection()?.toString().trim() : ''
                      const rawSource = selection || snippet?.code || ''
                      if (!rawSource.trim()) {
                        showToast('Add some text or select a paragraph first', 'info')
                        return
                      }
                      const baseTitle = (snippet?.title || 'Visual Map')
                        .replace(/\.md$/i, '')
                        .replace(/[\\/:*?"<>|]/g, '')
                        .trim() || 'Visual Map'
                      const canvasTitle = `${baseTitle} Map`
                      const scene = buildCanvasSceneFromText(baseTitle, rawSource)
                      const existingNotes = useWorkspaceStore.getState().notes || []
                      const existingMatch = existingNotes.find(
                        (n: any) =>
                          n?.type === 'canvas' &&
                          String(n.title || '').toLowerCase() === canvasTitle.toLowerCase()
                      )
                      const canvasNote: any = {
                        id: existingMatch?.id || `canvas-${Date.now()}`,
                        title: canvasTitle,
                        fileName: `${canvasTitle}.canvas`,
                        code: JSON.stringify(scene, null, 2),
                        language: 'canvas',
                        type: 'canvas',
                        tags: '',
                        folderId: snippet?.folderId || '',
                        timestamp: Date.now(),
                        isPinned: false,
                        isLearned: false
                      }
                      if ((window as any).api?.saveSnippet) {
                        await (window as any).api.saveSnippet(canvasNote)
                      }
                      const nextNotes = existingMatch
                        ? existingNotes.map((n: any) => (n.id === canvasNote.id ? canvasNote : n))
                        : [...existingNotes, canvasNote]
                      useWorkspaceStore.setState({ notes: nextNotes })

                      const embedLine = `![[${canvasTitle}.canvas]]`
                      if (snippet && !String(snippet.code || '').includes(embedLine) && onSave) {
                        const updated = {
                          ...snippet,
                          code: `${String(snippet.code || '').trimEnd()}\n\n${embedLine}\n`,
                          timestamp: Date.now()
                        }
                        await onSave(updated)
                      }
                      showToast(`Created "${canvasTitle}.canvas" and embedded inline`, 'success')
                    } catch (err) {
                      console.error('Failed to visualize on canvas:', err)
                      showToast('Could not create canvas diagram', 'error')
                    }
                  }}
                >
                  <span className="menu-label">Visualize on Canvas</span>
                  <Network size={12} className="menu-icon-right" />
                </div>
                <div
                  className="dropdown-item"
                  onClick={() => {
                    setShowMoreMenu(false)
                    if (onOpenExportDialog) onOpenExportDialog()
                  }}
                >
                  <span className="menu-label">Export…</span>
                  <Download size={12} className="menu-icon-right" />
                </div>
              </div>,
              document.body
            )}
        </div>
      </div>
      <ToastNotification toast={toast} onClose={clearToast} />
    </div>
  )
}

export default EditorMenu
