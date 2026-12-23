/**
 * Types and defaults for Lumina's built-in Telegram Bot integration.
 * Persisted in `app_config.json` under `settings.telegramBot` (never `localStorage`).
 * `token` is encrypted at rest by `lumina_core::secrets` (`enc:v1:`).
 */

export type BotConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface BotReminder {
  id: string
  chatId: number
  message: string
  triggerAtMs: number
  createdAtMs: number
  recurrence: 'once' | 'daily'
  /** YYYY-MM-DD local date when a daily reminder last fired */
  lastFiredDate?: string
}

export interface BotChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface TelegramBotSettings {
  /** Automatically run long-polling while Lumina is open */
  enabled: boolean
  /** Bot API token from @BotFather (encrypted at rest by `lumina_core::secrets`) */
  token: string
  /** Comma-separated numeric Telegram user IDs allowed to control this bot */
  allowedUserIds: string
  /** Optional privacy lock: block destructive tools, PC file access & uploads when allowlist is empty */
  strictPrivacyLock?: boolean
  /** Whether incoming non-command messages are answered using your active AI provider */
  aiReplies: boolean
  /** Scheduled reminders & proactive notifications persisted in `app_config.json` */
  reminders?: BotReminder[]
  /** Send a proactive daily workspace digest to Telegram */
  dailyDigestEnabled?: boolean
  /** Local 24h time string (HH:MM) for daily digest */
  dailyDigestTime?: string
  /** Target chat ID for daily digest (auto-captured from first authorized message if unset) */
  dailyDigestChatId?: number
  /** YYYY-MM-DD local date when the daily digest last fired */
  lastDigestDate?: string
  /** Persisted Telegram getUpdates offset so restarts don't replay old messages */
  lastUpdateOffset?: number
  /** Persisted short conversation history per chatId (string key for JSON) */
  chatHistory?: Record<string, BotChatMessage[]>
  /** Persisted last matched vault snippet per chatId for follow-up context */
  chatLastVaultMatches?: Record<string, string>
}

export const DEFAULT_TELEGRAM_BOT_SETTINGS: TelegramBotSettings = {
  enabled: false,
  token: '',
  allowedUserIds: '',
  strictPrivacyLock: false,
  aiReplies: true,
  reminders: [],
  dailyDigestEnabled: false,
  dailyDigestTime: '09:00',
  lastUpdateOffset: 0,
  chatHistory: {},
  chatLastVaultMatches: {}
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

export interface TelegramPhotoSize {
  file_id: string
  file_unique_id?: string
  width: number
  height: number
  file_size?: number
}

export interface TelegramDocument {
  file_id: string
  file_unique_id?: string
  file_name?: string
  mime_type?: string
  file_size?: number
}

export interface TelegramVoice {
  file_id: string
  file_unique_id?: string
  duration: number
  mime_type?: string
  file_size?: number
}

export interface TelegramAudio {
  file_id: string
  file_unique_id?: string
  duration: number
  file_name?: string
  mime_type?: string
  file_size?: number
}

export interface TelegramFile {
  file_id: string
  file_unique_id?: string
  file_size?: number
  file_path?: string
}

export interface TelegramMessage {
  message_id: number
  from?: TelegramUser
  chat: TelegramChat
  date: number
  text?: string
  caption?: string
  photo?: TelegramPhotoSize[]
  document?: TelegramDocument
  voice?: TelegramVoice
  audio?: TelegramAudio
}

export interface TelegramCallbackQuery {
  id: string
  from: TelegramUser
  message?: TelegramMessage
  data?: string
}

export interface TelegramInlineKeyboardButton {
  text: string
  callback_data: string
}

export interface TelegramInlineKeyboardMarkup {
  inline_keyboard: TelegramInlineKeyboardButton[][]
}

export interface TelegramUpdate {
  update_id: number
  message?: TelegramMessage
  callback_query?: TelegramCallbackQuery
}

export interface TelegramApiResponse<T> {
  ok: boolean
  result?: T
  description?: string
  error_code?: number
}
