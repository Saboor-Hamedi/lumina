/**
 * LuminaLiveVoiceWindow.tsx - Instant Borderless Sound Wave Spotlight
 *
 * Frameless, transparent, always-on-top audio waveform floating freely
 * with zero text and zero box border. Starts immediately on warm re-open.
 * Drag anywhere to move, click / Space to interrupt or mute,
 * double-click / Escape / Ctrl+Space to hide.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { applyTheme } from '../theme/hooks/themeDefinitions'
import { useSettingsStore } from '../../core/store/SettingStore'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { luminaLiveVoice, type LuminaLiveVoiceState } from './LuminaLiveVoiceEngine'
import { luminaGeminiLive, type LuminaGeminiLiveState } from './LuminaGeminiLiveEngine'
import './LuminaLiveVoice.css'

/** Symmetrical weights for 15 fluid vertical waveform bars. */
const BAR_WEIGHTS = [0.18, 0.28, 0.44, 0.62, 0.78, 0.9, 0.98, 1.0, 0.98, 0.9, 0.78, 0.62, 0.44, 0.28, 0.18]

export const LuminaLiveVoiceWindow: React.FC = () => {
  const bootedRef = useRef<boolean>(false)
  const settingsReadyRef = useRef<boolean>(false)
  const startingRef = useRef<boolean>(false)
  const [uniState, setUniState] = useState<LuminaLiveVoiceState>(() => luminaLiveVoice.state)
  const [gemState, setGemState] = useState<LuminaGeminiLiveState>(() => luminaGeminiLive.state)

  useEffect(() => {
    const unsubUni = luminaLiveVoice.subscribe(setUniState)
    const unsubGem = luminaGeminiLive.subscribe(setGemState)
    return () => {
      unsubUni()
      unsubGem()
    }
  }, [])

  const isGeminiActive = gemState.isActive
  const activeState = isGeminiActive ? gemState : uniState
  const phase = activeState.phase
  const isMuted = activeState.isMuted
  const hasError = Boolean(activeState.error)
  const audioLevel = Math.min(1, Math.max(0, activeState.audioLevel || 0))
  const speechDetected = activeState.speechDetected

  const startPreferredEngine = useCallback(async () => {
    if (startingRef.current) return
    startingRef.current = true
    try {
      // Only await settings IPC on very first cold boot; warm re-opens start instantly
      if (!settingsReadyRef.current) {
        await useSettingsStore.getState().init().catch(() => {})
        settingsReadyRef.current = true
        void useWorkspaceStore.getState().loadWorkspace().catch(() => {})
      }

      const activeProvider = useSettingsStore.getState().settings?.activeProvider
      if (activeProvider === 'gemini') {
        if (!luminaGeminiLive.state.isActive) {
          void luminaGeminiLive.start()
        }
      } else if (!luminaLiveVoice.state.isActive) {
        void luminaLiveVoice.start()
      }
    } finally {
      startingRef.current = false
    }
  }, [])

  const hideWindow = useCallback(() => {
    if (luminaLiveVoice.state.isActive) luminaLiveVoice.stop()
    if (luminaGeminiLive.state.isActive) luminaGeminiLive.stop()
    void invoke('hide_live_voice_window').catch(() => {
      void getCurrentWindow().hide().catch(() => {})
    })
  }, [])

  const handleInterruptOrMute = useCallback(() => {
    if (isGeminiActive) {
      if (gemState.phase === 'speaking') {
        luminaGeminiLive.interrupt()
      } else {
        luminaGeminiLive.toggleMute()
      }
    } else if (uniState.isActive) {
      if (uniState.phase === 'speaking' || uniState.phase === 'thinking') {
        luminaLiveVoice.interrupt()
      } else {
        luminaLiveVoice.toggleMute()
      }
    }
  }, [gemState.phase, isGeminiActive, uniState.isActive, uniState.phase])

  useEffect(() => {
    document.documentElement.classList.add('lumina-live-window-mode')
    document.body.classList.add('lumina-live-window-mode')
    void getCurrentWindow().setBackgroundColor([0, 0, 0, 0]).catch(() => {})
    void getCurrentWebview().setBackgroundColor([0, 0, 0, 0]).catch(() => {})
    applyTheme(localStorage.getItem('theme-id') || 'dark')

    if (!bootedRef.current) {
      bootedRef.current = true
      void startPreferredEngine()
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        hideWindow()
      } else if (e.code === 'Space') {
        e.preventDefault()
        handleInterruptOrMute()
      }
    }
    window.addEventListener('keydown', onKeyDown)

    let unlistenShow: (() => void) | null = null
    let unlistenHide: (() => void) | null = null
    let unlistenSpace: (() => void) | null = null

    void listen('live-voice-window-show', () => {
      void startPreferredEngine()
      applyTheme(localStorage.getItem('theme-id') || 'dark')
    }).then((fn) => {
      unlistenShow = fn
    })

    void listen('live-voice-window-hide', () => {
      if (luminaLiveVoice.state.isActive) luminaLiveVoice.stop()
      if (luminaGeminiLive.state.isActive) luminaGeminiLive.stop()
    }).then((fn) => {
      unlistenHide = fn
    })

    void listen('live-voice-space-action', () => {
      handleInterruptOrMute()
    }).then((fn) => {
      unlistenSpace = fn
    })

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      unlistenShow?.()
      unlistenHide?.()
      unlistenSpace?.()
      document.documentElement.classList.remove('lumina-live-window-mode')
      document.body.classList.remove('lumina-live-window-mode')
    }
  }, [handleInterruptOrMute, hideWindow, startPreferredEngine])

  const phaseClass = hasError
    ? 'is-error'
    : isMuted
      ? 'is-muted'
      : `phase-${phase}`

  const energy = isMuted
    ? 0.08
    : speechDetected || phase === 'speaking'
      ? Math.max(0.32, audioLevel)
      : Math.max(0.16, audioLevel * 0.75)

  return (
    <div
      className="lumina-wave-shell"
      data-tauri-drag-region
      onClick={handleInterruptOrMute}
      onDoubleClick={hideWindow}
      role="button"
      tabIndex={0}
      aria-label="Spotlight Voice Wave"
    >
      <div className={`lumina-wave-pill ${phaseClass}`} data-tauri-drag-region>
        <div className="lumina-wave-glow" aria-hidden="true" />
        <div className="lumina-wave-bars" aria-hidden="true" data-tauri-drag-region>
          {BAR_WEIGHTS.map((weight, idx) => {
            const dynamicScale = Math.min(1, Math.max(0.12, weight * (0.28 + energy * 1.25)))
            return (
              <span
                key={idx}
                className="lumina-wave-bar"
                style={
                  {
                    '--bar-scale': dynamicScale.toFixed(3),
                    '--bar-delay': `${(idx * 48) % 380}ms`,
                    '--bar-weight': weight
                  } as React.CSSProperties
                }
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}
