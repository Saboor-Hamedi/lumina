/**
 * Project Structure Standard: core/i18n/LanguageFlag.tsx
 * Crisp, zero-dependency inline SVG country flags for all Lumina locales.
 * Renders identically across Windows WebView2, macOS, and Linux (unlike Unicode flag
 * emojis which render as plain two-letter codes on Windows).
 */

import React from 'react'

export interface LanguageFlagProps {
  code: string
  width?: number
  height?: number
  className?: string
}

const FLAG_BODIES: Record<string, React.ReactNode> = {
  // United States (English)
  en: (
    <>
      <rect width="24" height="18" fill="#B22234" />
      <rect y="2" width="24" height="1.5" fill="#FFF" />
      <rect y="5" width="24" height="1.5" fill="#FFF" />
      <rect y="8" width="24" height="1.5" fill="#FFF" />
      <rect y="11" width="24" height="1.5" fill="#FFF" />
      <rect y="14" width="24" height="1.5" fill="#FFF" />
      <rect width="10.5" height="9.5" fill="#3C3B6E" />
      <circle cx="2.5" cy="2.5" r="0.65" fill="#FFF" />
      <circle cx="5.2" cy="2.5" r="0.65" fill="#FFF" />
      <circle cx="8" cy="2.5" r="0.65" fill="#FFF" />
      <circle cx="3.8" cy="4.8" r="0.65" fill="#FFF" />
      <circle cx="6.6" cy="4.8" r="0.65" fill="#FFF" />
      <circle cx="2.5" cy="7.1" r="0.65" fill="#FFF" />
      <circle cx="5.2" cy="7.1" r="0.65" fill="#FFF" />
      <circle cx="8" cy="7.1" r="0.65" fill="#FFF" />
    </>
  ),
  // Indonesia (Bahasa Indonesia)
  id: (
    <>
      <rect width="24" height="9" fill="#CE1126" />
      <rect y="9" width="24" height="9" fill="#FFFFFF" />
    </>
  ),
  // Iran (Persian)
  fa: (
    <>
      <rect width="24" height="6" fill="#239F40" />
      <rect y="6" width="24" height="6" fill="#FFFFFF" />
      <rect y="12" width="24" height="6" fill="#DA0000" />
      <circle cx="12" cy="9" r="1.7" fill="#DA0000" />
    </>
  ),
  // Saudi Arabia (Arabic)
  ar: (
    <>
      <rect width="24" height="18" fill="#006C35" />
      <rect x="6" y="7" width="12" height="1.8" rx="0.9" fill="#FFFFFF" />
      <rect x="7" y="11" width="10" height="1.1" rx="0.55" fill="#FFFFFF" />
    </>
  ),
  // Spain (Spanish)
  es: (
    <>
      <rect width="24" height="18" fill="#AA151B" />
      <rect y="4.5" width="24" height="9" fill="#F1BF00" />
      <rect x="6" y="7" width="2.4" height="4" rx="0.6" fill="#AA151B" />
    </>
  ),
  // Germany (German)
  de: (
    <>
      <rect width="24" height="6" fill="#111111" />
      <rect y="6" width="24" height="6" fill="#DD0000" />
      <rect y="12" width="24" height="6" fill="#FFCE00" />
    </>
  ),
  // China (Simplified Chinese)
  zh: (
    <>
      <rect width="24" height="18" fill="#DE2910" />
      <polygon points="5.5,3 6.2,5.1 8.4,5.1 6.6,6.4 7.3,8.5 5.5,7.2 3.7,8.5 4.4,6.4 2.6,5.1 4.8,5.1" fill="#FFDE00" />
      <circle cx="10.2" cy="3.2" r="0.6" fill="#FFDE00" />
      <circle cx="11.5" cy="5.2" r="0.6" fill="#FFDE00" />
      <circle cx="11.2" cy="7.6" r="0.6" fill="#FFDE00" />
      <circle cx="9.8" cy="9.2" r="0.6" fill="#FFDE00" />
    </>
  ),
  // France (French)
  fr: (
    <>
      <rect width="8" height="18" fill="#002395" />
      <rect x="8" width="8" height="18" fill="#FFFFFF" />
      <rect x="16" width="8" height="18" fill="#ED2939" />
    </>
  ),
  // Japan (Japanese)
  ja: (
    <>
      <rect width="24" height="18" fill="#FFFFFF" />
      <circle cx="12" cy="9" r="4.8" fill="#BC002D" />
    </>
  ),
  // South Korea (Korean)
  ko: (
    <>
      <rect width="24" height="18" fill="#FFFFFF" />
      <circle cx="12" cy="9" r="4.4" fill="#CD2E3A" />
      <path d="M7.6,9 A4.4,4.4 0 0,0 16.4,9 A2.2,2.2 0 0,1 12,9 A2.2,2.2 0 0,0 7.6,9 Z" fill="#0047A0" />
      <rect x="3" y="3.5" width="3.5" height="0.8" transform="rotate(-35 4.7 3.9)" fill="#111" />
      <rect x="17.5" y="3.5" width="3.5" height="0.8" transform="rotate(35 19.2 3.9)" fill="#111" />
      <rect x="3" y="13.7" width="3.5" height="0.8" transform="rotate(35 4.7 14.1)" fill="#111" />
      <rect x="17.5" y="13.7" width="3.5" height="0.8" transform="rotate(-35 19.2 14.1)" fill="#111" />
    </>
  ),
  // Brazil (Portuguese)
  pt: (
    <>
      <rect width="24" height="18" fill="#009C3B" />
      <polygon points="12,2.4 21.2,9 12,15.6 2.8,9" fill="#FFDF00" />
      <circle cx="12" cy="9" r="3.4" fill="#002776" />
      <path d="M8.8,8.5 Q12,7.5 15.2,9.7" stroke="#FFF" strokeWidth="0.8" fill="none" />
    </>
  ),
  // Turkey (Turkish)
  tr: (
    <>
      <rect width="24" height="18" fill="#E30A17" />
      <circle cx="9.6" cy="9" r="4.2" fill="#FFFFFF" />
      <circle cx="10.8" cy="9" r="3.3" fill="#E30A17" />
      <polygon points="15,7.2 15.6,8.7 17.2,8.7 15.9,9.6 16.4,11.1 15,10.2 13.6,11.1 14.1,9.6 12.8,8.7 14.4,8.7" fill="#FFFFFF" />
    </>
  ),
  // Russia (Russian)
  ru: (
    <>
      <rect width="24" height="6" fill="#FFFFFF" />
      <rect y="6" width="24" height="6" fill="#0039A6" />
      <rect y="12" width="24" height="6" fill="#D52B1E" />
    </>
  ),
  // India (Hindi)
  hi: (
    <>
      <rect width="24" height="6" fill="#FF9933" />
      <rect y="6" width="24" height="6" fill="#FFFFFF" />
      <rect y="12" width="24" height="6" fill="#138808" />
      <circle cx="12" cy="9" r="2.1" fill="none" stroke="#000080" strokeWidth="0.9" />
    </>
  ),
  // Italy (Italian)
  it: (
    <>
      <rect width="8" height="18" fill="#009246" />
      <rect x="8" width="8" height="18" fill="#FFFFFF" />
      <rect x="16" width="8" height="18" fill="#CE2B37" />
    </>
  ),
  // Vietnam (Vietnamese)
  vi: (
    <>
      <rect width="24" height="18" fill="#DA251D" />
      <polygon points="12,4.2 13.2,7.8 17,7.8 13.9,10 15.1,13.6 12,11.4 8.9,13.6 10.1,10 7,7.8 10.8,7.8" fill="#FFFF00" />
    </>
  ),
  // Netherlands (Dutch)
  nl: (
    <>
      <rect width="24" height="6" fill="#AE1C28" />
      <rect y="6" width="24" height="6" fill="#FFFFFF" />
      <rect y="12" width="24" height="6" fill="#21468B" />
    </>
  ),
  // Pakistan (Urdu)
  ur: (
    <>
      <rect width="24" height="18" fill="#01411C" />
      <rect width="6" height="18" fill="#FFFFFF" />
      <circle cx="15" cy="9" r="4.1" fill="#FFFFFF" />
      <circle cx="16.3" cy="8.2" r="3.4" fill="#01411C" />
      <circle cx="17.8" cy="6.4" r="0.9" fill="#FFFFFF" />
    </>
  ),
  // Poland (Polish)
  pl: (
    <>
      <rect width="24" height="9" fill="#FFFFFF" />
      <rect y="9" width="24" height="9" fill="#DC143C" />
    </>
  ),
  // Ukraine (Ukrainian)
  uk: (
    <>
      <rect width="24" height="9" fill="#0057B7" />
      <rect y="9" width="24" height="9" fill="#FFD700" />
    </>
  ),
  // Thailand (Thai)
  th: (
    <>
      <rect width="24" height="3" fill="#A51931" />
      <rect y="3" width="24" height="3" fill="#F4F5F8" />
      <rect y="6" width="24" height="6" fill="#2D2A4A" />
      <rect y="12" width="24" height="3" fill="#F4F5F8" />
      <rect y="15" width="24" height="3" fill="#A51931" />
    </>
  ),
  // Sweden (Swedish)
  sv: (
    <>
      <rect width="24" height="18" fill="#006AA7" />
      <rect x="7" width="3.4" height="18" fill="#FECC00" />
      <rect y="7.3" width="24" height="3.4" fill="#FECC00" />
    </>
  ),
  // Malaysia (Malay)
  ms: (
    <>
      <rect width="24" height="18" fill="#CC0001" />
      <rect y="2" width="24" height="1.5" fill="#FFF" />
      <rect y="5" width="24" height="1.5" fill="#FFF" />
      <rect y="8" width="24" height="1.5" fill="#FFF" />
      <rect y="11" width="24" height="1.5" fill="#FFF" />
      <rect y="14" width="24" height="1.5" fill="#FFF" />
      <rect width="12" height="9.5" fill="#010066" />
      <circle cx="5.2" cy="4.7" r="2.7" fill="#FFCC00" />
      <circle cx="6.2" cy="4.7" r="2.2" fill="#010066" />
      <circle cx="8.6" cy="4.7" r="1.2" fill="#FFCC00" />
    </>
  ),
  // Greece (Greek)
  el: (
    <>
      <rect width="24" height="18" fill="#0D5EAF" />
      <rect y="2" width="24" height="2" fill="#FFF" />
      <rect y="6" width="24" height="2" fill="#FFF" />
      <rect y="10" width="24" height="2" fill="#FFF" />
      <rect y="14" width="24" height="2" fill="#FFF" />
      <rect width="10" height="10" fill="#0D5EAF" />
      <rect x="4" width="2" height="10" fill="#FFF" />
      <rect y="4" width="10" height="2" fill="#FFF" />
    </>
  ),
  // Israel (Hebrew)
  he: (
    <>
      <rect width="24" height="18" fill="#FFFFFF" />
      <rect y="2" width="24" height="2.4" fill="#0038B8" />
      <rect y="13.6" width="24" height="2.4" fill="#0038B8" />
      <polygon points="12,5.6 14.8,10.5 9.2,10.5" fill="none" stroke="#0038B8" strokeWidth="1" />
      <polygon points="12,12.4 14.8,7.5 9.2,7.5" fill="none" stroke="#0038B8" strokeWidth="1" />
    </>
  ),
  // Czechia (Czech)
  cs: (
    <>
      <rect width="24" height="9" fill="#FFFFFF" />
      <rect y="9" width="24" height="9" fill="#D7141A" />
      <polygon points="0,0 11,9 0,18" fill="#11457E" />
    </>
  ),
  // Romania (Romanian)
  ro: (
    <>
      <rect width="8" height="18" fill="#002B7F" />
      <rect x="8" width="8" height="18" fill="#FCD116" />
      <rect x="16" width="8" height="18" fill="#CE1126" />
    </>
  ),
  // Bangladesh (Bengali)
  bn: (
    <>
      <rect width="24" height="18" fill="#006A4E" />
      <circle cx="10.8" cy="9" r="4.8" fill="#F42A41" />
    </>
  )
}

export const LanguageFlag: React.FC<LanguageFlagProps> = React.memo(
  ({ code, width = 16, height = 12, className = '' }) => {
    const body = FLAG_BODIES[code] || FLAG_BODIES.en
    return (
      <svg
        width={width}
        height={height}
        viewBox="0 0 24 18"
        aria-hidden="true"
        className={`lumina-lang-flag${className ? ` ${className}` : ''}`}
      >
        {body}
      </svg>
    )
  }
)

LanguageFlag.displayName = 'LanguageFlag'
