# Images, Side-by-Side Columns, Carousels & Media

Lumina treats images and diagrams as first-class visual media built directly on clean, portable Markdown—with zero lock-in, unified Editor ↔ Sidebar sync, atomic cross-state drag-and-drop, and full AI Agent & MCP organization tools.

## 1. Unified Editor ↔ Sidebar `Images` Tab

All workspace images live in `.lumina/assets/` and stay automatically synchronized between the editor and the **Images** tab in the 4-tab segmented File Explorer (`Notes · Canvas · PDF · Images`):

- **Upload, Paste, Drag-and-Drop, or HD Download**: Images pasted from clipboard, dropped from your computer, imported via `+`, or saved offline from Link Cards (automatically upgraded to HD originals on X.com / Pinterest) are saved straight into `.lumina/assets/` and stream live into the sidebar **Images** tab without unexpectedly interrupting your note.
- **Drag-and-Sort Sidebar Gallery**: Reorder images in the sidebar gallery (as well as Canvases and PDFs) with smooth `@dnd-kit/sortable` drag-and-sort and live dashed drop placeholders. Order persists automatically in `app_config.json` (`imageOrder`).
- **Separate Remove vs Confirmed Delete**:
  - **Remove from note (`×`)**: Instantly removes the image reference from the current note while keeping the file safely in `.lumina/assets/` (no confirmation modal).
  - **Delete permanently (Trash)**: Opens Lumina's confirmation modal (`ConfirmHost`) and deletes the file from `.lumina/assets/` while cleaning all editor references and empty ` ```images ` fences cleanly with zero shake.
- **Click or Drag into Editor**: Click any image card in the sidebar to select it, or drag any image card directly into the editor — drop onto any paragraph (with a live glowing drop bar and smooth edge auto-scroll), onto an existing standalone image or carousel to group it, or straight into a ` ```images ` column grid.

## 2. Three Opt-In Visual Layouts (100% Portable Markdown)

Consecutive pasted images stay **individual by default** — Lumina never force-groups images or lets one section interfere with another. All three layouts share the same unified centered floating **Image Action Panel** (`imageToolbar.ts`) on hover:

### A. Side-by-Side Columns (` ```images [2|3|4] `)
Type ` ```images ` (or ` ```images 2 `, ` ```images 3 `, ` ```images 4 `, ` ```gallery `) and press **Enter** (auto-closes ` ``` `, paired Backspace cleans empty fences), or click **Side-by-side columns** on any image or carousel:

````markdown
```images 3
![Photo 1](.lumina/assets/a.png)
![Photo 2](.lumina/assets/b.png)
![Photo 3](.lumina/assets/c.png)
```
````
*(Also accepts bare `.lumina/assets/...` paths or image URLs, and displays an interactive **+ Add images** dropzone while empty.)*

- **Grid Features**: Equal-aspect `object-fit: contain` tiles, instant **`2 | 3 | 4`** column switcher (never flips to raw source), per-tile **`×` Remove** & **Trash Delete**, atomic pointer drag-and-drop to swap tiles within a grid, move between different ` ```images ` grids, drag any single tile out into any paragraph or directly onto another image/carousel to group it, and automatic unwrap to a standalone image when only 1 tile remains.

### B. Swipeable Carousel Albums (Opt-In Grouped Sequence)
Click **Group as carousel** (or drag any image directly onto another standalone image or carousel) to turn **only that sequence** into a swipeable album persisted in `.lumina/settings.json` (`groupedCarouselGroups`):

- **Controls**: Centered transparent `1 / N` counter (fades softly on hover), compact bottom-left/right `<` / `>` arrows, touch & 2-finger trackpad horizontal swipe, pagination dots, and click-to-rename caption.
- **Bulk & Individual Drag**: Drag the entire carousel (`N images` badge) onto another image, another carousel (merges & deduplicates atomically), a ` ```images ` grid, or any paragraph across a long note with smooth edge auto-scroll. Removing a slide preserves the active index and keeps the remaining slides grouped.

### C. Individual Standalone Images (`![alt|width|align](url)`)
- **Syntax**: `![Caption|480px|left](.lumina/assets/photo.png)` — `width` accepts `px` or `%` (omit for auto); `align` accepts `left`, `center` (default), or `right`.
- **Unified Block Alignment & Live Resize**: Left, Center, and Right alignment stay on the exact same vertical line with zero 1-line jump. Dragging the edge resize handle locks the starting width smoothly and displays a centered transparent `40px` numeric width indicator (no `px` suffix; double-click handle to reset).
- **Edit Source (`Pencil` icon)**: Opens the inline source editor and stays open until you click **Preview** or press `Escape`.

### D. Smart Link Grids (` ```links [1|2|3] `)
Matching UX for URLs: type ` ```links ` + **Enter**, switch **`1 | 2 | 3`** columns without flipping to source, and drag cards within or across ` ```links ` grids. External links open in your system browser (with YouTube videos opening in Lumina's borderless cinema modal).

## 3. Animated GIFs & Inline Videos (Standalone, Carousels & Columns)

Lumina natively renders animated **`.gif`** images and lightweight inline **`.mp4` / `.webm` / `.mov` / `.m4v` / `.ogv`** videos with **full 1-to-1 parity** with Images and Links, cleanly separated in `features/media/videos/`:

- **Standalone Video**: `![Product 3D Showcase|640px|center](.lumina/assets/hero.mp4)` — natural aspect framing (zero black bars on portrait/square/landscape videos), centered frosted Play button + duration pill at rest, and a minimal hover-only frosted playback bar (Play/Pause, drag-to-scrub, live timer, Mute/Unmute, Fullscreen). Typing anywhere above/below never interrupts playback.
- **Silent HD GIF-Style Loop Mode**: Add `|loop` (`![Hero 3D|600px|loop](.lumina/assets/hero.mp4)`) or click **Loop** in the floating Action Panel so short MP4/WebM clips autoplay and loop silently like crisp HD GIFs.
- **Swipeable Video Carousels**: Drag one video directly onto another video (or from the sidebar Images tab onto a video) to highlight the dashed drop outline and atomically group them into a swipeable **Video Carousel** (`groupedVideoCarouselGroups`) with a fixed zero-shake `360px` stage, pre-warmed slide URLs, smooth opacity crossfade, `1 / N` counter, `<` / `>` arrows, 2-finger trackpad swipe, and bulk drag.
- **Side-by-Side Video Columns (` ```videos [2|3|4] `)**: Type ` ```videos ` + **Enter** (auto-closes ` ``` `, paired Backspace cleanup) or click **Side-by-side columns** on any video group/carousel. Includes instant **`2 | 3 | 4`** column switching, per-tile playback/Fullscreen/`×` Remove/Trash Delete, drag-to-reorder tiles, cross-grid DnD, and auto-unwrap when 1 tile remains.
- **GIF Polish & Drag-and-Drop**: Animated `.gif` images display a subtle hover-fade `GIF` badge, drag-and-drop shows accurate `"Drop GIF here"` / `"Drop video here"` / `"Drop image here"` labels, and OS video drops (up to 100 MB) insert inline directly at your cursor without triggering a full-editor overlay.

## 4. AI Agent & MCP Image, GIF & Video Tools

Both Lumina's built-in **AI Agent** and the **Lumina MCP Server** (`lumina --mcp`) have full autonomous permission to inspect, organize, generate GIFs, and save/embed videos without syntax errors:

| Capability | In-App AI Agent Tool | MCP Server Tool |
|---|---|---|
| List `.lumina/assets/` media & inspect note blocks | `listWorkspaceImages` | `lumina_list_images` |
| Visually inspect an image from `.lumina/assets/` | — | `lumina_read_image` |
| Arrange into Carousel / Columns / Individual / Ungroup | `organizeImages` | `lumina_organize_images` |
| Build a looping `.gif` natively from workspace images | `createGif` | `lumina_create_gif` |
| Save generated `.mp4`/`.webm`/`.gif`/images & embed | — | `lumina_save_media` |

- **Supported `layout` values**:
  - `"carousel"`: Writes consecutive `![alt|width|align](url)` lines and atomically registers their sorted `url.join('|')` key in `.lumina/settings.json` → `groupedCarouselGroups` (which syncs live into open editor panes).
  - `"columns"`: Wraps images in a clean ` ```images <1-4> ` fenced block and clears any stale carousel group key.
  - `"individual"`: Places each image as a standalone line separated by blank lines with optional `width` (`"480px"`, `"60%"`, `"auto"`) and `align` (`"left" | "center" | "right"`).
  - `"ungroup"`: Flattens carousels or column grids back into individual stacked images.
- **Safety & Reliability**: Both tools auto-resolve bare filenames (e.g. `photo.png` → `.lumina/assets/photo.png`), deduplicate URLs, preserve surrounding headings/prose/frontmatter, and record 1-click Undo snapshots in the in-app agent.

## 4. Borderless Image Lightbox & Reorder Grid

Click any image, column tile, or carousel slide to open the borderless floating lightbox:

- **Slim Top Pill (`32px`)**: Transparent `1 / N` counter, hover-reveal inline Rename, zoom (`−` / `%` / `+`), rotate 90° (`R`), copy, download, grid overview toggle, and close `×`.
- **Uncropped Reorder Grid**: Large `220×170px` `object-fit: contain` cards with pointer drag-to-reorder across albums, grids, or separated images without disturbing prose.

## 5. Full-Screen Mermaid Carousel

Click any rendered Mermaid diagram to open a borderless full-screen carousel collecting all Mermaid diagrams in the current note—with zoom/reset, **Copy as Image** (transparent HD PNG), and **Open in Lumina Canvas**.
