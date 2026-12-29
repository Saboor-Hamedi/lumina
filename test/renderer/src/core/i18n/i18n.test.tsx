import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  SUPPORTED_LANGUAGES,
  applyLanguageDomAttributes,
  getAllLocaleDictionaries,
  normalizeAppLanguage,
  t
} from '@renderer/core/i18n'
import { en } from '@renderer/core/i18n/locales/en'
import { useSettingsStore } from '@renderer/core/store/SettingStore'
import { LanguageSwitcher } from '@renderer/features/Layout/LanguageSwitcher'

describe('Lumina auto-discovered i18n system', () => {
  beforeEach(() => {
    useSettingsStore.setState((state) => ({
      settings: { ...state.settings, language: 'en' }
    }))
    applyLanguageDomAttributes('en')
  })

  it('auto-discovers all 23 locale files and enforces 100% key parity with English', () => {
    const codes = SUPPORTED_LANGUAGES.map((l) => l.code)
    expect(codes).toEqual(
      expect.arrayContaining([
        'en', 'id', 'fa', 'ar', 'es', 'de', 'zh', 'fr', 'ja', 'ko', 'pt', 'tr',
        'ru', 'hi', 'it', 'vi', 'nl', 'ur', 'pl', 'uk', 'th', 'sv', 'ms'
      ])
    )
    expect(SUPPORTED_LANGUAGES.length).toBeGreaterThanOrEqual(23)

    const enKeys = Object.keys(en).sort()
    const allDicts = getAllLocaleDictionaries()
    for (const meta of SUPPORTED_LANGUAGES) {
      const dict = allDicts[meta.code]
      expect(dict).toBeDefined()
      expect(Object.keys(dict).sort()).toEqual(enKeys)
      for (const key of enKeys as (keyof typeof en)[]) {
        expect(dict[key].trim().length).toBeGreaterThan(0)
      }
    }
  })

  it('normalizes locale codes safely and falls back to English for unknown inputs', () => {
    expect(normalizeAppLanguage('en-US')).toBe('en')
    expect(normalizeAppLanguage('id-ID')).toBe('id')
    expect(normalizeAppLanguage('fa-IR')).toBe('fa')
    expect(normalizeAppLanguage('ar-SA')).toBe('ar')
    expect(normalizeAppLanguage('es-MX')).toBe('es')
    expect(normalizeAppLanguage('de-DE')).toBe('de')
    expect(normalizeAppLanguage('zh-CN')).toBe('zh')
    expect(normalizeAppLanguage('fr-FR')).toBe('fr')
    expect(normalizeAppLanguage('ja-JP')).toBe('ja')
    expect(normalizeAppLanguage('ko-KR')).toBe('ko')
    expect(normalizeAppLanguage('pt-BR')).toBe('pt')
    expect(normalizeAppLanguage('tr-TR')).toBe('tr')
    expect(normalizeAppLanguage('pl-PL')).toBe('pl')
    expect(normalizeAppLanguage('uk-UA')).toBe('uk')
    expect(normalizeAppLanguage('th-TH')).toBe('th')
    expect(normalizeAppLanguage('sv-SE')).toBe('sv')
    expect(normalizeAppLanguage('ms-MY')).toBe('ms')
    expect(normalizeAppLanguage('zz')).toBe('en')
    expect(normalizeAppLanguage(undefined)).toBe('en')
  })

  it('translates UI keys and applies non-breaking DOM attributes for LTR and RTL', () => {
    expect(t('explorer.tab.notes', undefined, 'en')).toBe('Notes')
    expect(t('explorer.tab.notes', undefined, 'id')).toBe('Catatan')
    expect(t('explorer.tab.notes', undefined, 'fa')).toBe('یادداشت‌ها')
    expect(t('explorer.tab.notes', undefined, 'ar')).toBe('الملاحظات')
    expect(t('explorer.tab.notes', undefined, 'es')).toBe('Notas')
    expect(t('explorer.tab.notes', undefined, 'de')).toBe('Notizen')
    expect(t('explorer.tab.notes', undefined, 'zh')).toBe('笔记')
    expect(t('settings.workspace.title', undefined, 'pl')).toBe('Konfiguracja przestrzeni roboczej')
    expect(t('support.donate', undefined, 'th')).toBe('สนับสนุน')
    expect(t('sub.signInWithEmail', undefined, 'sv')).toBe('Logga in med e-post')
    expect(t('statusbar.words', undefined, 'ms')).toBe('perkataan')

    applyLanguageDomAttributes('ar')
    expect(document.documentElement.lang).toBe('ar')
    expect(document.documentElement.getAttribute('data-language')).toBe('ar')
    expect(document.documentElement.getAttribute('data-ui-dir')).toBe('rtl')

    applyLanguageDomAttributes('de')
    expect(document.documentElement.lang).toBe('de')
    expect(document.documentElement.getAttribute('data-ui-dir')).toBe('ltr')
  })

  it('switches languages and filters cleanly via TitleBar LanguageSwitcher', () => {
    render(<LanguageSwitcher />)
    const btn = screen.getByTestId('titlebar-language-btn')
    expect(btn).toHaveTextContent('EN')

    fireEvent.click(btn)
    expect(screen.getByTestId('titlebar-language-menu')).toBeInTheDocument()

    // Search filters the 7+ languages cleanly
    const searchInput = screen.getByRole('textbox')
    fireEvent.change(searchInput, { target: { value: '中文' } })
    fireEvent.click(screen.getByRole('menuitemradio', { name: /简体中文/i }))
    expect(useSettingsStore.getState().settings.language).toBe('zh')
    expect(document.documentElement.lang).toBe('zh')
    expect(btn).toHaveTextContent('ZH')

    fireEvent.click(btn)
    fireEvent.click(screen.getByRole('menuitemradio', { name: /العربية/i }))
    expect(useSettingsStore.getState().settings.language).toBe('ar')
    expect(document.documentElement.getAttribute('data-ui-dir')).toBe('rtl')
    expect(btn).toHaveTextContent('AR')
  })
})
