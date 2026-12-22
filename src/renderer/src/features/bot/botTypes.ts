/**
 * Types and defaults for Lumina's built-in Telegram Bot integration.
 * Persisted in `app_config.json` under `settings.telegramBot` (never `localStorage`).
 */

export type BotConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface TelegramBotSettings {
  /** Automatically run long-polling while Lumina is open */
  enabled: boolean
  /** Bot API token from @BotFather */
  token: string
  /** Comma-separated numeric Telegram user IDs allowed to control this bot */
  allowedUserIds: string
  /** Whether incoming non-command messages are answered using your active AI provider */
  aiReplies: boolean
}

export const DEFAULT_TELEGRAM_BOT_SETTINGS: TelegramBotSettings = {
  enabled: false,
  token: '',
  allowedUserIds: '',
  aiReplies: true
}

export interface BotLogEntry {
  id: string
  timestamp: number
  level: 'info' | 'in' | 'out' | 'error'
  text: string
}

export interface TelegramUser {
  id: number
  is_bot?: boolean
  first_name?: string
  username?: string
}

export interface TelegramChat {
  id: number
  type: string
  username?: string
  first_name?: string
}

export interface TelegramMessage {
  message_id: number
  from?: TelegramUser
  chat: TelegramChat
  date: number
  text?: string
}

export interface TelegramUpdate {
  update_id: number
  message?: TelegramMessage
}

export interface TelegramApiResponse<T> {
  ok: boolean
  result?: T
  description?: string
  error_code?: number
}
