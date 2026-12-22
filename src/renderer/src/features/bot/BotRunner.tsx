import { useEffect } from 'react'
import { useSettingsStore } from '../../core/store/SettingStore'
import { DEFAULT_TELEGRAM_BOT_SETTINGS, type TelegramBotSettings } from './botTypes'
import { startTelegramBot, stopTelegramBot } from './botService'

/**
 * Headless mount that automatically starts/stops the Telegram bot long-polling loop
 * based on `settings.telegramBot` in `app_config.json`.
 */
export function BotRunner(): null {
  const botSettings = useSettingsStore(
    (s) => (s.settings.telegramBot as TelegramBotSettings | undefined) ?? DEFAULT_TELEGRAM_BOT_SETTINGS
  )
  const enabled = botSettings.enabled
  const token = botSettings.token

  useEffect(() => {
    if (enabled && token.trim()) {
      void startTelegramBot(botSettings)
    } else {
      stopTelegramBot()
    }
    return () => {
      stopTelegramBot()
    }
    // Restart only when enabled state or token changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, token])

  return null
}

export default BotRunner
