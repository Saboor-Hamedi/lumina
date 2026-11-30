# Lumina v3.1.0 — Changelog

## Highlights
- **Real-Time Live Voice (`Shift + Alt + L`)**: Launch hands-free two-way voice chat from anywhere in Lumina (Editor, AI Chat, Command Palette `AI: Toggle Live Voice`, or the Editor toolbar) via a borderless, right-floating liquid aurora orb strictly confined inside the active Editor pane that smoothly shifts whenever the Right Sidebar opens or resizes.
- **Full Workspace Awareness & Live File/Canvas Writing in Live Voice**: Both Live Voice engines now see your workspace folders, currently open note (including unsaved editor drafts), open tabs, and relevant notes — and can directly create notes, write/append/update files, build `.canvas` diagrams, and organize folders in real time without cluttering your chat history.
- **Ultra-Fast Neural Speech & Adaptive VAD**: Upgraded streaming 24kHz PCM neural voice playback (`Stella` / `Tide` voices) with adaptive ambient noise-floor VAD for sub-second first-audio latency, plus full-duplex native audio support for Gemini Live with server-side barge-in.
- **First-Class Native Tool Calling Across Providers**: Added multi-step native function calling to both `LuminaGeminiProvider` (with automatic Gemini schema sanitization) and `DeepSeekProvider`, alongside clean all-icon Live Voice controls, non-overlapping captions Copy/Clear footer, and safe long-string wrapping in chat and voice error labels.
- **Reliable Native `.canvas` Diagram Creation**: Added dedicated `CREATE_CANVAS` intent routing, execution directives, display status cards, and leaked-tag interception so asking Lumina to create a `.canvas`, flowchart, mindmap, or architecture diagram immediately compiles and opens a native interactive `.canvas` file.

---

# Lumina v2.4.0 — Changelog

## Highlights
- **DeepSeek Voice Dictation (`Shift + Alt + V`)**: Native DeepSeek ASR with instant warm-stream startup, minimalist `Enter`-to-transcribe / `Esc`-to-cancel capsule, context-aware transcript refinement, profanity filtering, and the **Review Voice in Composer** toggle.
- **Customizable Formatting & Markdown Shortcuts**: Every formatting, heading, list, block, and search shortcut is now rebindable live in **Settings → Keyboard Shortcuts** (including a dedicated **Formatting** category) and works consistently across both the **Editor** and **Table cells**.
- **Obsidian-Style Selection Wrapping & Instant Live Preview**: Selecting words or multi-line paragraphs and typing `*`, `**`, `_`, `~`, `=`, `` ` ``, `$`, `%`, quotes, or brackets wraps/cycles cleanly without deleting text; typing `==highlight==` or inline marks renders live immediately in both the Editor and Table cells.
- **Interactive Tables & Unified Islands Menus**: Unified table context menus and popovers with the Editor's Islands design, theme-native floating formatting toolbar with instant highlight toggling, scroll-locked `Ctrl + Z` / `Ctrl + Y`, and matched selection styling across all themes.
- **Responsive Islands Shell & Settings Polish**: Strict non-overlapping flex containment so the Status Bar and Activity Bars are never covered by the Editor or Sidebars on small or large windows, plus **Settings → Notifications** (6-position picker, 3s progress bar, manual `Ctrl + S` save toasts), miniature Islands Theme Cards, cross-tab Settings search, and a feather-light Icon Picker.
- **Workspace Switcher & Scalable AI Sessions**: TitleBar Workspace Switcher (`Ctrl + Alt + W`) with per-workspace theme/AI profiles, automatic YAML/TOML frontmatter stripping, smart non-generic AI session naming, pre-indexed search, and compact memory digests for large workspaces and PDFs.
