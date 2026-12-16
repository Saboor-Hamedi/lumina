import { useMemo } from 'react';
import { useTheme } from '../../theme/hooks/useTheme';

const LIGHT_THEME_IDS = new Set([
  'light',
  'parchment',
  'porcelain',
  'rosePineDawn',
  'matchaLatte',
  'mintCondition',
]);

function isHexColorLight(hex?: string): boolean | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length !== 3 && clean.length !== 6) return null;
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return null;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.56;
}

export interface DrawThemeSurface {
  bgCanvas: string;
  bgPanel: string;
  textMain: string;
  textMuted: string;
  accent: string;
  accentRgb: string;
  border: string;
}

export function useDrawTheme(): {
  resolvedTheme: 'light' | 'dark';
  isDark: boolean;
  themeId: string;
  surface: DrawThemeSurface;
} {
  const { theme, themeData } = useTheme();

  return useMemo(() => {
    const colors = themeData?.colors;
    const bgCanvas = colors?.['--bg-editor'] || colors?.['--bg-app'] || '#10131a';
    const bgLight = LIGHT_THEME_IDS.has(theme) ? true : isHexColorLight(bgCanvas);
    const isDark = bgLight === null ? true : !bgLight;

    const surface: DrawThemeSurface = {
      bgCanvas,
      bgPanel: colors?.['--bg-panel'] || (isDark ? '#161a23' : '#ffffff'),
      textMain: colors?.['--text-main'] || (isDark ? '#eceff4' : '#181b20'),
      textMuted: colors?.['--text-muted'] || (isDark ? '#94a3b8' : '#64748b'),
      accent: colors?.['--text-accent'] || (isDark ? '#60a5fa' : '#2563eb'),
      accentRgb: colors?.['--text-accent-rgb'] || (isDark ? '96, 165, 250' : '37, 99, 235'),
      border: colors?.['--border-main'] || (isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)'),
    };

    return {
      resolvedTheme: isDark ? 'dark' : 'light',
      isDark,
      themeId: theme,
      surface,
    };
  }, [theme, themeData]);
}
