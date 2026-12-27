# Lumina — Progress Summary & Next Feature Improvements

## 1. What We Have Done So Far

### Unified Media Architecture (`links/` · `media/images/` · `media/videos/`)
- **Clean Module Separation**: Separated Links (`features/links/`), Images & GIFs (`features/media/images/` & `media/hooks/`), and Videos (`features/media/videos/`) into dedicated, DRY modules sharing `imageToolbar.ts` (floating frosted Action Panel) and `editorDropIndicator.ts` (glowing line-snapped drop bar + edge auto-scroll).
- **Zero-Shake Images, GIFs & Albums**:
  - Opt-in **Swipeable Image Carousels** (`groupedCarouselGroups`), **Side-by-Side Columns** (` ```images [2|3|4] `), and **Individual Images** (`![alt|width|align](url)`).
  - Unified Left/Center/Right block alignment (zero 1-line shift), jump-free edge resize with centered transparent `40px` numeric readout (no `px`), subtle hover-fade `GIF` badge, and accurate `"Drop GIF here"` / `"Drop image here"` indicators.
  - Separate instant **Remove from note (`×`)** vs confirmed **Delete permanently (Trash + `ConfirmHost`)**.
  - Full atomic drag-and-drop across **all** states (Sidebar, Standalone, Carousel bulk, Column Grid tiles) with fixed bottom-of-note drop positioning (never jumps back to top).
  - Upgraded **Image Lightbox** with slim `32px` top pill, hover-reveal inline rename, and enlarged `220×170px` uncropped pointer-reorder grid.
- **Gallery-Grade Inline Videos, Video Carousels & Video Columns (`features/media/videos/`)**:
  - **Standalone Videos** (`![Caption|width|align|loop](.lumina/assets/clip.mp4)`): natural aspect-ratio framing (no black bars on 9:16/1:1/16:9), custom hover-only frosted playback bar (Play/Pause, drag-to-scrub, timer, Mute/Unmute, Fullscreen), centered glass Play button, `|loop` silent GIF-style autoplay mode, inline caption rename, click-below hit zone, and stable `eq()` so typing elsewhere never restarts playback.
  - **Swipeable Video Carousels** (`groupedVideoCarouselGroups`): drag any video onto another video (or from the sidebar) with dashed border placeholder to group atomically; fixed `360px` zero-shake stage, pre-warmed slide URLs, smooth opacity crossfade, 2-finger trackpad swipe, and scroll-locked drops.
  - **Side-by-Side Video Columns (` ```videos [2|3|4] `)**: Enter auto-close & paired Backspace cleanup, excluded from `codeBlockDecorations` (no bogus code header), instant `2 | 3 | 4` switcher, per-tile playback & actions, tile reorder, cross-grid DnD, and auto-unwrap on 1 remaining tile.
  - **OS Video Drag-and-Drop & Import**: Accepted `.mp4`, `.webm`, `.mov`, `.m4v`, `.ogv` up to **100 MB** in `useWorkspaceDrop.ts`, `save_image_from_path`, and `pick_import_files_dialog` without triggering a full-editor overlay.
- **Explorer Sidebar Overhaul**:
  - 4-tab segmented pill bar (`Notes · Canvas · PDF · Images`) with `@dnd-kit/sortable` drag-and-sort (`imageOrder` persisted), per-tab right-click menus, HD image downloads straight into the sidebar, and `GIF` / `▶` media badges.
- **In-App AI Agent & Rust MCP Media Tools**:
  - **In-App AI** (`organizeImages.ts`): `listWorkspaceImages`, `organizeImages`, and `createGif` with full autonomous permission and 1-click Undo snapshots.
  - **Rust MCP Server** (`image_tools.rs`, `media_tools.rs`, `host_apps.rs`): `lumina_list_images`, `lumina_read_image`, `lumina_organize_images` (live `groupedCarouselGroups` sync), pure-Rust `lumina_create_gif` (zero FFmpeg), `lumina_save_media` (base64 or local `sourceFilePath` up to 50 MiB), Windows rename-aside `lumina-mcp.exe` binary sync, and clear **Allow Write Access** (`Read-Only` / `Read & Write`) toggle in **Settings → Apps**.
- **Cleanup & Stability**:
  - Completely removed legacy embedded WebView2 browser subsystem; AI-generated site previews open in Lumina's borderless modal (`openWebModal`) with a streamlined 3-control `LuminaSiteBadge` header.
  - Fixed Spotlight shortcut (`Ctrl + Space` no longer hijacked by bare `Space` / `Shift + Space`), Pro OTP 6-digit input, and updated `brain/SKILL.md`, `brain/images-and-media.md`, and `brain/changelog.md`.

---

## 2. Recommended Next Improvements & Features

### Media, Video & GIF Polish
1. **Direct HTTPS Video/GIF Download in MCP (`sourceUrl`)**: Add `sourceUrl` + chunked upload to `lumina_save_media` so cloud APIs and external agents returning hosted `.mp4`/`.webm`/`.gif` URLs can save and embed them directly into `.lumina/assets/` in 1 call.
2. **Sidebar Media Filter Chips & Multi-Select**: Add lightweight `All · Images · GIF · Video` filter pills inside the sidebar **Images** tab plus `Shift/Ctrl+Click` multi-select for bulk insert (as Carousel or Columns) and bulk delete.
3. **Video Lightbox & Frame Capture**: Clicking a fullscreen/expand icon on a Video Carousel opens a borderless full-screen video lightbox matching `imageLightbox.ts`, with a 1-click **Save Frame as Image** button (captures the current video frame into `.lumina/assets/`).
4. **Video Trim & Poster Thumbnail**: Optional `#t=start,end` clip preview support and automatic first-frame poster caching in `ImagesSection.tsx` so large video libraries scroll at 60 FPS.
5. **GIF Playback Controls**: Optional click-to-pause/resume on `.gif` images (via static first-frame canvas freeze) for distraction-free reading.

### Editor, AI & Export
6. **PDF / HTML Export Parity for Videos & ` ```videos ` Grids**: Render video embeds cleanly in HTML exports (`<video controls>`) and as crisp captioned poster thumbnails in PDF/Word exports.
7. **AI Video Organization (`organizeVideos`)**: Extend `organizeImages` / `lumina_organize_images` to also organize `.mp4`/`.webm` blocks into Video Carousels (`groupedVideoCarouselGroups`) or ` ```videos 2|3|4 ` grids directly from chat or MCP.
8. **Rust & E2E Test Pass**: Run `cargo check` / `cargo test` in `src-tauri` (when `tauri dev` is stopped) and add focused unit tests for `videoFenceUtils.ts`, `image_tools.rs`, and `media_tools.rs`.
