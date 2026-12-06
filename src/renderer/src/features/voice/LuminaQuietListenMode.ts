/**
 * LuminaQuietListenMode.ts - Isolated Silent-Listening & Conversational Note Capture
 *
 * Completely isolated controller for two-person / meeting silent-listening mode:
 * - Detects phrases like "Hey Lumina, keep quiet, we are speaking", "Just listen",
 *   "Stop, do not interrupt us, we are talking".
 * - Suppresses all spoken replies while silently buffering everything heard.
 * - Detects silent note-capture requests like "Hey Lumina, listen to us, open a note,
 *   write whatever we say" and streams cleaned-up transcript lines directly into a
 *   workspace note without interrupting.
 * - Resumes ONLY when explicitly invited ("okay continue Lumina", "You can continue Lumina",
 *   "What have you heard Lumina? Tell me Lumina").
 */

import { executeLuminaLiveTool } from './LuminaLiveWorkspaceTools'

export type QuietListenMode = 'off' | 'quiet' | 'quiet-note'

export type QuietListenIntent =
  | 'enter-quiet'
  | 'enter-quiet-note'
  | 'resume'
  | 'resume-summary'
  | null

export interface QuietListenState {
  mode: QuietListenMode
  targetNoteTitle: string | null
  bufferedLines: string[]
}

export const QUIET_LISTEN_LANGUAGE_RULE =
  'LANGUAGE & ACCURACY RULE: Always respond in the exact language the user is speaking (default strictly to English if uncertain or mixed). ' +
  'NEVER switch to Chinese or output Chinese characters unless the user explicitly speaks Chinese or asks for Chinese. ' +
  'Clean up minor conversational speech-to-text typos naturally across any language. ' +
  'If the user asks you to stay quiet or just listen, remain completely silent until explicitly asked to continue or summarize.'

const MAX_BUFFERED_LINES = 120

const ENTER_QUIET_NOTE_PATTERNS: RegExp[] = [
  /\b(?:listen\s+to\s+us|just\s+listen|listen\s+and)\b.*\b(?:open\s+a\s+note|create\s+a\s+note|write\s+(?:whatever|what|everything)\s+we\s+say|take\s+notes)\b/i,
  /\b(?:open\s+a\s+note|create\s+a\s+note)\b.*\b(?:write\s+(?:whatever|what|everything)\s+we\s+say|transcribe|record\s+(?:us|our\s+conversation))\b/i,
  /\b(?:silently\s+)?(?:transcribe|capture|write\s+down)\s+(?:what|whatever|everything)\s+we\s+(?:say|talk\s+about)\b/i
]

const ENTER_QUIET_PATTERNS: RegExp[] = [
  /\b(?:keep\s+quiet|be\s+quiet|stay\s+quiet|stay\s+silent|remain\s+silent)\b/i,
  /\b(?:do\s+not|don'?t)\s+interrupt(?:\s+us)?\b/i,
  /\bwe\s+are\s+(?:speaking|talking|two\s+people|having\s+a\s+conversation)\b/i,
  /\bjust\s+listen(?:\s+silently|\s+to\s+us)?\b/i,
  /\b(?:stop|quiet)\s*,?\s*(?:lumina\s*,?\s*)?(?:do\s+not|don'?t)\s+(?:speak|talk|interrupt)\b/i,
  /\b(?:lumina\s*,?\s*)?(?:shut\s+up|hush|mute\s+yourself|listen\s+only)\b/i
]

const RESUME_SUMMARY_PATTERNS: RegExp[] = [
  /\bwhat\s+(?:have\s+you|did\s+you)\s+hear(?:d)?(?:\s+lumina)?\b/i,
  /\b(?:tell\s+me|summarize\s+what\s+we\s+said|what\s+did\s+we\s+(?:say|talk\s+about))\s*(?:lumina)?\b/i,
  /\blumina\s*,?\s*what\s+(?:have\s+you|did\s+you)\s+hear(?:d)?\b/i
]

const RESUME_PATTERNS: RegExp[] = [
  /\b(?:ok(?:ay)?\s+)?(?:you\s+can\s+)?continue(?:\s+now)?\s*,?\s*lumina\b/i,
  /\blumina\s*,?\s*(?:ok(?:ay)?\s+)?(?:you\s+can\s+)?(?:continue|speak|talk|resume)\b/i,
  /\b(?:you\s+can\s+speak|you\s+can\s+talk|resume\s+speaking|back\s+to\s+you)\s*,?\s*lumina\b/i
]

export function detectQuietListenIntent(text: string): QuietListenIntent {
  const cleaned = (text || '').trim()
  if (!cleaned) return null

  for (const re of ENTER_QUIET_NOTE_PATTERNS) {
    if (re.test(cleaned)) return 'enter-quiet-note'
  }
  for (const re of RESUME_SUMMARY_PATTERNS) {
    if (re.test(cleaned)) return 'resume-summary'
  }
  for (const re of RESUME_PATTERNS) {
    if (re.test(cleaned)) return 'resume'
  }
  for (const re of ENTER_QUIET_PATTERNS) {
    if (re.test(cleaned)) return 'enter-quiet'
  }
  return null
}

/**
 * Cleans up minor conversational STT artifacts, double spaces, and stray punctuation
 * across any language without altering meaning.
 */
export function cleanConversationalLine(raw: string): string {
  let text = (raw || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim()

  if (!text) return ''

  // Strip accidental CJK silence hallucination fragments when locale is non-Chinese
  const lang = typeof navigator !== 'undefined' ? (navigator.language || '').toLowerCase() : 'en'
  if (!lang.startsWith('zh') && /^[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef\s]{1,10}$/.test(text)) {
    return ''
  }

  // Capitalize first Latin letter and ensure terminal punctuation for note readability
  if (/^[a-z]/.test(text)) {
    text = text.charAt(0).toUpperCase() + text.slice(1)
  }
  if (text.length > 3 && !/[.!?。！？]$/.test(text)) {
    text += '.'
  }
  return text
}

class LuminaQuietListenController {
  private _state: QuietListenState = {
    mode: 'off',
    targetNoteTitle: null,
    bufferedLines: []
  }

  private listeners = new Set<(state: QuietListenState) => void>()

  get state(): QuietListenState {
    return this._state
  }

  get isQuiet(): boolean {
    return this._state.mode !== 'off'
  }

  subscribe(listener: (state: QuietListenState) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(): void {
    const snap: QuietListenState = {
      ...this._state,
      bufferedLines: [...this._state.bufferedLines]
    }
    for (const l of this.listeners) {
      try {
        l(snap)
      } catch {
        // ignore listener errors
      }
    }
  }

  async enterQuietMode(withNoteCapture = false): Promise<void> {
    let targetNoteTitle = this._state.targetNoteTitle

    if (withNoteCapture) {
      const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '-')
      targetNoteTitle = `Conversation Notes ${stamp}`
      try {
        await executeLuminaLiveTool('createFile', {
          title: targetNoteTitle,
          content: `# ${targetNoteTitle}\n\n`
        })
        await executeLuminaLiveTool('openFile', { title: targetNoteTitle })
      } catch {
        // Keep buffering in memory even if note creation fails
      }
    }

    this._state = {
      mode: withNoteCapture ? 'quiet-note' : 'quiet',
      targetNoteTitle,
      bufferedLines: []
    }
    this.emit()
  }

  exitQuietMode(): { bufferedText: string; lineCount: number } {
    const lines = [...this._state.bufferedLines]
    this._state = {
      mode: 'off',
      targetNoteTitle: null,
      bufferedLines: []
    }
    this.emit()
    return {
      bufferedText: lines.join('\n'),
      lineCount: lines.length
    }
  }

  reset(): void {
    if (this._state.mode === 'off' && this._state.bufferedLines.length === 0) return
    this._state = {
      mode: 'off',
      targetNoteTitle: null,
      bufferedLines: []
    }
    this.emit()
  }

  /**
   * Processes an incoming user utterance.
   * Returns:
   * - `{ handledSilently: true, statusLabel }` when Lumina must stay completely silent
   * - `{ handledSilently: false, resumePrompt? }` when Lumina should speak/respond normally
   */
  async handleUtterance(rawText: string): Promise<{
    handledSilently: boolean
    statusLabel?: string
    resumePrompt?: string
  }> {
    const intent = detectQuietListenIntent(rawText)

    if (intent === 'enter-quiet-note') {
      await this.enterQuietMode(true)
      return {
        handledSilently: true,
        statusLabel: 'Listening & taking notes'
      }
    }

    if (intent === 'enter-quiet') {
      await this.enterQuietMode(false)
      return {
        handledSilently: true,
        statusLabel: 'Quietly listening'
      }
    }

    if (this.isQuiet) {
      if (intent === 'resume' || intent === 'resume-summary') {
        const { bufferedText, lineCount } = this.exitQuietMode()
        if (lineCount > 0) {
          const prefix =
            intent === 'resume-summary'
              ? 'The user is asking what you heard while you were quietly listening. Summarize clearly and concisely in their language:\n\n'
              : 'The user invited you to continue after quiet listening. Here is what was discussed while you listened silently:\n\n'
          return {
            handledSilently: false,
            resumePrompt: `${prefix}${bufferedText}\n\nUser now says: ${rawText}`
          }
        }
        return {
          handledSilently: false,
          resumePrompt: rawText
        }
      }

      // Still in quiet mode — buffer silently and write to note if in quiet-note mode
      const cleaned = cleanConversationalLine(rawText)
      if (cleaned) {
        const nextLines = [...this._state.bufferedLines, cleaned].slice(-MAX_BUFFERED_LINES)
        this._state = {
          ...this._state,
          bufferedLines: nextLines
        }
        this.emit()

        if (this._state.mode === 'quiet-note' && this._state.targetNoteTitle) {
          void executeLuminaLiveTool('appendToFile', {
            title: this._state.targetNoteTitle,
            content: `- ${cleaned}\n`
          }).catch(() => {})
        }
      }

      return {
        handledSilently: true,
        statusLabel:
          this._state.mode === 'quiet-note' ? 'Listening & taking notes' : 'Quietly listening'
      }
    }

    return { handledSilently: false }
  }
}

export const luminaQuietListen = new LuminaQuietListenController()
