---
title: Lumina Multi-Language & Internationalization (i18n)
category: Features & Architecture
---

# Multi-Language Support in Lumina

Lumina supports **28 interface languages** out of the box with instant, zero-reload switching, country flag icons, localized boot screen loader, and full bidirectional (LTR & RTL) text safety.

## Core Guarantee: Your Notes Are Never Translated

Switching Lumina's app language **only changes Lumina's interface chrome** (title bar, sidebar tabs, status bar, settings panels, modals, recorder controls, donation/subscription/login screens, and table menus).

- User notes, Markdown files, folders, titles, and code blocks are **never modified or translated**.
- If you write notes in English and switch the app to Persian (or write in Persian and switch to English), your note text stays exactly as you wrote it.
- Editor lines use per-line `unicode-bidi: plaintext` so mixed LTR/RTL paragraphs align naturally without shifting code blocks (`direction: ltr`) or breaking CodeMirror / Canvas layout coordinates.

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

## How Users Switch Languages

1. **Title Bar Language Switcher**: Click the compact country flag + language code button (`DR`, `EN`, `ID`, `FA`, etc.) in the top Title Bar to open a searchable, keyboard-navigable dropdown of all 28 languages. Clicking a language or pressing `Enter` switches live while keeping the dropdown open and cursor focused in the search box so users can preview multiple languages effortlessly (`Esc` or click outside closes it).
2. **Settings → Look & Feel → Theme & Accent**: Select any language from the **Language** dropdown.
3. **Persistence**: The selected language is saved globally in `app_config.json` (`language` in `APP_CONFIG_ONLY_KEYS`), so it persists across restarts and workspaces without touching vault files.

## Auto-Discovery Architecture (Developer Reference)

Lumina uses a zero-boilerplate, zero-dependency i18n engine in `src/renderer/src/core/i18n/`:

- `core/i18n/index.ts` auto-discovers every `core/i18n/locales/*.ts` file via `import.meta.glob('./locales/*.ts', { eager: true })`.
- `core/i18n/locales/en.ts` is the authoritative TypeScript source of truth (`TranslationKey` & `TranslationDictionary`).
- Adding a new language requires creating **only one file** in `core/i18n/locales/<code>.ts` exporting `meta: LanguageMeta` and `messages: TranslationDictionary`. TypeScript and `test/renderer/src/core/i18n/i18n.test.tsx` automatically enforce 100% key parity across every discovered locale.
- React components use `useI18n()` (`{ t, language, setLanguage, dir }`); imperative DOM widgets (CodeMirror tables, toolbars) use `t(key, vars)`.
