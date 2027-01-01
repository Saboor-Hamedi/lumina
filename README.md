<h1 align="center">Brinsharp</h1>

<p align="center">
  <b>Local-first Markdown, Infinite Canvas, AI Copilot, and a Real Terminal.</b><br>
  A native desktop thinking environment built with Tauri 2.0, Rust, and React 19: plain-text <code>.md</code> &amp; <code>.canvas</code> files, 18 studio themes, and zero cloud lock-in. Free and open source.
</p>

<p align="center">
  <a href="https://github.com/Saboor-Hamedi/brinsharp/releases/latest"><img src="https://img.shields.io/github/v/release/Saboor-Hamedi/brinsharp?label=release&color=2f6feb" alt="Latest release"></a>
  <a href="https://github.com/Saboor-Hamedi/brinsharp/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Saboor-Hamedi/brinsharp/ci.yml?branch=main&label=CI" alt="CI status"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey" alt="macOS, Windows and Linux">
  <img src="https://img.shields.io/badge/built%20with-Tauri%202.0%20%2B%20Rust-dea584?logo=rust" alt="Built with Tauri 2.0 and Rust">
  <a href="LICENSE.md"><img src="https://img.shields.io/github/license/Saboor-Hamedi/brinsharp?color=green" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://github.com/Saboor-Hamedi/brinsharp/releases/latest/download/Brinsharp-macos-universal.dmg"><img src="docs/images/download-macos.svg" height="56" alt="Download for macOS"></a>
  &nbsp;
  <a href="https://github.com/Saboor-Hamedi/brinsharp/releases/latest/download/Brinsharp-windows-x64-setup.exe"><img src="docs/images/download-windows.svg" height="56" alt="Download for Windows"></a>
  &nbsp;
  <a href="https://github.com/Saboor-Hamedi/brinsharp/releases/latest/download/Brinsharp-linux-amd64.AppImage"><img src="docs/images/download-linux.svg" height="56" alt="Download for Linux"></a>
</p>

<p align="center">
  <a href="https://dev-dialect.com/"><b>Website</b></a> ·
  <a href="#download"><b>Download</b></a> ·
  <a href="#highlights">Features</a> ·
  <a href="#essential-shortcuts">Shortcuts</a> ·
  <a href="#build-from-source">Build</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="#support-brinsharp"><b>Donate</b></a>
</p>

https://github.com/user-attachments/assets/50015363-b006-4625-9a17-5aaf11207f27

> [!NOTE]
> Brinsharp is actively developed and open source under MIT. If you hit a bug or want to help build a feature, please [open an issue](https://github.com/Saboor-Hamedi/brinsharp/issues) or read [CONTRIBUTING.md](CONTRIBUTING.md) to submit a pull request.

## Why Brinsharp

**Brinsharp** is built for developers, researchers, and writers who are tired of bouncing between Obsidian, VS Code, a whiteboard app, and an external terminal.

- **Your notes are just files.** Everything lives on your disk as **100% plain-text `.md` and `.canvas` files**. Sync with Git, iCloud, Syncthing, or anything you like — zero lock-in, full privacy.
- **Native Rust speed.** Powered by a native **Tauri 2.0 + Rust** backend directly linked with `crates/lumina_core` for multithreaded Rayon vault indexing, sub-millisecond fuzzy search, and a real **ConPTY/PTY terminal engine**.
- **Focused Islands & Classic UI.** Pair a crisp **React 19 + CodeMirror 6** editor with 18 curated studio themes, per-workspace profiles, multi-pane splits, and an offline-capable AI copilot.

---

## Highlights

- **100% Local-First Markdown** — Notes live as standard `.md` files on your filesystem with instant disk sync and rich cover headers.
- **Native Rust Core (`crates/lumina_core`)** — Multithreaded Rayon disk scanning, sub-millisecond fuzzy search, and knowledge graph construction compiled directly into the Tauri binary.
- **Integrated ConPTY / PTY Terminal (`Ctrl + J`)** — Real native pseudoterminal powered by `portable-pty` in Rust. Run **Git Bash**, **PowerShell**, **CMD**, **Zsh**, `vim`, `ssh`, `python`, and interactive CLIs with full `Tab` completion, `Ctrl+C`, and resizing right inside your workspace.
- **Multi-Pane Split Views & Draggable Activity Rails** — Drag tabs to split horizontally or vertically (`Ctrl + \` / `Ctrl + Alt + \`), and drag & drop icons freely across both Left and Right Activity Bars (or right-click to toggle/reset) to match your personal workflow.
- **AI Copilot with Safety Controls** — Works offline with **Ollama** or with cloud providers (DeepSeek, OpenAI, Claude) across 3 focused modes (*Planning & Strategy*, *Execution & Action*, *Research & Analysis*), plus voice transcription, inline **Approve / Reject** diff cards, and **multi-file Undo**.
- **Spatial Infinite Canvas (`.canvas`)** — Freeform 2D whiteboard with shapes, magnetic ports, and orthogonal routing.
- **2D & 3D Knowledge Graph** — Interactive force-directed 2D Canvas and 3D WebGL graph views with cluster physics and persistent node positions.
- **Global Spotlight (`Ctrl + Space`) & Workspace Switcher (`Ctrl + Alt + W`)** — Instant note search, command palette, and per-workspace theme/accent/AI-mode profiles.
- **Zen Mode (`Ctrl + .`)** — Hides chrome and toolbars while preserving running terminal sessions, with layered `Escape` handling.
- **18 Curated Studio Themes & Theme-Accurate Exports** — Switch between 14 dark and 4 light themes with live UI previews, and export notes to self-contained **HTML**, **Markdown**, **Plain Text**, print-ready **PDF** (with auto-generated TOC), **Word (`.doc`)**, or **ZIP** archives.
- **Direct Google Drive Push** — Push a **Single note**, **Bulk folder mirror**, or compressed **ZIP** workspace backup directly to Google Drive.

### 3-Column Thinking Workspace — Jump & Resize with Keyboard

Keep **Notes (Editor)**, **Brinsharp AI**, and the **Native Embedded Browser** side by side. Jump focus across columns while preserving your cursor (`Alt + ← / →`) and resize any docked panel smoothly (`Alt + Shift + ← / →`):

https://github.com/user-attachments/assets/6fe7e3b2-79f2-449e-95fe-7fec76b085bb

### Customize Your Workspace — Drag & Drop Activity Rails

Rearrange tools across the left and right Activity Bars, swap icons in place, or right-click to hide and reset your layout anytime:

https://github.com/user-attachments/assets/d705c3a5-9e7e-4e14-97e8-a07d0e14ca7e

### Note Metadata, Covers & Properties

Customize every note with offline studio covers, icons, tags, status/priority/due-date properties, and pinnable quick actions:

https://github.com/user-attachments/assets/297c2621-7f88-49aa-bc24-e190fd62955e

---

## Download

<p align="center">
  <a href="https://github.com/Saboor-Hamedi/brinsharp/releases/latest/download/Brinsharp-macos-universal.dmg"><img src="docs/images/download-macos.svg" height="56" alt="Download for macOS"></a>
  &nbsp;
  <a href="https://github.com/Saboor-Hamedi/brinsharp/releases/latest/download/Brinsharp-windows-x64-setup.exe"><img src="docs/images/download-windows.svg" height="56" alt="Download for Windows"></a>
  &nbsp;
  <a href="https://github.com/Saboor-Hamedi/brinsharp/releases/latest/download/Brinsharp-linux-amd64.AppImage"><img src="docs/images/download-linux.svg" height="56" alt="Download for Linux"></a>
</p>

Download the installer for your platform from the [Latest GitHub Release](https://github.com/Saboor-Hamedi/brinsharp/releases/latest):

| Platform | Installer | Notes |
| --- | --- | --- |
| **macOS** (Apple Silicon & Intel) | [Brinsharp-macos-universal.dmg](https://github.com/Saboor-Hamedi/brinsharp/releases/latest/download/Brinsharp-macos-universal.dmg) | Drag **Brinsharp.app** to **Applications**. Because builds are not yet Apple-notarized, run `xattr -cr /Applications/Brinsharp.app` once in Terminal if Gatekeeper blocks opening. |
| **Windows** (x64) | [Brinsharp-windows-x64-setup.exe](https://github.com/Saboor-Hamedi/brinsharp/releases/latest/download/Brinsharp-windows-x64-setup.exe) | If Windows SmartScreen appears on first launch, click **More info → Run anyway**. (`.msi` also available on Releases.) |
| **Linux** (Portable) | [Brinsharp-linux-amd64.AppImage](https://github.com/Saboor-Hamedi/brinsharp/releases/latest/download/Brinsharp-linux-amd64.AppImage) | Make executable via `chmod +x Brinsharp-linux-amd64.AppImage` and run. |
| **Linux** (Debian / Ubuntu) | [Brinsharp-linux-amd64.deb](https://github.com/Saboor-Hamedi/brinsharp/releases/latest/download/Brinsharp-linux-amd64.deb) | Install via `sudo apt install ./Brinsharp-linux-amd64.deb` |

Every release and its `SHA256SUMS.txt` checksums are published on [GitHub Releases](https://github.com/Saboor-Hamedi/brinsharp/releases).

---

## Essential Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl + Space` | Global Spotlight (Search notes & open command palette) |
| `Ctrl + P` | Quick note & command search palette |
| `Ctrl + Alt + W` | Switch workspace |
| `Ctrl + N` | Create new note |
| `Ctrl + J` | Toggle integrated ConPTY / PTY terminal |
| `Ctrl + .` | Toggle Zen Mode |
| `Ctrl + B` | Toggle Left Sidebar |
| `Ctrl + \` | Split editor right |
| `Ctrl + Alt + \` | Split editor down |
| `Alt + ← / →` | Switch focus across Editor, Brinsharp AI, and Browser (preserves cursor) |
| `Alt + Shift + ← / →` | Smoothly resize active Brinsharp AI or Browser column |
| `Ctrl + K` | Inline AI edit / prompt inside editor |
| `F2` / `Ctrl + R` | Rename active note or folder |
| `Ctrl + W` | Close active tab |
| `Double-click Tab` | Rename note from tab bar |

---

## Build from Source

### Prerequisites

- **Node.js 20+** (LTS) and **npm**
- **Rust toolchain** (`rustc` 1.90+ and `cargo`)
- **Tauri 2.0 OS prerequisites**:
  - **Windows**: Microsoft Edge WebView2 + Visual Studio C++ Build Tools
  - **macOS**: Xcode Command Line Tools
  - **Linux**: WebKitGTK (`libwebkit2gtk-4.1-dev`) and standard build essentials

```bash
# 1. Clone the repository
git clone https://github.com/Saboor-Hamedi/brinsharp.git
cd brinsharp

# 2. Install frontend dependencies
npm install

# 3. Start full Tauri 2.0 desktop development mode (Vite HMR + Rust backend)
npm run dev

# Or run only the Vite frontend renderer during UI work
npm run dev:renderer
```

### Packaging Installers

```bash
npm run build:win    # Windows (.exe / MSI installer)
npm run build:mac    # macOS (Universal .dmg)
npm run build:linux  # Linux (AppImage / .deb)
```

---

## Migrated from Electron to Tauri 2.0

Brinsharp moved off Electron + N-API onto **Tauri 2.0** to keep the app lean, native, and responsive:

- **OS Native WebView** — Renders via WebView2 on Windows and WebKit on macOS/Linux instead of bundling Chromium and Node.js.
- **Direct Rust Linking** — `crates/lumina_core` compiles straight into `src-tauri` with zero Node.js runtime or N-API bridge overhead.
- **Non-Blocking Async & Raw Binary IPC** — Tauri commands offload disk scans, fuzzy search, exports, and ConPTY I/O via `spawn_blocking`, while images, PDFs, and ZIP archives stream as raw binary `tauri::ipc::Response` buffers instead of JSON byte arrays.
- **Lean Boot & Paper-and-Ink UI** — Uses a curated Lucide icon registry, curated `highlight.js/lib/core` languages, zero-blur **"Precision Paper & Ink"** tokens, and 6 DRY UI primitives (`src/renderer/src/ui/`).

---

## Architecture

```text
brinsharp/
├── crates/lumina_core/        # Native Rust core (Rayon scanner, fuzzy search, graph builder)
├── src-tauri/                 # Tauri 2.0 Rust backend
│   ├── tauri.conf.json        # Window, bundle, and CSP configuration
│   └── src/
│       ├── commands.rs        # Async Tauri IPC commands, ConPTY engine, Google OAuth
│       ├── export.rs          # Async export, Markdown bundle, and ZIP builders
│       └── lib.rs             # App setup & command registration
└── src/renderer/src/          # React 19 UI
    ├── assets/tokens.css      # Paper & Ink design tokens and motion/elevation variables
    ├── ui/                    # 6 DRY UI primitives (Button, Popover/Menu, Dialog, Field/SearchInput, Tooltip, PulseLoader)
    ├── core/                  # Tauri IPC bridge, Zustand stores, CodeMirror 6 extensions, shortcuts
    └── features/              # Feature modules (Editor, AI + Safety, Terminal, Canvas, Graph, Explorer, Layout)
```

---

## Testing

Brinsharp requires passing TypeScript checks, Vitest unit/integration tests, Rust core tests, and end-to-end verification before merging any PR:

```bash
npm run test:all    # Run typecheck, Rust core tests, and Vitest suite
npm run typecheck   # TypeScript verification
npm run test:run    # Vitest unit & integration suite
npm run test:rust   # Cargo core unit tests
```

---

## Contributing

We welcome contributors across every part of the stack! Whether you enjoy crafting pixel-accurate UI, tuning CodeMirror extensions, hardening Rust IPC, or writing thorough tests, there is a clear role for you:

| Role | Focus Areas |
| --- | --- |
| **UI & Design Systems** | Islands & Classic shell polish, theme tokens (`tokens.css`), `src/renderer/src/ui/` primitives, accessibility, and Windows/macOS/Linux parity |
| **Editor, Canvas & Graph** | CodeMirror 6 extensions, Markdown ergonomics, infinite `.canvas` whiteboard, and 2D/3D Knowledge Graph |
| **AI Copilot & Voice** | Tool calling, diff safety controls, local Ollama & cloud providers, and voice transcription workflows |
| **Rust Core & Tauri** | `crates/lumina_core` indexing/search, `src-tauri` async IPC commands, ConPTY/PTY terminal, and native packaging |
| **QA & Testing** | Vitest unit/integration tests, Rust core tests, and end-to-end (E2E) workflow verification |

### Before Opening a Pull Request

1. **UI must align with Brinsharp's design language** — Reuse existing CSS tokens (`tokens.css`) and primitives (`src/renderer/src/ui/`), and verify both **Islands (Modern)** and **Classic** layouts across **Dark** and **Light** themes.
2. **Run unit tests** — `npm run test:all` (TypeScript typecheck + Rust `lumina_core` tests + Vitest suite) must pass with zero failures, and new behavior should include unit tests.
3. **Run E2E verification** — Launch the app (`npm run dev`), exercise your feature end-to-end (keyboard shortcuts, theme switching, edge cases, and persistence), and document your E2E verification steps in the PR description.

Read the full guide in [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Documentation

Design specs and architecture notes live in [`brain/`](./brain/):

- [`brain/purpose.md`](./brain/purpose.md) — Architectural overview, state flow, and layout system.
- [`brain/lumina.md`](./brain/lumina.md) — System guide, theme engine, and UX principles.
- [`brain/shortcuts.md`](./brain/shortcuts.md) — Complete keyboard shortcuts map.
- [`brain/specs/scope.md`](./brain/specs/scope.md) — Technical specifications and deliverables.

---

## License

Released under the [MIT License](./LICENSE.md).

## Star History

<a href="https://www.star-history.com/#Saboor-Hamedi/brinsharp&type=date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Saboor-Hamedi/brinsharp&type=date&theme=dark" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Saboor-Hamedi/brinsharp&type=date" />
  </picture>
</a>

---

## Support Brinsharp

Brinsharp is free, open source, and local-first with zero subscriptions or cloud lock-in. If Brinsharp helps your daily workflow, consider supporting ongoing updates, new features, and maintenance:

<p align="center">
  <a href="https://paypal.me/saboor10"><img src="docs/images/donate-paypal.svg" height="36" alt="Donate via PayPal"></a>
  &nbsp;
  <a href="https://buymeacoffee.com/saboorhamedi"><img src="docs/images/donate-buymeacoffee.svg" height="36" alt="Buy Me a Coffee"></a>
  &nbsp;
  <a href="https://saweria.co/saboorhamedi"><img src="docs/images/donate-saweria.svg" height="36" alt="Donate via Saweria (QRIS / ID Banks)"></a>
</p>
