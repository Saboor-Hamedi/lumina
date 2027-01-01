---
title: Brinsharp Multi-Language & Internationalization (i18n)
category: Features & Architecture
---

# Multi-Language Support in Brinsharp

Brinsharp ships with **28 interface languages** out of the box, with live switching (no restart required), country flag icons, OS-native script font fallbacks, and full bidirectional (LTR and RTL) text support.

## Your Notes Are Never Translated

Changing Brinsharp's app language **only changes the interface** (title bar, sidebar tabs, status bar, settings panels, modals, recorder controls, account screens, and table menus).

- Your notes, Markdown files, folders, titles, and code blocks are never modified or translated.
- If you write notes in English and switch the interface to Persian (or write in Persian and switch to English), your note text stays exactly as you wrote it.
- Editor lines use per-line `unicode-bidi: plaintext` so mixed LTR and RTL paragraphs align naturally without shifting code blocks (`direction: ltr`) or breaking CodeMirror and Canvas coordinates.

## Supported Languages (28 Total)

| # | Code | Native Name | English Name | Direction |
| :-: | :--- | :--- | :--- | :-: |
| 1 | `prs` | دری | Dari | RTL |
| 2 | `en` | English | English | LTR |
| 3 | `id` | Bahasa Indonesia | Indonesian | LTR |
| 4 | `fa` | فارسی | Persian | RTL |
| 5 | `ar` | العربية | Arabic | RTL |
| 6 | `es` | Español | Spanish | LTR |
| 7 | `de` | Deutsch | German | LTR |
| 8 | `zh` | 简体中文 | Chinese (Simplified) | LTR |
| 9 | `fr` | Français | French | LTR |
| 10 | `ja` | 日本語 | Japanese | LTR |
| 11 | `ko` | 한국어 | Korean | LTR |
| 12 | `pt` | Português | Portuguese | LTR |
| 13 | `tr` | Türkçe | Turkish | LTR |
| 14 | `ru` | Русский | Russian | LTR |
| 15 | `hi` | हिन्दी | Hindi | LTR |
| 16 | `it` | Italiano | Italian | LTR |
| 17 | `vi` | Tiếng Việt | Vietnamese | LTR |
| 18 | `nl` | Nederlands | Dutch | LTR |
| 19 | `ur` | اردو | Urdu | RTL |
| 20 | `pl` | Polski | Polish | LTR |
| 21 | `uk` | Українська | Ukrainian | LTR |
| 22 | `th` | ไทย | Thai | LTR |
| 23 | `sv` | Svenska | Swedish | LTR |
| 24 | `ms` | Bahasa Melayu | Malay | LTR |
| 25 | `el` | Ελληνικά | Greek | LTR |
| 26 | `cs` | Čeština | Czech | LTR |
| 27 | `ro` | Română | Romanian | LTR |
| 28 | `bn` | বাংলা | Bengali | LTR |

## Switching Languages

1. **Title Bar Language Switcher**: Click the flag + language code button (`DR`, `EN`, `ID`, `FA`, etc.) in the Title Bar to open a searchable dropdown of all 28 languages. Clicking a language or pressing `Enter` switches immediately while keeping the dropdown open so you can preview languages quickly (`Esc` or clicking outside closes it).
2. **Settings -> Look & Feel -> Theme & Accent**: Choose any language from the **Language** dropdown.
3. **Persistence**: The selected language is saved globally in `app_config.json` (`language` in `APP_CONFIG_ONLY_KEYS`), so it persists across restarts and workspaces without touching vault files.

## Architecture (Developer Reference)

Brinsharp's i18n engine lives in `src/renderer/src/core/i18n/`:

- `core/i18n/index.ts` lazy-loads locale bundles on demand with an in-memory LRU cache and retry backoff, keeping initial startup light instead of eagerly bundling all 28 dictionaries.
- `core/i18n/locales/en.ts` is the TypeScript source of truth (`TranslationKey` and `TranslationDictionary`) and serves as the fallback dictionary.
- Adding a new language means creating one file in `core/i18n/locales/<code>.ts` exporting `meta: LanguageMeta` and `messages: TranslationDictionary`. TypeScript and `test/renderer/src/core/i18n/i18n.test.tsx` enforce 100% key parity across every locale.
- React components use `useI18n()` (`{ t, language, setLanguage, dir }`); imperative DOM widgets (CodeMirror tables and toolbars) call `t(key, vars)`.
