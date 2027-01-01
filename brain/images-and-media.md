# Images, Side-by-Side Columns, Carousels & Media

Brinsharp stores images, GIFs, and videos locally in your workspace and embeds them with plain, portable Markdown. The editor and sidebar stay in sync automatically, and both the built-in AI Agent and the Brinsharp MCP Server can inspect and organize media for you.

## 1. Editor & Sidebar `Images` Tab

All workspace images live in `.lumina/assets/` and appear in the **Images** tab of the 4-tab File Explorer (`Notes`, `Canvas`, `PDF`, `Images`):

- **Paste, Drop, Import, or Download**: Images pasted from the clipboard, dropped from your computer, imported via `+`, or saved offline from Link Cards (upgraded to HD originals on X.com and Pinterest) are saved into `.lumina/assets/` and show up immediately in the **Images** tab.
- **Drag-and-Sort Gallery**: Reorder images in the sidebar gallery (as well as Canvases and PDFs) by dragging cards into place. The custom order is saved in `app_config.json` (`imageOrder`).
- **Remove vs. Permanent Delete**:
  - **Remove from note (`x`)**: Removes the image reference from the current note immediately while keeping the file in `.lumina/assets/`.
  - **Delete permanently (Trash)**: Asks for confirmation, deletes the file from `.lumina/assets/`, and cleans up matching editor references and any empty ` ```images ` blocks.
- **Drag into the Editor**: Drag any image card from the sidebar straight into a note. Drop it onto a paragraph to insert it standalone, onto another image or carousel to group them, or directly into a ` ```images ` column grid.

## 2. Three Opt-In Visual Layouts

Consecutive pasted images stay **individual by default**. Brinsharp never merges separate images unless you ask it to. All three layouts share the same floating **Image Action Panel** (`imageToolbar.ts`) on hover.

### A. Side-by-Side Columns (` ```images [2|3|4] `)
Type ` ```images ` (or ` ```images 2 `, ` ```images 3 `, ` ```images 4 `, ` ```gallery `) and press **Enter** to create a grid, or click **Side-by-side columns** on any image or carousel:

````markdown
```images 3
![Photo 1](.lumina/assets/a.png)
![Photo 2](.lumina/assets/b.png)
![Photo 3](.lumina/assets/c.png)
```
````

Bare `.lumina/assets/...` paths and image URLs also work inside the block. Empty blocks show an interactive **+ Add images** dropzone.

- **Grid Controls**: Equal-aspect `object-fit: contain` tiles, instant `2 | 3 | 4` column switcher (stays in preview without flipping to source), per-tile Remove (`x`) and Trash Delete, drag-and-drop to swap tiles or move them between grids, drag any single tile out into a paragraph or onto another image, and automatic unwrap back to a standalone image when only 1 tile remains.

### B. Swipeable Carousel Albums
Click **Group as carousel** (or drag any image directly onto another standalone image or carousel) to turn that sequence into a swipeable album. Group membership is saved in `.lumina/settings.json` (`groupedCarouselGroups`).

- **Controls**: Centered `1 / N` counter, `<` and `>` navigation arrows, touch and two-finger trackpad horizontal swipe, pagination dots, and click-to-rename caption.
- **Bulk & Individual Drag**: Drag the entire carousel onto another image, another carousel (merging and deduplicating them), a ` ```images ` grid, or any paragraph across a long note with edge auto-scroll. Removing a slide keeps the remaining slides grouped.

### C. Individual Standalone Images (`![alt|width|align](url)`)
- **Syntax**: `![Caption|480px|left](.lumina/assets/photo.png)`. `width` accepts `px` or `%` (omit for auto); `align` accepts `left`, `center` (default), or `right`.
- **Alignment & Live Resize**: Left, center, and right alignment stay on the same vertical line without shifting. Dragging the edge resize handle shows a numeric width badge; double-click the handle to reset the width.
- **Edit Source (Pencil icon)**: Opens the inline source editor and stays open until you click **Preview** or press `Escape`. (Inside Markdown tables, the pencil button is hidden; click the image to open the lightbox and rename its caption there.)

### D. Smart Link Grids (` ```links [1|2|3] `)
URLs follow the same pattern: type ` ```links ` + **Enter**, switch between `1 | 2 | 3` columns without flipping to source, and drag cards within or across grids. External links open in your system browser, while YouTube links open in Brinsharp's borderless player modal.

## 3. Animated GIFs & Inline Videos

Brinsharp renders animated `.gif` files and inline `.mp4`, `.webm`, `.mov`, `.m4v`, and `.ogv` videos with the same layout options as images:

- **Standalone Video**: `![Product 3D Showcase|640px|center](.lumina/assets/hero.mp4)` keeps natural aspect framing (no black bars on portrait, square, or landscape clips), shows a centered Play button and duration pill at rest, and reveals a hover playback bar (Play/Pause, scrub bar, timer, Mute/Unmute, Fullscreen). Typing above or below does not interrupt playback.
- **Silent Loop Mode**: Add `|loop` (`![Hero 3D|600px|loop](.lumina/assets/hero.mp4)`) or click **Loop** in the floating Action Panel to make short clips autoplay and loop silently like high-resolution GIFs.
- **Swipeable Video Carousels**: Drag one video onto another video (or from the sidebar Images tab onto a video) to group them into a swipeable **Video Carousel** (`groupedVideoCarouselGroups`) with a fixed `360px` stage, pre-warmed slide URLs, opacity crossfade, `1 / N` counter, `<` / `>` arrows, trackpad swipe, and bulk drag.
- **Side-by-Side Video Columns (` ```videos [2|3|4] `)**: Type ` ```videos ` + **Enter** or click **Side-by-side columns** on a video group. Supports `2 | 3 | 4` columns, per-tile playback and delete controls, drag-to-reorder, cross-grid dragging, and auto-unwrap when 1 tile remains.
- **GIF & OS Drop Handling**: Animated `.gif` files show a hover-fade `GIF` badge, drag indicators label images, GIFs, and videos accurately, and OS video drops (up to 100 MB) insert inline at your cursor.

## 4. AI Agent & MCP Media Tools

Both the built-in **AI Agent** and the **Brinsharp MCP Server** (`lumina --mcp`) can inspect, arrange, and create media in your workspace:

| Capability | In-App AI Agent Tool | MCP Server Tool |
| :--- | :--- | :--- |
| List `.lumina/assets/` media & inspect note blocks | `listWorkspaceImages` | `lumina_list_images` |
| Visually inspect an image from `.lumina/assets/` | - | `lumina_read_image` |
| Arrange into Carousel / Columns / Individual / Ungroup | `organizeImages` | `lumina_organize_images` |
| Build a looping `.gif` from workspace images | `createGif` | `lumina_create_gif` |
| Save generated `.mp4`/`.webm`/`.gif`/images & embed | - | `lumina_save_media` |

- **Supported `layout` values**:
  - `"carousel"`: Writes consecutive `![alt|width|align](url)` lines and registers their sorted `url.join('|')` key in `.lumina/settings.json` (`groupedCarouselGroups`), syncing live into open tabs.
  - `"columns"`: Wraps images in a ` ```images <1-4> ` fenced block and clears stale carousel keys.
  - `"individual"`: Places each image on its own line separated by blank lines, with optional `width` (`"480px"`, `"60%"`, `"auto"`) and `align` (`"left" | "center" | "right"`).
  - `"ungroup"`: Flattens carousels or column grids back into standalone stacked images.
- Both tools resolve bare filenames (such as `photo.png` -> `.lumina/assets/photo.png`), deduplicate URLs, preserve surrounding headings and frontmatter, and record one-click Undo snapshots in the in-app agent.

## 5. Borderless Image Lightbox & Reorder Grid

Click any image, column tile, table image, or carousel slide to open the floating lightbox:

- **Top Pill (`32px`)**: Shows the `1 / N` counter, inline Rename (which updates captions across the note, including inside tables), zoom (`-` / `%` / `+`), rotate 90 degrees (`R`), copy, download, grid overview toggle, and close (`x`).
- **Reorder Grid**: Uncropped `220x170px` (`object-fit: contain`) cards that let you drag to reorder images across albums, grids, or separated paragraphs without touching the surrounding text.

## 6. Full-Screen Mermaid Carousel

Click any rendered Mermaid diagram to open a full-screen carousel of all Mermaid diagrams in the current note, with zoom/reset, **Copy as Image** (transparent PNG), and **Open in Brinsharp Canvas**.
