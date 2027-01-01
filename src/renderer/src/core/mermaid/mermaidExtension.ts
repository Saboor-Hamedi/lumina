import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { Decoration, WidgetType, EditorView, ViewPlugin, keymap } from '@codemirror/view'
import { StateField, StateEffect, type Extension, type Transaction } from '@codemirror/state'
import { treeGrowthEffect } from '../../features/table/data/tableParserProgress'
import { copyMermaidAsImage } from './mermaidAsImage'
import { openMermaidLightbox } from './mermaidBox'
import { computeMermaidFit, getMermaidNaturalSize } from './mermaidFit'
import { openMermaidInCanvas } from './openMermaidInCanvas'
import '../../assets/mermaid.css'

const OPEN_CANVAS_ICON_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"></path><rect x="3" y="14" width="7" height="7" rx="1"></rect><circle cx="17.5" cy="17.5" r="3.5"></circle></svg>`

let mermaidIdCounter = 0

export const setEditingMermaid = StateEffect.define<number | null>()

const widgetCodeMap = new WeakMap<HTMLElement, string>()

function hashMermaidCode(code: string): string {
  // Fast FNV-1a 32-bit hash + length for O(1) DOM attribute comparisons without huge URI strings
  let h = 2166136261
  for (let i = 0; i < code.length; i++) {
    h ^= code.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `${code.length}:${(h >>> 0).toString(36)}`
}

const mermaidSourceLineDeco = Decoration.line({ class: 'cm-image-source-line' })

function findMermaidFenceAt(state: any, pos: number): any {
  const tree = syntaxTree(state)
  for (const side of [1, -1] as const) {
    let cur: any = tree.resolveInner(pos, side)
    while (cur && cur.name !== 'FencedCode') cur = cur.parent
    if (cur) {
      const firstLine = state.sliceDoc(cur.from, Math.min(cur.to, cur.from + 40)).split(/\r?\n/)[0] || ''
      if (/^(`{3,}|~{3,})\s*mermaid\b/i.test(firstLine.trim())) {
        return cur
      }
    }
  }
  return null
}

function exitMermaidSourceMode(view: EditorView, hintPos?: number): boolean {
  const state = view.state
  const editingPos = state.field(editingMermaidField, false)
  const candidates = [hintPos, editingPos, state.selection.main.head, state.selection.main.from].filter(
    (p): p is number => typeof p === 'number' && p >= 0 && p <= state.doc.length
  )

  let node: any = null
  for (const probe of candidates) {
    const found = findMermaidFenceAt(state, probe)
    if (found) {
      node = found
      break
    }
  }

  if (!node) {
    if (editingPos !== null) {
      view.dispatch({ effects: setEditingMermaid.of(null) })
      return true
    }
    return false
  }

  const text = state.sliceDoc(node.from, node.to)
  const lines = text.split(/\r?\n/)
  const firstLine = (lines[0] || '').trim()
  const fenceMatch = firstLine.match(/^(`{3,}|~{3,})/)
  const fenceToken = fenceMatch ? fenceMatch[1] : '```'
  const lastLine = (lines[lines.length - 1] || '').trim()
  const hasClosingFence = lines.length >= 2 && /^(`{3,}|~{3,})\s*$/.test(lastLine)

  if (!hasClosingFence) {
    const insert = `\n${fenceToken}\n`
    view.dispatch({
      changes: { from: node.to, insert },
      effects: setEditingMermaid.of(null),
      selection: { anchor: node.to + insert.length },
      scrollIntoView: false
    })
    return true
  }

  view.dispatch({
    effects: setEditingMermaid.of(null),
    scrollIntoView: false
  })
  return true
}

class MermaidSourceBarWidget extends WidgetType {
  readonly blockFrom: number

  constructor(blockFrom: number) {
    super()
    this.blockFrom = blockFrom
  }

  get estimatedHeight(): number {
    return 30
  }

  eq(other: MermaidSourceBarWidget): boolean {
    return other.blockFrom === this.blockFrom
  }

  toDOM(view: EditorView): HTMLElement {
    const bar = document.createElement('div')
    bar.className = 'cm-image-source-bar cm-mermaid-source-bar'
    bar.setAttribute('contenteditable', 'false')

    const label = document.createElement('span')
    label.className = 'cm-image-source-hint'
    label.textContent = 'Mermaid Source'
    bar.appendChild(label)

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'cm-image-source-done-btn'
    btn.textContent = 'Preview'
    btn.setAttribute('data-lumina-tooltip', 'Return to diagram preview (Esc)')
    btn.setAttribute('aria-label', 'Return to diagram preview (Esc)')
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const domPos = view.posAtDOM(bar)
      exitMermaidSourceMode(view, domPos ?? this.blockFrom)
    })

    bar.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement | null)?.closest('button')) return
      e.preventDefault()
      e.stopPropagation()
      const pos = Math.min(Math.max(0, this.blockFrom), view.state.doc.length)
      view.dispatch({ selection: { anchor: pos }, scrollIntoView: false })
      view.focus()
    })

    bar.appendChild(btn)
    return bar
  }

  ignoreEvent(): boolean {
    return true
  }
}

export const editingMermaidField = StateField.define<number | null>({
  create() {
    return null
  },
  update(value, tr: Transaction) {
    let next = value

    for (const effect of tr.effects) {
      if (effect.is(setEditingMermaid)) {
        next = effect.value
      }
    }

    if (next !== null) {
      // Stays in explicit Source mode even when clicking elsewhere in the editor,
      // until the user clicks "Preview" (or presses Escape) or deletes the block.
      const mappedPos = tr.docChanged
        ? Math.max(0, Math.min(tr.state.doc.length, tr.changes.mapPos(next, -1)))
        : next
      const fenced = findMermaidFenceAt(tr.state, mappedPos)
      return fenced ? fenced.from : null
    }

    // When typing inside a newly created or edited mermaid block, latch Source mode open
    if (tr.docChanged) {
      const sel = tr.state.selection.main
      const fenced = findMermaidFenceAt(tr.state, sel.head)
      if (fenced) {
        return fenced.from
      }
    }

    return null
  }
})

const MERMAID_SVG_CACHE_MAX = 120
const mermaidSvgCache = new Map<string, string>()

function getCachedMermaidSvg(code: string): string | undefined {
  const hit = mermaidSvgCache.get(code)
  if (hit !== undefined) {
    // Refresh LRU recency
    mermaidSvgCache.delete(code)
    mermaidSvgCache.set(code, hit)
  }
  return hit
}

function setCachedMermaidSvg(code: string, svg: string): void {
  if (mermaidSvgCache.has(code)) {
    mermaidSvgCache.delete(code)
  } else if (mermaidSvgCache.size >= MERMAID_SVG_CACHE_MAX) {
    const oldestKey = mermaidSvgCache.keys().next().value
    if (oldestKey !== undefined) {
      mermaidSvgCache.delete(oldestKey)
    }
  }
  mermaidSvgCache.set(code, svg)
}

const activeEditorViews = new Set<EditorView>()
let mermaidThemeVersion = 0
let mermaidInitializedVersion = -1
let mermaidModulePromise: Promise<any> | null = null
let mermaidInstance: any = null
let currentAccent = '#40bafa'
let currentFont = 'monospace'

function isDarkAppTheme(bgColor: string): boolean {
  const attr = document.documentElement.getAttribute('data-theme')?.toLowerCase() || ''
  if (attr.includes('light') || attr.includes('porcelain') || attr.includes('paper')) {
    return false
  }
  const hex = bgColor.trim().match(/^#([0-9a-f]{6})$/i)
  if (hex) {
    const n = parseInt(hex[1], 16)
    const r = (n >> 16) & 255
    const g = (n >> 8) & 255
    const b = n & 255
    return 0.299 * r + 0.587 * g + 0.114 * b < 140
  }
  const rgb = bgColor.trim().match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i)
  if (rgb) {
    const r = parseInt(rgb[1], 10)
    const g = parseInt(rgb[2], 10)
    const b = parseInt(rgb[3], 10)
    return 0.299 * r + 0.587 * g + 0.114 * b < 140
  }
  return true
}

function initializeMermaid(mermaid: any): void {
  if (typeof window === 'undefined' || !mermaid) return
  const computed = getComputedStyle(document.documentElement)
  const raw = computed.getPropertyValue('--text-accent').trim()
  currentAccent = raw
    ? raw.startsWith('#') || raw.startsWith('rgb') ? raw : `#${raw}`
    : '#40bafa'
  currentFont = computed.getPropertyValue('--font-editor').trim() || 'monospace'
  const uiFont =
    computed.getPropertyValue('--font-ui').trim() ||
    'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
  const bgSurface = computed.getPropertyValue('--bg-surface').trim() || '#1e1e1e'
  const textMain = computed.getPropertyValue('--text-main').trim() || '#e4e4e7'
  const isDark = isDarkAppTheme(bgSurface)

  // Curated, cohesive section palette for mindmap & timeline diagrams
  // (replaces Mermaid's clashing default rainbow pastels with crisp theme-aware surfaces)
  const darkPalette = [
    '#27273a', // root / section 0 (indigo-slate)
    '#1e3246', // section 1 (ocean slate)
    '#1f3a33', // section 2 (emerald slate)
    '#3b2c44', // section 3 (plum slate)
    '#3f3122', // section 4 (amber slate)
    '#3d2430', // section 5 (rose slate)
    '#1f3640', // section 6 (teal slate)
    '#2f2d47'  // section 7 (violet slate)
  ]
  const lightPalette = [
    '#eef2ff', // root / section 0
    '#e0f2fe', // section 1
    '#dcfce7', // section 2
    '#f3e8ff', // section 3
    '#fef3c7', // section 4
    '#ffe4e6', // section 5
    '#ccfbf1', // section 6
    '#e0e7ff'  // section 7
  ]
  const darkBorders = [
    '#6366f1',
    '#38bdf8',
    '#34d399',
    '#c084fc',
    '#fbbf24',
    '#fb7185',
    '#2dd4bf',
    '#818cf8'
  ]
  const lightBorders = [
    '#6366f1',
    '#0284c7',
    '#16a34a',
    '#9333ea',
    '#d97706',
    '#e11d48',
    '#0d9488',
    '#4f46e5'
  ]
  const palette = isDark ? darkPalette : lightPalette
  const borders = isDark ? darkBorders : lightBorders
  const sectionLabelColor = isDark ? '#f4f4f5' : '#0f172a'

  // Editorial Studio Theme tokens (adapts seamlessly to Dark & Light Brinsharp themes)
  const primaryNodeBg = isDark ? '#1c2333' : '#ffffff'
  const secondaryNodeBg = isDark ? '#232c40' : '#f8fafc'
  const tertiaryNodeBg = isDark ? '#161c28' : '#f1f5f9'
  const nodeBorder = isDark ? '#3a4660' : '#cbd5e1'
  const clusterBg = isDark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.03)'
  const clusterBorder = isDark ? '#334155' : '#cbd5e1'
  const edgeLine = isDark ? '#64748b' : '#64748b'
  const edgeLabelBg = isDark ? '#151a24' : '#ffffff'
  const inkText = isDark ? '#f1f5f9' : '#0f172a'
  const mutedInk = isDark ? '#cbd5e1' : '#475569'

  mermaid.initialize({
    startOnLoad: false,
    suppressErrorRendering: true,
    theme: 'base',
    htmlLabels: false,
    // useMaxWidth:false removes Mermaid's inline `max-width:<natural>px` + `width:100%`,
    // which otherwise permanently caps the diagram at its intrinsic size. We size the
    // SVG ourselves (see applyMermaidFit) so it can grow and stay centered.
    flowchart: {
      htmlLabels: false,
      curve: 'basis',
      nodeSpacing: 46,
      rankSpacing: 56,
      padding: 18,
      useMaxWidth: false
    },
    sequence: {
      mirrorActors: false,
      actorMargin: 56,
      boxMargin: 12,
      boxTextMargin: 6,
      noteMargin: 12,
      messageMargin: 38,
      useMaxWidth: false
    },
    gantt: { useMaxWidth: true, barHeight: 24, fontSize: 12, sectionFontSize: 13 },
    journey: { useMaxWidth: false },
    mindmap: { padding: 20, maxNodeWidth: 220, useMaxWidth: false },
    timeline: { useMaxWidth: false, padding: 20 },
    state: { useMaxWidth: false },
    class: { htmlLabels: false, useMaxWidth: false },
    er: { useMaxWidth: false },
    themeVariables: {
      darkMode: isDark,
      background: bgSurface,
      fontFamily: uiFont,
      fontSize: '14px',
      primaryColor: primaryNodeBg,
      primaryTextColor: inkText,
      primaryBorderColor: currentAccent,
      secondaryColor: secondaryNodeBg,
      secondaryTextColor: inkText,
      secondaryBorderColor: nodeBorder,
      tertiaryColor: tertiaryNodeBg,
      tertiaryTextColor: inkText,
      tertiaryBorderColor: clusterBorder,
      mainBkg: primaryNodeBg,
      nodeBkg: primaryNodeBg,
      nodeBorder,
      clusterBkg: clusterBg,
      clusterBorder,
      lineColor: edgeLine,
      edgeLabelBackground: edgeLabelBg,
      textColor: inkText,
      nodeTextColor: inkText,
      actorBkg: primaryNodeBg,
      actorBorder: currentAccent,
      actorTextColor: inkText,
      actorLineColor: edgeLine,
      signalColor: edgeLine,
      signalTextColor: inkText,
      labelBoxBkgColor: secondaryNodeBg,
      labelBoxBorderColor: nodeBorder,
      labelTextColor: inkText,
      loopTextColor: mutedInk,
      noteBkgColor: secondaryNodeBg,
      noteBorderColor: currentAccent,
      noteTextColor: inkText,
      titleColor: inkText,
      gitBranchLabel0: inkText,
      gridColor: isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.22)',
      sectionBkgColor: isDark ? 'rgba(39, 39, 58, 0.45)' : 'rgba(226, 232, 240, 0.45)',
      altSectionBkgColor: isDark ? 'rgba(30, 41, 59, 0.35)' : 'rgba(241, 245, 249, 0.65)',
      taskBkgColor: isDark ? '#312e81' : '#dbeafe',
      taskBorderColor: isDark ? '#818cf8' : '#3b82f6',
      taskTextColor: inkText,
      taskTextOutsideColor: inkText,
      taskTextDarkColor: inkText,
      activeTaskBkgColor: isDark ? '#1e3a5f' : '#bae6fd',
      activeTaskBorderColor: currentAccent,
      doneTaskBkgColor: isDark ? '#14532d' : '#dcfce7',
      doneTaskBorderColor: isDark ? '#4ade80' : '#16a34a',
      critBkgColor: isDark ? '#7f1d1d' : '#fee2e2',
      critBorderColor: isDark ? '#f87171' : '#dc2626',
      todayLineColor: currentAccent,
      cScale0: palette[0],
      cScale1: palette[1],
      cScale2: palette[2],
      cScale3: palette[3],
      cScale4: palette[4],
      cScale5: palette[5],
      cScale6: palette[6],
      cScale7: palette[7],
      cScale8: palette[0],
      cScale9: palette[1],
      cScale10: palette[2],
      cScale11: palette[3],
      cScalePeer0: borders[0],
      cScalePeer1: borders[1],
      cScalePeer2: borders[2],
      cScalePeer3: borders[3],
      cScalePeer4: borders[4],
      cScalePeer5: borders[5],
      cScalePeer6: borders[6],
      cScalePeer7: borders[7],
      cScalePeer8: borders[0],
      cScalePeer9: borders[1],
      cScalePeer10: borders[2],
      cScalePeer11: borders[3],
      cScaleLabel0: sectionLabelColor,
      cScaleLabel1: sectionLabelColor,
      cScaleLabel2: sectionLabelColor,
      cScaleLabel3: sectionLabelColor,
      cScaleLabel4: sectionLabelColor,
      cScaleLabel5: sectionLabelColor,
      cScaleLabel6: sectionLabelColor,
      cScaleLabel7: sectionLabelColor,
      cScaleLabel8: sectionLabelColor,
      cScaleLabel9: sectionLabelColor,
      cScaleLabel10: sectionLabelColor,
      cScaleLabel11: sectionLabelColor
    },
    themeCSS: `
      svg {
        font-family: ${uiFont};
        -webkit-font-smoothing: antialiased;
      }
      .node rect, .node polygon, .node circle, .node ellipse, .node path {
        stroke-width: 1.4px;
      }
      [aria-roledescription="flowchart-v2"] .node rect,
      .flowchart .node rect,
      .statediagram-state rect {
        rx: 8px;
        ry: 8px;
      }
      .cluster rect {
        rx: 10px !important;
        ry: 10px !important;
        stroke-width: 1.2px !important;
        stroke-dasharray: 4 3;
      }
      /* Clean ER & Class diagram tables — crisp hairline borders, no double/rounded row lines */
      [aria-roledescription="er"] .er.entityBox,
      [aria-roledescription="er"] .entityBox {
        rx: 6px;
        ry: 6px;
        stroke-width: 1.2px !important;
      }
      [aria-roledescription="er"] .er.attributeBoxOdd,
      [aria-roledescription="er"] .er.attributeBoxEven,
      [aria-roledescription="er"] rect.attributeBoxOdd,
      [aria-roledescription="er"] rect.attributeBoxEven {
        rx: 0 !important;
        ry: 0 !important;
        stroke-width: 0.75px !important;
        stroke-opacity: 0.35 !important;
      }
      [aria-roledescription="er"] line,
      [aria-roledescription="class"] .divider,
      [aria-roledescription="class"] line {
        stroke-width: 0.85px !important;
        stroke-opacity: 0.4 !important;
      }
      .cluster-label,
      .cluster-label text,
      .cluster-label tspan,
      .cluster-label span,
      .cluster-label p,
      .cluster-label div {
        font-family: ${uiFont} !important;
        font-weight: 600 !important;
        font-size: 12.5px !important;
        line-height: 1.35 !important;
        letter-spacing: 0.015em !important;
        fill: ${inkText} !important;
        color: ${inkText} !important;
        margin: 0 !important;
      }
      text.titleText,
      .flowchartTitleText,
      .diagramTitle,
      .pieTitleText,
      g.title text {
        font-family: ${uiFont} !important;
        font-size: 15px !important;
        font-weight: 700 !important;
        letter-spacing: -0.01em !important;
        fill: ${inkText} !important;
        color: ${inkText} !important;
      }
      .node .label text, .nodeLabel, .actor text, text.actor {
        font-family: ${uiFont};
        font-weight: 500;
        line-height: 1.35;
      }
      .messageText, .loopText, .labelText, .sectionTitle, .relationshipLabel {
        font-family: ${uiFont} !important;
        font-weight: 500 !important;
        fill: ${inkText} !important;
        color: ${inkText} !important;
      }
      .edgePath .path, .flowchart-link {
        stroke-width: 1.65px !important;
      }
      .edgeLabel rect,
      .edgeLabel .labelBkg {
        fill: ${edgeLabelBg} !important;
        background-color: ${edgeLabelBg} !important;
        stroke: ${nodeBorder};
        stroke-width: 0.75px;
        stroke-opacity: 0.45;
        rx: 5px;
        ry: 5px;
        opacity: 1 !important;
      }
      .edgeLabel,
      .edgeLabel text,
      .edgeLabel tspan,
      .edgeLabel span,
      .edgeLabel p,
      .edgeLabel div {
        font-family: ${uiFont} !important;
        font-size: 12px !important;
        font-weight: 600 !important;
        line-height: 1.3 !important;
        fill: ${inkText} !important;
        color: ${inkText} !important;
        margin: 0 !important;
      }
      .actor rect {
        rx: 7px;
        ry: 7px;
        stroke-width: 1.5px;
      }
      .note {
        rx: 7px;
        ry: 7px;
      }
      /* Crisp high-contrast UI typography for mindmap & timeline */
      [aria-roledescription="mindmap"] text,
      [aria-roledescription="mindmap"] tspan,
      [aria-roledescription="mindmap"] .mindmap-node text,
      [aria-roledescription="mindmap"] .mindmap-node tspan,
      [aria-roledescription="mindmap"] foreignObject,
      [aria-roledescription="mindmap"] foreignObject div,
      [aria-roledescription="mindmap"] foreignObject span,
      [aria-roledescription="mindmap"] foreignObject p,
      [aria-roledescription="timeline"] text,
      [aria-roledescription="timeline"] tspan,
      [aria-roledescription="timeline"] foreignObject,
      [aria-roledescription="timeline"] foreignObject div,
      [aria-roledescription="timeline"] foreignObject span,
      [aria-roledescription="timeline"] foreignObject p {
        font-family: ${uiFont} !important;
        fill: ${sectionLabelColor} !important;
        color: ${sectionLabelColor} !important;
        font-weight: 500 !important;
      }
      [aria-roledescription="mindmap"] .section-root text,
      [aria-roledescription="mindmap"] .section-root tspan,
      [aria-roledescription="timeline"] .timeline-node text,
      [aria-roledescription="timeline"] .timeline-node tspan {
        font-weight: 600 !important;
      }
      [aria-roledescription="mindmap"] .edge {
        stroke-width: 1.75px !important;
        stroke-opacity: 0.72 !important;
      }
    `
  })
  mermaidInitializedVersion = mermaidThemeVersion
}

async function getMermaid(): Promise<any> {
  if (!mermaidInstance) {
    mermaidModulePromise ??= import('mermaid').then((mod) => mod.default)
    mermaidInstance = await mermaidModulePromise
  }
  if (mermaidInitializedVersion !== mermaidThemeVersion) {
    initializeMermaid(mermaidInstance)
  }
  return mermaidInstance
}

export function clearMermaidCache(): void {
  mermaidSvgCache.clear()
  mermaidThemeVersion++
  if (mermaidInstance) {
    initializeMermaid(mermaidInstance)
  }
  for (const view of activeEditorViews) {
    if (!view.state) continue
    try {
      view.dispatch({ effects: refreshMermaidEffect.of(null) })
    } catch {
      // view may have been destroyed
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('theme-changed', clearMermaidCache)
  const cleanupStrayMermaid = () => {
    document.querySelectorAll('body > [id^="dmermaid"], body > svg[id^="mermaid-"]').forEach((el) => {
      el.remove()
    })
  }
  cleanupStrayMermaid()
  window.addEventListener('load', cleanupStrayMermaid)
}

const EDIT_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>'
const COPY_IMAGE_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>'
const COPY_SYNTAX_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>'
const CHECK_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block"><polyline points="20 6 9 17 4 12"></polyline></svg>'

// Shared ResizeObserver across all Mermaid widgets (avoids N observers & N rAF loops on pane resize)
const resizeTargetToContent = new WeakMap<Element, HTMLElement>()
const dirtyFitContainers = new Set<HTMLElement>()
let sharedResizeObserver: ResizeObserver | null = null
let sharedResizeRaf: number | null = null

function observeMermaidResize(scrollWrap: HTMLElement, contentDiv: HTMLElement): void {
  if (typeof ResizeObserver === 'undefined') return
  if (!sharedResizeObserver) {
    sharedResizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const content = resizeTargetToContent.get(entry.target)
        if (content) dirtyFitContainers.add(content)
      }
      if (sharedResizeRaf !== null) return
      sharedResizeRaf = requestAnimationFrame(() => {
        sharedResizeRaf = null
        const batch = Array.from(dirtyFitContainers)
        dirtyFitContainers.clear()
        for (const el of batch) {
          if (el.isConnected) applyMermaidFit(el)
        }
      })
    })
  }
  resizeTargetToContent.set(scrollWrap, contentDiv)
  sharedResizeObserver.observe(scrollWrap)
}

function unobserveMermaidResize(scrollWrap: HTMLElement | null): void {
  if (!scrollWrap || !sharedResizeObserver) return
  sharedResizeObserver.unobserve(scrollWrap)
  resizeTargetToContent.delete(scrollWrap)
}

// Shared IntersectionObserver for lazy-rendering offscreen Mermaid diagrams
const pendingVisibilityRenders = new Map<Element, () => void>()
let sharedVisibilityObserver: IntersectionObserver | null = null
let beforePrintListenerRegistered = false

function flushPendingMermaidRenders(): void {
  if (pendingVisibilityRenders.size === 0) return
  const entries = Array.from(pendingVisibilityRenders.entries())
  pendingVisibilityRenders.clear()
  for (const [el, trigger] of entries) {
    sharedVisibilityObserver?.unobserve(el)
    if (el.isConnected) trigger()
  }
}

function observeMermaidVisibility(wrap: HTMLElement, triggerRender: () => void): void {
  if (typeof IntersectionObserver === 'undefined') {
    triggerRender()
    return
  }
  if (!sharedVisibilityObserver) {
    sharedVisibilityObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const trigger = pendingVisibilityRenders.get(entry.target)
          if (trigger) {
            pendingVisibilityRenders.delete(entry.target)
            sharedVisibilityObserver?.unobserve(entry.target)
            trigger()
          }
        }
      },
      { rootMargin: '400px 0px' }
    )
  }
  if (!beforePrintListenerRegistered && typeof window !== 'undefined') {
    beforePrintListenerRegistered = true
    window.addEventListener('beforeprint', flushPendingMermaidRenders)
  }
  pendingVisibilityRenders.set(wrap, triggerRender)
  sharedVisibilityObserver.observe(wrap)
}

function unobserveMermaidVisibility(wrap: HTMLElement): void {
  if (pendingVisibilityRenders.has(wrap)) {
    pendingVisibilityRenders.delete(wrap)
    sharedVisibilityObserver?.unobserve(wrap)
  }
}

function createActionButton(
  tooltip: string,
  iconSvg: string,
  onClick: (e: MouseEvent, btn: HTMLButtonElement) => void
): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'mermaid-edit-btn'
  btn.setAttribute('data-lumina-tooltip', tooltip)
  btn.setAttribute('aria-label', tooltip)
  btn.innerHTML = iconSvg
  btn.addEventListener('click', (e) => onClick(e, btn))
  return btn
}

function flashButtonSuccess(btn: HTMLButtonElement, defaultIconSvg: string): void {
  const tracked = btn as HTMLButtonElement & { _resetTimer?: ReturnType<typeof setTimeout> | null }
  if (tracked._resetTimer) clearTimeout(tracked._resetTimer)
  btn.innerHTML = CHECK_ICON_SVG
  btn.style.color = '#4ade80'
  btn.style.borderColor = '#4ade80'
  tracked._resetTimer = setTimeout(() => {
    tracked._resetTimer = null
    btn.innerHTML = defaultIconSvg
    btn.style.color = ''
    btn.style.borderColor = ''
  }, 1500)
}

export function getLiveRenderDebounceMs(code: string): number {
  const len = code.length
  const lineCount = code.split('\n').length
  if (len <= 400 && lineCount <= 18) return 80
  if (len <= 1400 && lineCount <= 45) return 180
  if (len <= 3200 && lineCount <= 90) return 300
  return 440
}

function formatLiveSyntaxStatus(err: unknown): string {
  const msg = String((err as any)?.message || err || '')
  const lineMatch = msg.match(/\bline\s+(\d+)\b/i)
  return lineMatch ? `Syntax incomplete (line ${lineMatch[1]})…` : 'Syntax incomplete…'
}

class MermaidWidget extends WidgetType {
  code: string
  themeVersion: number
  isLivePreview: boolean

  constructor(code: string, isLivePreview = false) {
    super()
    this.code = code
    this.themeVersion = mermaidThemeVersion
    this.isLivePreview = isLivePreview
  }

  get estimatedHeight(): number {
    return 200
  }

  eq(other: MermaidWidget): boolean {
    return (
      other.code === this.code &&
      other.themeVersion === this.themeVersion &&
      other.isLivePreview === this.isLivePreview
    )
  }

  updateDOM(dom: HTMLElement): boolean {
    // Reuse DOM in live-preview mode so typing never unmounts/flashes the diagram
    if (!this.isLivePreview || !dom.classList.contains('is-live-preview')) {
      return false
    }
    const nextHash = hashMermaidCode(this.code)
    const prevHash = dom.dataset.codeHash
    const prevTheme = dom.dataset.themeVersion
    if (prevHash === nextHash && prevTheme === String(this.themeVersion)) {
      return true
    }
    dom.dataset.codeHash = nextHash
    dom.dataset.themeVersion = String(this.themeVersion)
    widgetCodeMap.set(dom, this.code)

    const contentDiv = dom.querySelector('.mermaid-content') as HTMLElement | null
    const statusEl = dom.querySelector('.mermaid-live-status') as HTMLElement | null
    if (!contentDiv) return false

    const trackedDom = dom as HTMLElement & {
      _liveDebounceTimer?: ReturnType<typeof setTimeout> | null
      _liveIdleId?: number | null
    }
    if (trackedDom._liveDebounceTimer) {
      clearTimeout(trackedDom._liveDebounceTimer)
      trackedDom._liveDebounceTimer = null
    }
    if (trackedDom._liveIdleId != null && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(trackedDom._liveIdleId)
      trackedDom._liveIdleId = null
    }

    const codeToRender = this.code
    const cachedSvg = getCachedMermaidSvg(codeToRender)
    if (cachedSvg) {
      swapMermaidSvgWithoutShake(contentDiv, cachedSvg)
      if (statusEl) statusEl.textContent = ''
      return true
    }

    const delay = getLiveRenderDebounceMs(codeToRender)
    if (statusEl && delay >= 180 && !statusEl.textContent) {
      statusEl.textContent = 'Updating…'
    }

    const scheduleRender = () => {
      const id = `mermaid-live-${mermaidIdCounter++}`
      renderMermaidToElement(contentDiv, codeToRender, id, false, {
        livePreview: true,
        statusEl
      })
    }

    trackedDom._liveDebounceTimer = setTimeout(() => {
      trackedDom._liveDebounceTimer = null
      // For medium/large diagrams, let the browser finish painting the keystroke before layout/SVG work
      if (codeToRender.length > 600 && typeof requestIdleCallback === 'function') {
        trackedDom._liveIdleId = requestIdleCallback(
          () => {
            trackedDom._liveIdleId = null
            scheduleRender()
          },
          { timeout: 120 }
        )
      } else {
        scheduleRender()
      }
    }, delay)

    return true
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div') as HTMLElement & {
      _scrollWrap?: HTMLElement | null
      _liveDebounceTimer?: ReturnType<typeof setTimeout> | null
      _liveIdleId?: number | null
    }
    wrap.className = this.isLivePreview ? 'cm-mermaid-widget is-live-preview' : 'cm-mermaid-widget'
    wrap.dataset.codeHash = hashMermaidCode(this.code)
    wrap.dataset.themeVersion = String(this.themeVersion)
    widgetCodeMap.set(wrap, this.code)

    wrap.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement | null)?.closest('.mermaid-edit-btn')) return
      e.stopPropagation()
    })

    const header = document.createElement('div')
    header.className = 'mermaid-widget-header'
    header.setAttribute('contenteditable', 'false')

    const leftMeta = document.createElement('div')
    leftMeta.style.display = 'flex'
    leftMeta.style.alignItems = 'center'
    leftMeta.style.gap = '8px'

    const langLabel = document.createElement('span')
    langLabel.className = 'mermaid-widget-lang-label'
    langLabel.textContent = this.isLivePreview ? 'MERMAID · LIVE PREVIEW' : 'MERMAID'
    leftMeta.appendChild(langLabel)

    let liveStatusEl: HTMLElement | null = null
    if (this.isLivePreview) {
      liveStatusEl = document.createElement('span')
      liveStatusEl.className = 'mermaid-live-status'
      leftMeta.appendChild(liveStatusEl)
    }

    header.appendChild(leftMeta)

    const actionsWrap = document.createElement('div')
    actionsWrap.style.display = 'flex'
    actionsWrap.style.alignItems = 'center'
    actionsWrap.style.gap = '6px'

    if (!view.state.readOnly && !this.isLivePreview) {
      const editBtn = createActionButton('Edit Code', EDIT_ICON_SVG, (e) => {
        if (view.state.readOnly) return
        e.preventDefault()
        e.stopPropagation()
        const pos = view.posAtDOM(wrap)
        if (pos !== null) {
          const tree = syntaxTree(view.state)
          const node = tree.resolveInner(pos, 1)
          let fenced: any = node
          while (fenced && fenced.name !== 'FencedCode') {
            fenced = fenced.parent
          }
          const from = fenced ? fenced.from : pos
          const targetPos = Math.min(from + '```mermaid\n'.length, view.state.doc.length)
          view.dispatch({
            effects: setEditingMermaid.of(from),
            selection: { anchor: targetPos },
            scrollIntoView: true
          })
          view.focus()
        }
      })
      actionsWrap.appendChild(editBtn)
    }

    const copySyntaxBtn = createActionButton('Copy Code', COPY_SYNTAX_ICON_SVG, async (e, btn) => {
      e.preventDefault()
      e.stopPropagation()
      try {
        const latestCode = widgetCodeMap.get(wrap) ?? this.code
        const codeText = latestCode ? latestCode.trim() : ''
        await navigator.clipboard.writeText(codeText)
        flashButtonSuccess(btn, COPY_SYNTAX_ICON_SVG)
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: { message: 'Mermaid syntax copied to clipboard', type: 'success' }
          })
        )
      } catch (err) {
        console.error('Failed to copy mermaid syntax', err)
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: { message: 'Failed to copy syntax', type: 'error' }
          })
        )
      }
    })
    actionsWrap.appendChild(copySyntaxBtn)

    const copyImageBtn = createActionButton('Copy as Image', COPY_IMAGE_ICON_SVG, async (e, btn) => {
      e.preventDefault()
      e.stopPropagation()
      const svgEl = (wrap.querySelector('.mermaid-scroll-wrap svg') || wrap.querySelector('svg')) as SVGSVGElement | null
      if (svgEl) {
        try {
          await copyMermaidAsImage(svgEl)
          flashButtonSuccess(btn, COPY_IMAGE_ICON_SVG)
        } catch (err) {
          console.error('Failed to copy mermaid image', err)
        }
      }
    })
    actionsWrap.appendChild(copyImageBtn)

    // 1-click conversion from Note Mermaid block into a live interactive `.canvas` diagram
    const openInCanvasBtn = createActionButton(
      'Open in Brinsharp Canvas',
      OPEN_CANVAS_ICON_SVG,
      async (e, btn) => {
        e.preventDefault()
        e.stopPropagation()
        const latestCode = widgetCodeMap.get(wrap) ?? this.code
        const res = await openMermaidInCanvas(latestCode)
        if (res.success) {
          flashButtonSuccess(btn, OPEN_CANVAS_ICON_SVG)
        }
      }
    )
    actionsWrap.appendChild(openInCanvasBtn)

    header.appendChild(actionsWrap)
    wrap.appendChild(header)

    const bodyWrap = document.createElement('div')
    bodyWrap.className = 'mermaid-widget-body'
    bodyWrap.removeAttribute('title')

    bodyWrap.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const svg = bodyWrap.querySelector('svg')
      if (svg) {
        const latestCode = widgetCodeMap.get(wrap) ?? this.code
        openMermaidLightbox(svg, latestCode)
      }
    })

    const scrollWrap = document.createElement('div')
    scrollWrap.className = 'mermaid-scroll-wrap'
    wrap._scrollWrap = scrollWrap

    const contentDiv = document.createElement('div')
    contentDiv.className = 'mermaid-content'

    const cachedSvg = getCachedMermaidSvg(this.code)
    if (cachedSvg) {
      contentDiv.innerHTML = cachedSvg
      scheduleMermaidFit(contentDiv)
      scheduleEditorMeasure()
    } else if (this.isLivePreview) {
      const id = `mermaid-${mermaidIdCounter++}`
      renderMermaidToElement(contentDiv, this.code, id, false, {
        livePreview: true,
        statusEl: liveStatusEl
      })
    } else {
      const codeSnapshot = this.code
      observeMermaidVisibility(wrap, () => {
        const id = `mermaid-${mermaidIdCounter++}`
        renderMermaidToElement(contentDiv, codeSnapshot, id, false, {
          livePreview: false,
          statusEl: null
        })
      })
    }

    scrollWrap.appendChild(contentDiv)
    bodyWrap.appendChild(scrollWrap)
    wrap.appendChild(bodyWrap)

    // Share one ResizeObserver across all widgets so pane resizes stay smooth with many diagrams.
    observeMermaidResize(scrollWrap, contentDiv)

    if (cachedSvg) {
      scheduleMermaidFit(contentDiv)
    }
    return wrap
  }

  destroy(
    dom: HTMLElement & {
      _scrollWrap?: HTMLElement | null
      _liveDebounceTimer?: ReturnType<typeof setTimeout> | null
      _liveIdleId?: number | null
    }
  ): void {
    if (dom._liveDebounceTimer) {
      clearTimeout(dom._liveDebounceTimer)
      dom._liveDebounceTimer = null
    }
    if (dom._liveIdleId != null && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(dom._liveIdleId)
      dom._liveIdleId = null
    }
    unobserveMermaidVisibility(dom)
    if (dom._scrollWrap) {
      unobserveMermaidResize(dom._scrollWrap)
      dom._scrollWrap = null
    }
  }
}

let mermaidRenderQueue = Promise.resolve()
let pendingMermaidRenders = 0

/**
 * Scales the rendered SVG to fill the available space of its `.mermaid-scroll-wrap`
 * container, preserving aspect ratio and centering via the container's flexbox.
 *
 * The natural size is read from the viewBox (stable), never from the live rendered
 * size, so applying the size cannot feed back into the measurement and loop.
 */
export function applyMermaidFit(container: HTMLElement): void {
  const svg = container.querySelector('svg')
  if (!svg) return
  // Never size the loading spinner (also an <svg>) as if it were a diagram.
  if (svg.closest('.mermaid-loading')) return

  const wrap = container.closest('.mermaid-scroll-wrap') as HTMLElement | null
  if (!wrap) return

  const natural = getMermaidNaturalSize(svg as SVGSVGElement)
  if (!natural) return

  let padX = Number(wrap.dataset.padX)
  if (!Number.isFinite(padX)) {
    const style = getComputedStyle(wrap)
    padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
    wrap.dataset.padX = String(padX)
  }
  const roleDesc = (svg.getAttribute('aria-roledescription') || '').toLowerCase()
  const isMindmapOrTimeline =
    roleDesc === 'mindmap' ||
    roleDesc === 'timeline' ||
    roleDesc === 'gantt' ||
    Boolean(svg.querySelector('.mindmap-node, .section-root, .timeline-node, .taskWrapper, .grid .tick'))

  const isLargeDiagram = natural.width > 950 || natural.height > 560 || isMindmapOrTimeline
  const innerWidth = Math.max(240, wrap.clientWidth - padX)
  const availWidth = Math.min(innerWidth, isLargeDiagram ? 1120 : 960)
  const maxInlineHeight = isLargeDiagram ? 520 : 420
  // Keep a readable minimum scale so large flowcharts/ER/sequence diagrams never shrink into
  // microscopic unreadable text; oversized diagrams scroll smoothly inside `.mermaid-scroll-wrap`.
  const minReadableScale = isMindmapOrTimeline ? 0.78 : 0.62

  const fit = computeMermaidFit(
    natural.width,
    natural.height,
    availWidth,
    maxInlineHeight,
    1.0,
    minReadableScale
  )
  if (!fit) return

  const overflowsContainer = fit.width > innerWidth + 4 || fit.height > maxInlineHeight + 4
  const nextW = `${Math.round(fit.width)}px`
  const nextH = `${Math.round(fit.height)}px`
  wrap.classList.toggle('is-rich-diagram', isMindmapOrTimeline)
  wrap.classList.toggle('is-large-diagram', overflowsContainer || isLargeDiagram)

  if (svg.style.width === nextW && svg.style.height === nextH) return

  const prevHeight = wrap.offsetHeight
  svg.style.maxWidth = overflowsContainer || isLargeDiagram ? 'none' : '100%'
  svg.style.maxHeight = overflowsContainer ? 'none' : `${maxInlineHeight}px`
  svg.style.width = nextW
  svg.style.height = nextH
  if (Math.abs(wrap.offsetHeight - prevHeight) > 2) {
    scheduleEditorMeasure()
  }
}

let pendingEditorMeasureRaf: number | null = null
function scheduleEditorMeasure(): void {
  if (activeEditorViews.size === 0) return
  if (typeof requestAnimationFrame !== 'function') {
    activeEditorViews.forEach((v) => v.requestMeasure())
    return
  }
  if (pendingEditorMeasureRaf !== null) return
  pendingEditorMeasureRaf = requestAnimationFrame(() => {
    pendingEditorMeasureRaf = null
    activeEditorViews.forEach((v) => v.requestMeasure())
  })
}

/**
 * Defers a fit to the next frame so the container has laid out (and, for cached
 * renders injected before attachment, has non-zero dimensions).
 */
export function scheduleMermaidFit(container: HTMLElement): void {
  if (typeof requestAnimationFrame !== 'function') {
    applyMermaidFit(container)
    return
  }
  requestAnimationFrame(() => {
    applyMermaidFit(container)
    // Fonts / async layout can shift intrinsic metrics slightly; settle once more.
    requestAnimationFrame(() => applyMermaidFit(container))
  })
}

export interface MermaidRenderOptions {
  livePreview?: boolean
  statusEl?: HTMLElement | null
}

let mermaidRenderSeq = 0

/**
 * Swaps the rendered SVG into `container` and applies the fitted dimensions
 * synchronously in the same paint frame so the diagram never flashes at raw
 * natural size or shakes vertically during live typing.
 */
function swapMermaidSvgWithoutShake(container: HTMLElement, svgMarkup: string): void {
  const wrap = container.closest('.mermaid-scroll-wrap') as HTMLElement | null
  const isLive = Boolean(container.closest('.cm-mermaid-widget.is-live-preview'))
  const prevScrollLeft = wrap ? wrap.scrollLeft : 0
  const prevScrollTop = wrap ? wrap.scrollTop : 0
  const prevHeight = wrap ? wrap.offsetHeight : 0
  if (isLive && wrap && prevHeight > 0) {
    wrap.style.minHeight = `${prevHeight}px`
  }
  container.innerHTML = svgMarkup
  applyMermaidFit(container)
  if (wrap && (prevScrollLeft > 0 || prevScrollTop > 0)) {
    wrap.scrollLeft = prevScrollLeft
    wrap.scrollTop = prevScrollTop
  }
  if (isLive && wrap) {
    // Release locked minHeight on next frame once fitted SVG has settled cleanly
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        applyMermaidFit(container)
        wrap.style.minHeight = ''
        if (prevScrollLeft > 0 || prevScrollTop > 0) {
          wrap.scrollLeft = prevScrollLeft
          wrap.scrollTop = prevScrollTop
        }
        if (Math.abs(wrap.offsetHeight - prevHeight) > 2) {
          scheduleEditorMeasure()
        }
      })
    } else {
      wrap.style.minHeight = ''
      if (Math.abs(wrap.offsetHeight - prevHeight) > 2) {
        scheduleEditorMeasure()
      }
    }
  } else {
    scheduleEditorMeasure()
    scheduleMermaidFit(container)
  }
}

export function renderMermaidToElement(
  container: HTMLElement,
  code: string,
  uniqueId: string,
  isRetry = false,
  options: MermaidRenderOptions = {}
): void {
  const { livePreview = false, statusEl = null } = options
  const myGen = String(++mermaidRenderSeq)
  container.dataset.renderGen = myGen

  // Fast path: if already cached, apply immediately and never re-render (prevents scroll reload)
  const cachedSvg = getCachedMermaidSvg(code)
  if (cachedSvg) {
    swapMermaidSvgWithoutShake(container, cachedSvg)
    if (statusEl) statusEl.textContent = ''
    return
  }

  // Only show a lightweight shimmer if rendering takes >140ms AND there is no existing SVG yet
  // (avoids heavy PulseLoader flashes on fast diagrams and keeps live preview flicker-free).
  let loadingTimer: ReturnType<typeof setTimeout> | null = null
  const hasExistingSvg = Boolean(container.querySelector('svg:not(.mermaid-loading svg)'))
  if (!hasExistingSvg && typeof setTimeout === 'function') {
    loadingTimer = setTimeout(() => {
      if (container.dataset.renderGen !== myGen) return
      if (!container.querySelector('svg')) {
        container.innerHTML = '<div class="mermaid-loading-shimmer" aria-label="Rendering diagram"></div>'
      }
    }, 140)
  }

  // Chain into sequential queue so concurrent diagrams never collide on temporary DOM elements
  pendingMermaidRenders++
  mermaidRenderQueue = mermaidRenderQueue
    .then(async () => {
      pendingMermaidRenders = Math.max(0, pendingMermaidRenders - 1)
      // Skip superseded renders queued during rapid live typing
      if (container.dataset.renderGen !== myGen) {
        if (loadingTimer) clearTimeout(loadingTimer)
        return
      }

      // Re-check cache in case a previous queued render produced the SVG for this code
      const alreadyCached = getCachedMermaidSvg(code)
      if (alreadyCached) {
        if (loadingTimer) clearTimeout(loadingTimer)
        swapMermaidSvgWithoutShake(container, alreadyCached)
        if (statusEl) statusEl.textContent = ''
        return
      }

      try {
        const mermaid = await getMermaid()
        if (container.dataset.renderGen !== myGen) {
          if (loadingTimer) clearTimeout(loadingTimer)
          return
        }

        let scratchHost: HTMLDivElement | null = null
        let svg = ''
        const needsSizedHost = /^\s*(?:%%\{[\s\S]*?\}%%\s*)*(?:gantt|journey|timeline)\b/im.test(code)
        try {
          // Provide a sized offscreen container so layout-width-dependent diagrams
          // (like Mermaid v11 `gantt`) never measure 0px width and render blank.
          if (needsSizedHost && typeof document !== 'undefined' && document.body) {
            scratchHost = document.createElement('div')
            scratchHost.style.cssText =
              'position:fixed;left:-10000px;top:0;width:820px;visibility:hidden;pointer-events:none;'
            document.body.appendChild(scratchHost)
          }
          const rendered = (scratchHost
            ? await mermaid.render(uniqueId, code, scratchHost)
            : await mermaid.render(uniqueId, code)) as { svg: string }
          svg = rendered.svg
        } finally {
          scratchHost?.remove()
        }
        if (loadingTimer) clearTimeout(loadingTimer)

        setCachedMermaidSvg(code, svg)
        if (container.dataset.renderGen === myGen) {
          swapMermaidSvgWithoutShake(container, svg)
          if (statusEl) statusEl.textContent = ''
        }

        // If CodeMirror updated or replaced the widget DOM node while asynchronous rendering was in flight,
        // also populate any matching active widget(s) in the document via compact code hash.
        const codeHash = hashMermaidCode(code)
        document.querySelectorAll<HTMLElement>(
          `.cm-mermaid-widget[data-code-hash="${codeHash}"] .mermaid-content`
        ).forEach((el) => {
          if (el !== container) {
            swapMermaidSvgWithoutShake(el, svg)
          }
        })
      } catch (err: any) {
        if (loadingTimer) clearTimeout(loadingTimer)
        // If transient DOM race occurred (e.g. firstChild on null), retry once cleanly
        if (!isRetry && (err?.message?.includes('firstChild') || err?.message?.includes('null'))) {
          const tempDiv = document.getElementById(`d${uniqueId}`)
          if (tempDiv && tempDiv !== container && !container.contains(tempDiv)) {
            tempDiv.remove()
          }
          const straySvg = document.body.querySelector(`:scope > #${uniqueId}, :scope > svg#${uniqueId}`)
          straySvg?.remove()
          return new Promise<void>((resolve) => {
            setTimeout(() => {
              renderMermaidToElement(container, code, uniqueId, true, options)
              resolve()
            }, 40)
          })
        }
        if (container.dataset.renderGen !== myGen) return
        // In live preview mode, keep the last valid SVG visible while the user is mid-edit
        if (livePreview && container.querySelector('svg')) {
          if (statusEl) statusEl.textContent = formatLiveSyntaxStatus(err)
          return
        }
        if (livePreview) {
          if (statusEl) statusEl.textContent = formatLiveSyntaxStatus(err)
          container.innerHTML = `<div class="mermaid-live-placeholder">${formatLiveSyntaxStatus(err)}</div>`
          return
        }
        if (statusEl) statusEl.textContent = ''
        container.innerHTML = `<div class="mermaid-error"><strong>Mermaid Syntax Error</strong>\n${err?.message || err}</div>`
      } finally {
        if (loadingTimer) clearTimeout(loadingTimer)
        // Clean up Mermaid's temporary scratch container from body without touching the rendered diagram
        const tempDiv = document.getElementById(`d${uniqueId}`)
        if (tempDiv && tempDiv !== container && !container.contains(tempDiv)) {
          tempDiv.remove()
        }
        // If Mermaid left a stray element directly under body, remove only that direct child
        const strayBodySvg = document.body.querySelector(`:scope > #${uniqueId}, :scope > svg#${uniqueId}`)
        strayBodySvg?.remove()
        // When multiple diagrams are queued, yield one frame so typing & scrolling stay at 60fps
        if (pendingMermaidRenders > 0 && typeof requestAnimationFrame === 'function') {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        }
      }
    })
    .catch((err) => {
      if (loadingTimer) clearTimeout(loadingTimer)
      console.error('[Mermaid] Queue execution error:', err)
    })
}

export const refreshMermaidEffect = StateEffect.define<null>()

const mermaidTreeWatcher = ViewPlugin.fromClass(
  class {
    view: EditorView
    _idleHandle: number | null
    _destroyed: boolean

    constructor(view: EditorView) {
      this.view = view
      this._idleHandle = null
      this._destroyed = false
      activeEditorViews.add(view)
      this._check(view.state)
    }

    update(update: any) {
      if (update.docChanged || update.viewportChanged) {
        this._check(update.state)
      }
    }

    destroy() {
      this._destroyed = true
      activeEditorViews.delete(this.view)
      if (this._idleHandle !== null) {
        cancelAnimationFrame(this._idleHandle)
        this._idleHandle = null
      }
    }

    _check(state: any) {
      const tree = syntaxTree(state)
      if (tree.length < state.doc.length) {
        if (this._idleHandle !== null) return
        this._idleHandle = requestAnimationFrame(() => {
          this._idleHandle = null
          if (this._destroyed) return
          const ensured = ensureSyntaxTree(this.view.state, this.view.state.doc.length, 150)
          if (ensured) {
            this.view.dispatch({ effects: refreshMermaidEffect.of(null) })
          } else {
            this._check(this.view.state)
          }
        })
      }
    }
  }
)

function getActiveFencedCodeFrom(state: any): number {
  const tree = syntaxTree(state)
  const sel = state.selection.main
  for (const pos of [sel.from, sel.to]) {
    let node: any = tree.resolveInner(pos, -1)
    while (node) {
      if (node.name === 'FencedCode') return node.from
      node = node.parent
    }
    node = tree.resolveInner(pos, 1)
    while (node) {
      if (node.name === 'FencedCode') return node.from
      node = node.parent
    }
  }
  return -1
}

function buildMermaidDecorations(state: any) {
  const doc = state.doc
  let hasMermaid = false
  for (let i = 1; i <= doc.lines; i++) {
    if (doc.line(i).text.toLowerCase().includes('mermaid')) {
      hasMermaid = true
      break
    }
  }
  if (!hasMermaid) return Decoration.none

  // Pre-warm Mermaid chunk once in the background as soon as a note contains a mermaid block
  if (!mermaidModulePromise && !mermaidInstance) {
    void getMermaid().catch(() => {})
  }

  const widgets: any[] = []
  // Use the live syntaxTree without blocking the main thread (mermaidTreeWatcher fills gaps async)
  const tree = syntaxTree(state)
  const editingPos = state.field(editingMermaidField, false)
  const sel = state.selection.main

  tree.iterate({
    enter(node: any) {
      if (node.name === 'FencedCode') {
        const text = state.sliceDoc(node.from, node.to)
        const lines = text.split(/\r?\n/)
        const firstLine = (lines[0] || '').trim()
        if (/^(`{3,}|~{3,})\s*mermaid\b/i.test(firstLine)) {
          const lastLine = (lines[lines.length - 1] || '').trim()
          const hasClosingFence = lines.length >= 2 && /^(`{3,}|~{3,})\s*$/.test(lastLine)
          const codeLines = hasClosingFence ? lines.slice(1, -1) : lines.slice(1)
          const code = codeLines.join('\n').trim()

          const isExplicitSource = editingPos !== null && editingPos === node.from
          const isEditing = isExplicitSource || !hasClosingFence || !code

          if (isEditing) {
            // Exact unified source chrome matching Images Source & Links Source wrappers
            const startLine = doc.lineAt(node.from)
            const endLine = doc.lineAt(node.to)
            widgets.push(
              Decoration.widget({
                widget: new MermaidSourceBarWidget(node.from),
                side: -1,
                block: true
              }).range(startLine.from)
            )
            for (let ln = startLine.number; ln <= endLine.number; ln++) {
              widgets.push(mermaidSourceLineDeco.range(doc.line(ln).from))
            }
            // Live Preview below the fenced code block while editing
            if (code) {
              const previewDeco = Decoration.widget({
                widget: new MermaidWidget(code, true),
                side: 1,
                block: true
              })
              widgets.push(previewDeco.range(endLine.to))
            }
            return
          }

          if (code && hasClosingFence) {
            const deco = Decoration.replace({
              widget: new MermaidWidget(code, false),
              block: true
            })
            widgets.push(deco.range(node.from, node.to))
          }
        }
      }
    }
  })

  return Decoration.set(widgets, true)
}

const mermaidDecorationsField = StateField.define({
  create(state) {
    return buildMermaidDecorations(state)
  },
  update(value, tr) {
    const prevEditing = tr.startState.field(editingMermaidField, false)
    const nextEditing = tr.state.field(editingMermaidField, false)
    const hasEffect = tr.effects.some(
      (e) =>
        e.is(setEditingMermaid) ||
        e.is(refreshMermaidEffect) ||
        e.is(treeGrowthEffect)
    )
    if (tr.docChanged || prevEditing !== nextEditing || hasEffect) {
      return buildMermaidDecorations(tr.state)
    }
    return value
  },
  provide: (f) => EditorView.decorations.from(f)
})

const mermaidEscapeKeymap = keymap.of([
  {
    key: 'Escape',
    run: (view) => exitMermaidSourceMode(view)
  }
])

export const mermaidWidgetExtension: Extension = [
  editingMermaidField,
  mermaidDecorationsField,
  mermaidTreeWatcher,
  mermaidEscapeKeymap
]

export default mermaidWidgetExtension
