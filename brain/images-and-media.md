# Images, Side-by-Side Columns, Carousels & Media

Brinsharp stores your images, GIFs, and videos locally in your workspace and embeds them with clean, portable Markdown. The editor and sidebar stay in sync automatically, and your AI assistant can inspect and organize media for you.

## 1. Editor & Sidebar `Images` Tab

All workspace media appears in the **Images** tab of the left File Explorer (**Notes**, **Canvas**, **PDF**, **Images**):

- **Paste, Drop, Import, or Save**: Images pasted from your clipboard, dropped from your computer, imported via `+`, or saved offline from Link Cards appear immediately in the **Images** tab.
- **Drag-and-Sort Gallery**: Reorder images in the sidebar gallery (as well as Canvases and PDFs) by dragging cards into place. Your custom order is remembered automatically.
- **Remove vs. Permanent Delete**:
  - **Remove from note (`x`)**: Removes the image from the current note while keeping the file in your workspace library.
  - **Delete permanently (Trash)**: Asks for confirmation, deletes the media file from your workspace, and cleans up any references to it in your note.
- **Drag into the Editor**: Drag any image from the sidebar straight into a note. Drop it onto a paragraph to insert it standalone, onto another image or carousel to group them, or directly into a side-by-side column grid.

## 2. Three Opt-In Visual Layouts

Consecutive pasted images stay **individual by default**. Brinsharp never merges separate images unless you choose to group them. All three layouts share the same floating **Image Action Panel** on hover.

### A. Side-by-Side Columns (` ```images [2|3|4] `)
Type ` ```images ` (or ` ```images 2 `, ` ```images 3 `, ` ```images 4 `, ` ```gallery `) and press **Enter** to create a grid, or click **Side-by-side columns** on any image or carousel:

````markdown
```images 3
![Photo 1](.lumina/assets/a.png)
![Photo 2](.lumina/assets/b.png)
![Photo 3](.lumina/assets/c.png)
```
````

Empty blocks show an interactive **+ Add images** dropzone.

- **Grid Controls**: Clean uncropped tiles, instant `2 | 3 | 4` column switching, per-tile Remove (`x`) and Trash Delete, drag-and-drop to swap tiles or move them between grids, drag any single tile out into a paragraph or onto another image, and automatic unwrap back to a standalone image when only 1 tile remains.

### B. Swipeable Carousel Albums
Click **Group as carousel** (or drag any image directly onto another standalone image or carousel) to turn that sequence into a swipeable album.

- **Controls**: Centered `1 / N` counter, `<` and `>` navigation arrows, touch and two-finger trackpad horizontal swipe, pagination dots, and click-to-rename caption.
- **Bulk & Individual Drag**: Drag the entire carousel onto another image, another carousel (to merge them), a column grid, or any paragraph in your note with smooth edge auto-scroll. Removing a slide keeps the remaining slides grouped.

### C. Individual Standalone Images (`![alt|width|align](url)`)
- **Syntax**: `![Caption|480px|left](.lumina/assets/photo.png)`. `width` accepts `px` or `%` (omit for automatic sizing); `align` accepts `left`, `center` (default), or `right`.
- **Alignment & Live Resize**: Align left, center, or right cleanly. Dragging the edge resize handle shows the live width; double-click the handle to reset the width.
- **Edit Source (Pencil icon)**: Opens the inline source view until you click **Preview** or press `Escape`. Inside Markdown tables, click the image to open the lightbox and rename its caption there.

### D. Smart Link Grids (` ```links [1|2|3] `)
URLs follow the same pattern: type ` ```links ` + **Enter**, switch between `1 | 2 | 3` columns right in preview, and drag cards within or across grids.

## 3. Animated GIFs & Inline Videos

Brinsharp plays animated `.gif` files and inline `.mp4`, `.webm`, `.mov`, `.m4v`, and `.ogv` videos with the same layout options as images:

- **Standalone Video**: `![Product Showcase|640px|center](.lumina/assets/hero.mp4)` keeps natural framing with no black bars, shows a centered Play button and duration badge at rest, and reveals a hover playback bar (Play/Pause, scrub bar, timer, Mute/Unmute, Fullscreen). Typing above or below does not interrupt playback.
- **Silent Loop Mode**: Add `|loop` (`![Hero|600px|loop](.lumina/assets/hero.mp4)`) or click **Loop** in the floating Action Panel to autoplay and loop short clips silently like high-resolution GIFs.
- **Swipeable Video Carousels**: Drag one video onto another video (or from the sidebar Images tab onto a video) to group them into a swipeable **Video Carousel** with smooth transitions, `1 / N` counter, `<` / `>` arrows, trackpad swipe, and bulk drag.
- **Side-by-Side Video Columns (` ```videos [2|3|4] `)**: Type ` ```videos ` + **Enter** or click **Side-by-side columns** on a video group. Supports `2 | 3 | 4` columns, per-tile playback and delete controls, drag-to-reorder, cross-grid dragging, and auto-unwrap when 1 tile remains.
- **GIF & Drag-and-Drop**: Animated `.gif` files display a subtle `GIF` badge, and dropping video files (up to 100 MB) from your computer inserts them right at your cursor.

## 4. Organizing Media with the AI Assistant

You can ask the Brinsharp AI assistant to help manage media in your workspace:

- **List and inspect images**: Ask which images are in your workspace or currently used in a note.
- **Arrange layouts**: Ask the assistant to group images into a **carousel**, arrange them into **2, 3, or 4 columns**, stack them **individually** with a chosen width and alignment, or **ungroup** an existing block.
- **Create animated GIFs**: Ask the assistant to combine workspace images into a looping `.gif` and embed it in your note.
- **Safe Undo**: Every media organization change made by the in-app assistant includes one-click Undo.

## 5. Borderless Image Lightbox & Reorder Grid

Click any image, column tile, table image, or carousel slide to open the full-screen floating lightbox:

- **Top Bar**: Shows the `1 / N` counter, inline **Rename** (updates captions across the note, including inside tables), zoom (`-` / `%` / `+`), rotate 90 degrees (`R`), copy, download, grid overview toggle, and close (`x`).
- **Reorder Grid**: View all images in the note as clean uncropped cards and drag to reorder them across albums, grids, or paragraphs without touching surrounding text.

## 6. Full-Screen Mermaid Carousel

Click any rendered Mermaid diagram to open a full-screen viewer for all Mermaid diagrams in the current note, with zoom/reset, **Copy as Image** (transparent PNG), and **Open in Brinsharp Canvas**.
