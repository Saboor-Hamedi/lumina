/**
 * Project Structure Standard: core/i18n/index.ts
 * Zero-boilerplate, auto-discovered i18n engine for Lumina Desktop.
 *
 * Adding a new language requires ONLY creating `core/i18n/locales/<code>.ts`
 * exporting `meta: LanguageMeta` and `messages: TranslationDictionary`.
 * TitleBar, Settings, fallback logic, and key-parity tests pick it up automatically.
 */

export * from './textNormalization'
export * from './fontStack'
export * from './bidiExtension'
export * from './wikilinkImeGuard'
export { LanguageFlag, type LanguageFlagProps } from './LanguageFlag'

import { useCallback } from 'react'
import { useSettingsStore } from '../store/SettingStore'
import { en, meta as enMeta, type TranslationDictionary, type TranslationKey } from './locales/en'
import {
  DEFAULT_APP_LANGUAGE,
  type AppLanguage,
  type LanguageMeta,
  type LocaleModule
} from './types'

// Auto-discover every locale module under `./locales/*.ts` (zero manual registration)
const discoveredLocaleModules = import.meta.glob<Partial<LocaleModule>>('./locales/*.ts', {
  eager: true
})

const DICTIONARIES: Record<string, TranslationDictionary> = { en }
const META_BY_CODE: Record<string, LanguageMeta> = { en: enMeta }

for (const mod of Object.values(discoveredLocaleModules)) {
  if (mod?.meta?.code && mod?.messages) {
    const code = mod.meta.code.trim().toLowerCase()
    META_BY_CODE[code] = { ...mod.meta, code }
    DICTIONARIES[code] = mod.messages
  }
}

export const SUPPORTED_LANGUAGES: readonly LanguageMeta[] = Object.values(META_BY_CODE).sort(
  (a, b) => (a.order ?? 99) - (b.order ?? 99) || a.englishName.localeCompare(b.englishName)
)

let activeLanguage: AppLanguage = (() => {
  try {
    if (typeof localStorage !== 'undefined') {
      const cached = localStorage.getItem('lumina-boot-lang')
      if (cached) {
        const clean = cached.trim().toLowerCase()
        if (META_BY_CODE[clean]) return clean
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_APP_LANGUAGE
})()

/** Safely normalizes any stored or browser locale string to an installed AppLanguage. */
export function normalizeAppLanguage(raw: unknown): AppLanguage {
  if (typeof raw !== 'string') return DEFAULT_APP_LANGUAGE
  const clean = raw.trim().toLowerCase()
  if (META_BY_CODE[clean]) return clean
  const prefix = clean.split(/[-_]/)[0]
  if (META_BY_CODE[prefix]) return prefix
  return DEFAULT_APP_LANGUAGE
}

export function getLanguageMeta(lang: AppLanguage): LanguageMeta {
  return META_BY_CODE[normalizeAppLanguage(lang)] ?? enMeta
}

export function getAllLocaleDictionaries(): Readonly<Record<string, TranslationDictionary>> {
  return DICTIONARIES
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (_, k: string) =>
    vars[k] !== undefined ? String(vars[k]) : `{${k}}`
  )
}

/** Applies language & direction attributes to <html> without breaking CM6/Canvas coordinates. */
export function applyLanguageDomAttributes(lang: unknown): AppLanguage {
  const normalized = normalizeAppLanguage(lang)
  activeLanguage = normalized
  const meta = getLanguageMeta(normalized)
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    root.lang = meta.code
    root.setAttribute('data-language', meta.code)
    root.setAttribute('data-ui-dir', meta.dir)
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('lumina-boot-lang', meta.code)
      localStorage.setItem('lumina-boot-dir', meta.dir)
      const dict = DICTIONARIES[normalized] ?? en
      const openingText = dict['loader.opening'] ?? en['loader.opening']
      if (openingText) {
        localStorage.setItem('lumina-boot-loader-status', openingText)
      }
    }
  } catch {
    // ignore storage errors
  }
  return normalized
}

export function getActiveLanguage(): AppLanguage {
  try {
    const storeLang = useSettingsStore.getState()?.settings?.language
    if (storeLang) return normalizeAppLanguage(storeLang)
  } catch {
    // Store not initialized yet
  }
  return activeLanguage
}

/** Translates a UI key in the active (or specified) language with guaranteed English fallback. */
export function t(
  key: TranslationKey,
  vars?: Record<string, string | number>,
  langOverride?: AppLanguage
): string {
  const lang = langOverride ? normalizeAppLanguage(langOverride) : getActiveLanguage()
  const dict = DICTIONARIES[lang] ?? en
  const raw = dict[key] ?? en[key] ?? key
  return interpolate(raw, vars)
}

/** Reactive React hook bound to `useSettingsStore.settings.language`. */
export function useI18n(): {
  language: AppLanguage
  meta: LanguageMeta
  isRtl: boolean
  setLanguage: (next: AppLanguage) => void
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
} {
  const rawLang = useSettingsStore((s) => s.settings?.language)
  const updateSetting = useSettingsStore((s) => s.updateSetting)
  const language = normalizeAppLanguage(rawLang ?? activeLanguage)
  const meta = getLanguageMeta(language)

  const setLanguage = useCallback(
    (next: AppLanguage) => {
      const normalized = applyLanguageDomAttributes(next)
      void updateSetting('language', normalized)
    },
    [updateSetting]
  )

  const translate = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => t(key, vars, language),
    [language]
  )

  return {
    language,
    meta,
    isRtl: meta.dir === 'rtl',
    setLanguage,
    t: translate
  }
}

export {
  DEFAULT_APP_LANGUAGE,
  type AppLanguage,
  type LanguageMeta,
  type LocaleModule,
  type TranslationKey,
  type TranslationDictionary
}
