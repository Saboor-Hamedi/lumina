export interface CoverWallpaperPreset {
  id: string
  label: string
  value: string
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}`
}

export const COVER_WALLPAPERS: CoverWallpaperPreset[] = [
  {
    id: 'sonoma-horizon',
    label: 'Sonoma Horizon',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fef3c7"/>
            <stop offset="38%" stop-color="#fda4af"/>
            <stop offset="76%" stop-color="#a78bfa"/>
            <stop offset="100%" stop-color="#4f46e5"/>
          </linearGradient>
          <radialGradient id="sun" cx="74%" cy="28%" r="32%">
            <stop offset="0%" stop-color="#fffbeb" stop-opacity="0.95"/>
            <stop offset="32%" stop-color="#fde68a" stop-opacity="0.52"/>
            <stop offset="70%" stop-color="#f472b6" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="#4f46e5" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="h3" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f9a8d4" stop-opacity="0.5"/>
            <stop offset="100%" stop-color="#7c3aed" stop-opacity="0.62"/>
          </linearGradient>
          <linearGradient id="h2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#a855f7" stop-opacity="0.62"/>
            <stop offset="100%" stop-color="#4338ca" stop-opacity="0.88"/>
          </linearGradient>
          <linearGradient id="h1" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#4f46e5" stop-opacity="0.84"/>
            <stop offset="100%" stop-color="#1e1b4b" stop-opacity="0.98"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#sun)"/>
        <circle cx="888" cy="112" r="52" fill="#fffbeb" fill-opacity="0.72"/>
        <path d="M0,215 C210,165 440,255 710,185 C930,130 1075,188 1200,162 L1200,400 L0,400 Z" fill="url(#h3)"/>
        <path d="M0,262 C240,188 465,305 730,224 C940,160 1080,228 1200,198 L1200,400 L0,400 Z" fill="url(#h2)" stroke="#fbcfe8" stroke-opacity="0.22" stroke-width="1.2"/>
        <path d="M0,318 C275,248 505,346 785,274 C975,224 1095,272 1200,252 L1200,400 L0,400 Z" fill="url(#h1)" stroke="#c7d2fe" stroke-opacity="0.18" stroke-width="1.2"/>
      </svg>
    `)
  },
  {
    id: 'silk-ribbon',
    label: 'Silk Ribbon',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#eef2ff"/>
            <stop offset="48%" stop-color="#c7d2fe"/>
            <stop offset="100%" stop-color="#818cf8"/>
          </linearGradient>
          <radialGradient id="glow" cx="22%" cy="18%" r="45%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.88"/>
            <stop offset="100%" stop-color="#c7d2fe" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="w1" x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0%" stop-color="#3730a3" stop-opacity="0.86"/>
            <stop offset="45%" stop-color="#7c3aed" stop-opacity="0.78"/>
            <stop offset="100%" stop-color="#ec4899" stop-opacity="0.72"/>
          </linearGradient>
          <linearGradient id="w2" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.82"/>
            <stop offset="55%" stop-color="#e0e7ff" stop-opacity="0.46"/>
            <stop offset="100%" stop-color="#f5d0fe" stop-opacity="0.18"/>
          </linearGradient>
          <linearGradient id="w3" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#6366f1" stop-opacity="0.28"/>
            <stop offset="50%" stop-color="#a855f7" stop-opacity="0.44"/>
            <stop offset="100%" stop-color="#f472b6" stop-opacity="0.34"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#glow)"/>
        <path d="M-40,140 C220,255 480,45 790,175 C980,255 1120,145 1240,180 L1240,420 L-40,420 Z" fill="url(#w3)"/>
        <path d="M-40,295 C185,95 465,355 765,148 C965,12 1105,168 1240,92 L1240,420 L-40,420 Z" fill="url(#w1)" stroke="#ffffff" stroke-opacity="0.28" stroke-width="1.5"/>
        <path d="M-40,218 C225,342 525,68 825,238 C1012,342 1135,212 1240,258 L1240,420 L-40,420 Z" fill="url(#w2)" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1.2"/>
      </svg>
    `)
  },
  {
    id: 'glacier-glass',
    label: 'Glacier Glass',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f0f9ff"/>
            <stop offset="46%" stop-color="#bae6fd"/>
            <stop offset="100%" stop-color="#0284c7"/>
          </linearGradient>
          <radialGradient id="ice" cx="78%" cy="16%" r="44%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.9"/>
            <stop offset="55%" stop-color="#e0f2fe" stop-opacity="0.35"/>
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="c2" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.86"/>
            <stop offset="60%" stop-color="#bae6fd" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.14"/>
          </linearGradient>
          <linearGradient id="c1" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#0284c7" stop-opacity="0.58"/>
            <stop offset="100%" stop-color="#0c4a6e" stop-opacity="0.9"/>
          </linearGradient>
          <linearGradient id="c3" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.4"/>
            <stop offset="100%" stop-color="#0369a1" stop-opacity="0.62"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#ice)"/>
        <path d="M0,122 Q330,252 660,136 T1200,184 L1200,400 L0,400 Z" fill="url(#c2)" stroke="#ffffff" stroke-opacity="0.5" stroke-width="1.2"/>
        <path d="M0,215 Q360,145 710,248 T1200,192 L1200,400 L0,400 Z" fill="url(#c3)"/>
        <path d="M0,275 Q325,186 685,302 T1200,232 L1200,400 L0,400 Z" fill="url(#c1)" stroke="#bae6fd" stroke-opacity="0.28" stroke-width="1.2"/>
      </svg>
    `)
  },
  {
    id: 'dusk-dunes',
    label: 'Dusk Dunes',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="0.2" y2="1">
            <stop offset="0%" stop-color="#fffbeb"/>
            <stop offset="44%" stop-color="#fdba74"/>
            <stop offset="82%" stop-color="#fb7185"/>
            <stop offset="100%" stop-color="#be123c"/>
          </linearGradient>
          <radialGradient id="sun" cx="24%" cy="28%" r="30%">
            <stop offset="0%" stop-color="#fff7ed" stop-opacity="0.96"/>
            <stop offset="42%" stop-color="#fed7aa" stop-opacity="0.48"/>
            <stop offset="100%" stop-color="#fb7185" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="d3" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fb923c" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="#e11d48" stop-opacity="0.65"/>
          </linearGradient>
          <linearGradient id="d2" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ea580c" stop-opacity="0.68"/>
            <stop offset="100%" stop-color="#9f1239" stop-opacity="0.86"/>
          </linearGradient>
          <linearGradient id="d1" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#9a3412" stop-opacity="0.85"/>
            <stop offset="100%" stop-color="#431407" stop-opacity="0.96"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#sun)"/>
        <circle cx="288" cy="112" r="46" fill="#fff7ed" fill-opacity="0.85"/>
        <path d="M0,206 C250,154 520,256 830,182 C1015,138 1125,180 1200,162 L1200,400 L0,400 Z" fill="url(#d3)"/>
        <path d="M0,258 C275,182 555,302 855,222 C1030,174 1125,216 1200,196 L1200,400 L0,400 Z" fill="url(#d2)" stroke="#fed7aa" stroke-opacity="0.26" stroke-width="1.2"/>
        <path d="M0,322 C315,248 615,356 925,282 C1065,248 1142,278 1200,264 L1200,400 L0,400 Z" fill="url(#d1)" stroke="#fdba74" stroke-opacity="0.18" stroke-width="1.2"/>
      </svg>
    `)
  },
  {
    id: 'emerald-mist',
    label: 'Emerald Mist',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ecfdf5"/>
            <stop offset="46%" stop-color="#a7f3d0"/>
            <stop offset="100%" stop-color="#14b8a6"/>
          </linearGradient>
          <radialGradient id="mist" cx="70%" cy="22%" r="42%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.82"/>
            <stop offset="55%" stop-color="#d1fae5" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="#14b8a6" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="m3" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#34d399" stop-opacity="0.38"/>
            <stop offset="100%" stop-color="#0f766e" stop-opacity="0.62"/>
          </linearGradient>
          <linearGradient id="m2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10b981" stop-opacity="0.54"/>
            <stop offset="100%" stop-color="#065f46" stop-opacity="0.82"/>
          </linearGradient>
          <linearGradient id="m1" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0d9488" stop-opacity="0.78"/>
            <stop offset="100%" stop-color="#042f2e" stop-opacity="0.96"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#mist)"/>
        <path d="M0,185 C230,128 475,235 755,165 C975,110 1105,162 1200,142 L1200,400 L0,400 Z" fill="url(#m3)"/>
        <path d="M0,242 C255,172 500,295 785,212 C995,150 1110,208 1200,185 L1200,400 L0,400 Z" fill="url(#m2)" stroke="#d1fae5" stroke-opacity="0.28" stroke-width="1.2"/>
        <path d="M0,308 C290,246 565,348 865,268 C1045,220 1132,266 1200,252 L1200,400 L0,400 Z" fill="url(#m1)" stroke="#99f6e4" stroke-opacity="0.2" stroke-width="1.2"/>
      </svg>
    `)
  },
  {
    id: 'violet-silk',
    label: 'Violet Silk',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#1e0b3b"/>
            <stop offset="48%" stop-color="#5b21b6"/>
            <stop offset="100%" stop-color="#a855f7"/>
          </linearGradient>
          <radialGradient id="aura" cx="80%" cy="18%" r="46%">
            <stop offset="0%" stop-color="#f5d0fe" stop-opacity="0.58"/>
            <stop offset="50%" stop-color="#c084fc" stop-opacity="0.2"/>
            <stop offset="100%" stop-color="#1e0b3b" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="s1" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f5d0fe" stop-opacity="0.46"/>
            <stop offset="60%" stop-color="#c084fc" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#6d28d9" stop-opacity="0.08"/>
          </linearGradient>
          <linearGradient id="s2" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#e9d5ff" stop-opacity="0.42"/>
            <stop offset="100%" stop-color="#3b0764" stop-opacity="0.82"/>
          </linearGradient>
          <linearGradient id="s3" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#4c1d95" stop-opacity="0.72"/>
            <stop offset="100%" stop-color="#1e0b3b" stop-opacity="0.92"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#aura)"/>
        <path d="M0,98 C295,258 565,36 895,196 C1035,264 1132,208 1200,182 L1200,400 L0,400 Z" fill="url(#s1)" stroke="#f5d0fe" stroke-opacity="0.28" stroke-width="1.2"/>
        <path d="M0,256 C285,142 595,332 915,212 C1062,158 1142,218 1200,202 L1200,400 L0,400 Z" fill="url(#s2)" stroke="#e9d5ff" stroke-opacity="0.24" stroke-width="1.2"/>
        <path d="M0,335 C340,268 650,368 960,296 C1085,268 1152,298 1200,288 L1200,400 L0,400 Z" fill="url(#s3)"/>
      </svg>
    `)
  },
  {
    id: 'coastal-dawn',
    label: 'Coastal Dawn',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="0.85">
            <stop offset="0%" stop-color="#091124"/>
            <stop offset="46%" stop-color="#1e3a8a"/>
            <stop offset="82%" stop-color="#0284c7"/>
            <stop offset="100%" stop-color="#38bdf8"/>
          </linearGradient>
          <radialGradient id="dawn" cx="84%" cy="30%" r="40%">
            <stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.72"/>
            <stop offset="45%" stop-color="#38bdf8" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#091124" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="o1" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#1d4ed8" stop-opacity="0.42"/>
            <stop offset="55%" stop-color="#38bdf8" stop-opacity="0.52"/>
            <stop offset="100%" stop-color="#e0f2fe" stop-opacity="0.74"/>
          </linearGradient>
          <linearGradient id="o2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0369a1" stop-opacity="0.72"/>
            <stop offset="100%" stop-color="#082f49" stop-opacity="0.96"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#dawn)"/>
        <circle cx="180" cy="72" r="1.4" fill="#e0f2fe" fill-opacity="0.6"/>
        <circle cx="320" cy="48" r="1.2" fill="#e0f2fe" fill-opacity="0.5"/>
        <circle cx="490" cy="86" r="1.5" fill="#bae6fd" fill-opacity="0.55"/>
        <circle cx="640" cy="54" r="1.1" fill="#e0f2fe" fill-opacity="0.45"/>
        <path d="M0,242 C255,168 495,304 785,196 C985,122 1112,188 1200,152 L1200,400 L0,400 Z" fill="url(#o1)" stroke="#e0f2fe" stroke-opacity="0.32" stroke-width="1.2"/>
        <path d="M0,318 C312,252 622,356 942,276 C1072,244 1146,278 1200,266 L1200,400 L0,400 Z" fill="url(#o2)" stroke="#7dd3fc" stroke-opacity="0.22" stroke-width="1.2"/>
      </svg>
    `)
  },
  {
    id: 'rose-quartz',
    label: 'Rose Quartz',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff1f2"/>
            <stop offset="48%" stop-color="#fecdd3"/>
            <stop offset="100%" stop-color="#f472b6"/>
          </linearGradient>
          <radialGradient id="blush" cx="28%" cy="20%" r="44%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.9"/>
            <stop offset="55%" stop-color="#ffe4e6" stop-opacity="0.35"/>
            <stop offset="100%" stop-color="#f472b6" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="r2" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.86"/>
            <stop offset="55%" stop-color="#ffe4e6" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="#fbcfe8" stop-opacity="0.22"/>
          </linearGradient>
          <linearGradient id="r1" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fb7185" stop-opacity="0.48"/>
            <stop offset="100%" stop-color="#be185d" stop-opacity="0.74"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#blush)"/>
        <path d="M0,180 C262,82 542,292 862,164 C1032,96 1132,164 1200,144 L1200,400 L0,400 Z" fill="url(#r2)" stroke="#ffffff" stroke-opacity="0.52" stroke-width="1.2"/>
        <path d="M0,276 C322,196 622,338 942,240 C1076,198 1146,244 1200,234 L1200,400 L0,400 Z" fill="url(#r1)" stroke="#ffe4e6" stroke-opacity="0.3" stroke-width="1.2"/>
      </svg>
    `)
  },
  {
    id: 'alpine-night',
    label: 'Alpine Night',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#060b16"/>
            <stop offset="52%" stop-color="#141e33"/>
            <stop offset="100%" stop-color="#293852"/>
          </linearGradient>
          <radialGradient id="moon" cx="76%" cy="26%" r="34%">
            <stop offset="0%" stop-color="#f0f9ff" stop-opacity="0.88"/>
            <stop offset="28%" stop-color="#bae6fd" stop-opacity="0.34"/>
            <stop offset="65%" stop-color="#38bdf8" stop-opacity="0.1"/>
            <stop offset="100%" stop-color="#060b16" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="mBack" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#334155" stop-opacity="0.72"/>
            <stop offset="100%" stop-color="#1e293b" stop-opacity="0.92"/>
          </linearGradient>
          <linearGradient id="mMid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1e293b" stop-opacity="0.9"/>
            <stop offset="100%" stop-color="#0f172a" stop-opacity="0.98"/>
          </linearGradient>
          <linearGradient id="mFront" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0f172a"/>
            <stop offset="100%" stop-color="#020617"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#moon)"/>
        <circle cx="912" cy="104" r="22" fill="#f0f9ff" fill-opacity="0.86"/>
        <circle cx="140" cy="64" r="1.4" fill="#e2e8f0" fill-opacity="0.65"/>
        <circle cx="285" cy="92" r="1.1" fill="#e2e8f0" fill-opacity="0.5"/>
        <circle cx="430" cy="52" r="1.6" fill="#bae6fd" fill-opacity="0.7"/>
        <circle cx="615" cy="78" r="1.2" fill="#e2e8f0" fill-opacity="0.55"/>
        <circle cx="742" cy="44" r="1.3" fill="#e2e8f0" fill-opacity="0.6"/>
        <circle cx="1065" cy="68" r="1.5" fill="#bae6fd" fill-opacity="0.65"/>
        <polygon points="0,275 160,170 330,242 520,140 725,232 955,155 1200,235 1200,400 0,400" fill="url(#mBack)"/>
        <polygon points="0,318 210,198 380,270 585,172 795,264 1005,186 1200,260 1200,400 0,400" fill="url(#mMid)" stroke="#94a3b8" stroke-opacity="0.16" stroke-width="1"/>
        <polygon points="0,358 250,246 470,320 705,226 935,310 1200,236 1200,400 0,400" fill="url(#mFront)" stroke="#64748b" stroke-opacity="0.14" stroke-width="1"/>
      </svg>
    `)
  },
  {
    id: 'amber-glass',
    label: 'Amber Glass',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fffbeb"/>
            <stop offset="46%" stop-color="#fde68a"/>
            <stop offset="100%" stop-color="#d97706"/>
          </linearGradient>
          <radialGradient id="warm" cx="26%" cy="22%" r="44%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.88"/>
            <stop offset="55%" stop-color="#fef3c7" stop-opacity="0.38"/>
            <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="a2" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.62"/>
            <stop offset="100%" stop-color="#fef3c7" stop-opacity="0.22"/>
          </linearGradient>
          <linearGradient id="a1" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f97316" stop-opacity="0.62"/>
            <stop offset="100%" stop-color="#92400e" stop-opacity="0.88"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#warm)"/>
        <path d="M0,155 C282,272 562,68 882,210 C1032,276 1136,214 1200,190 L1200,400 L0,400 Z" fill="url(#a2)" stroke="#ffffff" stroke-opacity="0.48" stroke-width="1.2"/>
        <path d="M0,285 C302,202 622,344 942,250 C1072,212 1146,254 1200,240 L1200,400 L0,400 Z" fill="url(#a1)" stroke="#fde68a" stroke-opacity="0.28" stroke-width="1.2"/>
      </svg>
    `)
  },
  {
    id: 'monochrome-wave',
    label: 'Monochrome Wave',
    value: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f8fafc"/>
            <stop offset="48%" stop-color="#e2e8f0"/>
            <stop offset="100%" stop-color="#64748b"/>
          </linearGradient>
          <radialGradient id="sheen" cx="25%" cy="18%" r="46%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.92"/>
            <stop offset="60%" stop-color="#f1f5f9" stop-opacity="0.36"/>
            <stop offset="100%" stop-color="#94a3b8" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="g2" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.72"/>
            <stop offset="100%" stop-color="#cbd5e1" stop-opacity="0.28"/>
          </linearGradient>
          <linearGradient id="g1" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#475569" stop-opacity="0.58"/>
            <stop offset="100%" stop-color="#0f172a" stop-opacity="0.9"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="400" fill="url(#bg)"/>
        <rect width="1200" height="400" fill="url(#sheen)"/>
        <path d="M0,208 C252,118 532,292 832,184 C1012,118 1126,178 1200,158 L1200,400 L0,400 Z" fill="url(#g2)" stroke="#ffffff" stroke-opacity="0.55" stroke-width="1.2"/>
        <path d="M0,296 C302,222 602,344 912,256 C1062,212 1142,256 1200,242 L1200,400 L0,400 Z" fill="url(#g1)" stroke="#e2e8f0" stroke-opacity="0.24" stroke-width="1.2"/>
      </svg>
    `)
  }
]
