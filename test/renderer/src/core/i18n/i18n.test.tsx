import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  SUPPORTED_LANGUAGES,
  applyLanguageDomAttributes,
  loadAllLocaleDictionaries,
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

  it('auto-discovers all 28 locale files with Dari first, excludes Hebrew, and enforces 100% key parity with English', async () => {
    const codes = SUPPORTED_LANGUAGES.map((l) => l.code)
    expect(codes[0]).toBe('prs')
    expect(codes).not.toContain('he')
    expect(codes).toEqual(
      expect.arrayContaining([
        'prs', 'en', 'id', 'fa', 'ar', 'es', 'de', 'zh', 'fr', 'ja', 'ko', 'pt', 'tr',
        'ru', 'hi', 'it', 'vi', 'nl', 'ur', 'pl', 'uk', 'th', 'sv', 'ms',
        'el', 'cs', 'ro', 'bn'
      ])
    )
    expect(SUPPORTED_LANGUAGES.length).toBe(28)

    const enKeys = Object.keys(en).sort()
    const allDicts = await loadAllLocaleDictionaries()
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
    expect(normalizeAppLanguage('prs-AF')).toBe('prs')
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
    expect(normalizeAppLanguage('el-GR')).toBe('el')
    expect(normalizeAppLanguage('cs-CZ')).toBe('cs')
    expect(normalizeAppLanguage('ro-RO')).toBe('ro')
    expect(normalizeAppLanguage('bn-BD')).toBe('bn')
    expect(normalizeAppLanguage('zz')).toBe('en')
    expect(normalizeAppLanguage(undefined)).toBe('en')
  })

  it('translates UI keys and applies non-breaking DOM attributes for LTR and RTL', async () => {
    await loadAllLocaleDictionaries()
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
    expect(localStorage.getItem('lumina-boot-lang')).toBe('ar')
    expect(localStorage.getItem('lumina-boot-dir')).toBe('rtl')
    expect(localStorage.getItem('lumina-boot-loader-status')).toBe(t('loader.opening', undefined, 'ar'))

    expect(t('settings.mcp.connected', undefined, 'fa')).toBe('متصل شد')
    expect(t('settings.shortcuts.cat.general', undefined, 'fa')).toBe('عمومی')
    expect(t('graph.filters', undefined, 'fa')).toBe('فیلترها')
    expect(t('palette.searchCommands', undefined, 'fa')).toBe('جستجوی تنظیمات و دستورات...')
    expect(t('settings.mcp.connected', undefined, 'el')).toBe('Συνδεδεμένο')
    expect(t('settings.mcp.connected', undefined, 'prs')).toBe('وصل شد')
    expect(t('explorer.import', undefined, 'fa')).toBe('وارد کردن')
    expect(t('calendar.tab.calendar', undefined, 'fa')).toBe('تقویم')
    expect(t('calendar.today', undefined, 'prs')).toBe('امروز')
    expect(t('settings.mcp.connected', undefined, 'cs')).toBe('Připojeno')
    expect(t('settings.mcp.connected', undefined, 'ro')).toBe('Conectat')
    expect(t('settings.mcp.connected', undefined, 'bn')).toBe('সংযুক্ত')

    applyLanguageDomAttributes('prs')
    expect(document.documentElement.getAttribute('data-ui-dir')).toBe('rtl')

    applyLanguageDomAttributes('de')
    expect(document.documentElement.lang).toBe('de')
    expect(document.documentElement.getAttribute('data-ui-dir')).toBe('ltr')
  })

  it('switches languages, filters robustly, and keeps the LanguageSwitcher menu open while switching', () => {
    render(<LanguageSwitcher />)
    const btn = screen.getByTestId('titlebar-language-btn')
    expect(btn).toHaveTextContent('EN')

    fireEvent.click(btn)
    expect(screen.getByTestId('titlebar-language-menu')).toBeInTheDocument()

    // Search filters cleanly and clicking a language keeps the dropdown open
    const searchInput = screen.getByRole('textbox')
    fireEvent.change(searchInput, { target: { value: '中文' } })
    fireEvent.click(screen.getByRole('menuitemradio', { name: /简体中文/i }))
    expect(useSettingsStore.getState().settings.language).toBe('zh')
    expect(document.documentElement.lang).toBe('zh')
    expect(btn).toHaveTextContent('ZH')
    expect(screen.getByTestId('titlebar-language-menu')).toBeInTheDocument()

    // Clearing search lets user immediately preview another language without reopening
    fireEvent.change(searchInput, { target: { value: 'dari' } })
    fireEvent.click(screen.getByRole('menuitemradio', { name: /دری/i }))
    expect(useSettingsStore.getState().settings.language).toBe('prs')
    expect(document.documentElement.getAttribute('data-ui-dir')).toBe('rtl')
    expect(btn).toHaveTextContent('DR')
    expect(screen.getByTestId('titlebar-language-menu')).toBeInTheDocument()

    // Escape closes the dropdown
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('titlebar-language-menu')).not.toBeInTheDocument()
  })
})
