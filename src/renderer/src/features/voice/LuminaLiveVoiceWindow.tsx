/**
 * LuminaLiveVoiceWindow.tsx - Standalone Floating OS-Level Live Voice Host
 *
 * Thin host wrapper around the exact same `LuminaLiveVoiceBar` used inside
 * the Editor (`standalone={true}`), ensuring 100% identical appearance,
 * controls, transcript, and behavior when launched via global hotkey outside Lumina.
 */

import React, { useCallback, useEffect, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { applyTheme } from '../theme/hooks/themeDefinitions'
import { useSettingsStore } from '../../core/store/SettingStore'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { luminaLiveVoice } from './LuminaLiveVoiceEngine'
import { luminaGeminiLive } from './LuminaGeminiLiveEngine'
import { LuminaLiveVoiceBar } from './LuminaLiveVoiceBar'

export const LuminaLiveVoiceWindow: React.FC = () => {
  const bootedRef = useRef<boolean>(false)
  const startingRef = useRef<boolean>(false)

  const startPreferredEngine = useCallback(async () => {
    if (startingRef.current) return
    startingRef.current = true
    try {
      await useSettingsStore.getState().init().catch(() => {})
      void useWorkspaceStore.getState().loadWorkspace().catch(() => {})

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
    void invoke('hide_live_voice_window').catch(() => {
      void getCurrentWindow().hide().catch(() => {})
    })
  }, [])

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

    let unlistenShow: (() => void) | null = null
    let unlistenHide: (() => void) | null = null
    let unlistenSpace: (() => void) | null = null

    void listen('live-voice-window-show', () => {
      applyTheme(localStorage.getItem('theme-id') || 'dark')
      void startPreferredEngine()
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
      if (luminaGeminiLive.state.isActive && luminaGeminiLive.state.phase === 'speaking') {
        luminaGeminiLive.interrupt()
      } else if (
        luminaLiveVoice.state.isActive &&
        (luminaLiveVoice.state.phase === 'speaking' || luminaLiveVoice.state.phase === 'thinking')
      ) {
        luminaLiveVoice.interrupt()
      }
    }).then((fn) => {
      unlistenSpace = fn
    })

    return () => {
      unlistenShow?.()
      unlistenHide?.()
      unlistenSpace?.()
      document.documentElement.classList.remove('lumina-live-window-mode')
      document.body.classList.remove('lumina-live-window-mode')
    }
  }, [startPreferredEngine])

  return <LuminaLiveVoiceBar standalone onStandaloneClose={hideWindow} />
}
