/**
 * Project Structure Standard: core/i18n/types.ts
 * Shared types for Lumina's auto-discovered multi-language UI system.
 * To add a new language, simply create `core/i18n/locales/<code>.ts` exporting
 * `meta: LanguageMeta` and `messages: TranslationDictionary` — everything else is automatic.
 */

import type { TranslationDictionary } from './locales/en'

export type AppLanguage = string

export interface LanguageMeta {
  code: string
  shortCode: string
  nativeName: string
  englishName: string
  dir: 'ltr' | 'rtl'
  /** Optional sort weight (lower appears first; English = 0). */
  order?: number
}

export interface LocaleModule {
  meta: LanguageMeta
  messages: TranslationDictionary
}

export const DEFAULT_APP_LANGUAGE = 'en'
