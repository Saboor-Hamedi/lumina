/**
 * Project Structure Standard: core/i18n/localeRegistry.ts
 * Lightweight metadata-only manifest for all installed Lumina locales.
 *
 * Keeping metadata separate from the ~930 KB translation dictionaries lets the app
 * boot instantly (only loading English + the user's active locale on demand) while
 * still rendering the full searchable LanguageSwitcher immediately.
 */

import type { LanguageMeta } from './types'

export const LOCALE_REGISTRY: readonly LanguageMeta[] = [
  { code: 'prs', shortCode: 'DR', nativeName: 'دری', englishName: 'Dari', dir: 'rtl', order: -1 },
  { code: 'en', shortCode: 'EN', nativeName: 'English', englishName: 'English', dir: 'ltr', order: 0 },
  { code: 'id', shortCode: 'ID', nativeName: 'Bahasa Indonesia', englishName: 'Indonesian', dir: 'ltr', order: 1 },
  { code: 'fa', shortCode: 'FA', nativeName: 'فارسی', englishName: 'Persian', dir: 'rtl', order: 2 },
  { code: 'ar', shortCode: 'AR', nativeName: 'العربية', englishName: 'Arabic', dir: 'rtl', order: 3 },
  { code: 'es', shortCode: 'ES', nativeName: 'Español', englishName: 'Spanish', dir: 'ltr', order: 4 },
  { code: 'de', shortCode: 'DE', nativeName: 'Deutsch', englishName: 'German', dir: 'ltr', order: 5 },
  { code: 'zh', shortCode: 'ZH', nativeName: '简体中文', englishName: 'Chinese (Simplified)', dir: 'ltr', order: 6 },
  { code: 'fr', shortCode: 'FR', nativeName: 'Français', englishName: 'French', dir: 'ltr', order: 7 },
  { code: 'ja', shortCode: 'JA', nativeName: '日本語', englishName: 'Japanese', dir: 'ltr', order: 8 },
  { code: 'ko', shortCode: 'KO', nativeName: '한국어', englishName: 'Korean', dir: 'ltr', order: 9 },
  { code: 'pt', shortCode: 'PT', nativeName: 'Português', englishName: 'Portuguese', dir: 'ltr', order: 10 },
  { code: 'tr', shortCode: 'TR', nativeName: 'Türkçe', englishName: 'Turkish', dir: 'ltr', order: 11 },
  { code: 'ru', shortCode: 'RU', nativeName: 'Русский', englishName: 'Russian', dir: 'ltr', order: 12 },
  { code: 'hi', shortCode: 'HI', nativeName: 'हिन्दी', englishName: 'Hindi', dir: 'ltr', order: 13 },
  { code: 'it', shortCode: 'IT', nativeName: 'Italiano', englishName: 'Italian', dir: 'ltr', order: 14 },
  { code: 'vi', shortCode: 'VI', nativeName: 'Tiếng Việt', englishName: 'Vietnamese', dir: 'ltr', order: 15 },
  { code: 'nl', shortCode: 'NL', nativeName: 'Nederlands', englishName: 'Dutch', dir: 'ltr', order: 16 },
  { code: 'ur', shortCode: 'UR', nativeName: 'اردو', englishName: 'Urdu', dir: 'rtl', order: 17 },
  { code: 'pl', shortCode: 'PL', nativeName: 'Polski', englishName: 'Polish', dir: 'ltr', order: 18 },
  { code: 'uk', shortCode: 'UK', nativeName: 'Українська', englishName: 'Ukrainian', dir: 'ltr', order: 19 },
  { code: 'th', shortCode: 'TH', nativeName: 'ไทย', englishName: 'Thai', dir: 'ltr', order: 20 },
  { code: 'sv', shortCode: 'SV', nativeName: 'Svenska', englishName: 'Swedish', dir: 'ltr', order: 21 },
  { code: 'ms', shortCode: 'MS', nativeName: 'Bahasa Melayu', englishName: 'Malay', dir: 'ltr', order: 22 },
  { code: 'el', shortCode: 'EL', nativeName: 'Ελληνικά', englishName: 'Greek', dir: 'ltr', order: 23 },
  { code: 'cs', shortCode: 'CS', nativeName: 'Čeština', englishName: 'Czech', dir: 'ltr', order: 25 },
  { code: 'ro', shortCode: 'RO', nativeName: 'Română', englishName: 'Romanian', dir: 'ltr', order: 26 },
  { code: 'bn', shortCode: 'BN', nativeName: 'বাংলা', englishName: 'Bengali', dir: 'ltr', order: 27 }
]
