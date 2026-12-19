/**
 * Lightweight Dictionary (Cambridge-style) & Translation service for Lumina AI responses.
 * Uses free, key-less endpoints with an in-memory LRU cache and graceful offline error handling.
 */

export interface DictionaryDefinition {
  definition: string;
  example?: string;
  synonyms: string[];
}

export interface DictionaryMeaning {
  partOfSpeech: string;
  definitions: DictionaryDefinition[];
}

export interface DictionaryEntry {
  word: string;
  phonetic?: string;
  audioUrl?: string;
  meanings: DictionaryMeaning[];
}

export interface TranslateLanguage {
  code: string;
  label: string;
}

export const TRANSLATE_LANGUAGES: TranslateLanguage[] = [
  { code: 'fa', label: 'Persian' },
  { code: 'ar', label: 'Arabic' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'tr', label: 'Turkish' },
  { code: 'zh-CN', label: 'Chinese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'ru', label: 'Russian' },
  { code: 'hi', label: 'Hindi' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'it', label: 'Italian' },
  { code: 'en', label: 'English' },
];

const dictCache = new Map<string, DictionaryEntry>();
const translateCache = new Map<string, string>();

export function extractFirstWord(text: string): string {
  const clean = (text || '')
    .replace(/[`*_#[\]()>]/g, ' ')
    .trim();
  const m = clean.match(/[A-Za-z][A-Za-z'-]{1,}/);
  return m ? m[0].toLowerCase() : clean.split(/\s+/)[0] || '';
}

export function extractResponseSnippet(text: string, maxLen = 280): string {
  const clean = (text || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).trim()}…`;
}

export async function lookupDictionary(rawWord: string): Promise<DictionaryEntry> {
  const word = rawWord.trim().toLowerCase();
  if (!word) throw new Error('Enter a word to look up.');
  const cached = dictCache.get(word);
  if (cached) return cached;

  const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
  if (!res.ok) {
    throw new Error(res.status === 404 ? `No dictionary entry found for "${word}".` : 'Dictionary unavailable.');
  }
  const data = await res.json();
  const first = Array.isArray(data) ? data[0] : null;
  if (!first) throw new Error(`No dictionary entry found for "${word}".`);

  const phonetics = Array.isArray(first.phonetics) ? first.phonetics : [];
  const audioEntry = phonetics.find((p: any) => typeof p?.audio === 'string' && p.audio.trim().length > 0);
  const textEntry = phonetics.find((p: any) => typeof p?.text === 'string' && p.text.trim().length > 0);

  const meanings: DictionaryMeaning[] = (Array.isArray(first.meanings) ? first.meanings : [])
    .slice(0, 4)
    .map((m: any) => ({
      partOfSpeech: String(m.partOfSpeech || 'word'),
      definitions: (Array.isArray(m.definitions) ? m.definitions : []).slice(0, 3).map((d: any) => ({
        definition: String(d.definition || ''),
        example: typeof d.example === 'string' ? d.example : undefined,
        synonyms: Array.isArray(d.synonyms) ? d.synonyms.slice(0, 5).map(String) : [],
      })),
    }));

  const entry: DictionaryEntry = {
    word: String(first.word || word),
    phonetic: first.phonetic || textEntry?.text || undefined,
    audioUrl: audioEntry?.audio || undefined,
    meanings,
  };

  if (dictCache.size > 60) {
    const oldest = dictCache.keys().next().value;
    if (oldest) dictCache.delete(oldest);
  }
  dictCache.set(word, entry);
  return entry;
}

export async function translateText(
  text: string,
  targetLang: string,
  sourceLang = 'autodetect'
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Enter text to translate.');
  const sample = trimmed.slice(0, 480);
  const key = `${sourceLang}|${targetLang}|${sample}`;
  const cached = translateCache.get(key);
  if (cached) return cached;

  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(sample)}&langpair=${encodeURIComponent(`${sourceLang}|${targetLang}`)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Translation service unavailable.');
  const data = await res.json();
  const translated = String(data?.responseData?.translatedText || '').trim();
  if (!translated) throw new Error('No translation returned.');

  if (translateCache.size > 80) {
    const oldest = translateCache.keys().next().value;
    if (oldest) translateCache.delete(oldest);
  }
  translateCache.set(key, translated);
  return translated;
}
