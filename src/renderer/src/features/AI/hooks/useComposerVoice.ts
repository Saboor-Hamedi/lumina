import { useEffect, useRef, RefObject } from 'react'
import { useSettingStore } from '../../../core/store/SettingStore'

export interface UseComposerVoiceProps {
  input: string
  setInput: (value: string | ((prev: string) => string)) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
  onAutoSend?: (finalText: string) => void
}

interface VoiceCustomEventDetail {
  instanceId?: string
  text?: string
}

/**
 * Hook for handling voice dictation text insertion in Composer.
 * Focuses the Composer textarea and types transcribed words smoothly word-by-word.
 */
export const useComposerVoice = ({
  input,
  setInput,
  textareaRef,
  onAutoSend
}: UseComposerVoiceProps): void => {
  const baselineInputRef = useRef<string | null>(null)
  const latestInputRef = useRef<string>(input)
  const onAutoSendRef = useRef(onAutoSend)
  const pendingWordsRef = useRef<string[]>([])
  const typingTimerRef = useRef<number | null>(null)

  latestInputRef.current = input
  onAutoSendRef.current = onAutoSend

  useEffect(() => {
    const clearTypingTimer = () => {
      if (typingTimerRef.current !== null) {
        window.clearInterval(typingTimerRef.current)
        typingTimerRef.current = null
      }
    }

    const focusComposerEnd = () => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      const len = el.value.length
      el.setSelectionRange(len, len)
      el.scrollTop = el.scrollHeight
    }

    const drainNextWord = () => {
      const nextWord = pendingWordsRef.current.shift()
      if (!nextWord) {
        clearTypingTimer()
        window.setTimeout(focusComposerEnd, 10)
        return
      }

      setInput((prev) => {
        if (!prev || !prev.trim()) return nextWord
        const needsSpace = !prev.endsWith(' ') && !prev.endsWith('\n')
        return `${prev}${needsSpace ? ' ' : ''}${nextWord}`
      })

      const el = textareaRef.current
      if (el) {
        el.scrollTop = el.scrollHeight
      }

      if (pendingWordsRef.current.length === 0) {
        clearTypingTimer()
        window.setTimeout(focusComposerEnd, 10)
      }
    }

    const startDraining = () => {
      if (typingTimerRef.current !== null) return
      drainNextWord()
      if (pendingWordsRef.current.length > 0) {
        typingTimerRef.current = window.setInterval(drainNextWord, 26)
      }
    }

    const handleLiveText = (e: Event) => {
      const customEvent = e as CustomEvent<VoiceCustomEventDetail>
      if (customEvent.detail?.instanceId !== 'composer-voice') return
      const live = customEvent.detail?.text
      if (!live) return
      if (baselineInputRef.current === null) {
        baselineInputRef.current = latestInputRef.current
      }
      const base = baselineInputRef.current
      if (!base || !base.trim()) {
        setInput(live)
        return
      }
      const needsSpace = !base.endsWith(' ') && !base.endsWith('\n')
      setInput(`${base}${needsSpace ? ' ' : ''}${live}`)
    }

    const handleLiveCancel = (e: Event) => {
      const customEvent = e as CustomEvent<VoiceCustomEventDetail>
      if (customEvent.detail?.instanceId !== 'composer-voice') return
      pendingWordsRef.current = []
      clearTypingTimer()
      if (baselineInputRef.current !== null) {
        setInput(baselineInputRef.current)
        baselineInputRef.current = null
      }
    }

    const handleVoiceInsert = (e: Event) => {
      const customEvent = e as CustomEvent<VoiceCustomEventDetail>
      if (customEvent.detail?.instanceId !== 'composer-voice') return
      const text = customEvent.detail?.text?.trim()
      if (!text) return

      baselineInputRef.current = null
      const voiceAutoSend = useSettingStore.getState().settings.voiceAutoSend === true
      if (voiceAutoSend && onAutoSendRef.current) {
        const existing = latestInputRef.current.trim()
        const combined = existing ? `${existing} ${text}` : text
        setInput('')
        onAutoSendRef.current(combined)
        return
      }

      const words = text.split(/\s+/).filter(Boolean)
      if (words.length === 0) return

      pendingWordsRef.current.push(...words)
      startDraining()
    }

    window.addEventListener('voice-live-text', handleLiveText)
    window.addEventListener('voice-live-cancel', handleLiveCancel)
    window.addEventListener('voice-insert-text', handleVoiceInsert)

    return () => {
      pendingWordsRef.current = []
      clearTypingTimer()
      window.removeEventListener('voice-live-text', handleLiveText)
      window.removeEventListener('voice-live-cancel', handleLiveCancel)
      window.removeEventListener('voice-insert-text', handleVoiceInsert)
    }
  }, [setInput, textareaRef])
}
