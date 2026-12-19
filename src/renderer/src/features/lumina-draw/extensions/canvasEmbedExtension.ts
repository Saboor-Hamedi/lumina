import { type Extension, RangeSetBuilder, StateEffect, StateField, type EditorState } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import { normalizeWikilinkTarget } from '../../../core/i18n';
import { useWorkspaceStore, type WorkspaceNote } from '../../../core/store/workspaceStore';
import { parseSceneJson } from '../engine/exportScene';
import { exportToSvgString, type SvgThemeSurface } from '../engine/exportSvg';
import './canvasEmbed.css';

/**
 * CodeMirror 6 live preview widget for `![[diagram]]` and `![[diagram.canvas]]` embeds.
 *
 * - Full-width Mermaid/Code-wrapper parity with hover-only controls.
 * - Live theme synchronization: reads real computed Lumina CSS tokens (`--bg-editor`,
 *   `--bg-panel`, `--text-main`, `--text-accent`) and updates mounted embeds immediately
 *   when the user switches themes via a single shared `MutationObserver`.
 * - 48-entry LRU SVG cache + single shared `IntersectionObserver` (`rootMargin: 240px`) +
 *   `beforeprint` flush so embedding many canvases in one note stays zero-jank.
 */

const EMBED_RE = /!\[\[([^\]\n|]+)(?:\|[^\]\n]*)?\]\]/g;
const MAX_CACHE_ENTRIES = 48;

const OPEN_ICON_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
const EDIT_ICON_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
const MISSING_ICON_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`;

const refreshCanvasEmbedsEffect = StateEffect.define<void>();

interface LiveThemeSnapshot {
  isDark: boolean;
  themeKey: string;
  surface: SvgThemeSurface;
}

interface CachedEmbed {
  dataUrl: string | null;
  canvasBg?: string;
  empty?: boolean;
}

const embedSvgCache = new Map<string, CachedEmbed>();
const pendingLazyRenders = new Map<Element, () => void>();
const activeThemeListeners = new Set<() => void>();
let sharedObserver: IntersectionObserver | null = null;
let themeObserver: MutationObserver | null = null;
let printListenerBound = false;

function parseColorLuminance(color: string): number | null {
  const c = color.trim();
  if (!c) return null;
  if (c.startsWith('#')) {
    const clean = c.slice(1);
    const full = clean.length === 3 ? clean.split('').map((x) => x + x).join('') : clean.slice(0, 6);
    if (full.length !== 6) return null;
    const num = Number.parseInt(full, 16);
    if (Number.isNaN(num)) return null;
    return (0.299 * ((num >> 16) & 255) + 0.587 * ((num >> 8) & 255) + 0.114 * (num & 255)) / 255;
  }
  const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) {
    return (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
  }
  return null;
}

function readLiveTheme(): LiveThemeSnapshot {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { isDark: true, themeKey: 'dark', surface: {} };
  }
  const root = document.documentElement;
  const cs = window.getComputedStyle(root);
  const bgCanvas = cs.getPropertyValue('--bg-editor').trim() || cs.getPropertyValue('--bg-app').trim();
  const bgPanel = cs.getPropertyValue('--bg-panel').trim();
  const textMain = cs.getPropertyValue('--text-main').trim();
  const accent = cs.getPropertyValue('--text-accent').trim();

  const lum = parseColorLuminance(bgCanvas);
  const isDark = lum !== null ? lum <= 0.56 : root.classList.contains('dark');
  const themeKey = `${isDark ? 'd' : 'l'}:${bgCanvas}:${bgPanel}:${textMain}:${accent}`;
  return {
    isDark,
    themeKey,
    surface: {
      bgCanvas: bgCanvas || undefined,
      bgPanel: bgPanel || undefined,
      textMain: textMain || undefined,
      accent: accent || undefined,
    },
  };
}

function ensureThemeObserver(): void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined' || themeObserver) return;
  let lastKey = readLiveTheme().themeKey;
  let rafId = 0;
  themeObserver = new MutationObserver(() => {
    if (rafId) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      const nextKey = readLiveTheme().themeKey;
      if (nextKey === lastKey) return;
      lastKey = nextKey;
      for (const listener of Array.from(activeThemeListeners)) {
        listener();
      }
    });
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style', 'class', 'data-theme'],
  });
}

function getCache(key: string): CachedEmbed | undefined {
  const hit = embedSvgCache.get(key);
  if (!hit) return undefined;
  embedSvgCache.delete(key);
  embedSvgCache.set(key, hit);
  return hit;
}

function setCache(key: string, entry: CachedEmbed): void {
  if (embedSvgCache.has(key)) embedSvgCache.delete(key);
  else if (embedSvgCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = embedSvgCache.keys().next().value;
    if (oldest) embedSvgCache.delete(oldest);
  }
  embedSvgCache.set(key, entry);
}

function ensureObserver(): IntersectionObserver | null {
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return null;
  if (!printListenerBound) {
    printListenerBound = true;
    window.addEventListener('beforeprint', () => {
      for (const [el, run] of Array.from(pendingLazyRenders.entries())) {
        pendingLazyRenders.delete(el);
        sharedObserver?.unobserve(el);
        run();
      }
    });
  }
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const run = pendingLazyRenders.get(entry.target);
          if (run) {
            pendingLazyRenders.delete(entry.target);
            sharedObserver?.unobserve(entry.target);
            run();
          }
        }
      },
      { rootMargin: '240px 0px' }
    );
  }
  return sharedObserver;
}

function isCanvasNote(note: any): boolean {
  if (!note) return false;
  if (note.type === 'canvas') return true;
  const title = String(note.title || '').toLowerCase();
  const fn = String(note.fileName || '').toLowerCase();
  return title.endsWith('.canvas') || fn.endsWith('.canvas');
}

function findCanvasNoteByTarget(target: string): WorkspaceNote | null {
  const notes = (useWorkspaceStore.getState().notes || []) as any[];
  const rawNorm = target.trim().replace(/\\/g, '/');
  const targetKey = normalizeWikilinkTarget(rawNorm);
  const targetNoExt = normalizeWikilinkTarget(rawNorm.replace(/\.canvas$/i, ''));
  const targetBaseNoExt = targetNoExt.split('/').pop() || targetNoExt;

  for (const n of notes) {
    if (!isCanvasNote(n)) continue;
    const title = String(n.title || '');
    const titleKey = normalizeWikilinkTarget(title);
    const titleNoExt = normalizeWikilinkTarget(title.replace(/\.canvas$/i, ''));
    const folder = n.folderId ? String(n.folderId).replace(/\\/g, '/') : '';
    const fullKey = folder ? normalizeWikilinkTarget(`${folder}/${title}`) : titleKey;
    const fullNoExt = folder ? normalizeWikilinkTarget(`${folder}/${title.replace(/\.canvas$/i, '')}`) : titleNoExt;
    const rel = String(n.relativePath || '').replace(/\\/g, '/').toLowerCase();
    const fn = String(n.fileName || '').toLowerCase();

    if (
      titleKey === targetKey ||
      titleNoExt === targetNoExt ||
      titleNoExt === targetBaseNoExt ||
      fullKey === targetKey ||
      fullNoExt === targetNoExt ||
      (rel && (rel === rawNorm.toLowerCase() || rel.replace(/\.canvas$/i, '') === rawNorm.toLowerCase().replace(/\.canvas$/i, ''))) ||
      (fn && (fn === rawNorm.toLowerCase() || fn.replace(/\.canvas$/i, '') === rawNorm.toLowerCase().replace(/\.canvas$/i, '')))
    ) {
      return n as WorkspaceNote;
    }
  }
  return null;
}

class CanvasEmbedWidget extends WidgetType {
  private themeCleanup: (() => void) | null = null;

  constructor(
    readonly target: string,
    readonly themeKey: string,
    readonly isBlock: boolean,
    readonly fromPos: number,
    readonly versionKey: string
  ) {
    super();
  }

  eq(other: CanvasEmbedWidget): boolean {
    return (
      other.target === this.target &&
      other.themeKey === this.themeKey &&
      other.isBlock === this.isBlock &&
      other.versionKey === this.versionKey
    );
  }

  toDOM(view: EditorView): HTMLElement {
    ensureThemeObserver();
    const card = document.createElement('div');
    card.className = `lumina-canvas-embed${this.isBlock ? '' : ' is-inline'}`;

    const header = document.createElement('div');
    header.className = 'lumina-canvas-embed-header';

    const label = document.createElement('span');
    label.className = 'lumina-canvas-embed-label';
    label.textContent = `CANVAS · ${this.target.replace(/\.canvas$/i, '')}`;

    const actions = document.createElement('div');
    actions.className = 'lumina-canvas-embed-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'lumina-canvas-embed-btn';
    editBtn.setAttribute('data-lumina-tooltip', 'Edit embed link');
    editBtn.innerHTML = EDIT_ICON_SVG;
    editBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    editBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      let livePos = this.fromPos;
      try {
        const domPos = view.posAtDOM(card);
        if (typeof domPos === 'number' && domPos >= 0) livePos = domPos;
      } catch {
        // Fallback to initial position if DOM lookup fails
      }
      const line = view.state.doc.lineAt(Math.min(livePos, view.state.doc.length));
      const embedIdx = line.text.indexOf('![[');
      const anchor = embedIdx >= 0 ? line.from + embedIdx + 3 : Math.min(livePos + 1, view.state.doc.length);
      view.dispatch({ selection: { anchor }, scrollIntoView: true });
      view.focus();
    });

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'lumina-canvas-embed-btn';
    openBtn.setAttribute('data-lumina-tooltip', 'Open in Canvas');
    openBtn.innerHTML = `${OPEN_ICON_SVG}<span>Open</span>`;
    openBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    actions.appendChild(editBtn);
    actions.appendChild(openBtn);
    header.appendChild(label);
    header.appendChild(actions);
    card.appendChild(header);

    const body = document.createElement('div');
    body.className = 'lumina-canvas-embed-body';
    card.appendChild(body);

    const openCanvas = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      const targetNote = findCanvasNoteByTarget(this.target);
      if (targetNote) {
        useWorkspaceStore.getState().setSelectedNote(targetNote);
      }
    };
    openBtn.addEventListener('click', openCanvas);

    const setStatus = (msg: string, missing = false) => {
      card.classList.toggle('is-missing', missing);
      openBtn.style.display = missing ? 'none' : '';
      body.innerHTML = '';
      const span = document.createElement('span');
      span.className = `lumina-canvas-embed-status${missing ? ' is-missing' : ''}`;
      if (missing) {
        const iconWrap = document.createElement('span');
        iconWrap.innerHTML = MISSING_ICON_SVG;
        span.appendChild(iconWrap);
        span.setAttribute('data-lumina-tooltip', 'Canvas renamed or deleted — click Edit to update this link');
      }
      span.appendChild(document.createTextNode(msg));
      body.appendChild(span);
    };

    const applyEntry = (entry: CachedEmbed) => {
      card.classList.remove('is-missing');
      openBtn.style.display = '';
      card.style.background = entry.canvasBg || '';
      if (entry.empty || !entry.dataUrl) {
        setStatus('Empty canvas — click Open to draw');
        return;
      }
      const img = document.createElement('img');
      img.className = 'lumina-canvas-embed-img';
      img.src = entry.dataUrl;
      img.alt = this.target;
      img.draggable = false;
      img.decoding = 'async';
      img.loading = 'lazy';
      body.innerHTML = '';
      body.appendChild(img);
    };

    let hasRenderedOnce = false;
    const renderForCurrentTheme = () => {
      hasRenderedOnce = true;
      const liveTheme = readLiveTheme();
      const cacheKey = `${this.versionKey}|${liveTheme.themeKey}`;
      const cached = getCache(cacheKey);
      if (cached) {
        applyEntry(cached);
        return;
      }

      const note = findCanvasNoteByTarget(this.target);
      if (!note) {
        setStatus(`Canvas "${this.target}" not found — click Edit to fix link`, true);
        return;
      }

      const compileRaw = (raw: string) => {
        try {
          const scene = parseSceneJson(raw);
          const visible = scene.elements.filter((el) => !el.isHidden);
          if (visible.length === 0) {
            const entry: CachedEmbed = { dataUrl: null, canvasBg: scene.canvasBg, empty: true };
            setCache(cacheKey, entry);
            applyEntry(entry);
            return;
          }
          const svg = exportToSvgString(
            visible,
            liveTheme.isDark,
            Boolean(scene.canvasBg),
            scene.canvasBg,
            liveTheme.surface
          );
          const entry: CachedEmbed = {
            dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
            canvasBg: scene.canvasBg,
          };
          setCache(cacheKey, entry);
          applyEntry(entry);
        } catch {
          setStatus('Could not preview canvas');
        }
      };

      const drafts = (useWorkspaceStore.getState() as any).drafts || {};
      const liveRaw = drafts[note.id] || note.code || (note as any).content || '';
      if (liveRaw) {
        window.requestAnimationFrame(() => compileRaw(liveRaw));
      } else if ((window as any).api?.readSnippet) {
        setStatus('Loading canvas…');
        void (window as any).api
          .readSnippet(note.id)
          .then((res: any) => {
            const fetched = typeof res === 'string' ? res : res?.code || res?.content || '';
            if (fetched) compileRaw(fetched);
            else setStatus('Empty canvas — click to draw');
          })
          .catch(() => setStatus('Empty canvas — click to draw'));
      } else {
        setStatus('Empty canvas — click to draw');
      }
    };

    const onThemeChange = () => {
      if (hasRenderedOnce) renderForCurrentTheme();
    };
    activeThemeListeners.add(onThemeChange);
    this.themeCleanup = () => activeThemeListeners.delete(onThemeChange);

    // Fast path: if already cached for current theme, render synchronously with zero flicker
    const initTheme = readLiveTheme();
    const initCached = getCache(`${this.versionKey}|${initTheme.themeKey}`);
    if (initCached) {
      hasRenderedOnce = true;
      applyEntry(initCached);
      return card;
    }

    setStatus('Loading canvas…');
    const obs = ensureObserver();
    if (obs) {
      pendingLazyRenders.set(card, renderForCurrentTheme);
      obs.observe(card);
    } else {
      renderForCurrentTheme();
    }

    return card;
  }

  destroy(dom: HTMLElement): void {
    this.themeCleanup?.();
    this.themeCleanup = null;
    if (pendingLazyRenders.has(dom)) {
      pendingLazyRenders.delete(dom);
      sharedObserver?.unobserve(dom);
    }
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function buildCanvasEmbedDecorations(state: EditorState): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const doc = state.doc;
  const sel = state.selection.main;
  const { themeKey } = readLiveTheme();
  const drafts = (useWorkspaceStore.getState() as any).drafts || {};

  for (let lineNo = 1; lineNo <= doc.lines; lineNo++) {
    const line = doc.line(lineNo);
    if (!line.text.includes('![[')) continue;
    EMBED_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = EMBED_RE.exec(line.text)) !== null) {
      const target = match[1].trim();
      const matchedNote = findCanvasNoteByTarget(target);
      const isExplicitCanvas = /\.canvas$/i.test(target);
      if (!isExplicitCanvas && !matchedNote) continue;

      const from = line.from + match.index;
      const to = from + match[0].length;
      if (sel.from <= to && sel.to >= from) continue;

      const isStandalone = line.text.trim() === match[0];
      const liveLen = matchedNote ? (drafts[matchedNote.id] || matchedNote.code || '').length : 0;
      const versionKey = matchedNote ? `${matchedNote.id}:${matchedNote.timestamp || 0}:${liveLen}` : `missing:${target}`;
      builder.add(
        from,
        to,
        Decoration.replace({
          widget: new CanvasEmbedWidget(target, themeKey, isStandalone, from, versionKey),
          block: isStandalone,
        })
      );
    }
  }
  return builder.finish();
}

function computeCanvasCatalogSignature(): string {
  const state = useWorkspaceStore.getState() as any;
  const notes = (state.notes || []) as any[];
  const drafts = (state.drafts || {}) as Record<string, string>;
  const parts: string[] = [];
  for (const n of notes) {
    if (!isCanvasNote(n)) continue;
    const draft = drafts[n.id];
    const len = typeof draft === 'string' ? draft.length : String(n.code || '').length;
    parts.push(`${n.id}:${n.title || ''}:${n.folderId || ''}:${n.timestamp || 0}:${len}`);
  }
  return parts.join('|');
}

const canvasEmbedField = StateField.define<DecorationSet>({
  create(state) {
    return buildCanvasEmbedDecorations(state);
  },
  update(value, tr) {
    if (
      tr.docChanged ||
      tr.selection ||
      tr.effects.some((e) => e.is(refreshCanvasEmbedsEffect))
    ) {
      return buildCanvasEmbedDecorations(tr.state);
    }
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/**
 * Lightweight store watcher that keeps mounted `![[canvas]]` embeds in sync when a
 * canvas is edited, saved, renamed, or deleted in another tab/pane.
 */
const canvasEmbedStoreSyncPlugin = ViewPlugin.fromClass(
  class {
    private unsub: (() => void) | null = null;
    private lastSig = '';
    private rafId = 0;

    constructor(private view: EditorView) {
      this.lastSig = computeCanvasCatalogSignature();
      this.syncSubscription();
    }

    private syncSubscription(): void {
      const hasEmbed = this.view.state.doc.toString().includes('![[');
      if (hasEmbed && !this.unsub) {
        this.unsub = useWorkspaceStore.subscribe(() => {
          if (this.rafId) return;
          this.rafId = window.requestAnimationFrame(() => {
            this.rafId = 0;
            const nextSig = computeCanvasCatalogSignature();
            if (nextSig === this.lastSig) return;
            this.lastSig = nextSig;
            this.view.dispatch({ effects: refreshCanvasEmbedsEffect.of(undefined) });
          });
        });
      } else if (!hasEmbed && this.unsub) {
        this.unsub();
        this.unsub = null;
      }
    }

    update(update: ViewUpdate): void {
      if (update.docChanged) {
        this.lastSig = computeCanvasCatalogSignature();
        this.syncSubscription();
      }
    }

    destroy(): void {
      if (this.rafId) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      this.unsub?.();
      this.unsub = null;
    }
  }
);

export const canvasEmbedExtension: Extension = [canvasEmbedField, canvasEmbedStoreSyncPlugin];
