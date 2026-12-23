/**
 * audioExtension.ts
 * Lightweight inline audio player widget for Markdown notes (`.ogg`, `.mp3`, `.wav`, `.m4a`, `.aac`, `.opus`, `.flac`).
 * Renders `[name](.lumina/assets/voice.ogg)` and `![[voice.ogg]]` directly inside CodeMirror
 * using Lumina's existing local asset resolver (`resolveLocalAssetUrl` / `getCachedAssetUrl`).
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

const AUDIO_EXT_RE = /\.(ogg|mp3|wav|m4a|aac|opus|flac|webm)$/i
const AUDIO_LINE_RE = /(!?\[([^\]]*)\]\(([^)\n]+)\))|(!\[\[([^\]|]+)(?:\|[^\]]*)?\]\])/g

class AudioWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly rawPath: string
  ) {
    super()
  }

  eq(other: AudioWidget): boolean {
    return other.rawPath === this.rawPath && other.label === this.label
  }

  ignoreEvent(): boolean {
    return true
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-audio-widget'
    wrap.setAttribute('contenteditable', 'false')

    const header = document.createElement('div')
    header.className = 'cm-audio-label'
    const icon = document.createElement('span')
    icon.className = 'cm-audio-icon'
    icon.textContent = '♪'
    const nameEl = document.createElement('span')
    nameEl.className = 'cm-audio-name'
    let decodedLabel = this.label || this.rawPath.split('/').pop() || 'Audio'
    try {
      decodedLabel = decodeURIComponent(decodedLabel)
    } catch {
      // Keep original label
    }
    nameEl.textContent = decodedLabel
    header.appendChild(icon)
    header.appendChild(nameEl)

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

    wrap.appendChild(header)
    wrap.appendChild(audio)
    return wrap
  }
}

function buildAudioDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const { doc, selection } = view.state
  const sel = selection.main

  for (const { from, to } of view.visibleRanges) {
    let pos = from
    while (pos <= to) {
      const line = doc.lineAt(pos)
      AUDIO_LINE_RE.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = AUDIO_LINE_RE.exec(line.text)) !== null) {
        const rawPath = (m[3] || m[5] || '').trim()
        if (!AUDIO_EXT_RE.test(rawPath.split('?')[0])) continue

        const matchFrom = line.from + m.index
        const matchTo = matchFrom + m[0].length
        // Keep raw markdown editable while cursor is on the link
        if (sel.from <= matchTo && sel.to >= matchFrom) continue

        const label = (m[2] || m[5] || '').trim()
        builder.add(
          matchFrom,
          matchTo,
          Decoration.replace({ widget: new AudioWidget(label, rawPath) })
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
      if (update.docChanged || update.selectionSet || update.viewportChanged) {
        this.decorations = buildAudioDecorations(update.view)
      }
    }
  },
  { decorations: (v) => v.decorations }
)
