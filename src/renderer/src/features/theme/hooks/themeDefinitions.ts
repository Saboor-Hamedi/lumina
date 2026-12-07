/**
 * Centralized Theme Definitions
 * 26 meticulously crafted, ergonomic themes with balanced contrast,
 * readable typography, and harmonious palettes for long-session comfort.
 */

export type ThemeColorKey =
  | '--bg-app'
  | '--bg-sidebar'
  | '--bg-activitybar'
  | '--bg-panel'
  | '--bg-editor'
  | '--bg-active'
  | '--bg-card'
  | '--text-main'
  | '--text-muted'
  | '--text-faint'
  | '--text-accent'
  | '--text-accent-rgb'
  | '--border-dim'
  | '--border-subtle'
  | '--border-main'
  | '--border-card'
  | '--scroll-thumb'
  | '--scroll-track'
  | '--icon-primary'
  | '--icon-secondary'
  | '--icon-tertiary'
  | '--icon-danger'
  | '--icon-love'
  | '--caret-width'
  | '--caret-color'
  | '--shadow-soft'
  | '--glow-accent'
  | '--folder-color'

export type ThemeColors = Partial<Record<ThemeColorKey, string>> & Record<
  | '--bg-app'
  | '--bg-sidebar'
  | '--bg-activitybar'
  | '--bg-panel'
  | '--bg-editor'
  | '--bg-active'
  | '--bg-card'
  | '--text-main'
  | '--text-muted'
  | '--text-faint'
  | '--text-accent'
  | '--text-accent-rgb'
  | '--border-dim'
  | '--border-subtle'
  | '--border-main'
  | '--border-card'
  | '--scroll-thumb'
  | '--scroll-track'
  | '--icon-primary'
  | '--icon-secondary'
  | '--icon-tertiary'
  | '--icon-danger'
  | '--icon-love'
  | '--caret-width'
  | '--caret-color',
  string
>

export interface ThemeDefinition {
  id: string
  name: string
  description: string
  colors: ThemeColors
}

import { THEMES } from './themeLists'
export { THEMES }

export type ThemeId = keyof typeof THEMES | (string & {})


/**
 * Get theme by ID
 */
export const getTheme = (themeId?: string): ThemeDefinition => {
  if (!themeId) return THEMES.dark
  if (THEMES[themeId]) return THEMES[themeId]
  const found = Object.values(THEMES).find((t) => t.id === themeId)
  if (found) return found
  const camel = themeId.replace(/_([a-z])/g, (_, g) => g.toUpperCase())
  return THEMES[camel] || Object.values(THEMES).find((t) => t.id === camel) || THEMES.dark
}

/**
 * Get all theme IDs
 */
export const getThemeIds = (): string[] => {
  return Object.keys(THEMES)
}

/**
 * Convert hex color to rgb string
 */
const hexToRgb = (hex: string): string | null => {
  if (!hex) return null
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  return result
    ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}`
    : null
}

let pendingThemeSideEffects: (() => void) | null = null

export const flushThemeSideEffects = (): void => {
  if (pendingThemeSideEffects) {
    const fn = pendingThemeSideEffects
    pendingThemeSideEffects = null
    fn()
  }
}

/**
 * Apply theme to document
 * Applies all theme colors including caret styling
 * Caret color matches theme accent unless user has set a custom color
 *
 * @param themeId - Theme identifier
 * @param resetCustomAccent - Whether to clear custom accent override
 * @param deferSideEffects - Defer JSON serialization & event broadcast until animation completes
 */
export const applyTheme = (
  themeId: string,
  resetCustomAccent = false,
  deferSideEffects = false
): void => {
  const theme = getTheme(themeId)
  const root = document.documentElement

  // Check if user has custom caret color/width/style (from useFontSettings)
  let customCaretColor: string | null = null
  let customCaretWidth: string | null = null
  let customCaretStyle: string | null = null
  let customThemeAccentColor: string | null = null

  try {
    const savedColors = localStorage.getItem('theme-colors')
    if (savedColors) {
      const parsed = JSON.parse(savedColors)
      if (parsed.caretColor && typeof parsed.caretColor === 'string' && parsed.caretColor.trim() !== '') {
        customCaretColor = parsed.caretColor
      }
      if (parsed.caretWidth !== undefined && parsed.caretWidth !== null && parsed.caretWidth !== '') {
        const parsedWidth =
          typeof parsed.caretWidth === 'number'
            ? parsed.caretWidth
            : parseInt(String(parsed.caretWidth).replace('px', ''), 10)
        if (!isNaN(parsedWidth) && parsedWidth >= 1) {
          const clampedWidth = Math.max(1, Math.min(10, parsedWidth))
          customCaretWidth = `${clampedWidth}px`
        }
      }
      if (parsed.caretStyle && typeof parsed.caretStyle === 'string' && parsed.caretStyle.trim() !== '') {
        customCaretStyle = parsed.caretStyle.trim()
      }
      if (resetCustomAccent) {
        delete parsed.themeAccentColor
        localStorage.setItem('theme-colors', JSON.stringify(parsed))
      } else if (parsed.themeAccentColor && typeof parsed.themeAccentColor === 'string' && parsed.themeAccentColor.trim() !== '') {
        customThemeAccentColor = parsed.themeAccentColor
      }
    }
  } catch (e) {
    // Ignore parse errors, use theme defaults
  }

  if (customCaretStyle) {
    root.style.setProperty('--caret-style', customCaretStyle)
    root.setAttribute('data-caret-style', customCaretStyle)
  }

  // Apply folder color (custom theme folder color, primary icon tint, or VS Code amber)
  const folderColor = theme.colors['--folder-color'] || theme.colors['--icon-primary'] || '#dcb67a'
  root.style.setProperty('--folder-color', folderColor)

  // Apply new theme variables directly (setProperty automatically overrides previous values)
  const computedColors: Record<string, string> = {
    '--folder-color': folderColor
  }
  Object.entries(theme.colors).forEach(([varName, value]) => {
    let finalVal = value
    if (varName === '--caret-color' && customCaretColor) {
      finalVal = customCaretColor
    } else if (varName === '--caret-width' && customCaretWidth) {
      finalVal = customCaretWidth
    } else if (varName === '--text-accent' && customThemeAccentColor) {
      finalVal = customThemeAccentColor
    } else if (varName === '--text-accent-rgb' && customThemeAccentColor) {
      const rgb = hexToRgb(customThemeAccentColor)
      finalVal = rgb || value
    }
    root.style.setProperty(varName, finalVal)
    computedColors[varName] = finalVal
  })

  // Ensure editor and dynamic hover tokens match current theme foreground and accents
  const textMain = computedColors['--text-main'] || theme.colors['--text-main'] || '#e2e8f0'
  const textMuted = computedColors['--text-muted'] || theme.colors['--text-muted'] || '#94a3b8'
  const textFaint = computedColors['--text-faint'] || theme.colors['--text-faint'] || '#64748b'
  const textAccent = computedColors['--text-accent'] || theme.colors['--text-accent'] || '#8b5cf6'
  const borderDim = computedColors['--border-dim'] || theme.colors['--border-dim'] || 'rgba(255, 255, 255, 0.06)'
  const bgPanel = computedColors['--bg-panel'] || theme.colors['--bg-panel'] || '#161622'
  const bgEditor = computedColors['--bg-editor'] || computedColors['--bg-app'] || '#ffffff'
  const bgActivityBar = computedColors['--bg-activitybar'] || theme.colors['--bg-activitybar']
  const bgShell =
    bgActivityBar && bgActivityBar.toLowerCase() !== bgEditor.toLowerCase()
      ? bgActivityBar
      : `color-mix(in srgb, ${bgEditor} 92%, ${textMain} 8%)`

  root.style.setProperty('--bg-shell', bgShell)
  root.style.setProperty('--bg-primary', bgEditor)
  root.style.setProperty('--bg-surface', bgEditor)
  root.style.setProperty('--border-color', borderDim)
  root.style.setProperty('--accent-color', textAccent)
  root.style.setProperty('--text-secondary', textMuted)
  root.style.setProperty('--atomic-editor-bg', bgEditor)
  root.style.setProperty('--atomic-editor-fg', textMain)
  root.style.setProperty('--atomic-editor-fg-muted', textMuted)
  root.style.setProperty('--atomic-editor-fg-faint', textFaint)
  root.style.setProperty('--atomic-editor-accent', textAccent)
  root.style.setProperty('--atomic-editor-accent-soft', `color-mix(in srgb, ${textAccent} 55%, transparent)`)
  root.style.setProperty('--atomic-editor-link', textAccent)
  root.style.setProperty('--atomic-editor-border', borderDim)
  root.style.setProperty('--atomic-editor-bg-surface', bgPanel)
  root.style.setProperty('--bg-hover', `color-mix(in srgb, ${textMain} 8%, transparent)`)
  root.style.setProperty('--bg-input', `color-mix(in srgb, ${textMain} 4%, transparent)`)

  const isLightSurface =
    themeId === 'light' ||
    themeId === 'parchment' ||
    themeId === 'porcelain' ||
    themeId === 'rosePineDawn' ||
    themeId === 'matchaLatte' ||
    themeId === 'mintCondition'

  if (isLightSurface) {
    root.style.setProperty('--atomic-editor-hl-variable', textMain)
    root.style.setProperty('--atomic-editor-hl-operator', textMuted)
    root.style.setProperty('--atomic-editor-hl-keyword', themeId === 'parchment' ? '#9c4310' : '#0369a1')
    root.style.setProperty('--atomic-editor-hl-string', themeId === 'parchment' ? '#3f6212' : '#15803d')
    root.style.setProperty('--atomic-editor-hl-number', themeId === 'parchment' ? '#9a3412' : '#b45309')
    root.style.setProperty('--atomic-editor-hl-comment', textFaint)
    root.style.setProperty('--atomic-editor-hl-type', themeId === 'parchment' ? '#0f766e' : '#0e7490')
    root.style.setProperty('--atomic-editor-hl-function', themeId === 'parchment' ? '#7c2d12' : '#1d4ed8')
    root.style.setProperty('--atomic-editor-hl-property', textMain)
  } else {
    root.style.removeProperty('--atomic-editor-hl-variable')
    root.style.removeProperty('--atomic-editor-hl-operator')
    root.style.removeProperty('--atomic-editor-hl-keyword')
    root.style.removeProperty('--atomic-editor-hl-string')
    root.style.removeProperty('--atomic-editor-hl-number')
    root.style.removeProperty('--atomic-editor-hl-comment')
    root.style.removeProperty('--atomic-editor-hl-type')
    root.style.removeProperty('--atomic-editor-hl-function')
    root.style.removeProperty('--atomic-editor-hl-property')
  }

  // Set data attribute
  root.setAttribute('data-theme', themeId)

  // Persist theme-id synchronously; defer heavy JSON serialization & listeners if animating
  localStorage.setItem('theme-id', themeId)

  const runSideEffects = () => {
    localStorage.setItem('lumina_active_theme_colors', JSON.stringify(computedColors))
    // Match the primary workspace surface (--bg-editor / --bg-app) so WebView2's 1-frame
    // resize/maximize paint buffer blends seamlessly instead of flashing a darker outer layer.
    const bgWindow =
      computedColors['--bg-editor'] ||
      computedColors['--bg-app'] ||
      theme.colors['--bg-app'] ||
      computedColors['--bg-activitybar']
    const isTransparentLiveWindow = document.documentElement.classList.contains('lumina-live-window-mode')
    if (!isTransparentLiveWindow && bgWindow) {
      ;(window as any).api?.setWindowBackgroundColor?.(bgWindow)
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('theme-changed', {
          detail: {
            themeId,
            colors: computedColors,
            accentColor: computedColors['--text-accent'],
            resetCustomAccent
          }
        })
      )
    }
  }

  if (deferSideEffects) {
    pendingThemeSideEffects = runSideEffects
  } else {
    pendingThemeSideEffects = null
    runSideEffects()
  }
}