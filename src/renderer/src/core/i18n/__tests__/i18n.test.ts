import { beforeEach, describe, expect, it } from 'vitest'
import {
  SUPPORTED_LANGUAGES,
  applyLanguageDomAttributes,
  buildFontFamilyStack,
  getAllLocaleDictionaries,
  getLanguageMeta,
  isLocaleLoaded,
  loadAllLocaleDictionaries,
  loadLocale,
  normalizeAppLanguage,
  resetLocaleCacheForTesting,
  t
} from '../index'
import { en, type TranslationKey } from '../locales/en'
import { LOCALE_REGISTRY } from '../localeRegistry'

function extractPlaceholders(str: string): string {
  const vars = new Set<string>()
  const re = /\{(\w+)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(str))) {
    vars.add(m[1])
  }
  return [...vars].sort().join(',')
}

describe('i18n engine & locale robustness', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('lang')
    document.documentElement.removeAttribute('data-language')
    document.documentElement.removeAttribute('data-ui-dir')
    resetLocaleCacheForTesting()
  })

  it('registers all installed locales with valid unique metadata', () => {
    expect(SUPPORTED_LANGUAGES.length).toBeGreaterThanOrEqual(28)
    expect(LOCALE_REGISTRY.length).toBe(SUPPORTED_LANGUAGES.length)
    const codes = new Set<string>()
    for (const lang of SUPPORTED_LANGUAGES) {
      expect(lang.code).toMatch(/^[a-z]{2,4}$/)
      expect(codes.has(lang.code)).toBe(false)
      codes.add(lang.code)
      expect(lang.shortCode.length).toBeGreaterThan(0)
      expect(lang.nativeName.length).toBeGreaterThan(0)
      expect(lang.englishName.length).toBeGreaterThan(0)
      expect(lang.dir === 'ltr' || lang.dir === 'rtl').toBe(true)
    }
  })

  it('normalizes regional/uppercase/invalid language tags safely', () => {
    expect(normalizeAppLanguage('FA-IR')).toBe('fa')
    expect(normalizeAppLanguage('zh_CN')).toBe('zh')
    expect(normalizeAppLanguage('  Es  ')).toBe('es')
    expect(normalizeAppLanguage('prs')).toBe('prs')
    expect(normalizeAppLanguage('xx-unknown')).toBe('en')
    expect(normalizeAppLanguage('')).toBe('en')
    expect(normalizeAppLanguage(null)).toBe('en')
    expect(normalizeAppLanguage(undefined)).toBe('en')
  })

  it('interpolates variables and preserves missing placeholders safely', () => {
    expect(t('statusbar.planTooltip', { plan: 'Pro', pct: 80 }, 'en')).toContain('Pro')
    expect(t('statusbar.planTooltip', { plan: 'Pro', pct: 80 }, 'en')).toContain('80')
    expect(t('statusbar.planTooltip', { plan: 'Pro' }, 'en')).toContain('{pct}')
    // Never falls into prototype properties
    expect(t('statusbar.planTooltip', {} as Record<string, string>, 'en')).toContain('{plan}')
  })

  it('applies DOM lang/dir attributes idempotently without throwing', () => {
    expect(applyLanguageDomAttributes('fa')).toBe('fa')
    expect(document.documentElement.lang).toBe('fa')
    expect(document.documentElement.getAttribute('data-language')).toBe('fa')
    expect(document.documentElement.getAttribute('data-ui-dir')).toBe('rtl')
    expect(localStorage.getItem('lumina-boot-lang')).toBe('fa')
    expect(localStorage.getItem('lumina-boot-dir')).toBe('rtl')

    expect(applyLanguageDomAttributes('en')).toBe('en')
    expect(document.documentElement.getAttribute('data-ui-dir')).toBe('ltr')
  })

  it('caps in-memory non-English dictionary cache via LRU while keeping en and active pinned', async () => {
    expect(isLocaleLoaded('en')).toBe(true)
    const sample = ['es', 'fr', 'de', 'it', 'pt', 'nl', 'sv', 'pl']
    for (const code of sample) {
      await loadLocale(code)
    }
    const cachedCodes = Object.keys(getAllLocaleDictionaries())
    expect(cachedCodes).toContain('en')
    // Max 5 non-en cached + en = 6
    expect(cachedCodes.length).toBeLessThanOrEqual(6)
    expect(isLocaleLoaded('pl')).toBe(true)
  })

  it('maintains 100% key and placeholder parity across all 28 locales', async () => {
    const dicts = await loadAllLocaleDictionaries()
    const enKeys = Object.keys(en) as TranslationKey[]

    for (const lang of SUPPORTED_LANGUAGES) {
      const dict = dicts[lang.code]
      expect(dict, `missing loaded dict for ${lang.code}`).toBeDefined()
      const meta = getLanguageMeta(lang.code)
      expect(meta.code).toBe(lang.code)
      expect(meta.dir).toBe(lang.dir)

      for (const key of enKeys) {
        const value = dict[key]
        expect(typeof value, `${lang.code}:${key} should be string`).toBe('string')
        expect(value.trim().length, `${lang.code}:${key} should not be empty`).toBeGreaterThan(0)
        expect(
          extractPlaceholders(value),
          `placeholder mismatch in ${lang.code}:${key}`
        ).toBe(extractPlaceholders(en[key]))
      }
    }
  })

  it('composes font family stacks with full multilingual script fallbacks and deduplication', () => {
    const sans = buildFontFamilyStack('Inter', false)
    expect(sans.startsWith('Inter,')).toBe(true)
    expect(sans).toContain("'Vazirmatn'")
    expect(sans).toContain("'Noto Sans Arabic'")
    expect(sans).toContain("'Nirmala UI'")
    expect(sans).toContain("'Leelawadee UI'")
    expect(sans).toContain("'PingFang SC'")
    expect(sans.endsWith('sans-serif')).toBe(true)

    const mono = buildFontFamilyStack('Fira Code', true)
    expect(mono.startsWith("'Fira Code',")).toBe(true)
    // Deduplicated
    expect(mono.match(/'Fira Code'/g)?.length).toBe(1)
    expect(mono.endsWith('monospace')).toBe(true)

    const sys = buildFontFamilyStack('System Default', false)
    expect(sys).not.toContain('System Default')
  })
})
