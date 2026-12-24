/**
 * audioExtension.ts
 * Subtle inline audio/voice player widget for Markdown notes.
 * Keeps raw markdown hidden at all times and provides a rock-solid `Voice / Source` toggle.
 */
import { RangeSetBuilder } from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType
} from '@codemirror/view'
import { getCachedAssetUrl, resolveLocalAssetUrl } from './imageExtension'
import '../css/audioExtension.css'

const AUDIO_EXT_RE = /\.(ogg|mp3|wav|m4a|aac|opus|flac)$/i
const VOICE_WEBM_RE = /(?:^|\/)(?:voice|audio|telegram)[^/]*\.webm$/i
function isAudioAssetPath(rawPath: string): boolean {
  const clean = (rawPath || '').split('?')[0].split('#')[0].trim()
  return AUDIO_EXT_RE.test(clean) || VOICE_WEBM_RE.test(clean)
}
const AUDIO_LINE_RE = /(!?\[([^\]]*)\]\(([^)\n]+)\))|(!\[\[([^\]|]+)(?:\|[^\]]*)?\]\])/g

/** Produces a clean human label: strips `telegram-` prefix, URL encoding, and file extension. */
function formatAudioLabel(rawLabel: string, rawPath: string): string {
  let text = (rawLabel || rawPath.split('/').pop() || 'Voice Note').trim()
  try {
    text = decodeURIComponent(text)
  } catch {
    // Keep raw text
  }
  text = text
    .replace(/\.(ogg|mp3|wav|m4a|aac|opus|flac|webm)$/i, '')
    .replace(/^telegram[-_\s]*/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
  if (!text) return 'Voice Note'
  return text.charAt(0).toUpperCase() + text.slice(1)
}

class AudioWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly rawPath: string,
    readonly rawMarkdown: string,
    readonly from: number,
    readonly to: number
  ) {
    super()
  }

  eq(other: AudioWidget): boolean {
    return other.rawMarkdown === this.rawMarkdown && other.from === this.from && other.to === this.to
  }

  ignoreEvent(): boolean {
    return true
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-audio-widget'
    wrap.setAttribute('contenteditable', 'false')

    const topRow = document.createElement('div')
    topRow.className = 'cm-audio-top'

    const titleWrap = document.createElement('div')
    titleWrap.className = 'cm-audio-label'
    const icon = document.createElement('span')
    icon.className = 'cm-audio-icon'
    icon.textContent = '♪'
    const nameEl = document.createElement('span')
    nameEl.className = 'cm-audio-name'
    nameEl.textContent = formatAudioLabel(this.label, this.rawPath)
    titleWrap.appendChild(icon)
    titleWrap.appendChild(nameEl)

    const toggleBtn = document.createElement('button')
    toggleBtn.type = 'button'
    toggleBtn.className = 'cm-audio-mode-btn'
    toggleBtn.textContent = 'Source'
    toggleBtn.setAttribute('aria-label', 'Toggle voice source')
    topRow.appendChild(titleWrap)
    topRow.appendChild(toggleBtn)

    // Voice Player View
    const audio = document.createElement('audio')
    audio.className = 'cm-audio-player'
    audio.controls = true
    audio.preload = 'metadata'

    let decodedPath = this.rawPath.trim()
    try {
      decodedPath = decodeURIComponent(decodedPath)
    } catch {
      // Keep raw path
    }
    if (/^https?:\/\//i.test(decodedPath) || /^data:/i.test(decodedPath)) {
      audio.src = decodedPath
    } else {
      const cached = getCachedAssetUrl(decodedPath)
      if (cached) {
        audio.src = cached
      } else {
        void resolveLocalAssetUrl(decodedPath).then((url) => {
          if (url) audio.src = url
        })
      }
    }

    // Source View (hidden by default — only opened via toggle button)
    const sourceBox = document.createElement('div')
    sourceBox.className = 'cm-audio-source'
    sourceBox.style.display = 'none'
    const sourceInput = document.createElement('input')
    sourceInput.type = 'text'
    sourceInput.className = 'cm-audio-source-input'
    sourceInput.value = this.rawMarkdown
    sourceInput.spellcheck = false
    sourceBox.appendChild(sourceInput)

    let sourceOpen = false
    let ignoreBlur = false

    const commitSource = () => {
      const nextText = sourceInput.value.trim()
      if (nextText && nextText !== this.rawMarkdown) {
        const docLen = view.state.doc.length
        const from = Math.min(this.from, docLen)
        const to = Math.min(this.to, docLen)
        view.dispatch({ changes: { from, to, insert: nextText } })
      }
    }

    const setMode = (showSource: boolean) => {
      sourceOpen = showSource
      audio.style.display = showSource ? 'none' : 'block'
      sourceBox.style.display = showSource ? 'block' : 'none'
      toggleBtn.textContent = showSource ? 'Voice' : 'Source'
      toggleBtn.classList.toggle('is-active', showSource)
      wrap.classList.toggle('is-source', showSource)
      if (showSource) {
        requestAnimationFrame(() => sourceInput.focus())
      } else {
        commitSource()
      }
    }

    // Prevent input blur from firing before button click and flipping the mode right back
    toggleBtn.addEventListener('mousedown', (e) => {
      ignoreBlur = true
      e.preventDefault()
      e.stopPropagation()
    })

    toggleBtn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      ignoreBlur = false
      setMode(!sourceOpen)
    })

    sourceInput.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') {
        e.preventDefault()
        setMode(false)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        sourceInput.value = this.rawMarkdown
        setMode(false)
      }
    })

    sourceInput.addEventListener('blur', () => {
      if (ignoreBlur) {
        ignoreBlur = false
        return
      }
      if (sourceOpen) setMode(false)
    })

    wrap.appendChild(topRow)
    wrap.appendChild(audio)
    wrap.appendChild(sourceBox)
    return wrap
  }
}

function buildAudioDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const { doc } = view.state

  for (const { from, to } of view.visibleRanges) {
    let pos = from
    while (pos <= to) {
      const line = doc.lineAt(pos)
      AUDIO_LINE_RE.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = AUDIO_LINE_RE.exec(line.text)) !== null) {
        const rawPath = (m[3] || m[5] || '').trim()
        if (!isAudioAssetPath(rawPath)) continue

        const matchFrom = line.from + m.index
        const matchTo = matchFrom + m[0].length
        const label = (m[2] || m[5] || '').trim()
        builder.add(
          matchFrom,
          matchTo,
          Decoration.replace({
            widget: new AudioWidget(label, rawPath, m[0], matchFrom, matchTo)
          })
        )
      }
      if (line.to >= to) break
      pos = line.to + 1
    }
  }
  return builder.finish()
}

export const audioWidgetExtension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = buildAudioDecorations(view)
    }
    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildAudioDecorations(update.view)
      }
    }
  },
  { decorations: (v) => v.decorations }
)
