import type { DiagramTemplate } from '../starterDiagrams';
import { arrow, card, frame, shape } from './builders';

/**
 * Full, detailed Lumina Desktop System Architecture (v4.0.3):
 * 5 layered Section Frames with crisp orthogonal routing across UI surfaces,
 * core engines, AI/Voice routing, Rust native backend, and encrypted storage.
 */
export const luminaArchitectureTemplate: DiagramTemplate = {
  id: 'lumina-architecture',
  label: 'Brinsharp Architecture',
  category: 'System',
  description: 'Complete 5-layer Tauri v2, React 19, CM6, Canvas, AI/Voice, Telegram Bot & Rust architecture',
  createElements: () => {
    // ── Layer 1: Desktop Shell & User Surfaces ──────────────────────────────
    const fUi = frame(24, 24, 1132, 146, '1 · Desktop Shell & Surfaces (React 19 + Tailwind + Tauri v2)', '#dbeafe', '#2563eb');
    const explorer = shape('rectangle', 48, 72, 200, 74, 'File Explorer & Tabs\nDrag · Sort · Metadata', '#eff6ff', '#2563eb');
    const editor = shape('rectangle', 270, 72, 208, 74, 'Markdown Editor (CM6)\nImages · Audio · Mermaid · Tables', '#ede9fe', '#6d28d9');
    const canvas = shape('rectangle', 500, 72, 208, 74, 'Brinsharp Canvas\nDraw · Templates · Slides · Lock', '#fef3c7', '#d97706');
    const browser = shape('rectangle', 730, 72, 198, 74, 'Embedded Browser\nChild WebView2 Tabs', '#e0f2fe', '#0284c7');
    const spotlight = shape('rectangle', 950, 72, 182, 74, 'Spotlight Voice\nWave Overlay (Ctrl+Space)', '#fce7f3', '#db2777');

    // ── Layer 2: Feature Engines & Automation ───────────────────────────────
    const fCore = frame(24, 204, 1132, 148, '2 · Core Engines & Integrations', '#ede9fe', '#6d28d9');
    const store = card(48, 250, 254, 82, 'code', 'Zustand Stores', 'SettingStore · WorkspaceStore', 'Live drafts, tabs & theme sync');
    const media = card(326, 250, 260, 82, 'paper', 'Media & Lightbox Engine', 'Carousel · Audio · PDF', 'Cached asset URLs & resize');
    const bot = card(610, 250, 262, 82, 'query', 'Telegram Bot Service', '20+ Tools · Confirmations', '2-way files, voice & scheduler');
    const recorder = card(896, 250, 236, 82, 'metric', 'Screen Recorder Studio', 'WebM / Short / FFmpeg', 'Audio mix & instant preview');

    // ── Layer 3: AI Providers & Voice Pipeline ──────────────────────────────
    const fAi = frame(24, 386, 1132, 146, '3 · AI Provider Router & Real-Time Voice Pipeline', '#dcfce7', '#16a34a');
    const router = shape('rectangle', 48, 434, 240, 74, 'AIProviderFactory\nStreaming + Tool Calling Loop', '#dcfce7', '#16a34a');
    const clouds = shape('rectangle', 318, 434, 286, 74, 'Cloud & Local Providers\nLumina Pro · Gemini · OpenAI · Claude · Ollama', '#f0fdf4', '#15803d');
    const stt = shape('rectangle', 634, 434, 242, 74, 'Speech-to-Text (STT)\nAI Studio · Whisper · DeepSeek', '#fef9c3', '#ca8a04');
    const tts = shape('rectangle', 906, 434, 226, 74, 'Neural TTS Streaming\nOpenRouter · OpenAI · DeepSeek', '#fce7f3', '#db2777');

    // ── Layer 4: Native Rust Backend ────────────────────────────────────────
    const fRust = frame(24, 566, 1132, 146, '4 · Native Rust Backend (src-tauri + crates/lumina_core)', '#e0e7ff', '#4338ca');
    const ipc = shape('rectangle', 48, 614, 224, 74, 'Tauri IPC Commands\nAssets · FS · PDF · Metadata', '#e0e7ff', '#4338ca');
    const crypto = shape('rectangle', 298, 614, 246, 74, 'lumina_core::secrets\nAuthenticated enc:v1: AEAD', '#fee2e2', '#dc2626');
    const net = shape('rectangle', 570, 614, 260, 74, 'Native curl / Local Bridge\nCORS-free Telegram & Links', '#e0f2fe', '#0284c7');
    const sys = shape('rectangle', 856, 614, 276, 74, 'OS Services\nPTY Terminal · Global Hotkey · Updater', '#f1f5f9', '#475569');

    // ── Layer 5: Persistence & Security Boundary ────────────────────────────
    const fStore = frame(24, 746, 1132, 134, '5 · Persistence & Security Boundary', '#f1f5f9', '#475569');
    const appCfg = shape('rectangle', 48, 792, 344, 66, 'OS AppData · app_config.json\nEncrypted Keys · Tokens · Per-Workspace State', '#fef3c7', '#d97706');
    const vault = shape('rectangle', 420, 792, 348, 66, 'Local Vault Folder\n.md Notes · .canvas Diagrams · .lumina/assets/', '#dcfce7', '#16a34a');
    const sqlite = shape('rectangle', 796, 792, 336, 66, 'SQLite Metadata & Index\nAuthor · Properties · PDF Embeddings', '#ede9fe', '#6d28d9');

    return [
      fUi, fCore, fAi, fRust, fStore,
      explorer, editor, canvas, browser, spotlight,
      store, media, bot, recorder,
      router, clouds, stt, tts,
      ipc, crypto, net, sys,
      appCfg, vault, sqlite,
      // Vertical architecture flow arrows (elbowed for clean orthogonality)
      arrow(explorer, store, { elbowed: true, color: '#2563eb' }),
      arrow(editor, media, { elbowed: true, color: '#6d28d9' }),
      arrow(canvas, store, { elbowed: true, color: '#d97706' }),
      arrow(spotlight, stt, { elbowed: true, label: 'VAD', color: '#db2777' }),
      arrow(store, router, { elbowed: true }),
      arrow(bot, router, { elbowed: true, label: 'Tools', color: '#6d28d9' }),
      arrow(bot, net, { elbowed: true, label: 'curl', color: '#0284c7' }),
      arrow(router, clouds, { label: 'SSE' }),
      arrow(stt, router, { dashed: true }),
      arrow(router, tts, { label: 'PCM' }),
      arrow(store, ipc, { elbowed: true, color: '#4338ca' }),
      arrow(media, ipc, { elbowed: true, color: '#4338ca' }),
      arrow(ipc, crypto, { label: 'Keys' }),
      arrow(crypto, appCfg, { elbowed: true, label: 'enc:v1:', color: '#dc2626' }),
      arrow(ipc, vault, { elbowed: true, color: '#16a34a' }),
      arrow(ipc, sqlite, { elbowed: true, color: '#6d28d9' }),
      arrow(net, vault, { elbowed: true, dashed: true, label: 'Assets', color: '#0284c7' }),
    ];
  },
};
