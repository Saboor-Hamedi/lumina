import { memo, useMemo, useState } from 'react';
import { COLORING_PAGE_TEMPLATES } from '../templates/coloringPages';
import { STARTER_TEMPLATES, type DiagramTemplate } from '../templates/starterDiagrams';

/**
 * Shared standalone visual gallery flyout sub-menu for BOTH:
 * - Starter diagram templates (13 templates with category filter + SVG thumbnails)
 * - Coloring pages (same robust 2-column thumbnail grid, DRY!)
 */

interface DrawTemplatesMenuProps {
  onSelect: (template: DiagramTemplate) => void;
  variant?: 'templates' | 'coloring';
}

const COLORING_META: Record<string, { emoji: string; accent: string; tint: string }> = {
  'color-cat': { emoji: '🐱', accent: '#f97316', tint: '#ffedd5' },
  'color-butterfly': { emoji: '🦋', accent: '#a855f7', tint: '#f3e8ff' },
  'color-dino': { emoji: '🦕', accent: '#22c55e', tint: '#dcfce7' },
  'color-rocket': { emoji: '🚀', accent: '#3b82f6', tint: '#dbeafe' },
  'color-whale': { emoji: '🐳', accent: '#06b6d4', tint: '#cffafe' },
  'color-rainbow': { emoji: '🌈', accent: '#ec4899', tint: '#fce7f3' },
};

function renderThumb(id: string, variant: 'templates' | 'coloring') {
  if (variant === 'coloring') {
    const meta = COLORING_META[id] ?? { emoji: '🎨', accent: '#6366f1', tint: '#e0e7ff' };
    return (
      <div
        className="w-full h-full rounded flex items-center justify-center text-2xl select-none"
        style={{
          background: `radial-gradient(circle at 50% 45%, ${meta.tint} 0%, transparent 80%)`,
          border: `1px dashed ${meta.accent}55`,
        }}
      >
        <span aria-hidden="true">{meta.emoji}</span>
      </div>
    );
  }

  const accent = 'var(--text-accent, #6366f1)';
  const muted = 'var(--text-muted, #94a3b8)';

  if (/lumina-architecture/i.test(id)) {
    return (
      <svg viewBox="0 0 80 42" className="w-full h-full" fill="none">
        <rect x="3" y="3" width="74" height="36" rx="4" stroke="#3b82f6" strokeDasharray="2.5 2" strokeWidth="1.1" fill="#3b82f6" fillOpacity="0.06" />
        <rect x="7" y="8" width="14" height="10" rx="2" fill="#8b5cf6" fillOpacity="0.38" />
        <rect x="24" y="8" width="14" height="10" rx="2" fill="#f59e0b" fillOpacity="0.38" />
        <rect x="41" y="8" width="14" height="10" rx="2" fill="#22c55e" fillOpacity="0.38" />
        <rect x="58" y="8" width="15" height="10" rx="2" fill="#ec4899" fillOpacity="0.38" />
        <line x1="22" y1="18" x2="22" y2="24" stroke={muted} strokeWidth="1" />
        <line x1="58" y1="18" x2="58" y2="24" stroke={muted} strokeWidth="1" />
        <rect x="7" y="24" width="21" height="11" rx="2" fill="#6366f1" fillOpacity="0.32" />
        <rect x="30" y="24" width="20" height="11" rx="2" fill={muted} fillOpacity="0.28" />
        <rect x="52" y="24" width="21" height="11" rx="2" fill="#10b981" fillOpacity="0.32" />
      </svg>
    );
  }
  if (/swot|priority|matrix/i.test(id)) {
    return (
      <svg viewBox="0 0 80 42" className="w-full h-full" fill="none">
        <rect x="6" y="4" width="32" height="16" rx="3" stroke="#22c55e" strokeWidth="1.2" fill="#22c55e" fillOpacity="0.14" />
        <rect x="42" y="4" width="32" height="16" rx="3" stroke="#3b82f6" strokeWidth="1.2" fill="#3b82f6" fillOpacity="0.14" />
        <rect x="6" y="22" width="32" height="16" rx="3" stroke="#f59e0b" strokeWidth="1.2" fill="#f59e0b" fillOpacity="0.14" />
        <rect x="42" y="22" width="32" height="16" rx="3" stroke="#ef4444" strokeWidth="1.2" fill="#ef4444" fillOpacity="0.14" />
      </svg>
    );
  }
  if (/kanban|deck|slide|board/i.test(id)) {
    return (
      <svg viewBox="0 0 80 42" className="w-full h-full" fill="none">
        <rect x="4" y="5" width="22" height="32" rx="3.5" stroke={accent} strokeWidth="1.2" fill={accent} fillOpacity="0.08" />
        <rect x="29" y="5" width="22" height="32" rx="3.5" stroke="#f59e0b" strokeWidth="1.2" fill="#f59e0b" fillOpacity="0.08" />
        <rect x="54" y="5" width="22" height="32" rx="3.5" stroke="#22c55e" strokeWidth="1.2" fill="#22c55e" fillOpacity="0.08" />
        <rect x="7" y="11" width="16" height="7" rx="1.5" fill={accent} fillOpacity="0.34" />
        <rect x="7" y="21" width="16" height="7" rx="1.5" fill={accent} fillOpacity="0.2" />
        <rect x="32" y="11" width="16" height="7" rx="1.5" fill="#f59e0b" fillOpacity="0.34" />
        <rect x="57" y="11" width="16" height="7" rx="1.5" fill="#22c55e" fillOpacity="0.34" />
      </svg>
    );
  }
  if (/roadmap|journey/i.test(id)) {
    return (
      <svg viewBox="0 0 80 42" className="w-full h-full" fill="none">
        <rect x="4" y="14" width="15" height="14" rx="3" stroke="#3b82f6" strokeWidth="1.2" fill="#3b82f6" fillOpacity="0.16" />
        <rect x="23" y="14" width="15" height="14" rx="3" stroke={accent} strokeWidth="1.2" fill={accent} fillOpacity="0.16" />
        <rect x="42" y="14" width="15" height="14" rx="3" stroke="#f59e0b" strokeWidth="1.2" fill="#f59e0b" fillOpacity="0.16" />
        <rect x="61" y="14" width="15" height="14" rx="3" stroke="#22c55e" strokeWidth="1.2" fill="#22c55e" fillOpacity="0.16" />
        <line x1="19" y1="21" x2="23" y2="21" stroke={muted} strokeWidth="1.2" />
        <line x1="38" y1="21" x2="42" y2="21" stroke={muted} strokeWidth="1.2" />
        <line x1="57" y1="21" x2="61" y2="21" stroke={muted} strokeWidth="1.2" />
      </svg>
    );
  }
  if (/mind|brain|cluster/i.test(id)) {
    return (
      <svg viewBox="0 0 80 42" className="w-full h-full" fill="none">
        <line x1="40" y1="21" x2="16" y2="10" stroke={muted} strokeWidth="1.1" />
        <line x1="40" y1="21" x2="64" y2="10" stroke={muted} strokeWidth="1.1" />
        <line x1="40" y1="21" x2="16" y2="32" stroke={muted} strokeWidth="1.1" />
        <line x1="40" y1="21" x2="64" y2="32" stroke={muted} strokeWidth="1.1" />
        <ellipse cx="40" cy="21" rx="11" ry="8" stroke={accent} strokeWidth="1.5" fill={accent} fillOpacity="0.18" />
        <rect x="6" y="5" width="18" height="10" rx="3" stroke={muted} strokeWidth="1.1" fill={muted} fillOpacity="0.1" />
        <rect x="56" y="5" width="18" height="10" rx="3" stroke={muted} strokeWidth="1.1" fill={muted} fillOpacity="0.1" />
        <rect x="6" y="27" width="18" height="10" rx="3" stroke={muted} strokeWidth="1.1" fill={muted} fillOpacity="0.1" />
        <rect x="56" y="27" width="18" height="10" rx="3" stroke={muted} strokeWidth="1.1" fill={muted} fillOpacity="0.1" />
      </svg>
    );
  }
  if (/flow|decision|agent|loop/i.test(id)) {
    return (
      <svg viewBox="0 0 80 42" className="w-full h-full" fill="none">
        <rect x="4" y="13" width="18" height="16" rx="4" stroke={accent} strokeWidth="1.3" fill={accent} fillOpacity="0.14" />
        <line x1="22" y1="21" x2="30" y2="21" stroke={muted} strokeWidth="1.2" />
        <polygon points="40,10 50,21 40,32 30,21" stroke="#f59e0b" strokeWidth="1.3" fill="#f59e0b" fillOpacity="0.12" />
        <line x1="50" y1="21" x2="58" y2="21" stroke={muted} strokeWidth="1.2" />
        <rect x="58" y="13" width="18" height="16" rx="4" stroke="#22c55e" strokeWidth="1.3" fill="#22c55e" fillOpacity="0.14" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 80 42" className="w-full h-full" fill="none">
      <rect x="6" y="6" width="68" height="30" rx="5" stroke={accent} strokeDasharray="3 2" strokeWidth="1.2" fill={accent} fillOpacity="0.06" />
      <rect x="13" y="13" width="22" height="16" rx="3" stroke={accent} strokeWidth="1.3" fill={accent} fillOpacity="0.16" />
      <line x1="35" y1="21" x2="45" y2="21" stroke={muted} strokeWidth="1.2" />
      <rect x="45" y="13" width="22" height="16" rx="3" stroke={muted} strokeWidth="1.3" fill={muted} fillOpacity="0.12" />
    </svg>
  );
}

export const DrawTemplatesMenu = memo(function DrawTemplatesMenu({
  onSelect,
  variant = 'templates',
}: DrawTemplatesMenuProps) {
  const sourceList = variant === 'coloring' ? COLORING_PAGE_TEMPLATES : STARTER_TEMPLATES;
  const [activeCategory, setActiveCategory] = useState<string>('All');

  const categories = useMemo(
    () =>
      variant === 'coloring'
        ? []
        : ['All', ...Array.from(new Set(sourceList.map((t) => t.category)))],
    [sourceList, variant]
  );

  const visible = useMemo(
    () =>
      variant === 'coloring' || activeCategory === 'All'
        ? sourceList
        : sourceList.filter((t) => t.category === activeCategory),
    [activeCategory, sourceList, variant]
  );

  return (
    <div
      className="rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-2xl p-2 w-[280px] max-h-[340px] flex flex-col gap-1.5 overflow-hidden"
      role="menu"
      aria-label={variant === 'coloring' ? 'Coloring pages' : 'Starter templates'}
    >
      <div className="shrink-0 flex items-center justify-between px-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {variant === 'coloring' ? 'Coloring Pages' : 'Templates'} ({visible.length})
        </span>
      </div>

      {categories.length > 0 && (
        <div className="shrink-0 flex flex-wrap items-center gap-1 pb-0.5">
          {categories.map((cat) => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--text-accent)] text-white'
                    : 'bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      )}

      <div className="min-h-0 flex-1 grid grid-cols-2 gap-1 overflow-y-auto island-scroll pr-0.5">
        {visible.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            onClick={() => onSelect(tpl)}
            data-lumina-tooltip={tpl.description}
            className="group flex flex-col gap-0.5 p-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-editor)]/45 hover:border-[var(--text-accent)] hover:bg-[var(--bg-hover)] text-left cursor-pointer transition-colors"
          >
            <div className="w-full h-[38px] rounded bg-[var(--bg-app)]/70 border border-[var(--border-subtle)]/60 p-0.5 overflow-hidden">
              {renderThumb(tpl.id, variant)}
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-medium text-[var(--text-main)] truncate group-hover:text-[var(--text-accent)]">
                {tpl.label}
              </div>
              <div className="text-[9px] text-[var(--text-muted)] truncate">
                {tpl.category}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
});
