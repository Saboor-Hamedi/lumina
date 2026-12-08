import { describe, it, expect } from 'vitest'
import {
  isRTLChar,
  isStrongLTRChar,
  isRTLText,
  getFirstStrongDirection,
  normalizeUnicode,
  normalizePersianArabic,
  normalizeForMatching,
  normalizeWikilinkTarget,
  matchesNormalized
} from '../../../../../src/renderer/src/core/i18n/textNormalization'

// Arabic-script fixtures written with escapes so the intent is unambiguous.
const ARABIC_YEH = '\u064A' // ي
const PERSIAN_YEH = '\u06CC' // ی
const ARABIC_KAF = '\u0643' // ك
const PERSIAN_KAF = '\u06A9' // ک
const ALEF_MAKSURA = '\u0649' // ى
const TEH_MARBUTA = '\u0629' // ة
const HEH = '\u0647' // ه
const MARHABA = '\u0645\u0631\u062D\u0628\u0627' // مرحبا
const FATHA = '\u064E'
const TATWEEL = '\u0640'
const ZWNJ = '\u200C'

describe('character direction classification', () => {
  it('classifies Hebrew and Arabic letters as RTL', () => {
    expect(isRTLChar('\u05D0')).toBe(true) // Hebrew alef
    expect(isRTLChar('\u0627')).toBe(true) // Arabic alef
    expect(isRTLChar(MARHABA[0])).toBe(true)
  })

  it('does not classify Latin letters, digits or empty strings as RTL', () => {
    expect(isRTLChar('A')).toBe(false)
    expect(isRTLChar('5')).toBe(false)
    expect(isRTLChar(' ')).toBe(false)
    expect(isRTLChar('')).toBe(false)
  })

  it('classifies Latin, Greek, Cyrillic and CJK as strong LTR', () => {
    expect(isStrongLTRChar('a')).toBe(true)
    expect(isStrongLTRChar('Z')).toBe(true)
    expect(isStrongLTRChar('\u03B1')).toBe(true) // Greek alpha
    expect(isStrongLTRChar('\u0416')).toBe(true) // Cyrillic Zhe
    expect(isStrongLTRChar('\u4E2D')).toBe(true) // CJK
  })

  it('does not classify RTL letters or digits as strong LTR', () => {
    expect(isStrongLTRChar('\u0627')).toBe(false)
    expect(isStrongLTRChar('9')).toBe(false)
    expect(isStrongLTRChar('')).toBe(false)
  })
})

describe('getFirstStrongDirection', () => {
  it('detects LTR and RTL first strong characters', () => {
    expect(getFirstStrongDirection('hello')).toBe('ltr')
    expect(getFirstStrongDirection(MARHABA)).toBe('rtl')
    expect(isRTLText(MARHABA)).toBe(true)
    expect(isRTLText('hello')).toBe(false)
  })

  it('skips digits, punctuation and whitespace', () => {
    expect(getFirstStrongDirection('123 hello')).toBe('ltr')
    expect(getFirstStrongDirection('... 42 ')).toBe('weak')
    expect(getFirstStrongDirection('')).toBe('weak')
    expect(getFirstStrongDirection('   ')).toBe('weak')
  })

  it('skips wikilink brackets', () => {
    expect(getFirstStrongDirection(`[[123]] ${MARHABA}`)).toBe('rtl')
    expect(getFirstStrongDirection('[[Note]]')).toBe('ltr')
  })

  it('skips inline code spans when detecting direction', () => {
    expect(getFirstStrongDirection('`code` ' + MARHABA)).toBe('rtl')
    expect(getFirstStrongDirection('`' + MARHABA + '` hello')).toBe('ltr')
  })
})

describe('normalizeUnicode', () => {
  it('composes decomposed sequences into NFC', () => {
    const decomposed = 'e\u0301' // e + combining acute
    expect(normalizeUnicode(decomposed)).toBe('\u00E9')
    expect(normalizeUnicode(decomposed)).toHaveLength(1)
  })
})

describe('normalizePersianArabic', () => {
  it('folds Arabic Yeh/Kaf/Alef Maksura to their Persian forms by default', () => {
    expect(normalizePersianArabic(ARABIC_YEH)).toBe(PERSIAN_YEH)
    expect(normalizePersianArabic(ALEF_MAKSURA)).toBe(PERSIAN_YEH)
    expect(normalizePersianArabic(ARABIC_KAF)).toBe(PERSIAN_KAF)
  })

  it('keeps Arabic forms when unification is disabled', () => {
    expect(normalizePersianArabic(ARABIC_YEH, { unifyToPersianForms: false })).toBe(ARABIC_YEH)
    expect(normalizePersianArabic(ARABIC_KAF, { unifyToPersianForms: false })).toBe(ARABIC_KAF)
  })

  it('strips diacritics, tatweel and ZWNJ by default', () => {
    expect(normalizePersianArabic(`a${FATHA}b`)).toBe('ab')
    expect(normalizePersianArabic(`a${TATWEEL}b`)).toBe('ab')
    expect(normalizePersianArabic(`a${ZWNJ}b`)).toBe('ab')
  })

  it('keeps diacritics when stripping is disabled', () => {
    expect(normalizePersianArabic(`a${FATHA}b`, { stripDiacritics: false })).toBe(`a${FATHA}b`)
    expect(normalizePersianArabic(`a${ZWNJ}b`, { stripZWNJ: false })).toBe(`a${ZWNJ}b`)
  })

  it('collapses whitespace and trims the result', () => {
    expect(normalizePersianArabic('  hello \n\t  world  ')).toBe('hello world')
  })

  it('case-folds Latin by default and respects disabling it', () => {
    expect(normalizePersianArabic('Hello NOTES')).toBe('hello notes')
    expect(normalizePersianArabic('Hello', { caseFoldLatin: false })).toBe('Hello')
  })

  it('does not fold Teh Marbuta by default but folds it on request', () => {
    expect(normalizePersianArabic(TEH_MARBUTA)).toBe(TEH_MARBUTA)
    expect(normalizePersianArabic(TEH_MARBUTA, { foldTehMarbuta: true })).toBe(HEH)
  })
})

describe('matching and canonical keys', () => {
  it('normalizeForMatching folds Teh Marbuta for fuzzy search', () => {
    expect(normalizeForMatching(TEH_MARBUTA)).toBe(HEH)
  })

  it('normalizeWikilinkTarget preserves the Teh Marbuta distinction', () => {
    expect(normalizeWikilinkTarget(TEH_MARBUTA)).toBe(TEH_MARBUTA)
    expect(normalizeWikilinkTarget(HEH)).toBe(HEH)
    expect(normalizeWikilinkTarget(TEH_MARBUTA)).not.toBe(normalizeWikilinkTarget(HEH))
  })

  it('produces identical canonical keys for Arabic and Persian spellings', () => {
    const arabicSpelling = `${ARABIC_YEH}${ARABIC_KAF}تاب` // يكتاب-ish fixture
    const persianSpelling = `${PERSIAN_YEH}${PERSIAN_KAF}تاب`
    expect(normalizeWikilinkTarget(arabicSpelling)).toBe(normalizeWikilinkTarget(persianSpelling))
    expect(normalizeWikilinkTarget('  My Note  ')).toBe('my note')
  })

  it('matchesNormalized handles substring, token-order and empty queries', () => {
    expect(matchesNormalized('Hello World', 'hello')).toBe(true)
    expect(matchesNormalized('alpha beta gamma', 'beta gamma')).toBe(true)
    expect(matchesNormalized('alpha beta gamma', 'alpha gamma')).toBe(true)
    expect(matchesNormalized('alpha beta', 'beta alpha')).toBe(false)
    expect(matchesNormalized('alpha beta', 'zzz')).toBe(false)
    expect(matchesNormalized('anything', '')).toBe(true)
    expect(matchesNormalized('anything', '   ')).toBe(true)
  })

  it('matchesNormalized equates Arabic and Persian variants', () => {
    expect(matchesNormalized(`${PERSIAN_YEH}ادداشت`, `${ARABIC_YEH}ادداشت`)).toBe(true)
  })
})
