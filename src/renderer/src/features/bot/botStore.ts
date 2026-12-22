import { create } from 'zustand'
import type { BotConnectionStatus, BotLogEntry } from './botTypes'

const MAX_LOG_ENTRIES = 40

interface BotStoreState {
  status: BotConnectionStatus
  botUsername: string | null
  botName: string | null
  lastError: string | null
  logs: BotLogEntry[]

  setStatus: (status: BotConnectionStatus, error?: string | null) => void
  setBotIdentity: (username: string | null, name: string | null) => void
  pushLog: (level: BotLogEntry['level'], text: string) => void
  clearLogs: () => void
}

export const useBotStore = create<BotStoreState>((set) => ({
  status: 'disconnected',
  botUsername: null,
  botName: null,
  lastError: null,
  logs: [],

  setStatus: (status, error = null) => set({ status, lastError: error }),
  setBotIdentity: (botUsername, botName) => set({ botUsername, botName }),
  pushLog: (level, text) =>
    set((state) => {
      const entry: BotLogEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        level,
        text
      }
      return { logs: [entry, ...state.logs].slice(0, MAX_LOG_ENTRIES) }
    }),
  clearLogs: () => set({ logs: [] })
}))
