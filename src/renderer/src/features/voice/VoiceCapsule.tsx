import React, { useMemo, useEffect, useState } from 'react'
import { CornerDownLeft, X } from 'lucide-react'
import { PulseLoader } from '../../components/PulseLoader'
import { useVoice } from './hooks/Voice'
import { voiceService } from './hooks/Services'
import './css/voice.css'

interface CapsulePositionStyle {
  left: string
  bottom: string
  top: string
  transform: string
}

export const VoiceCapsule: React.FC = () => {
  const {
    isRecording,
    isTranscribing,
    audioLevel = 0,
    formattedDuration,
    activeInstanceId,
    stopRecording,
    cancelRecording
  } = useVoice()

  const isVisible = isRecording || isTranscribing
  const [anchorStyle, setAnchorStyle] = useState<CapsulePositionStyle | null>(null)
  const [isDockedComposer, setIsDockedComposer] = useState<boolean>(false)

  // Always anchor parallel & connected right on top of the visible Composer card
  // whenever dictating into Composer (or whenever Composer is visible with no active editor).
  useEffect(() => {
    if (!isVisible || typeof window === 'undefined' || typeof document === 'undefined') {
      setAnchorStyle(null)
      setIsDockedComposer(false)
      return
    }

    const findVisibleEl = (selector: string): HTMLElement | null => {
      const nodes = document.querySelectorAll<HTMLElement>(selector)
      for (const el of nodes) {
        const r = el.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) return el
      }
      return null
    }

    const updatePosition = () => {
      const visibleComposer = findVisibleEl('.composer-card') || findVisibleEl('.composer-textarea')
      const visibleEditor = findVisibleEl('.cm-editor')
      const shouldDockToComposer =
        Boolean(visibleComposer) &&
        (activeInstanceId === 'composer-voice' || !visibleEditor)

      if (shouldDockToComposer && visibleComposer) {
        const rect = visibleComposer.getBoundingClientRect()
        const centerX = Math.max(
          80,
          Math.min(window.innerWidth - 80, Math.round(rect.left + rect.width / 2))
        )
        const rawBottom = Math.round(window.innerHeight - rect.top + 6)
        const bottomPx = Math.max(16, Math.min(window.innerHeight - 44, rawBottom))
        setIsDockedComposer(true)
        setAnchorStyle({
          left: `${centerX}px`,
          bottom: `${bottomPx}px`,
          top: 'auto',
          transform: 'translateX(-50%)'
        })
        return
      }

      setIsDockedComposer(false)
      setAnchorStyle({
        left: '50%',
        bottom: '42px',
        top: 'auto',
        transform: 'translateX(-50%)'
      })
    }

    updatePosition()
    const rafId = requestAnimationFrame(updatePosition)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    const composerEl = findVisibleEl('.composer-card') || findVisibleEl('.composer-textarea')
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updatePosition)
      if (composerEl) observer.observe(composerEl)
      if (document.body) observer.observe(document.body)
    }

    return () => {
      cancelAnimationFrame(rafId)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      observer?.disconnect()
    }
  }, [isVisible, activeInstanceId])

  // Keyboard shortcuts while VoiceCapsule is visible:
  // - Enter (without Shift/Ctrl/Alt/Meta): stop & transcribe immediately
  // - Escape: cancel recording or in-flight transcription immediately
  useEffect(() => {
    if (!isVisible) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        cancelRecording()
        return
      }
      const isEnter = e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter'
      if (
        isEnter &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        (isRecording || voiceService.state.isRecording)
      ) {
        e.preventDefault()
        e.stopPropagation()
        void stopRecording()
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isVisible, isRecording, stopRecording, cancelRecording])

  const handleStop = async (e: React.MouseEvent<HTMLElement>): Promise<void> => {
    e?.preventDefault?.()
    e?.stopPropagation?.()
    if (isTranscribing || voiceService.state.isTranscribing) {
      cancelRecording()
      return
    }
    if (!isRecording && !voiceService.state.isRecording) return

    try {
      await stopRecording()
    } catch (err) {
      console.error('[VoiceCapsule] Stop error:', err)
    }
  }

  const handleCancel = (e: React.MouseEvent<HTMLElement>): void => {
    e?.preventDefault?.()
    e?.stopPropagation?.()
    cancelRecording()
  }

  // 5 sleek visualizer bars that dance to voice
  const bars = useMemo(() => [0.4, 0.75, 1.0, 0.75, 0.4], [])

  if (!isVisible) return null

  return (
    <div
      className={`voice-capsule-container${isDockedComposer ? ' is-docked-composer' : ''}`}
      style={anchorStyle || undefined}
    >
      <div
        className={`voice-capsule ${isTranscribing ? 'transcribing' : 'recording'}`}
        onClick={handleStop}
        role="button"
        tabIndex={0}
        title={isRecording ? 'Press Enter or click to transcribe • Esc to cancel' : 'Click or press Esc to cancel'}
      >
        {isRecording ? (
          <>
            <span className="voice-capsule-indicator" />
            <div className="voice-capsule-wave">
              {bars.map((scale, i) => {
                const levelBoost = Math.pow(audioLevel, 0.8) * 2.2
                const currentScale = Math.max(0.2, Math.min(1.0, scale * (0.28 + levelBoost)))
                const height = Math.max(4, Math.round(currentScale * 14))
                return (
                  <span
                    key={i}
                    className="voice-capsule-bar"
                    style={{
                      height: `${height}px`,
                      opacity: audioLevel > 0.03 ? 1 : 0.65
                    }}
                  />
                )
              })}
            </div>
            <span className="voice-capsule-timer">{formattedDuration}</span>
            <button
              type="button"
              className="voice-capsule-done-btn"
              onClick={handleStop}
              aria-label="Transcribe recording"
              title="Transcribe (Enter)"
            >
              <CornerDownLeft size={10} />
            </button>
            <button
              type="button"
              className="voice-capsule-cancel-btn"
              onClick={handleCancel}
              aria-label="Cancel recording"
              title="Cancel (Esc)"
            >
              <X size={10} />
            </button>
          </>
        ) : (
          <div className="voice-capsule-loading">
            <PulseLoader size="xs" inline delayMs={0} message="" />
            <span className="voice-capsule-loading-text">Transcribing...</span>
            <button
              type="button"
              className="voice-capsule-cancel-btn"
              onClick={handleCancel}
              aria-label="Cancel transcription"
              title="Cancel (Esc)"
            >
              <X size={10} />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default VoiceCapsule
