import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, ChevronDown, Languages, Volume2, X } from 'lucide-react';
import { Popover } from '../../../ui';
import { useSettingsStore } from '../../../core/store/SettingStore';
import { speakWithDeepSeek, type DeepSeekVoiceId } from '../../voice/hooks/deepseekVoice';
import {
  extractFirstWord,
  extractResponseSnippet,
  lookupDictionary,
  TRANSLATE_LANGUAGES,
  translateText,
  type DictionaryEntry,
} from './dictionaryService';
import './translatePanel.css';

export interface LuminaTranslatePanelProps {
  sourceText: string;
  initialTab?: 'translate' | 'dictionary';
  onClose: () => void;
}

/**
 * Compact Translate & Cambridge-style Dictionary panel for Lumina AI responses.
 * Follows Lumina's theme variables and keeps all lookup logic cleanly isolated in `features/AI/dictionary/`.
 */
export const LuminaTranslatePanel: React.FC<LuminaTranslatePanelProps> = ({
  sourceText,
  initialTab,
  onClose,
}) => {
  const autoTab: 'translate' | 'dictionary' =
    initialTab ?? (/^\s*[A-Za-z][A-Za-z'-]{1,}\s*$/.test(sourceText) ? 'dictionary' : 'translate');
  const [tab, setTab] = useState<'translate' | 'dictionary'>(autoTab);
  const [query, setQuery] = useState(() =>
    autoTab === 'dictionary'
      ? extractFirstWord(sourceText)
      : extractResponseSnippet(sourceText, 240)
  );
  const [targetLang, setTargetLang] = useState('fa');
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langBtnRef = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [translation, setTranslation] = useState('');
  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const runTranslate = async (text = query, lang = targetLang) => {
    setLoading(true);
    setError(null);
    try {
      const res = await translateText(text, lang);
      setTranslation(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation failed.');
      setTranslation('');
    } finally {
      setLoading(false);
    }
  };

  const runDictionary = async (word = query) => {
    const clean = extractFirstWord(word);
    if (!clean) {
      setError('Enter a word to look up.');
      return;
    }
    setQuery(clean);
    setLoading(true);
    setError(null);
    try {
      const res = await lookupDictionary(clean);
      setEntry(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Word not found.');
      setEntry(null);
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchTab = (next: 'translate' | 'dictionary') => {
    setTab(next);
    setError(null);
    if (next === 'dictionary') {
      const w = extractFirstWord(query || sourceText);
      setQuery(w);
      if (w && !entry) void runDictionary(w);
    } else if (!query.trim()) {
      setQuery(extractResponseSnippet(sourceText, 240));
    }
  };

  useEffect(() => {
    if (tab === 'translate' && query.trim()) {
      void runTranslate(query, targetLang);
    } else if (tab === 'dictionary' && query.trim()) {
      void runDictionary(query);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playAudio = async (word: string, rawAudioUrl?: string) => {
    if (speaking) return;
    setSpeaking(true);
    const audioUrl = rawAudioUrl
      ? rawAudioUrl.startsWith('//')
        ? `https:${rawAudioUrl}`
        : rawAudioUrl
      : undefined;

    const tryPlayUrl = async (url?: string): Promise<boolean> => {
      if (!url) return false;
      try {
        const audio = new Audio(url);
        audio.addEventListener('ended', () => setSpeaking(false), { once: true });
        audio.addEventListener('error', () => setSpeaking(false), { once: true });
        await audio.play();
        return true;
      } catch {
        return false;
      }
    };

    try {
      // 1. Lumina Live Mode DeepSeek natural voice when local API key is configured
      const deepSeekKey = String(useSettingsStore.getState().settings?.deepSeekKey || '').trim();
      if (deepSeekKey) {
        const saved = (
          typeof localStorage !== 'undefined' && localStorage.getItem('lumina-live-voice-id')
        ) as DeepSeekVoiceId | null;
        const voiceId: DeepSeekVoiceId =
          saved === 'stella' || saved === 'tide' || saved === 'zephyr' ? saved : 'stella';
        const audio = await speakWithDeepSeek(word, deepSeekKey, voiceId);
        audio.addEventListener('ended', () => setSpeaking(false), { once: true });
        audio.addEventListener('error', () => setSpeaking(false), { once: true });
        return;
      }
    } catch {
      /* fall through to real human recording / natural browser voice */
    }

    // 2. Real human studio pronunciation recording from dictionaryapi.dev
    if (await tryPlayUrl(audioUrl)) return;

    // 3. Best available natural/neural Web Speech voice so speaker always works
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(word);
        utter.lang = 'en-GB';
        utter.rate = 0.94;
        const voices = window.speechSynthesis.getVoices();
        const preferred =
          voices.find((v) => /natural|neural|online/i.test(v.name) && /^en/i.test(v.lang)) ||
          voices.find((v) => /samantha|google uk|google us|aria|jenny/i.test(v.name)) ||
          voices.find((v) => /^en-GB/i.test(v.lang)) ||
          voices.find((v) => /^en/i.test(v.lang));
        if (preferred) utter.voice = preferred;
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utter);
        return;
      } catch {
        /* ignore */
      }
    }
    setSpeaking(false);
  };

  return (
    <div className="lumina-tr-panel" role="dialog" aria-label="Translate and dictionary">
      <div className="lumina-tr-header">
        <div className="lumina-tr-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'dictionary'}
            className={`lumina-tr-tab${tab === 'dictionary' ? ' is-active' : ''}`}
            onClick={() => handleSwitchTab('dictionary')}
          >
            <BookOpen size={12} />
            <span>Dictionary</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'translate'}
            className={`lumina-tr-tab${tab === 'translate' ? ' is-active' : ''}`}
            onClick={() => handleSwitchTab('translate')}
          >
            <Languages size={12} />
            <span>Translate</span>
          </button>
        </div>
        <button
          type="button"
          className="lumina-tr-close"
          onClick={onClose}
          aria-label="Close panel"
          title="Close (Esc)"
        >
          <X size={13} />
        </button>
      </div>

      <div className="lumina-tr-body seamless-scrollbar">
        <div className="lumina-tr-row">
          <input
            type="text"
            className="lumina-tr-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (tab === 'translate') void runTranslate();
                else void runDictionary();
              }
            }}
            placeholder={tab === 'translate' ? 'Text to translate…' : 'Look up a word…'}
          />
          {tab === 'translate' && (
            <>
              <button
                ref={langBtnRef}
                type="button"
                className="lumina-tr-select inline-flex items-center gap-1"
                onClick={() => setLangMenuOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={langMenuOpen}
                aria-label="Target language"
              >
                <span>{TRANSLATE_LANGUAGES.find((l) => l.code === targetLang)?.label || targetLang}</span>
                <ChevronDown size={11} />
              </button>
              <Popover
                isOpen={langMenuOpen}
                onClose={() => setLangMenuOpen(false)}
                anchorRef={langBtnRef}
                placement="bottom-end"
                role="listbox"
                ariaLabel="Select target language"
                style={{ zIndex: 10050, minWidth: 132, maxHeight: 210, overflowY: 'auto', padding: 4 }}
              >
                {TRANSLATE_LANGUAGES.map((l) => {
                  const active = l.code === targetLang;
                  return (
                    <button
                      key={l.code}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        setTargetLang(l.code);
                        setLangMenuOpen(false);
                        if (query.trim()) void runTranslate(query, l.code);
                      }}
                      className={`w-full px-2 py-1 rounded-md text-[11.5px] flex items-center justify-between gap-2 text-left cursor-pointer border-0 ${
                        active
                          ? 'bg-[color-mix(in_srgb,var(--text-accent)_16%,transparent)] text-[var(--text-accent)] font-medium'
                          : 'bg-transparent text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{l.label}</span>
                      {active && <Check size={11} />}
                    </button>
                  );
                })}
              </Popover>
            </>
          )}
          <button
            type="button"
            className="lumina-tr-go"
            disabled={loading}
            onClick={() => (tab === 'translate' ? void runTranslate() : void runDictionary())}
          >
            {tab === 'translate' ? 'Go' : 'Define'}
          </button>
        </div>

        {loading && <div className="lumina-tr-status">Looking up…</div>}
        {error && !loading && <div className="lumina-tr-error">{error}</div>}

        {tab === 'translate' && !loading && !error && translation && (
          <div className="lumina-tr-result-box" dir="auto">
            {translation}
          </div>
        )}

        {tab === 'dictionary' && !loading && !error && entry && (
          <div>
            <div className="lumina-dict-head">
              <div>
                <span className="lumina-dict-word">{entry.word}</span>
                <div className="lumina-dict-pron-row">
                  {entry.meanings[0]?.partOfSpeech && (
                    <span className="lumina-dict-pos" style={{ margin: 0 }}>
                      {entry.meanings[0].partOfSpeech}
                    </span>
                  )}
                  {entry.phonetic && (
                    <span className="lumina-dict-phonetic">{entry.phonetic}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="lumina-dict-audio"
                onClick={() => void playAudio(entry.word, entry.audioUrl)}
                disabled={speaking}
                aria-label="Play pronunciation"
                title="Listen with Brinsharp voice"
              >
                <Volume2 size={12} className={speaking ? 'animate-pulse' : undefined} />
              </button>
            </div>
            {entry.meanings.map((m, mi) => (
              <div key={`${m.partOfSpeech}-${mi}`} className="lumina-dict-sense">
                {mi > 0 && <span className="lumina-dict-pos">{m.partOfSpeech}</span>}
                <ol className="lumina-dict-def">
                  {m.definitions.map((d, di) => (
                    <li key={di}>
                      <span>{d.definition}</span>
                      {d.example && (
                        <ul className="lumina-dict-examples">
                          <li>{d.example}</li>
                        </ul>
                      )}
                      {d.synonyms.length > 0 && (
                        <div className="lumina-dict-syn-row">
                          <span className="lumina-dict-syn-label">Synonyms</span>
                          {d.synonyms.map((syn) => (
                            <button
                              key={syn}
                              type="button"
                              className="lumina-dict-syn-chip"
                              onClick={() => void runDictionary(syn)}
                            >
                              {syn}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default LuminaTranslatePanel;
