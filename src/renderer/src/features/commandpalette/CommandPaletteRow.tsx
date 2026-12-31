/**
 * CommandPaletteRow.tsx
 *
 * Icon resolver, HighlightText component, and memoized row renderer
 * for the universal Command Palette.
 */
import React from 'react'
import {
  FileText,
  Zap,
  FileCode,
  FileJson,
  Hash,
  ImageIcon,
  Plus,
  Network,
  Globe,
  AtSign,
  Folder,
  Settings,
  Palette,
  Keyboard,
  Bot,
  Book,
  Square,
  Trash2,
  SlidersHorizontal,
  Check,
  PanelTop,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Maximize,
  Maximize2,
  Minimize2,
  Terminal,
  FolderOpen,
  Save,
  Edit3,
  Smile,
  ArrowRight,
  ArrowLeft,
  X,
  Repeat,
  Mic,
  Eye,
  Sparkles,
  SunMoon,
  RotateCw,
  Code,
  ArrowUpCircle,
  FolderSync,
  Power
} from 'lucide-react'
import type { FuzzyMatchRange } from '../../core/utils/fuzzyScorer'
import { getHighlightRegex } from '../../core/utils/searchRanker'
import type { Settings as AppSettings } from '../../core/store/SettingStore'
import type { PaletteItem } from './commandPaletteTypes'

function LayoutGridIcon(props: { size?: number; className?: string }) {
  return (
    <svg
      width={props.size || 15}
      height={props.size || 15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={props.className}
    >
      <rect width="7" height="7" x="3" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="14" rx="1" />
      <rect width="7" height="7" x="3" y="14" rx="1" />
    </svg>
  )
}

export function renderCommandIcon(iconName?: string) {
  const iconSize = 15
  switch (iconName) {
    case 'PanelTop':
      return <PanelTop size={iconSize} className="item-icon action-icon" />
    case 'PanelBottom':
      return <PanelBottom size={iconSize} className="item-icon action-icon" />
    case 'PanelLeft':
      return <PanelLeft size={iconSize} className="item-icon action-icon" />
    case 'PanelRight':
      return <PanelRight size={iconSize} className="item-icon action-icon" />
    case 'Maximize':
      return <Maximize size={iconSize} className="item-icon action-icon" />
    case 'Maximize2':
      return <Maximize2 size={iconSize} className="item-icon action-icon" />
    case 'Minimize2':
      return <Minimize2 size={iconSize} className="item-icon action-icon" />
    case 'LayoutGrid':
      return <LayoutGridIcon size={iconSize} className="item-icon action-icon" />
    case 'Terminal':
      return <Terminal size={iconSize} className="item-icon action-icon" />
    case 'FolderOpen':
      return <FolderOpen size={iconSize} className="item-icon action-icon" />
    case 'FolderSync':
      return <FolderSync size={iconSize} className="item-icon action-icon" />
    case 'Save':
      return <Save size={iconSize} className="item-icon action-icon" />
    case 'Edit3':
      return <Edit3 size={iconSize} className="item-icon action-icon" />
    case 'Trash2':
      return <Trash2 size={iconSize} className="item-icon action-icon" />
    case 'Smile':
      return <Smile size={iconSize} className="item-icon action-icon" />
    case 'ArrowRight':
      return <ArrowRight size={iconSize} className="item-icon action-icon" />
    case 'ArrowLeft':
      return <ArrowLeft size={iconSize} className="item-icon action-icon" />
    case 'Power':
      return <Power size={iconSize} className="item-icon action-icon" />
    case 'X':
      return <X size={iconSize} className="item-icon action-icon" />
    case 'Bot':
      return <Bot size={iconSize} className="item-icon action-icon" />
    case 'Mic':
      return <Mic size={iconSize} className="item-icon action-icon" />
    case 'Eye':
      return <Eye size={iconSize} className="item-icon action-icon" />
    case 'Repeat':
      return <Repeat size={iconSize} className="item-icon action-icon" />
    case 'Sparkles':
      return <Sparkles size={iconSize} className="item-icon action-icon" />
    case 'SunMoon':
      return <SunMoon size={iconSize} className="item-icon action-icon" />
    case 'Palette':
      return <Palette size={iconSize} className="item-icon action-icon" />
    case 'Keyboard':
      return <Keyboard size={iconSize} className="item-icon action-icon" />
    case 'Settings':
      return <Settings size={iconSize} className="item-icon action-icon" />
    case 'RotateCw':
    case 'RefreshCw':
      return <RotateCw size={iconSize} className="item-icon action-icon" />
    case 'Code':
      return <Code size={iconSize} className="item-icon action-icon" />
    case 'ArrowUpCircle':
      return <ArrowUpCircle size={iconSize} className="item-icon action-icon" />
    case 'Plus':
      return <Plus size={iconSize} className="item-icon action-icon" />
    case 'Book':
      return <Book size={iconSize} className="item-icon action-icon" />
    case 'Network':
      return <Network size={iconSize} className="item-icon action-icon" />
    case 'Globe':
      return <Globe size={iconSize} className="item-icon action-icon" />
    case 'Square':
    case 'Layout':
      return <Square size={iconSize} className="item-icon action-icon" />
    default:
      return <Zap size={iconSize} className="item-icon action-icon" />
  }
}

export interface HighlightTextProps {
  text?: string
  highlight?: string
  ranges?: FuzzyMatchRange[]
}

export const HighlightText: React.FC<HighlightTextProps> = React.memo(
  ({ text, highlight, ranges }) => {
    if (!text) return <span></span>

    if (ranges && ranges.length > 0) {
      const nodes: React.ReactNode[] = []
      let cursor = 0
      for (let i = 0; i < ranges.length; i++) {
        const { start, end } = ranges[i]
        if (start > cursor) {
          nodes.push(<span key={`t-${i}`}>{text.substring(cursor, start)}</span>)
        }
        nodes.push(
          <mark key={`m-${i}`} className="palette-match">
            {text.substring(start, end)}
          </mark>
        )
        cursor = end
      }
      if (cursor < text.length) {
        nodes.push(<span key="t-end">{text.substring(cursor)}</span>)
      }
      return <span>{nodes}</span>
    }

    if (!highlight?.trim() || text === 'Semantic Match') return <span>{text}</span>
    const regex = getHighlightRegex(highlight)
    if (!regex) return <span>{text}</span>
    const nonGlobalRegex = regex.global
      ? new RegExp(regex.source, regex.flags.replace('g', ''))
      : regex
    const parts = text.split(regex)
    return (
      <span>
        {parts.map((part, i) =>
          part && nonGlobalRegex.test(part) ? (
            <mark key={i} className="palette-match">
              {part}
            </mark>
          ) : (
            <span key={i}>{part}</span>
          )
        )}
      </span>
    )
  }
)

HighlightText.displayName = 'HighlightText'

export interface CommandPaletteRowProps {
  index: number
  item: PaletteItem
  isSelected: boolean
  query: string
  isDirty?: boolean
  settings: AppSettings
  onSelectRow: (index: number, item: PaletteItem) => void
  onHoverRow: (index: number) => void
  registerRowRef: (index: number, el: HTMLDivElement | null) => void
}

export const CommandPaletteRow: React.FC<CommandPaletteRowProps> = React.memo(
  ({
    index,
    item,
    isSelected,
    query,
    isDirty,
    settings,
    onSelectRow,
    onHoverRow,
    registerRowRef
  }) => {
    const isSetting = item.matchType === 'setting'
    const isSettingOption = item.matchType === 'setting-option'
    const isCommand = item.matchType === 'command'
    const isSemantic = item.matchType === 'semantic'

    // Resolve setting value directly from the shared snapshot (0 extra store calls per row)
    let settingDisplayVal: string | undefined = undefined
    let settingBoolState: 'on' | 'off' | null = null
    if (isSetting && item.settingDef) {
      const cur = item.settingDef.getValue(settings)
      if (item.settingDef.type === 'boolean') {
        settingBoolState = cur ? 'on' : 'off'
      }
      settingDisplayVal = item.settingDef.formatValue ? item.settingDef.formatValue(cur) : String(cur)
    }

    return (
      <div
        ref={(el) => registerRowRef(index, el)}
        id={`palette-result-${index}`}
        role="option"
        aria-selected={isSelected}
        className={`palette-item ${isSelected ? 'active' : ''} ${isCommand || isSetting ? 'is-action' : ''} ${item.disabled ? 'disabled' : ''}`}
        onClick={() => onSelectRow(index, item)}
        onMouseMove={(event) => {
          if (event.movementX || event.movementY) onHoverRow(index)
        }}
      >
        {isSetting ? (
          <SlidersHorizontal size={15} className="item-icon action-icon" />
        ) : isSettingOption ? (
          item.isSelectedOption ? (
            <Check size={15} className="item-icon action-icon setting-check-icon" />
          ) : (
            <div className="setting-check-spacer" />
          )
        ) : isCommand ? (
          renderCommandIcon(item.command?.iconName)
        ) : item.matchType === 'folder' ? (
          <Folder size={15} className="item-icon" />
        ) : item.matchType === 'tag' ? (
          <Hash size={15} className="item-icon" />
        ) : item.matchType === 'mention' ? (
          <AtSign size={15} className="item-icon" />
        ) : (
          (() => {
            const lang = (item.language || 'markdown').toLowerCase()
            const title = (item.title || '').toLowerCase()
            if (['javascript', 'js', 'jsx', 'ts', 'tsx', 'html', 'css', 'python', 'py'].includes(lang)) {
              return <FileCode size={15} className="item-icon" />
            }
            if (lang === 'json') return <FileJson size={15} className="item-icon" />
            if (lang === 'markdown' || lang === 'md' || title.endsWith('.md')) {
              return <Hash size={15} className="item-icon" />
            }
            if (['png', 'jpg', 'jpeg', 'gif', 'svg'].some((ext) => title.endsWith('.' + ext))) {
              return <ImageIcon size={15} className="item-icon" />
            }
            return <FileText size={15} className="item-icon" />
          })()
        )}

        <div className="item-info">
          <div className="item-header-row">
            <div className="item-title">
              {item.folderId && item.matchType !== 'folder' && (
                <span className="folder-prefix">{item.folderId}/</span>
              )}
              <span className="item-title-text">
                <HighlightText
                  text={
                    isSetting && item.settingDef
                      ? item.settingDef.title.replace(/^[^:]+:\s*/, '')
                      : item.title || 'Untitled'
                  }
                  highlight={query}
                  ranges={item.matchRanges}
                />
              </span>
              {isDirty && <div className="dirty-indicator" style={{ marginLeft: '8px' }} />}
            </div>

            <div className="item-meta-right">
              {isSetting && settingDisplayVal !== undefined && (
                <span
                  className={`setting-value-badge${settingBoolState ? ` is-${settingBoolState}` : ''}`}
                >
                  {settingDisplayVal}
                </span>
              )}
              {isSetting && item.settingDef && (
                <span className="palette-setting-category">{item.settingDef.category}</span>
              )}
              {item.shortcut ? (
                <div className="palette-shortcut">
                  {item.shortcut.split('+').map((key, i) => (
                    <kbd key={i}>{key.trim()}</kbd>
                  ))}
                </div>
              ) : item.folderPath && !item.matchSnippet ? (
                <span className="item-folder-hint">in {item.folderPath}</span>
              ) : null}
            </div>
          </div>

          {!isCommand && !isSetting && (item.matchSnippet || isSemantic) && (
            <div className={`item-secondary ${isSemantic ? 'semantic-badge' : ''}`}>
              {isSemantic ? (
                'AI Match'
              ) : (
                <HighlightText text={item.matchSnippet} highlight={query} />
              )}
            </div>
          )}
        </div>
      </div>
    )
  }
)

CommandPaletteRow.displayName = 'CommandPaletteRow'
