/**
 * ============================================================================
 * Lumina IconMapper — Option A: Clean Borderless Glyphs
 * ============================================================================
 * Crisp, borderless, soft-solid & two-tone SVG glyphs designed specifically
 * for Lumina's calm Islands UI. Zero folded-page box clutter, zero harsh yellow,
 * zero external network calls, cached lookups, and full custom icon support.
 * ============================================================================
 */

import React from 'react'
import { getLucideIconByName } from './iconRegistry'
import './IconPicker.css'
import {
  Settings,
  Coffee,
  Network,
  Globe,
  Server,
  Wrench,
  FileCheck,
  Target
} from 'lucide-react'

export interface ChromePdfIconProps {
  size?: number
  className?: string
  style?: React.CSSProperties
}

export type FileIconComponent = React.ComponentType<{
  size?: number
  className?: string
  style?: React.CSSProperties
}>

export interface SnippetIconInput {
  type?: string
  itemType?: string
  language?: string
  title?: string
  fileName?: string
  customIcon?: string | null
  color?: string | null
}

const _iconCache = new Map<string, FileIconComponent>()

const svgBaseStyle = (size: number, style?: React.CSSProperties): React.CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  verticalAlign: 'middle',
  width: `${size}px`,
  height: `${size}px`,
  ...style
})

/**
 * Authentic Google Chrome 4-color roundel icon for PDFs.
 */
export const ChromePdfIcon: React.FC<ChromePdfIconProps> = ({ size = 14, className = '', style = {} }) => (
  <svg
    viewBox="0 0 48 48"
    width={size}
    height={size}
    className={className}
    style={svgBaseStyle(size, style)}
    aria-hidden="true"
  >
    <circle cx="24" cy="24" r="12" fill="#ffffff" />
    <path
      d="M24,12H44.7812a23.9939,23.9939,0,0,0-41.5639.0029L13.6079,30l.0093-.0024A11.9852,11.9852,0,0,1,24,12Z"
      fill="#EA4335"
    />
    <circle cx="24" cy="24" r="9.5" fill="#1A73E8" />
    <path
      d="M34.3913,30.0029,24.0007,48A23.994,23.994,0,0,0,44.78,12.0031H23.9989l-.0025.0093A11.985,11.985,0,0,1,34.3913,30.0029Z"
      fill="#FBBC04"
    />
    <path
      d="M13.6086,30.0031,3.218,12.006A23.994,23.994,0,0,0,24.0025,48L34.3931,30.0029l-.0067-.0068a11.9852,11.9852,0,0,1-10.3778,5.9939A11.9853,11.9853,0,0,1,13.6086,30.0031Z"
      fill="#34A853"
    />
  </svg>
)

/**
 * Default Markdown Note — quiet solid soft-rounded note card with subtle lines (zero outline clutter)
 */
const LuminaMarkdownIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <rect x="4" y="2.5" width="16" height="19" rx="3.2" fill="#38BDF8" fillOpacity="0.22" />
    <path d="M8 8.2h8M8 12h8M8 15.8h5" stroke="#38BDF8" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
)

/**
 * Plain Text — calm slate-periwinkle soft note glyph
 */
const LuminaTextIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <rect x="4" y="2.5" width="16" height="19" rx="3.2" fill="#94A3B8" fillOpacity="0.2" />
    <path d="M8 8.5h8M8 12.2h8M8 15.9h4.6" stroke="#94A3B8" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
)

/**
 * README / Docs — soft solid two-tone open book
 */
const LuminaDocsIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <path d="M3 5.8A2.3 2.3 0 0 1 5.3 3.5h4.8A2 2 0 0 1 12 5.4v14.1a2.4 2.4 0 0 0-2-1.1H5.3A2.3 2.3 0 0 1 3 16.1V5.8Z" fill="#60A5FA" />
    <path d="M21 5.8a2.3 2.3 0 0 0-2.3-2.3h-4.8A2 2 0 0 0 12 5.4v14.1a2.4 2.4 0 0 1 2-1.1h4.7a2.3 2.3 0 0 0 2.3-2.3V5.8Z" fill="#818CF8" fillOpacity="0.88" />
  </svg>
)

/**
 * Borderless TypeScript glyph
 */
const LuminaTsIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="#3B82F6" />
    <path d="M6.2 9.4h6.2m-3.1 0v8.2" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
    <path d="M17.8 11.4c-.7-.8-1.8-1-2.8-.6-1 .4-1.2 1.6-.4 2.2.7.5 1.9.6 2.7 1.1.9.6.8 2-.2 2.6-1 .6-2.4.4-3.2-.4" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
  </svg>
)

/**
 * Borderless React / TSX / JSX atom glyph
 */
const makeReactIcon = (color: string, name: string): FileIconComponent => {
  const Icon: FileIconComponent = ({ size = 14, className = '', style }) => (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
      <ellipse cx="12" cy="12" rx="9" ry="3.6" fill="none" stroke={color} strokeWidth="1.7" />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)" fill="none" stroke={color} strokeWidth="1.7" />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)" fill="none" stroke={color} strokeWidth="1.7" />
      <circle cx="12" cy="12" r="2" fill={color} />
    </svg>
  )
  Icon.displayName = `LuminaReact(${name})`
  return Icon
}

const LuminaTsxIcon = makeReactIcon('#22D3EE', 'TSX')
const LuminaJsxIcon = makeReactIcon('#38BDF8', 'JSX')

/**
 * Borderless JavaScript glyph (refined slate-gold accent, no screaming neon yellow)
 */
const LuminaJsIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <path d="M9.6 5.5v10.2a3 3 0 0 1-5 2.2" fill="none" stroke="#60A5FA" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M19.4 9.3c-.9-1.2-2.6-1.6-4.1-.9-1.4.6-1.8 2.4-.6 3.3 1 .8 2.8.9 4 1.7 1.3.9 1.1 2.9-.3 3.8-1.5.9-3.5.6-4.7-.6" fill="none" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
)

/**
 * Borderless Python interlocking dual-tone emblem
 */
const LuminaPyIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <path d="M11.8 3C8.5 3 8.8 4.4 8.8 4.4V6.8h5v.9H7.1S4.2 7.4 4.2 11.1c0 3.7 2.5 3.6 2.5 3.6h1.5v-1.8s-.1-2.5 2.5-2.5h4.3s2.4 0 2.4-2.3V5.4S17.7 3 11.8 3Z" fill="#38BDF8" />
    <path d="M12.2 21c3.3 0 3-1.4 3-1.4v-2.4h-5v-.9h6.7s2.9.3 2.9-3.4c0-3.7-2.5-3.6-2.5-3.6h-1.5v1.8s.1 2.5-2.5 2.5H9s-2.4 0-2.4 2.3v2.7S6.3 21 12.2 21Z" fill="#818CF8" />
    <circle cx="9.8" cy="5.4" r="0.9" fill="#FFFFFF" />
    <circle cx="14.2" cy="18.6" r="0.9" fill="#FFFFFF" />
  </svg>
)

/**
 * Borderless JSON curly braces `{}`
 */
const LuminaJsonIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <path d="M8.6 4.2C6.4 4.2 5.6 5.6 5.6 7.8v1.6c0 1.4-.7 2.2-2.2 2.6 1.5.4 2.2 1.2 2.2 2.6v1.6c0 2.2.8 3.6 3 3.6" fill="none" stroke="#A78BFA" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.4 4.2c2.2 0 3 1.4 3 3.6v1.6c0 1.4.7 2.2 2.2 2.6-1.5.4-2.2 1.2-2.2 2.6v1.6c0 2.2-.8 3.6-3 3.6" fill="none" stroke="#C084FC" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="10.2" cy="12" r="1.25" fill="#A78BFA" />
    <circle cx="13.8" cy="12" r="1.25" fill="#C084FC" />
  </svg>
)

/**
 * Borderless HTML angle brackets `< />`
 */
const makeBracketIcon = (color: string, name: string): FileIconComponent => {
  const Icon: FileIconComponent = ({ size = 14, className = '', style }) => (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
      <path d="m8.2 7.2-5 4.8 5 4.8m7.6-9.6 5 4.8-5 4.8m-2.4-11.2-2.8 12.8" fill="none" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
  Icon.displayName = `LuminaBrackets(${name})`
  return Icon
}

const LuminaHtmlIcon = makeBracketIcon('#FB7185', 'HTML')
const LuminaCodeIcon = makeBracketIcon('#60A5FA', 'Code')
const LuminaGoIcon = makeBracketIcon('#22D3EE', 'Go')
const LuminaRustIcon = makeBracketIcon('#FB923C', 'Rust')
const LuminaVueIcon = makeBracketIcon('#34D399', 'Vue')
const LuminaSvelteIcon = makeBracketIcon('#FB7185', 'Svelte')

/**
 * Borderless CSS / SCSS `#` hash glyph
 */
const makeHashIcon = (color: string, name: string): FileIconComponent => {
  const Icon: FileIconComponent = ({ size = 14, className = '', style }) => (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
      <path d="M5 9.2h14M4 15h14M10.4 4.2 8 19.8M16.4 4.2 14 19.8" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
  Icon.displayName = `LuminaHash(${name})`
  return Icon
}

const LuminaCssIcon = makeHashIcon('#818CF8', 'CSS')
const LuminaScssIcon = makeHashIcon('#F472B6', 'SCSS')

/**
 * Borderless YAML / TOML config bars
 */
const LuminaYamlIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <path d="M4.5 7h4.5m3 0h7.5M4.5 12h3m3 0h9M4.5 17h6m3 0h6" stroke="#F472B6" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
)

/**
 * Borderless CSV / Table grid glyph
 */
const LuminaCsvIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="3.4" fill="#34D399" fillOpacity="0.2" />
    <path d="M3.5 9.6h17M3.5 14.8h17M9.6 4.5v15" stroke="#34D399" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
)

/**
 * Borderless Image soft-solid rounded frame
 */
const LuminaImageIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <rect x="2.5" y="4" width="19" height="16" rx="4" fill="#A78BFA" fillOpacity="0.24" />
    <circle cx="8.2" cy="9.2" r="2" fill="#C4B5FD" />
    <path d="M3.2 17.6a3.5 3.5 0 0 0 2.8 2h12a3.5 3.5 0 0 0 2.8-1.6l-4.4-4.7a1.5 1.5 0 0 0-2.2 0L11 16.5l-2.3-2.3a1.5 1.5 0 0 0-2.2 0l-3.3 3.4Z" fill="#A78BFA" />
  </svg>
)

/**
 * Borderless Canvas overlapping soft-solid cards
 */
const LuminaCanvasIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <rect x="2.5" y="3" width="9" height="7.5" rx="2.6" fill="#818CF8" />
    <rect x="13" y="13" width="8.5" height="8" rx="2.6" fill="#A78BFA" />
    <rect x="14" y="3.5" width="7.5" height="6" rx="2.2" fill="#38BDF8" fillOpacity="0.9" />
    <path d="M7 10.5v5a2 2 0 0 0 2 2h4" fill="none" stroke="#818CF8" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.65" />
  </svg>
)

/**
 * Borderless Database / SQL stacked cylinders
 */
const LuminaDatabaseIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <ellipse cx="12" cy="6.2" rx="7.5" ry="2.9" fill="#2DD4BF" />
    <path d="M4.5 9.2v3.3c0 1.6 3.4 2.9 7.5 2.9s7.5-1.3 7.5-2.9V9.2c-1.5 1.3-4.3 2.1-7.5 2.1s-6-.8-7.5-2.1Z" fill="#2DD4BF" fillOpacity="0.72" />
    <path d="M4.5 14.8v3.1c0 1.6 3.4 2.9 7.5 2.9s7.5-1.3 7.5-2.9v-3.1c-1.5 1.3-4.3 2.1-7.5 2.1s-6-.8-7.5-2.1Z" fill="#14B8A6" fillOpacity="0.52" />
  </svg>
)

/**
 * Borderless Terminal prompt glyph
 */
const LuminaTerminalIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <rect x="2.5" y="4" width="19" height="16" rx="4" fill="#34D399" fillOpacity="0.2" />
    <path d="m7.2 9.2 3.8 2.9-3.8 2.9" fill="none" stroke="#34D399" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12.6 15.2h4.4" stroke="#6EE7B7" strokeWidth="2.1" strokeLinecap="round" />
  </svg>
)

/**
 * Borderless Archive box glyph
 */
const LuminaArchiveIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <rect x="2.8" y="3.8" width="18.4" height="4.8" rx="2" fill="#818CF8" />
    <path d="M4.4 9.8h15.2v8.2a2.6 2.6 0 0 1-2.6 2.6H7a2.6 2.6 0 0 1-2.6-2.6V9.8Z" fill="#818CF8" fillOpacity="0.34" />
    <path d="M9.6 14.2h4.8" stroke="#A5B4FC" strokeWidth="2" strokeLinecap="round" />
  </svg>
)

/**
 * Borderless Key / Env glyph
 */
const LuminaKeyIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <circle cx="8.2" cy="14.2" r="4.6" fill="#2DD4BF" fillOpacity="0.26" stroke="#2DD4BF" strokeWidth="1.9" />
    <path d="m11.8 10.6 8.2-8.2m-3 3 2.7 2.7m-5-.1 2.2 2.2" fill="none" stroke="#2DD4BF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

/**
 * Borderless Todo checkmark tile
 */
const LuminaTodoIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="5.5" fill="#34D399" fillOpacity="0.22" />
    <path d="m7.8 12.2 2.9 3 5.7-6.2" fill="none" stroke="#34D399" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

/**
 * Borderless Daily / Calendar soft-solid glyph
 */
const LuminaCalendarIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="4" fill="#22D3EE" fillOpacity="0.2" />
    <path d="M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v1.2H3V9Z" fill="#22D3EE" />
    <path d="M8 3.2v3M16 3.2v3" stroke="#67E8F9" strokeWidth="2.1" strokeLinecap="round" />
    <circle cx="8.6" cy="14.6" r="1.35" fill="#22D3EE" />
    <circle cx="12" cy="14.6" r="1.35" fill="#22D3EE" />
    <circle cx="15.4" cy="14.6" r="1.35" fill="#67E8F9" />
  </svg>
)

/**
 * Borderless Git branch glyph
 */
const LuminaGitIcon: FileIconComponent = ({ size = 14, className = '', style }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={svgBaseStyle(size, style)} aria-hidden="true">
    <circle cx="7" cy="6.2" r="2.4" fill="#FB7185" />
    <circle cx="7" cy="17.8" r="2.4" fill="#FB7185" />
    <circle cx="17.2" cy="11.2" r="2.4" fill="#F472B6" />
    <path d="M7 8.6v6.8m0-3.2c4.2 0 5.4-1 8-1" fill="none" stroke="#FB7185" strokeWidth="2" strokeLinecap="round" />
  </svg>
)

export const EXTENSION_COLORS: Record<string, string> = {
  ts: '#3b82f6',
  tsx: '#22d3ee',
  js: '#60a5fa',
  jsx: '#38bdf8',
  mjs: '#60a5fa',
  cjs: '#60a5fa',
  py: '#38bdf8',
  rs: '#fb923c',
  go: '#22d3ee',
  java: '#fb923c',
  c: '#60a5fa',
  cpp: '#f472b6',
  html: '#fb7185',
  css: '#818cf8',
  scss: '#f472b6',
  vue: '#34d399',
  svelte: '#fb7185',
  json: '#a78bfa',
  yaml: '#f472b6',
  yml: '#f472b6',
  toml: '#94a3b8',
  xml: '#fb7185',
  csv: '#34d399',
  sql: '#2dd4bf',
  sh: '#34d399',
  bash: '#34d399',
  ps1: '#34d399',
  bat: '#34d399',
  md: '#38bdf8',
  markdown: '#38bdf8',
  mdx: '#38bdf8',
  txt: '#94a3b8',
  canvas: '#818cf8',
  png: '#a78bfa',
  jpg: '#a78bfa',
  jpeg: '#a78bfa',
  gif: '#a78bfa',
  svg: '#c084fc',
  webp: '#a78bfa'
}

export const getFileIcon = (title = '', language = ''): FileIconComponent => {
  const cacheKey = `${title}:${language}`
  const cached = _iconCache.get(cacheKey)
  if (cached) return cached

  const titleLower = title.toLowerCase().trim()
  const lang = (language || 'markdown').toLowerCase()

  if (lang === 'image') {
    _iconCache.set(cacheKey, LuminaImageIcon)
    return LuminaImageIcon
  }

  if (lang === 'pdf' || titleLower.endsWith('.pdf')) {
    _iconCache.set(cacheKey, ChromePdfIcon)
    return ChromePdfIcon
  }

  if (lang === 'canvas' || titleLower.endsWith('.canvas')) {
    _iconCache.set(cacheKey, LuminaCanvasIcon)
    return LuminaCanvasIcon
  }

  const baseName = titleLower.includes('.') ? titleLower.slice(0, titleLower.lastIndexOf('.')) : titleLower
  const ext = titleLower.includes('.') ? titleLower.slice(titleLower.lastIndexOf('.') + 1) : ''

  const exactMap: Record<string, FileIconComponent> = {
    settings: Settings,
    config: Settings,
    configuration: Settings,
    env: LuminaKeyIcon,
    '.env': LuminaKeyIcon,
    '.env.local': LuminaKeyIcon,
    '.env.production': LuminaKeyIcon,
    '.gitignore': LuminaGitIcon,
    dockerfile: LuminaTerminalIcon,
    'docker-compose': LuminaYamlIcon,
    readme: LuminaDocsIcon,
    docs: LuminaDocsIcon,
    documentation: LuminaDocsIcon,
    wiki: LuminaDocsIcon,
    changelog: LuminaTextIcon,
    license: LuminaTextIcon,
    todo: LuminaTodoIcon,
    tasks: LuminaTodoIcon,
    roadmap: Target,
    goals: Target,
    daily: LuminaCalendarIcon,
    scratch: Coffee,
    notes: LuminaMarkdownIcon,
    graph: Network,
    api: Globe,
    routes: Globe,
    server: Server,
    store: LuminaDatabaseIcon,
    stores: LuminaDatabaseIcon,
    db: LuminaDatabaseIcon,
    database: LuminaDatabaseIcon,
    data: LuminaDatabaseIcon,
    models: LuminaDatabaseIcon,
    schema: LuminaDatabaseIcon,
    tests: FileCheck,
    test: FileCheck,
    scripts: LuminaTerminalIcon,
    tools: Wrench,
    dashboard: LuminaCanvasIcon
  }

  if (exactMap[titleLower] || exactMap[baseName]) {
    const matched = exactMap[titleLower] || exactMap[baseName]
    _iconCache.set(cacheKey, matched)
    return matched
  }

  const extensionMap: Record<string, FileIconComponent> = {
    js: LuminaJsIcon,
    mjs: LuminaJsIcon,
    cjs: LuminaJsIcon,
    jsx: LuminaJsxIcon,
    ts: LuminaTsIcon,
    tsx: LuminaTsxIcon,
    py: LuminaPyIcon,
    rs: LuminaRustIcon,
    go: LuminaGoIcon,
    cpp: LuminaCodeIcon,
    cc: LuminaCodeIcon,
    c: LuminaCodeIcon,
    java: LuminaRustIcon,
    html: LuminaHtmlIcon,
    htm: LuminaHtmlIcon,
    css: LuminaCssIcon,
    scss: LuminaScssIcon,
    sass: LuminaScssIcon,
    vue: LuminaVueIcon,
    svelte: LuminaSvelteIcon,
    php: LuminaCodeIcon,
    rb: LuminaHtmlIcon,
    swift: LuminaRustIcon,
    kt: LuminaJsonIcon,
    json: LuminaJsonIcon,
    yaml: LuminaYamlIcon,
    yml: LuminaYamlIcon,
    toml: LuminaYamlIcon,
    xml: LuminaHtmlIcon,
    csv: LuminaCsvIcon,
    sql: LuminaDatabaseIcon,
    sh: LuminaTerminalIcon,
    bash: LuminaTerminalIcon,
    zsh: LuminaTerminalIcon,
    bat: LuminaTerminalIcon,
    cmd: LuminaTerminalIcon,
    ps1: LuminaTerminalIcon,
    png: LuminaImageIcon,
    jpg: LuminaImageIcon,
    jpeg: LuminaImageIcon,
    gif: LuminaImageIcon,
    svg: LuminaImageIcon,
    webp: LuminaImageIcon,
    ico: LuminaImageIcon,
    zip: LuminaArchiveIcon,
    tar: LuminaArchiveIcon,
    gz: LuminaArchiveIcon,
    rar: LuminaArchiveIcon,
    '7z': LuminaArchiveIcon,
    md: LuminaMarkdownIcon,
    markdown: LuminaMarkdownIcon,
    mdx: LuminaMarkdownIcon,
    txt: LuminaTextIcon,
    log: LuminaTextIcon,
    pdf: ChromePdfIcon,
    doc: LuminaDocsIcon,
    docx: LuminaDocsIcon,
    canvas: LuminaCanvasIcon
  }

  if (ext && extensionMap[ext]) {
    const matched = extensionMap[ext]
    _iconCache.set(cacheKey, matched)
    return matched
  }

  if (lang && lang !== 'markdown' && lang !== 'text') {
    if (extensionMap[lang]) {
      const matched = extensionMap[lang]
      _iconCache.set(cacheKey, matched)
      return matched
    }
    _iconCache.set(cacheKey, LuminaCodeIcon)
    return LuminaCodeIcon
  }

  _iconCache.set(cacheKey, LuminaMarkdownIcon)
  return LuminaMarkdownIcon
}

export const getSnippetIcon = (
  snippet: SnippetIconInput | null | undefined,
  size = 14,
  className = 'item-icon',
  colorOverride?: string | null
): React.ReactElement => {
  if (!snippet) {
    return <LuminaMarkdownIcon size={size} className={className} />
  }

  const isPdf =
    snippet.type === 'pdf' ||
    snippet.itemType === 'pdf' ||
    snippet.language === 'pdf' ||
    snippet.title?.toLowerCase().endsWith('.pdf') ||
    snippet.fileName?.toLowerCase().endsWith('.pdf')

  if (isPdf) {
    return <ChromePdfIcon size={size} className={className} style={svgBaseStyle(size)} />
  }

  let Icon = getFileIcon(snippet.title || snippet.fileName, snippet.language)

  if (snippet.customIcon && snippet.customIcon !== 'null' && snippet.customIcon !== 'undefined') {
    const customLucideIcon = getLucideIconByName(snippet.customIcon)
    if (customLucideIcon) {
      Icon = customLucideIcon
    } else {
      return (
        <span
          className={className}
          style={{
            fontSize: `${size}px`,
            lineHeight: 1,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: `${size}px`,
            height: `${size}px`,
            textAlign: 'center',
            verticalAlign: 'middle',
            flexShrink: 0,
            overflow: 'hidden'
          }}
        >
          {snippet.customIcon}
        </span>
      )
    }
  }

  const titleLower = (snippet.title || snippet.fileName || '').toLowerCase().trim()
  const ext = titleLower.includes('.') ? titleLower.slice(titleLower.lastIndexOf('.') + 1) : ''
  const lang = (snippet.language || '').toLowerCase().trim()
  const semanticColor = EXTENSION_COLORS[ext] || EXTENSION_COLORS[lang]

  const iconColor = snippet.color || colorOverride || semanticColor || undefined

  return (
    <Icon
      size={size}
      className={className}
      style={svgBaseStyle(size, iconColor ? { color: iconColor } : undefined)}
    />
  )
}

export default getFileIcon
