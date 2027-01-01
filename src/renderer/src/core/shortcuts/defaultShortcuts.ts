export type { ShortcutDefinition, ShortcutGroup, ShortcutMap, DisplayShortcutItem } from './types'
import type { ShortcutDefinition, ShortcutGroup, ShortcutMap, DisplayShortcutItem } from './types'

export type ShortcutItem = DisplayShortcutItem

export const DEFAULT_SHORTCUTS: ShortcutDefinition[] = [
  // General
  { id: 'spotlight', label: 'Spotlight', defaultKey: 'Ctrl + Space', category: 'General', isGlobal: true },
  { id: 'commandPalette', label: 'Command Palette', defaultKey: 'Ctrl + Shift + P', category: 'General' },
  { id: 'settings', label: 'Settings', defaultKey: 'Ctrl + ,', category: 'General' },
  { id: 'openDocs', label: 'Documentation', defaultKey: 'Ctrl + Alt + D', category: 'General' },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', defaultKey: 'Ctrl + /', category: 'General' },
  { id: 'quickSearch', label: 'Quick Search', defaultKey: 'Ctrl + P', category: 'General' },
  { id: 'globalSearch', label: 'Global Search', defaultKey: 'Ctrl + Shift + F', category: 'General' },
  { id: 'toggleTheme', label: 'Toggle Theme', defaultKey: 'Ctrl + T', category: 'General' },
  { id: 'aiChat', label: 'AI Chat', defaultKey: 'Ctrl + Shift + \\', category: 'General' },
  { id: 'canvasDrawer', label: 'Spatial Canvas', defaultKey: 'Ctrl + Shift + ;', category: 'General' },
  { id: 'voiceDictation', label: 'Voice Dictation', defaultKey: 'Shift + Alt + V', category: 'General' },
  { id: 'liveVoice', label: 'In-Editor Live Voice', defaultKey: 'Ctrl + Shift + L', category: 'General' },
  { id: 'toggleRecorder', label: 'Brinsharp Screen Recorder', defaultKey: 'Ctrl + Shift + R', category: 'General' },
  { id: 'toggleBackdrop', label: 'Toggle App Backdrop Frame', defaultKey: 'Ctrl + Alt + B', category: 'General' },
  { id: 'switchWorkspace', label: 'Switch Workspace', defaultKey: 'Ctrl + Alt + W', category: 'General' },

  // File
  { id: 'newNote', label: 'New Note', defaultKey: 'Ctrl + N', category: 'File' },
  { id: 'newFolder', label: 'New Folder', defaultKey: 'Ctrl + Shift + N', category: 'File' },
  { id: 'openFile', label: 'Open File', defaultKey: 'Ctrl + O', category: 'File' },
  { id: 'save', label: 'Save', defaultKey: 'Ctrl + S', category: 'File' },
  { id: 'rename', label: 'Rename Note', defaultKey: 'Ctrl + R', category: 'File' },
  { id: 'revealInExplorer', label: 'Reveal in Explorer', defaultKey: 'Ctrl + Shift + E', category: 'File' },
  { id: 'changeIcon', label: 'Change Note / Tab Icon', defaultKey: 'Win + Shift + .', category: 'File' },
  { id: 'closeTab', label: 'Close Tab', defaultKey: 'Ctrl + W', category: 'File' },
  { id: 'closeWindow', label: 'Close Window', defaultKey: 'Ctrl + Shift + W', category: 'File' },
  { id: 'quitApp', label: 'Close the App (Quit)', defaultKey: 'Ctrl + Q', category: 'File' },
  { id: 'deleteNote', label: 'Delete Note', defaultKey: 'Ctrl + Shift + D', category: 'File', isDanger: true },

  // Navigation
  { id: 'zenMode', label: 'Toggle Zen Mode', defaultKey: 'Ctrl + .', category: 'Navigation' },
  { id: 'focusBreadcrumbs', label: 'Focus Breadcrumbs', defaultKey: 'Ctrl + Shift + .', category: 'Navigation' },
  { id: 'toggleSidebar', label: 'Toggle Left Sidebar', defaultKey: 'Ctrl + B', category: 'Navigation' },
  { id: 'toggleInspector', label: 'Toggle Right Sidebar', defaultKey: 'Ctrl + I', category: 'Navigation' },
  { id: 'resizeLuminaLeft', label: 'Resize Dock Panel Left', defaultKey: 'Shift + Alt + Left', category: 'Navigation' },
  { id: 'resizeLuminaRight', label: 'Resize Dock Panel Right', defaultKey: 'Shift + Alt + Right', category: 'Navigation' },
  { id: 'focusSurfaceLeft', label: 'Focus Panel Left (Editor / Brinsharp)', defaultKey: 'Alt + Left', category: 'Navigation' },
  { id: 'focusSurfaceRight', label: 'Focus Panel Right (Editor / Brinsharp)', defaultKey: 'Alt + Right', category: 'Navigation' },
  { id: 'toggleTerminal', label: 'Toggle Terminal', defaultKey: 'Ctrl + J', category: 'Navigation' },
  { id: 'toggleOutline', label: 'Toggle Outline', defaultKey: 'Ctrl + Shift + O', category: 'Navigation' },
  { id: 'graphView', label: 'Graph View', defaultKey: 'Ctrl + G', category: 'Navigation' },
  { id: 'localGraph', label: 'Local Graph', defaultKey: 'Alt + G', category: 'Navigation' },
  { id: 'splitVertical', label: 'Split Editor Right (Vertical)', defaultKey: 'Ctrl + \\', category: 'Navigation' },
  { id: 'splitHorizontal', label: 'Split Editor Down (Horizontal)', defaultKey: 'Ctrl + Alt + \\', category: 'Navigation' },
  { id: 'nextTab', label: 'Next Tab', defaultKey: 'Ctrl + Tab', category: 'Navigation' },
  { id: 'previousTab', label: 'Previous Tab', defaultKey: 'Ctrl + Shift + Tab', category: 'Navigation' },
  { id: 'tab1', label: 'Switch to Tab 1', defaultKey: 'Ctrl + 1', category: 'Navigation' },
  { id: 'tab2', label: 'Switch to Tab 2', defaultKey: 'Ctrl + 2', category: 'Navigation' },
  { id: 'tab3', label: 'Switch to Tab 3', defaultKey: 'Ctrl + 3', category: 'Navigation' },
  { id: 'tab4', label: 'Switch to Tab 4', defaultKey: 'Ctrl + 4', category: 'Navigation' },
  { id: 'tab5', label: 'Switch to Tab 5', defaultKey: 'Ctrl + 5', category: 'Navigation' },
  { id: 'tab6', label: 'Switch to Tab 6', defaultKey: 'Ctrl + 6', category: 'Navigation' },
  { id: 'tab7', label: 'Switch to Tab 7', defaultKey: 'Ctrl + 7', category: 'Navigation' },
  { id: 'tab8', label: 'Switch to Tab 8', defaultKey: 'Ctrl + 8', category: 'Navigation' },
  { id: 'tab9', label: 'Switch to Tab 9', defaultKey: 'Ctrl + 9', category: 'Navigation' },

  // Editor
  { id: 'inlineAI', label: 'Inline AI', defaultKey: 'Ctrl + K', category: 'Editor' },
  { id: 'findInNote', label: 'Find in Note', defaultKey: 'Ctrl + F', category: 'Editor' },
  { id: 'findAndReplace', label: 'Find & Replace', defaultKey: 'Ctrl + H', category: 'Editor' },
  { id: 'moveLineUp', label: 'Move Line Up', defaultKey: 'Alt + Up', category: 'Editor' },
  { id: 'moveLineDown', label: 'Move Line Down', defaultKey: 'Alt + Down', category: 'Editor' },
  { id: 'duplicateLineUp', label: 'Duplicate Line Up', defaultKey: 'Shift + Alt + Up', category: 'Editor' },
  { id: 'duplicateLineDown', label: 'Duplicate Line Down', defaultKey: 'Shift + Alt + Down', category: 'Editor' },
  { id: 'toggleTask', label: 'Toggle Task / Checklist', defaultKey: 'Ctrl + Shift + X', category: 'Editor' },
  { id: 'pasteFormatted', label: 'Paste with Formatting', defaultKey: 'Ctrl + V', category: 'Editor', readonly: true },
  { id: 'pastePlainText', label: 'Paste as Plain Text', defaultKey: 'Ctrl + Shift + V', category: 'Editor', readonly: true },

  // Formatting (works in both Editor and Table cells where applicable)
  { id: 'formatBold', label: 'Toggle Bold', defaultKey: 'Ctrl + Shift + B', category: 'Formatting' },
  { id: 'formatItalic', label: 'Toggle Italic', defaultKey: 'Ctrl + Shift + I', category: 'Formatting' },
  { id: 'formatStrikethrough', label: 'Toggle Strikethrough', defaultKey: 'Ctrl + Shift + S', category: 'Formatting' },
  { id: 'formatHighlight', label: 'Toggle Highlight', defaultKey: 'Ctrl + Shift + H', category: 'Formatting' },
  { id: 'formatInlineCode', label: 'Toggle Inline Code', defaultKey: 'Ctrl + E', category: 'Formatting' },
  { id: 'formatInlineMath', label: 'Toggle Inline Math', defaultKey: 'Ctrl + Shift + M', category: 'Formatting' },
  { id: 'formatComment', label: 'Toggle Comment', defaultKey: 'Ctrl + Shift + C', category: 'Formatting' },
  { id: 'formatClear', label: 'Clear Formatting', defaultKey: 'Ctrl + Shift + K', category: 'Formatting' },
  { id: 'formatHeading1', label: 'Heading 1', defaultKey: 'Ctrl + Alt + 1', category: 'Formatting' },
  { id: 'formatHeading2', label: 'Heading 2', defaultKey: 'Ctrl + Alt + 2', category: 'Formatting' },
  { id: 'formatHeading3', label: 'Heading 3', defaultKey: 'Ctrl + Alt + 3', category: 'Formatting' },
  { id: 'formatHeading4', label: 'Heading 4', defaultKey: 'Ctrl + Alt + 4', category: 'Formatting' },
  { id: 'formatHeading5', label: 'Heading 5', defaultKey: 'Ctrl + Alt + 5', category: 'Formatting' },
  { id: 'formatHeading6', label: 'Heading 6', defaultKey: 'Ctrl + Alt + 6', category: 'Formatting' },
  { id: 'formatNormalText', label: 'Normal Text (Clear Heading)', defaultKey: 'Ctrl + Alt + 0', category: 'Formatting' },
  { id: 'formatBulletList', label: 'Bullet List', defaultKey: 'Ctrl + Shift + 8', category: 'Formatting' },
  { id: 'formatNumberedList', label: 'Numbered List', defaultKey: 'Ctrl + Shift + 7', category: 'Formatting' },
  { id: 'formatQuote', label: 'Quote Block', defaultKey: 'Ctrl + Shift + Q', category: 'Formatting' },
  { id: 'formatCodeBlock', label: 'Code Fence Block', defaultKey: 'Ctrl + Alt + C', category: 'Formatting' },
  { id: 'formatMathBlock', label: 'Display Math Block', defaultKey: 'Ctrl + Alt + M', category: 'Formatting' },
  { id: 'insertLink', label: 'Insert Markdown Link', defaultKey: 'Ctrl + Alt + L', category: 'Formatting' },
  { id: 'insertWikilink', label: 'Insert Wikilink', defaultKey: 'Ctrl + Alt + K', category: 'Formatting' },
  { id: 'insertTable', label: 'Insert Table', defaultKey: 'Ctrl + Alt + T', category: 'Formatting' },
  { id: 'insertCallout', label: 'Insert Callout Block', defaultKey: 'Ctrl + Alt + O', category: 'Formatting' },
  { id: 'insertDivider', label: 'Insert Horizontal Rule', defaultKey: 'Ctrl + Alt + H', category: 'Formatting' },

  // Canvas (customizable drawing tools & canvas actions)
  { id: 'canvasHand', label: 'Hand Tool (Pan)', defaultKey: 'H', category: 'Canvas' },
  { id: 'canvasSelect', label: 'Selection Tool', defaultKey: 'V', category: 'Canvas' },
  { id: 'canvasRectangle', label: 'Rectangle Tool', defaultKey: 'R', category: 'Canvas' },
  { id: 'canvasDiamond', label: 'Diamond Tool', defaultKey: 'D', category: 'Canvas' },
  { id: 'canvasEllipse', label: 'Ellipse Tool', defaultKey: 'O', category: 'Canvas' },
  { id: 'canvasArrow', label: 'Arrow Tool', defaultKey: 'A', category: 'Canvas' },
  { id: 'canvasLine', label: 'Line Tool', defaultKey: 'L', category: 'Canvas' },
  { id: 'canvasFrame', label: 'Section Frame Tool', defaultKey: 'F', category: 'Canvas' },
  { id: 'canvasSticky', label: 'Sticky Note Tool', defaultKey: 'N', category: 'Canvas' },
  { id: 'canvasCard', label: 'Knowledge Card Tool', defaultKey: 'C', category: 'Canvas' },
  { id: 'canvasDraw', label: 'Draw Brush (Pen / Marker / Crayon / Magic)', defaultKey: 'P', category: 'Canvas' },
  { id: 'canvasFill', label: 'Paint Bucket Fill', defaultKey: 'B', category: 'Canvas' },
  { id: 'canvasText', label: 'Text Tool', defaultKey: 'T', category: 'Canvas' },
  { id: 'canvasEraser', label: 'Eraser Tool', defaultKey: 'E', category: 'Canvas' },
  { id: 'canvasLaser', label: 'Laser Pointer', defaultKey: 'K', category: 'Canvas' },
  { id: 'canvasKeepTool', label: 'Keep Tool Active', defaultKey: 'Q', category: 'Canvas' },
  { id: 'canvasInspector', label: 'Toggle Style Inspector', defaultKey: 'I', category: 'Canvas' },
  { id: 'canvasGroup', label: 'Group Selection / Frame', defaultKey: 'Alt + Shift + G', category: 'Canvas' },
  { id: 'canvasUngroup', label: 'Ungroup Selection', defaultKey: 'Ctrl + Shift + G', category: 'Canvas' },
  { id: 'canvasDuplicate', label: 'Duplicate Selection', defaultKey: 'Ctrl + D', category: 'Canvas' },
  { id: 'canvasLock', label: 'Lock / Unlock Selection', defaultKey: 'Alt + L', category: 'Canvas' },
  { id: 'canvasLayers', label: 'Toggle Layers Panel', defaultKey: 'Alt + Shift + O', category: 'Canvas' },
  { id: 'canvasCommandPalette', label: 'Canvas Command Palette', defaultKey: 'Alt + K', category: 'Canvas' },
  { id: 'canvasZoomReset', label: 'Reset Zoom (100%)', defaultKey: 'Ctrl + 0', category: 'Canvas' },
  { id: 'canvasZoomFit', label: 'Zoom to Fit All', defaultKey: 'Shift + 1', category: 'Canvas' },
  { id: 'canvasBringFront', label: 'Bring to Front', defaultKey: 'Ctrl + ]', category: 'Canvas' },
  { id: 'canvasSendBack', label: 'Send to Back', defaultKey: 'Ctrl + [', category: 'Canvas' },
  { id: 'canvasFocusMode', label: 'Presentation / Focus Mode', defaultKey: 'Shift + F', category: 'Canvas' }
]

export function normalizeShortcutString(str: string): string {
  if (!str) return ''
  const parts = str
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)

  let ctrl = false
  let alt = false
  let shift = false
  let meta = false
  let mainKey = ''

  for (const part of parts) {
    const p = part.toLowerCase()
    if (p === 'ctrl' || p === 'control') ctrl = true
    else if (p === 'alt' || p === 'option') alt = true
    else if (p === 'shift') shift = true
    else if (p === 'win' || p === 'cmd' || p === 'meta' || p === 'command' || p === 'super') meta = true
    else mainKey = part.toUpperCase()
  }

  const result: string[] = []
  if (ctrl) result.push('Ctrl')
  if (alt) result.push('Alt')
  if (shift) result.push('Shift')
  if (meta) result.push('Win')
  if (mainKey) result.push(mainKey)

  return result.join(' + ')
}

function canonicalMainKey(raw: string): string {
  const p = raw.trim().toLowerCase()
  if (p === 'arrowup' || p === 'up') return 'up'
  if (p === 'arrowdown' || p === 'down') return 'down'
  if (p === 'arrowleft' || p === 'left') return 'left'
  if (p === 'arrowright' || p === 'right') return 'right'
  if (p === ' ' || p === 'space') return 'space'
  if (p === '?' || p === '/') return '/'
  if (p === '>' || p === '.') return '.'
  if (p === '<' || p === ',') return ','
  if (p === ':' || p === ';') return ';'
  if (p === '|' || p === '\\') return '\\'
  if (p === '~' || p === '`') return '`'
  if (p === '_' || p === '-') return '-'
  if (p === '+' || p === '=') return '='
  return p
}

/**
 * Returns true if a browser `KeyboardEvent` matches a Lumina shortcut string
 * (e.g. `'Alt + Up'`, `'Shift + Alt + Down'`, `'Ctrl + Shift + X'`).
 * Maps `Ctrl` to `Cmd` (`metaKey`) on macOS automatically.
 */
export function matchesShortcutEvent(e: KeyboardEvent, shortcutStr: string): boolean {
  if (!shortcutStr) return false
  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent)

  const parts = shortcutStr
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)

  let expectCtrl = false
  let expectAlt = false
  let expectShift = false
  let expectWin = false
  let expectKey = ''

  for (const part of parts) {
    if (part === 'ctrl' || part === 'control' || part === 'cmd' || part === 'command') {
      expectCtrl = true
    } else if (part === 'alt' || part === 'option') {
      expectAlt = true
    } else if (part === 'shift') {
      expectShift = true
    } else if (part === 'win' || part === 'meta' || part === 'super') {
      expectWin = true
    } else {
      expectKey = canonicalMainKey(part)
    }
  }

  if (!expectKey) return false

  const actualCtrl = isMac ? e.metaKey : e.ctrlKey
  const actualWin = isMac ? e.ctrlKey : e.metaKey
  if (actualCtrl !== expectCtrl) return false
  if (e.altKey !== expectAlt) return false
  if (e.shiftKey !== expectShift) return false
  if (actualWin !== expectWin) return false

  const code = e.code || ''
  let actualKey = ''
  if (code.startsWith('Key')) actualKey = code.slice(3).toLowerCase()
  else if (code.startsWith('Digit')) actualKey = code.slice(5).toLowerCase()
  else if (code === 'Space') actualKey = 'space'
  else if (code === 'Backspace') actualKey = 'backspace'
  else if (code === 'Delete') actualKey = 'delete'
  else if (code === 'Enter' || code === 'NumpadEnter') actualKey = 'enter'
  else if (code === 'Tab') actualKey = 'tab'
  else if (code === 'ArrowUp') actualKey = 'up'
  else if (code === 'ArrowDown') actualKey = 'down'
  else if (code === 'ArrowLeft') actualKey = 'left'
  else if (code === 'ArrowRight') actualKey = 'right'
  else if (code === 'Backquote') actualKey = '`'
  else if (code === 'Minus') actualKey = '-'
  else if (code === 'Equal') actualKey = '='
  else if (code === 'BracketLeft') actualKey = '['
  else if (code === 'BracketRight') actualKey = ']'
  else if (code === 'Backslash') actualKey = '\\'
  else if (code === 'Quote') actualKey = "'"
  else actualKey = canonicalMainKey(e.key || '')

  return actualKey === expectKey
}

/**
 * Resolves the active shortcut string for a given shortcut ID using custom overrides.
 */
export function getActiveShortcut(id: string, customShortcuts?: ShortcutMap): string {
  const custom = customShortcuts?.[id]
  if (custom) return custom
  return DEFAULT_SHORTCUTS.find((s) => s.id === id)?.defaultKey ?? ''
}

/**
 * Formats a canonical shortcut string (e.g. "Ctrl + Shift + P") for compact tooltip display,
 * adapting modifier symbols on macOS while keeping Windows/Linux crisp ("Ctrl+Shift+P").
 */
export function formatShortcutForTooltip(shortcutStr: string): string {
  if (!shortcutStr) return ''
  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent)
  const parts = shortcutStr
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
  if (isMac) {
    return parts
      .map((p) => {
        const lower = p.toLowerCase()
        if (lower === 'ctrl' || lower === 'control' || lower === 'cmd' || lower === 'command') return '⌘'
        if (lower === 'alt' || lower === 'option') return '⌥'
        if (lower === 'shift') return '⇧'
        return p
      })
      .join('')
  }
  return parts.join('+')
}

function normalizeTooltipShortcutCandidate(raw: string): string {
  if (!raw) return ''
  const expanded = raw
    .replace(/⌘/g, 'Ctrl+')
    .replace(/⌥/g, 'Alt+')
    .replace(/⇧/g, 'Shift+')
    .replace(/⌃/g, 'Ctrl+')
  return normalizeShortcutString(expanded)
}

/**
 * Dynamically resolves a tooltip's shortcut badge against the user's live `customShortcuts`.
 * Supports either an explicit `shortcutId` OR automatic matching against `DEFAULT_SHORTCUTS`
 * so remapping any shortcut in Settings immediately updates every tooltip across the app.
 */
export function resolveTooltipShortcut(
  rawKbd: string | null | undefined,
  label?: string,
  customShortcuts?: ShortcutMap,
  shortcutId?: string
): string | null {
  if (shortcutId) {
    const active = getActiveShortcut(shortcutId, customShortcuts)
    return active ? formatShortcutForTooltip(active) : rawKbd || null
  }
  if (!rawKbd) return null
  if (!customShortcuts || Object.keys(customShortcuts).length === 0) {
    return rawKbd
  }

  const normalizedRaw = normalizeTooltipShortcutCandidate(rawKbd)
  if (!normalizedRaw) return rawKbd

  const matches = DEFAULT_SHORTCUTS.filter(
    (def) => normalizeShortcutString(def.defaultKey) === normalizedRaw
  )

  let matched = matches.length === 1 ? matches[0] : undefined
  if (!matched && matches.length > 1 && label) {
    const labelWords = label.toLowerCase().split(/\W+/).filter((w) => w.length > 2)
    matched = matches.reduce((best, curr) => {
      const currScore = labelWords.filter((w) => curr.label.toLowerCase().includes(w)).length
      const bestScore = labelWords.filter((w) => best.label.toLowerCase().includes(w)).length
      return currScore > bestScore ? curr : best
    }, matches[0])
  }

  if (!matched && label) {
    const cleanLabel = label.trim().toLowerCase()
    matched = DEFAULT_SHORTCUTS.find((def) => def.label.toLowerCase() === cleanLabel)
  }

  if (!matched) return rawKbd

  const customKey = customShortcuts[matched.id]
  if (!customKey) return rawKbd
  return formatShortcutForTooltip(customKey)
}

export function buildShortcutGroups(customShortcuts?: ShortcutMap): ShortcutGroup[] {
  const categories: ShortcutGroup['title'][] = ['General', 'File', 'Navigation', 'Editor', 'Formatting', 'Canvas']

  return categories.map((category) => {
    const items = DEFAULT_SHORTCUTS.filter((s) => s.category === category).map((def) => {
      const customKey = customShortcuts?.[def.id]
      const activeKey = customKey || def.defaultKey
      return {
        id: def.id,
        label: def.label,
        key: activeKey,
        defaultKey: def.defaultKey,
        isDanger: def.isDanger,
        isCustom: Boolean(customKey && customKey !== def.defaultKey),
        readonly: def.readonly
      }
    })

    return {
      title: category,
      items
    }
  })
}

export const SHORTCUT_DISPLAY_GROUPS: ShortcutGroup[] = buildShortcutGroups()
