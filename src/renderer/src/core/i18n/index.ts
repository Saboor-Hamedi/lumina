/**
 * Project Structure Standard: core/i18n/index.ts
 * High-performance lazy-loaded i18n engine for Lumina Desktop.
 *
 * Only English (`en`) is bundled eagerly for instant startup (<1s cold boot).
 * All other locales are discovered via lazy `import.meta.glob` (excluding `en.ts`)
 * and loaded on demand when selected or restored on boot.
 *
 * Robustness guarantees:
 * - Bounded LRU cache of non-active dictionaries to keep memory flat across sessions.
 * - Cooldown-backed retry tracking so a failed chunk never triggers an infinite loop.
 * - Race-safe notifications: switching rapidly never re-renders the UI for stale locales.
 * - Pure `t()` lookups with strict type guards and guaranteed English fallback.
 */

export * from './textNormalization'
export * from './fontStack'
export * from './bidiExtension'
export * from './wikilinkImeGuard'
export { LanguageFlag, type LanguageFlagProps } from './LanguageFlag'

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useSettingsStore } from '../store/SettingStore'
import { en, meta as enMeta, type TranslationDictionary, type TranslationKey } from './locales/en'
import { LOCALE_REGISTRY } from './localeRegistry'
import {
  DEFAULT_APP_LANGUAGE,
  type AppLanguage,
  type LanguageMeta,
  type LocaleModule
} from './types'

// Lazy-discover every non-English locale module under `./locales/*.ts`.
// Excluding `en.ts` prevents Vite from bundling it both statically and dynamically.
const lazyLocaleLoaders = import.meta.glob<Partial<LocaleModule>>([
  './locales/*.ts',
  '!./locales/en.ts'
])

/** Maximum number of non-English dictionaries retained in RAM at once (active locale is always pinned). */
const MAX_CACHED_NON_EN_LOCALES = 5

/** Failure backoff before retrying a locale chunk that failed to load. */
const FAILED_RETRY_COOLDOWN_MS = 30_000
const MAX_AUTO_RETRIES = 2

interface FailureState {
  count: number
  lastFailedAt: number
}

const DICTIONARIES: Record<string, TranslationDictionary> = { en }
const CACHE_ORDER: string[] = [] // LRU order for non-en cached codes (oldest at index 0)
const META_BY_CODE: Record<string, LanguageMeta> = { en: enMeta }
const LOADER_BY_CODE: Record<string, () => Promise<Partial<LocaleModule>>> = {}
const IN_FLIGHT_LOADS = new Map<string, Promise<TranslationDictionary>>()
const FAILED_LOADS = new Map<string, FailureState>()

for (const meta of LOCALE_REGISTRY) {
  const code = meta.code.trim().toLowerCase()
  META_BY_CODE[code] = { ...meta, code }
}

for (const [path, loader] of Object.entries(lazyLocaleLoaders)) {
  const match = path.match(/\/([^/]+)\.ts$/)
  if (!match) continue
  const code = match[1].trim().toLowerCase()
  if (code === DEFAULT_APP_LANGUAGE) continue
  LOADER_BY_CODE[code] = loader
  if (!META_BY_CODE[code]) {
    META_BY_CODE[code] = {
      code,
      shortCode: code.slice(0, 2).toUpperCase(),
      nativeName: code.toUpperCase(),
      englishName: code.toUpperCase(),
      dir: 'ltr',
      order: 99
    }
  }
}

export const SUPPORTED_LANGUAGES: readonly LanguageMeta[] = Object.values(META_BY_CODE).sort(
  (a, b) => (a.order ?? 99) - (b.order ?? 99) || a.englishName.localeCompare(b.englishName)
)

// Lightweight subscription store so React components re-render the instant the active locale changes state
let localeVersion = 0
const localeListeners = new Set<() => void>()

function notifyLocaleChanged(): void {
  localeVersion++
  localeListeners.forEach((listener) => listener())
}

function subscribeLocaleStore(listener: () => void): () => void {
  localeListeners.add(listener)
  return () => localeListeners.delete(listener)
}

function getLocaleSnapshot(): number {
  return localeVersion
}

function touchCache(code: string): void {
  if (code === DEFAULT_APP_LANGUAGE) return
  const idx = CACHE_ORDER.indexOf(code)
  if (idx !== -1) CACHE_ORDER.splice(idx, 1)
  CACHE_ORDER.push(code)
}

function evictExcessLocales(pinCode?: string): void {
  while (CACHE_ORDER.length > MAX_CACHED_NON_EN_LOCALES) {
    const oldest = CACHE_ORDER[0]
    if (!oldest || oldest === activeLanguage || oldest === pinCode) {
      // Rotate pinned entry to the back so we can check the next candidate
      const nextEvictIdx = CACHE_ORDER.findIndex((c) => c !== activeLanguage && c !== pinCode)
      if (nextEvictIdx === -1) break
      const [evicted] = CACHE_ORDER.splice(nextEvictIdx, 1)
      delete DICTIONARIES[evicted]
    } else {
      CACHE_ORDER.shift()
      delete DICTIONARIES[oldest]
    }
  }
}

function writeBootLoaderStatus(dict: TranslationDictionary): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const openingText = dict['loader.opening'] ?? en['loader.opening']
      if (typeof openingText === 'string' && openingText) {
        if (localStorage.getItem('lumina-boot-loader-status') !== openingText) {
          localStorage.setItem('lumina-boot-loader-status', openingText)
        }
      }
    }
  } catch {
    // ignore storage errors
  }
}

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
  if (!clean) return DEFAULT_APP_LANGUAGE
  if (META_BY_CODE[clean]) return clean
  const prefix = clean.split(/[-_]/)[0]
  if (prefix && META_BY_CODE[prefix]) return prefix
  return DEFAULT_APP_LANGUAGE
}

export function getLanguageMeta(lang: AppLanguage): LanguageMeta {
  return META_BY_CODE[normalizeAppLanguage(lang)] ?? enMeta
}

/** Returns true if a locale dictionary is already loaded in memory. */
export function isLocaleLoaded(lang: AppLanguage): boolean {
  return Boolean(DICTIONARIES[normalizeAppLanguage(lang)])
}

/** Returns true if a locale dictionary chunk is currently being fetched. */
export function isLocaleLoading(lang: AppLanguage): boolean {
  return IN_FLIGHT_LOADS.has(normalizeAppLanguage(lang))
}

function shouldSkipFailedLoad(code: string, forceRetry: boolean): boolean {
  if (forceRetry) return false
  const state = FAILED_LOADS.get(code)
  if (!state) return false
  if (state.count >= MAX_AUTO_RETRIES && Date.now() - state.lastFailedAt < FAILED_RETRY_COOLDOWN_MS) {
    return true
  }
  if (Date.now() - state.lastFailedAt < FAILED_RETRY_COOLDOWN_MS) {
    return true
  }
  return false
}

export interface LoadLocaleOptions {
  /** Bypass recent failure backoff (e.g. when the user explicitly selects the language). */
  forceRetry?: boolean
  /** Skip LRU eviction (used by `loadAllLocaleDictionaries` for parity checks/diagnostics). */
  skipEviction?: boolean
}

/** Dynamically loads a single locale dictionary on demand and caches it with bounded LRU eviction. */
export function loadLocale(
  lang: AppLanguage,
  options: LoadLocaleOptions = {}
): Promise<TranslationDictionary> {
  const code = normalizeAppLanguage(lang)
  const existingDict = DICTIONARIES[code]
  if (existingDict) {
    touchCache(code)
    return Promise.resolve(existingDict)
  }

  const existingPromise = IN_FLIGHT_LOADS.get(code)
  if (existingPromise) return existingPromise

  const loader = LOADER_BY_CODE[code]
  if (!loader) {
    return Promise.resolve(en)
  }

  const forceRetry = Boolean(options.forceRetry)
  if (shouldSkipFailedLoad(code, forceRetry)) {
    return Promise.resolve(en)
  }

  const promise = loader()
    .then((mod) => {
      if (mod?.meta?.code && typeof mod.meta.code === 'string') {
        const metaCode = mod.meta.code.trim().toLowerCase()
        if (metaCode === code) {
          META_BY_CODE[code] = { ...mod.meta, code }
        }
      }
      if (mod?.messages && typeof mod.messages === 'object') {
        FAILED_LOADS.delete(code)
        DICTIONARIES[code] = mod.messages
        touchCache(code)
        if (!options.skipEviction) {
          evictExcessLocales(code)
        }
        if (code === activeLanguage) {
          writeBootLoaderStatus(mod.messages)
          notifyLocaleChanged()
        }
        return mod.messages
      }
      const prev = FAILED_LOADS.get(code)
      FAILED_LOADS.set(code, { count: (prev?.count ?? 0) + 1, lastFailedAt: Date.now() })
      console.warn(`[i18n] Locale module "${code}" loaded without a valid messages dictionary; falling back to English.`)
      return en
    })
    .catch((err) => {
      const prev = FAILED_LOADS.get(code)
      FAILED_LOADS.set(code, { count: (prev?.count ?? 0) + 1, lastFailedAt: Date.now() })
      console.warn(`[i18n] Failed to load locale "${code}"; falling back to English.`, err)
      return en
    })
    .finally(() => {
      IN_FLIGHT_LOADS.delete(code)
      if (code === activeLanguage && !DICTIONARIES[code]) {
        // Notify loading spinners to settle even on failure
        notifyLocaleChanged()
      }
    })

  IN_FLIGHT_LOADS.set(code, promise)
  if (code === activeLanguage) {
    notifyLocaleChanged()
  }
  return promise
}

/** Loads every installed locale dictionary (used by parity tests and diagnostics). */
export async function loadAllLocaleDictionaries(): Promise<
  Readonly<Record<string, TranslationDictionary>>
> {
  await Promise.all(
    SUPPORTED_LANGUAGES.map((meta) => loadLocale(meta.code, { forceRetry: true, skipEviction: true }))
  )
  return DICTIONARIES
}

export function getAllLocaleDictionaries(): Readonly<Record<string, TranslationDictionary>> {
  return DICTIONARIES
}

/** Clears cached non-English dictionaries and failure state (primarily for tests/diagnostics). */
export function resetLocaleCacheForTesting(): void {
  for (const key of Object.keys(DICTIONARIES)) {
    if (key !== DEFAULT_APP_LANGUAGE) {
      delete DICTIONARIES[key]
    }
  }
  CACHE_ORDER.length = 0
  IN_FLIGHT_LOADS.clear()
  FAILED_LOADS.clear()
  activeLanguage = DEFAULT_APP_LANGUAGE
  notifyLocaleChanged()
}

// Kick off background load of the user's saved non-English language immediately on boot
if (activeLanguage !== DEFAULT_APP_LANGUAGE) {
  void loadLocale(activeLanguage)
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (_, k: string) =>
    Object.prototype.hasOwnProperty.call(vars, k) && vars[k] !== undefined && vars[k] !== null
      ? String(vars[k])
      : `{${k}}`
  )
}

/** Applies language & direction attributes to <html> without breaking CM6/Canvas coordinates. */
export function applyLanguageDomAttributes(lang: unknown): AppLanguage {
  const normalized = normalizeAppLanguage(lang)
  const changed = activeLanguage !== normalized
  activeLanguage = normalized
  const meta = getLanguageMeta(normalized)

  if (typeof document !== 'undefined') {
    const root = document.documentElement
    if (root.lang !== meta.code) root.lang = meta.code
    if (root.getAttribute('data-language') !== meta.code) {
      root.setAttribute('data-language', meta.code)
    }
    if (root.getAttribute('data-ui-dir') !== meta.dir) {
      root.setAttribute('data-ui-dir', meta.dir)
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      if (localStorage.getItem('lumina-boot-lang') !== meta.code) {
        localStorage.setItem('lumina-boot-lang', meta.code)
      }
      if (localStorage.getItem('lumina-boot-dir') !== meta.dir) {
        localStorage.setItem('lumina-boot-dir', meta.dir)
      }
      if (DICTIONARIES[normalized]) {
        writeBootLoaderStatus(DICTIONARIES[normalized])
      }
    }
  } catch {
    // ignore storage errors
  }

  if (DICTIONARIES[normalized]) {
    touchCache(normalized)
    if (changed) notifyLocaleChanged()
  } else {
    void loadLocale(normalized, { forceRetry: changed })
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

/**
 * Pure translation lookup in the active (or specified) language with guaranteed English fallback.
 * Never triggers side-effect network loads or throws on malformed dictionary entries.
 */
export function t(
  key: TranslationKey,
  vars?: Record<string, string | number>,
  langOverride?: AppLanguage
): string {
  const lang = langOverride ? normalizeAppLanguage(langOverride) : getActiveLanguage()
  const dict = DICTIONARIES[lang]
  const rawCandidate = dict ? dict[key] : undefined
  const rawFallback = en[key]
  const raw =
    typeof rawCandidate === 'string' && rawCandidate.length > 0
      ? rawCandidate
      : typeof rawFallback === 'string'
        ? rawFallback
        : String(key)
  return interpolate(raw, vars)
}

/** Reactive React hook bound to `useSettingsStore.settings.language` + lazy locale loading. */
export function useI18n(): {
  language: AppLanguage
  meta: LanguageMeta
  isRtl: boolean
  isLoading: boolean
  setLanguage: (next: AppLanguage) => void
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
} {
  const version = useSyncExternalStore(subscribeLocaleStore, getLocaleSnapshot, getLocaleSnapshot)
  const rawLang = useSettingsStore((s) => s.settings?.language)
  const updateSetting = useSettingsStore((s) => s.updateSetting)
  const language = normalizeAppLanguage(rawLang ?? activeLanguage)
  const meta = getLanguageMeta(language)
  const isLoading = !DICTIONARIES[language] && IN_FLIGHT_LOADS.has(language)

  useEffect(() => {
    if (!DICTIONARIES[language]) {
      void loadLocale(language)
    }
  }, [language])

  const setLanguage = useCallback(
    (next: AppLanguage) => {
      const normalized = applyLanguageDomAttributes(next)
      void updateSetting('language', normalized)
    },
    [updateSetting]
  )

  const translate = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => t(key, vars, language),
    [language, version]
  )

  return {
    language,
    meta,
    isRtl: meta.dir === 'rtl',
    isLoading,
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
