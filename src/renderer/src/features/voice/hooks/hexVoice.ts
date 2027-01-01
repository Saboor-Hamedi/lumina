/**
 * hexVoice.ts — Client bridge for the optional, isolated local Hex (anomalyco/hex) STT engine.
 *
 * When enabled and installed inside Lumina's app data (`lumina-hex/`), dictation and Live Voice
 * run Hex locally for free with zero API key or subscription. When disabled, missing, or failing,
 * callers fall back seamlessly to DeepSeek / Lumina Pro / OpenAI / Google AI Studio.
 */

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { create } from 'zustand'
import { ensureDeepSeekAudioBlob } from './deepseekVoice'
import { useSettingsStore } from '../../../core/store/SettingStore'

export interface HexVoiceStatus {
  installed: boolean
  managed: boolean
  systemFound: boolean
  binaryPath: string | null
  installDir: string
  sizeBytes: number
  version: string | null
}

let cachedStatus: { value: HexVoiceStatus; at: number } | null = null
const STATUS_CACHE_MS = 10_000

function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ ||
        (window as unknown as { __TAURI__?: unknown }).__TAURI__
    )
  )
}

export async function getHexVoiceStatus(forceRefresh = false): Promise<HexVoiceStatus> {
  if (!isTauriRuntime()) {
    return {
      installed: false,
      managed: false,
      systemFound: false,
      binaryPath: null,
      installDir: '',
      sizeBytes: 0,
      version: null
    }
  }
  if (!forceRefresh && cachedStatus && Date.now() - cachedStatus.at < STATUS_CACHE_MS) {
    return cachedStatus.value
  }
  const status = await invoke<HexVoiceStatus>('hex_voice_status')
  cachedStatus = { value: status, at: Date.now() }
  return status
}

export function invalidateHexVoiceCache(): void {
  cachedStatus = null
}

export async function installHexVoice(): Promise<HexVoiceStatus> {
  const status = await invoke<HexVoiceStatus>('hex_voice_install')
  cachedStatus = { value: status, at: Date.now() }
  return status
}

export async function uninstallHexVoice(): Promise<HexVoiceStatus> {
  const status = await invoke<HexVoiceStatus>('hex_voice_uninstall')
  cachedStatus = { value: status, at: Date.now() }
  return status
}

/**
 * Converts a browser audio Blob into 16kHz 16-bit mono PCM WAV bytes and runs local Hex STT.
 * Throws `HEX_NOT_INSTALLED` or `NO_SPEECH_DETECTED` when appropriate.
 */
export async function transcribeWithHex(audioBlob: Blob): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error('HEX_NOT_INSTALLED')
  }
  if (!audioBlob || audioBlob.size < 400) {
    return ''
  }

  const { blob: wavBlob } = await ensureDeepSeekAudioBlob(audioBlob)
  const buf = new Uint8Array(await wavBlob.arrayBuffer())
  if (buf.byteLength === 0) {
    throw new Error('NO_SPEECH_DETECTED')
  }

  const text = await invoke<string>('hex_voice_transcribe', {
    wavBytes: Array.from(buf)
  })
  return (text || '').trim()
}

/**
 * Optional fast-path wrapper used by `VoiceService` and `LuminaLiveVoiceEngine`.
 * Returns `{ handled: true, text }` when local Hex should own the result,
 * or `{ handled: false, text: '' }` so callers cleanly fall back to cloud STT.
 */
export async function tryTranscribeWithHexIfEnabled(
  audioBlob: Blob
): Promise<{ handled: boolean; text: string }> {
  const enabled = Boolean(useSettingsStore.getState().settings?.useHexVoice)
  if (!enabled || !isTauriRuntime()) {
    return { handled: false, text: '' }
  }

  try {
    const status = await getHexVoiceStatus()
    if (!status.installed) {
      return { handled: false, text: '' }
    }
    const text = await transcribeWithHex(audioBlob)
    return { handled: true, text }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '')
    if (msg === 'NO_SPEECH_DETECTED') {
      throw err
    }
    console.warn('[HexVoice] Local transcription unavailable, falling back to cloud STT:', msg)
    return { handled: false, text: '' }
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB'
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`
  return `${Math.max(0.1, mb).toFixed(1)} MB`
}

interface HexProgressPayload {
  stage?: string
  percent?: number
  message?: string
}

interface HexVoiceStoreState {
  status: HexVoiceStatus | null
  loading: boolean
  busy: 'install' | 'uninstall' | null
  progressMsg: string
  progressPct: number | null
  error: string | null
  refreshStatus: (force?: boolean) => Promise<void>
  install: () => Promise<void>
  uninstall: () => Promise<void>
}

let progressListenerInitialized = false

function ensureGlobalHexProgressListener(
  set: (partial: Partial<HexVoiceStoreState>) => void
): void {
  if (progressListenerInitialized || !isTauriRuntime()) return
  progressListenerInitialized = true
  void listen<HexProgressPayload>('hex-voice-progress', (event) => {
    const patch: Partial<HexVoiceStoreState> = {}
    if (event.payload?.message) patch.progressMsg = event.payload.message
    if (typeof event.payload?.percent === 'number') patch.progressPct = event.payload.percent
    if (Object.keys(patch).length > 0) set(patch)
  }).catch(() => {
    progressListenerInitialized = false
  })
}

export const useHexVoiceStore = create<HexVoiceStoreState>((set, get) => {
  ensureGlobalHexProgressListener(set)

  return {
    status: null,
    loading: false,
    busy: null,
    progressMsg: '',
    progressPct: null,
    error: null,

    refreshStatus: async (force = false) => {
      ensureGlobalHexProgressListener(set)
      set({ loading: true, error: null })
      try {
        const next = await getHexVoiceStatus(force)
        set({ status: next })
      } catch (err) {
        set({ error: err instanceof Error ? err.message : 'Status check failed' })
      } finally {
        set({ loading: false })
      }
    },

    install: async () => {
      if (get().busy) return
      ensureGlobalHexProgressListener(set)
      set({ busy: 'install', error: null, progressPct: 0, progressMsg: 'Checking latest release...' })
      try {
        const next = await installHexVoice()
        set({ status: next })
        await useSettingsStore.getState().updateSetting('useHexVoice', true)
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: { message: 'Local voice engine installed', type: 'success', duration: 2000 }
            })
          )
        }
      } catch (err) {
        set({ error: err instanceof Error ? err.message : 'Install failed' })
      } finally {
        set({ busy: null, progressMsg: '', progressPct: null })
      }
    },

    uninstall: async () => {
      if (get().busy) return
      ensureGlobalHexProgressListener(set)
      set({ busy: 'uninstall', error: null, progressMsg: 'Removing...', progressPct: null })
      try {
        const next = await uninstallHexVoice()
        invalidateHexVoiceCache()
        set({ status: next })
        if (!next.systemFound) {
          await useSettingsStore.getState().updateSetting('useHexVoice', false)
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: { message: 'Removed from Brinsharp', type: 'success', duration: 2000 }
            })
          )
        }
      } catch (err) {
        set({ error: err instanceof Error ? err.message : 'Uninstall failed' })
      } finally {
        set({ busy: null, progressMsg: '', progressPct: null })
      }
    }
  }
})
