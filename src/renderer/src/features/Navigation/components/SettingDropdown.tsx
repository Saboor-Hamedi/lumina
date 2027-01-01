import React, { useEffect, useState, useMemo } from 'react'
import { Settings, Palette, Cloud, RefreshCw, Check, FileArchive, Folder, X, Mail, Sparkles } from 'lucide-react'
import { Popover } from '../../../ui'
import { PulseLoader } from '../../../components/PulseLoader'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { useCurrentUser } from '../../../core/hooks/useCurrentUser'
import { useUpdateStore } from '../../../core/store/UpdateSetting'
import Profile from '../../profile/Profile'

export interface SettingDropdownProps {
  isOpen: boolean
  onClose: () => void
  onSettingsClick?: () => void
  onThemeClick?: () => void
  anchorRef: React.RefObject<HTMLElement | null>
}

interface DropdownItemProps {
  icon: React.ReactNode
  label: React.ReactNode
  shortcut?: string
  onClick: () => void
  highlight?: boolean
  isFocused?: boolean
}

const DropdownItem: React.FC<DropdownItemProps> = ({
  icon,
  label,
  shortcut,
  onClick,
  highlight,
  isFocused
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        height: '32px',
        padding: '0 8px',
        border: 'none',
        background: isFocused ? 'var(--bg-active)' : 'transparent',
        color: highlight ? 'var(--text-accent)' : 'var(--text-main)',
        fontSize: '11.5px',
        fontWeight: '500',
        cursor: 'pointer',
        borderRadius: '6px',
        textAlign: 'left',
        width: '100%',
        boxSizing: 'border-box',
        transition: 'background-color 0.15s ease, color 0.15s ease',
        outline: 'none'
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = 'var(--bg-active)'
      }}
      onMouseLeave={(e) => {
        if (!isFocused) {
          e.currentTarget.style.backgroundColor = 'transparent'
        }
      }}
    >
      <span
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: highlight ? 'var(--text-accent)' : 'var(--text-muted)',
          flexShrink: 0
        }}
      >
        {icon}
      </span>
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap'
        }}
      >
        {label}
      </div>
      {shortcut && (
        <span
          style={{
            fontSize: '10.5px',
            color: 'var(--text-faint, #64748b)',
            fontFamily: 'inherit',
            marginLeft: 'auto',
            letterSpacing: '0.02em',
            userSelect: 'none',
            flexShrink: 0
          }}
        >
          {shortcut}
        </span>
      )}
    </button>
  )
}

export const SettingDropdown: React.FC<SettingDropdownProps> = ({
  isOpen,
  onClose,
  onSettingsClick,
  onThemeClick,
  anchorRef
}) => {
  const { user: googleUser } = useCurrentUser()
  const lastSync = useSettingsStore((state) => state.settings?.lastSync)
  const { status, progress, download, install } = useUpdateStore()

  // Backup state
  const [backupState, setBackupState] = useState<'idle' | 'zipping' | 'uploading' | 'done' | 'error'>('idle')
  const [backupProgress, setBackupProgress] = useState(0)
  const [backupMode, setBackupMode] = useState<'zip' | 'folder'>(() => {
    try {
      const mode = localStorage.getItem('lumina_backup_mode')
      return mode === 'folder' ? 'folder' : 'zip'
    } catch {
      return 'zip'
    }
  })
  const [focusedIndex, setFocusedIndex] = useState(-1)

  // Pre-warm Settings component bundle when dropdown is open or mounted for instant opening
  useEffect(() => {
    if (isOpen) {
      import('../../Settings/Settings').catch(() => {})
    }
  }, [isOpen])

  const handleSetBackupMode = (mode: 'zip' | 'folder') => {
    setBackupMode(mode)
    try {
      localStorage.setItem('lumina_backup_mode', mode)
    } catch {}
  }

  // Listen to backup progress events
  useEffect(() => {
    const api = (window as any).api
    if (!api?.onIndexProgress) return

    const unsubscribe = api.onIndexProgress((data: any) => {
      if (data?.type !== 'backup') return

      if (data.stage === 'scanning') {
        setBackupState('zipping')
        setBackupProgress(data.progress || 10)
      } else if (data.stage === 'uploading') {
        setBackupState('uploading')
        setBackupProgress(data.progress || 60)
      } else if (data.stage === 'cancelled') {
        setBackupState('idle')
        setBackupProgress(0)
      } else if (data.stage === 'error') {
        setBackupState('error')
        setBackupProgress(0)
        setTimeout(() => setBackupState('idle'), 3000)
      } else if (data.stage === 'completed' || data.progress >= 100) {
        setBackupState('done')
        setBackupProgress(100)
        useSettingsStore.getState().updateSetting('lastSync', Date.now())
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: {
              message: 'Successfully backed up',
              type: 'success'
            }
          })
        )
        // Reset to idle after 3 seconds
        setTimeout(() => setBackupState('idle'), 3000)
      }
    })

    return () => {
      if (unsubscribe) unsubscribe()
    }
  }, [])

  const handleUpdateClick = () => {
    if (status === 'available') download()
    if (status === 'ready') install()
    onClose()
  }

  const handleBackup = async () => {
    if (backupState === 'zipping' || backupState === 'uploading') return // already running
    try {
      setBackupState(backupMode === 'zip' ? 'zipping' : 'uploading')
      setBackupProgress(5)
      const api = (window as any).api
      if (api?.backupWorkspace) {
        const res = await api.backupWorkspace(backupMode)
        if (res?.cancelled) {
          setBackupState('idle')
          setBackupProgress(0)
          return
        }
        if (res?.error) {
          console.error('Backup failed:', res.error)
          setBackupState('error')
          setTimeout(() => setBackupState('idle'), 3000)
        }
      }
    } catch (err) {
      console.error('Backup error:', err)
      setBackupState('error')
      setTimeout(() => setBackupState('idle'), 3000)
    }
  }

  const handleCancelBackup = async (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation()
      e.preventDefault()
    }
    try {
      const api = (window as any).api
      if (api?.cancelBackup) {
        await api.cancelBackup()
      }
    } catch (err) {
      console.error('Cancel backup error:', err)
    } finally {
      setBackupState('idle')
      setBackupProgress(0)
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: {
            message: 'Backup cancelled',
            type: 'info'
          }
        })
      )
    }
  }

  const isSynced = lastSync && Date.now() - lastSync < 86400000
  const isBackingUp = backupState === 'zipping' || backupState === 'uploading'

  // Keyboard navigation items list
  const menuItems = useMemo(() => {
    const list: Array<{ id: string; action: () => void }> = [
      {
        id: 'settings',
        action: () => {
          onClose()
          onSettingsClick && onSettingsClick()
        }
      },
      {
        id: 'theme',
        action: () => {
          onClose()
          onThemeClick && onThemeClick()
        }
      },
      {
        id: 'mail',
        action: () => {
          onClose()
          window.dispatchEvent(new CustomEvent('open-email'))
        }
      }
    ]
    if (status === 'available' || status === 'ready' || status === 'downloading') {
      list.push({
        id: 'update',
        action: handleUpdateClick
      })
    }
    if (googleUser) {
      list.push({
        id: 'backup',
        action: () => {
          if (!isBackingUp) handleBackup()
        }
      })
    }
    return list
  }, [onClose, onSettingsClick, onThemeClick, status, googleUser, isBackingUp, backupMode])

  useEffect(() => {
    setFocusedIndex(-1)
  }, [isOpen])

  // Arrow-key navigation (Popover handles outside-click & Escape)
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setFocusedIndex((prev) => (menuItems.length > 0 ? (prev + 1) % menuItems.length : -1))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setFocusedIndex((prev) => (menuItems.length > 0 ? (prev <= 0 ? menuItems.length - 1 : prev - 1) : -1))
      } else if (e.key === 'Enter') {
        if (focusedIndex >= 0 && focusedIndex < menuItems.length) {
          e.preventDefault()
          menuItems[focusedIndex].action()
        }
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, menuItems, focusedIndex])

  return (
    <Popover
      isOpen={isOpen}
      onClose={onClose}
      anchorRef={anchorRef}
      placement="top-start"
      offset={6}
      className="setting-dropdown-menu"
      role="menu"
      ariaLabel="Settings menu"
      style={{
        width: '260px',
        padding: '4px',
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
        overflow: 'hidden',
        boxSizing: 'border-box'
      }}
    >
      {/* ── Unified Profile header ── */}
      <Profile
        showVersion={false}
        onActionComplete={onClose}
        style={{ border: 'none', background: 'transparent', height: '32px' }}
      />

      <div style={{ height: '1px', backgroundColor: 'var(--border-dim, rgba(255, 255, 255, 0.08))', margin: '2px 0' }} />

      <DropdownItem
        icon={<Settings size={14} style={{ color: '#818cf8' }} />}
        label="Settings"
        shortcut="Ctrl+,"
        isFocused={focusedIndex === 0}
        onClick={() => {
          onClose()
          onSettingsClick && onSettingsClick()
        }}
      />
      <DropdownItem
        icon={<Palette size={14} style={{ color: '#f472b6' }} />}
        label="Theme"
        shortcut="Ctrl+T"
        isFocused={focusedIndex === 1}
        onClick={() => {
          onClose()
          onThemeClick && onThemeClick()
        }}
      />
      <DropdownItem
        icon={<Mail size={14} style={{ color: '#60a5fa' }} />}
        label="Brinsharp Mail"
        shortcut="Inbox"
        isFocused={focusedIndex === 2}
        onClick={() => {
          onClose()
          window.dispatchEvent(new CustomEvent('open-email'))
        }}
      />
      <DropdownItem
        icon={<Sparkles size={14} style={{ color: '#a78bfa' }} />}
        label="What's New (Release Notes)"
        isFocused={focusedIndex === 3}
        onClick={() => {
          onClose()
          useWorkspaceStore.getState().openReleaseNotesTab()
        }}
      />

      <div style={{ height: '1px', backgroundColor: 'var(--border-dim)', margin: '4px 0' }} />

      {(status === 'available' || status === 'ready' || status === 'downloading') && (
        <DropdownItem
          icon={
            <RefreshCw
              size={14}
              style={{ animation: status === 'downloading' ? 'spin 1.5s linear infinite' : 'none' }}
            />
          }
          label={
            status === 'downloading'
              ? `Downloading... ${Math.round(progress?.percent || 0)}%`
              : 'Update Available'
          }
          isFocused={focusedIndex === 3}
          onClick={handleUpdateClick}
          highlight
        />
      )}

      {googleUser && (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {/* Format Selector: Zip vs No Zip */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '6px',
              padding: '6px 8px',
              borderBottom: '0.5px solid var(--border-dim, rgba(255, 255, 255, 0.08))',
              marginBottom: '2px'
            }}
          >
            <span style={{ fontSize: '11px', color: 'var(--text-faint, #64748b)' }}>
              Backup format
            </span>
            <div
              role="tablist"
              aria-label="Backup format"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                borderBottom: '1px solid var(--border-dim)'
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={backupMode === 'zip'}
                onClick={(e) => {
                  e.stopPropagation()
                  handleSetBackupMode('zip')
                }}
                title="Saves as lumina-backup.zip"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 8px 5px',
                  marginBottom: '-1px',
                  fontSize: '11px',
                  fontWeight: backupMode === 'zip' ? 600 : 500,
                  border: 'none',
                  borderBottom:
                    backupMode === 'zip'
                      ? '2px solid var(--text-accent)'
                      : '2px solid transparent',
                  cursor: 'pointer',
                  backgroundColor: 'transparent',
                  color: backupMode === 'zip' ? 'var(--text-main)' : 'var(--text-muted)',
                  transition: 'color 0.15s ease, border-color 0.15s ease'
                }}
              >
                <FileArchive size={11} />
                <span>Zip</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={backupMode === 'folder'}
                onClick={(e) => {
                  e.stopPropagation()
                  handleSetBackupMode('folder')
                }}
                title="Saves directly inside lumina/ folder"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 8px 5px',
                  marginBottom: '-1px',
                  fontSize: '11px',
                  fontWeight: backupMode === 'folder' ? 600 : 500,
                  border: 'none',
                  borderBottom:
                    backupMode === 'folder'
                      ? '2px solid var(--text-accent)'
                      : '2px solid transparent',
                  cursor: 'pointer',
                  backgroundColor: 'transparent',
                  color: backupMode === 'folder' ? 'var(--text-main)' : 'var(--text-muted)',
                  transition: 'color 0.15s ease, border-color 0.15s ease'
                }}
              >
                <Folder size={11} />
                <span>No Zip</span>
              </button>
            </div>
          </div>

          <div
            style={{
              position: 'relative',
              borderRadius: '6px',
              overflow: 'hidden'
            }}
          >
            {/* Animated fill track */}
            {(isBackingUp || backupState === 'done') && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background:
                    backupState === 'done'
                      ? 'rgba(34,197,94,0.08)'
                      : 'linear-gradient(90deg, var(--text-accent, #40bafa) 0%, transparent 100%)',
                  opacity: backupState === 'done' ? 1 : 0.1,
                  width: backupState === 'done' ? '100%' : `${backupProgress}%`,
                  transition: 'width 0.5s ease-out, opacity 0.3s',
                  pointerEvents: 'none'
                }}
              />
            )}

            {/* Bottom progress bar stripe */}
            {isBackingUp && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  height: '2px',
                  width: `${backupProgress}%`,
                  backgroundColor: 'var(--text-accent, #40bafa)',
                  transition: 'width 0.5s ease-out',
                  borderRadius: '0 2px 2px 0'
                }}
              />
            )}

            <div
              onClick={!isBackingUp ? handleBackup : undefined}
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                height: '32px',
                padding: '0 8px',
                border: 'none',
                background: focusedIndex === menuItems.length - 1 ? 'var(--bg-active)' : 'transparent',
                color:
                  backupState === 'done'
                    ? '#22c55e'
                    : backupState === 'error'
                      ? 'rgba(239,68,68,0.9)'
                      : 'var(--text-main)',
                fontSize: '11.5px',
                fontWeight: '500',
                cursor: isBackingUp ? 'default' : 'pointer',
                borderRadius: '6px',
                textAlign: 'left',
                width: '100%',
                boxSizing: 'border-box',
                transition: 'background-color 0.15s, color 0.3s'
              }}
              onMouseEnter={(e) => {
                if (!isBackingUp) e.currentTarget.style.backgroundColor = 'var(--bg-active)'
              }}
              onMouseLeave={(e) => {
                if (focusedIndex !== menuItems.length - 1) {
                  e.currentTarget.style.backgroundColor = 'transparent'
                }
              }}
            >
              {/* Left icon */}
              {isBackingUp ? (
                <PulseLoader size="xs" inline delayMs={0} message="" />
              ) : backupState === 'done' ? (
                <Check size={14} style={{ flexShrink: 0, color: '#22c55e' }} />
              ) : backupState === 'error' ? (
                <Cloud size={14} style={{ flexShrink: 0, color: 'rgba(239,68,68,0.9)' }} />
              ) : (
                <Cloud size={14} style={{ flexShrink: 0, color: '#2dd4bf' }} />
              )}

              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  minWidth: 0,
                  gap: '6px'
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                  <span
                    style={{
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      lineHeight: 1.3
                    }}
                  >
                    {backupState === 'zipping'
                      ? 'Compressing workspace…'
                      : backupState === 'uploading'
                        ? (backupMode === 'zip' ? 'Uploading zip…' : 'Syncing files…')
                        : backupState === 'done'
                          ? 'Successfully backed up'
                          : backupState === 'error'
                            ? 'Backup failed — retry?'
                            : backupMode === 'zip'
                              ? 'Backup Workspace (Zip)'
                              : 'Backup Workspace (lumina/)'}
                  </span>
                  {isBackingUp && (
                    <span
                      style={{
                        fontSize: '10px',
                        color: 'var(--text-accent)',
                        fontWeight: 400,
                        lineHeight: 1.2,
                        marginTop: '1px'
                      }}
                    >
                      {backupState === 'zipping'
                        ? 'Compressing workspace…'
                        : backupMode === 'zip'
                          ? `Uploading… ${Math.round(backupProgress)}%`
                          : `Syncing files… ${Math.round(backupProgress)}%`}
                    </span>
                  )}
                </div>
                {/* Cancel icon button when backing up */}
                {isBackingUp ? (
                  <button
                    type="button"
                    onClick={handleCancelBackup}
                    title="Cancel backup"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '20px',
                      height: '20px',
                      borderRadius: '4px',
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: 'var(--text-faint, #94a3b8)',
                      cursor: 'pointer',
                      flexShrink: 0,
                      padding: 0,
                      transition: 'all 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      e.stopPropagation()
                      e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.15)'
                      e.currentTarget.style.color = '#ef4444'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'transparent'
                      e.currentTarget.style.color = 'var(--text-faint, #94a3b8)'
                    }}
                  >
                    <X size={13} strokeWidth={2.2} />
                  </button>
                ) : (
                  backupState === 'idle' && isSynced && (
                    <Check size={11} color="var(--text-accent)" style={{ flexShrink: 0 }} />
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </Popover>
  )
}

export default SettingDropdown
