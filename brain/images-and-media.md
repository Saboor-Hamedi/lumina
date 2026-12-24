# Images, Side-by-Side Columns, Albums & Media

Lumina treats images and diagrams as first-class visual media built directly on clean, portable Markdown—with zero lock-in, unified Editor ↔ Sidebar sync, and smooth drag-and-drop layouts.

## 1. Unified Editor ↔ Sidebar `Images` Panel

All workspace images live in `.lumina/assets/` and stay automatically synchronized between the editor and the **Images** section in the File Explorer sidebar:

- **Upload, Paste, Drag-and-Drop, or Download**: Any image pasted from clipboard, dropped from your computer, imported via the sidebar `+` button, or saved offline from a Link Card (X.com / web links) is saved to `.lumina/assets/` and appears immediately in the sidebar `Images` panel.
- **Unified Delete**: Deleting an image from the editor, from the sidebar `Images` panel, or directly from `.lumina/assets/` on disk keeps everything in sync cleanly without leaving stale broken images, shaking, or exposing adjacent Mermaid/Link source.
- **Click to Insert or Drag from Sidebar to Editor**: Click any row in the sidebar `Images` panel to insert it right at your current editor cursor, click the **Eye** icon to preview in the Lightbox, or drag any row directly into a note or ` ```images ` column grid (using Tauri-native pointer drag-and-drop).

## 2. Three Opt-In Visual Layouts (100% Portable Markdown)

Consecutive pasted images stay **individual by default** — Lumina never force-groups your images or lets one section interfere with another. Whenever you want to organize a sequence, hover any image in it and choose a layout from its compact floating frosted-glass pill:

### A. Side-by-Side Columns (` ```images [2|3|4] `)
Type ` ```images ` (or ` ```images 2 `, ` ```images 3 `, ` ```images 4 `, ` ```gallery `) and press **Enter** (auto-closes ` ``` `), or click **Side-by-side columns** on any image sequence:

````markdown
```images 3
![Photo 1](.lumina/assets/a.png)
![Photo 2](.lumina/assets/b.png)
![Photo 3](.lumina/assets/c.png)
```
````
*(Also accepts bare asset paths or image URLs inside ` ```images `, and shows an interactive **+ Add images** dropzone while editing an empty block.)*

- **Grid Features**: Equal-aspect `object-fit: contain` tiles, compact **`2 | 3 | 4`** column switcher pill, pointer drag-to-swap tiles within a grid **and** atomic cross-grid drag-and-drop between different ` ```images ` grids (`Ctrl+Z` undoes the entire move in one step), drag standalone images or sidebar images straight into any grid, and 1-click **Carousel** or **Stack** switching.

### B. Image Albums (Opt-In Instagram-Style Carousel)
Click **Group as carousel** on any image in a consecutive sequence to turn **only that sequence** into a swipeable album (leaving other sections untouched):

- **Controls**: `1 / N` counter, `<` / `>` arrows, touch swipe, 2-finger trackpad horizontal swipe, pagination dots, and click-to-rename caption.
- **Toolbar**: Compact floating frosted-glass pill with **Align Left / Center / Right** (preserved when removing slides), **Live Edge Resize** (double-click handle to reset), **`+` Add images**, **Side-by-Side Columns**, **Separate (Stack)**, **Edit Source (`<>`)** (stays open until you click **Preview** or press `Escape`), **Copy**, and **Remove Slide**.

### C. Smart Link Grids (` ```links [1|2|3] `) — Matching Image UX
Type ` ```links ` + **Enter** (auto-closes ` ``` `, paired Backspace removes empty fences cleanly, empty dropzone lets you paste a URL or drag cards in), switch between **`1 | 2 | 3`** columns via the matching compact frosted-glass pill, and drag link cards to reorder within a grid or move atomically between different ` ```links ` grids. External links open cleanly in your system browser (with YouTube videos opening in the lightweight cinema modal).

### C. Stacked & Writing Beside Images (Left / Right Wrap)
- Click **Align Left** or **Align Right** on any standalone image (`![alt|280px|left](url)`) to float it beside your text. Lumina automatically places your cursor right beside the image so you can start typing immediately, and clicking the empty space beside a floated image places the caret cleanly in the text column.
- Click the subtle hit zone directly beneath any centered image (or press `Enter`) to write on a new line below it without flipping the image into raw source.

## 3. Borderless Image Lightbox & Reorder Grid

Click any image, column tile, or album slide to open the borderless floating lightbox:

- **Unified Top Pill**: `1 / N` counter, click-to-rename caption, zoom (`−` / `%` / `+`), reset (`0`), rotate 90° (`R`), copy, download, grid overview toggle, and close `×`.
- **Navigation**: `<` / `>` arrows, `ArrowLeft` / `ArrowRight`, 2-finger trackpad swipe, and 2-finger pinch-to-zoom.
- **All-Images Grid & Drag-to-Reorder**: Reorder images across an album, column grid, or even separated images across paragraphs without disturbing any text between them.

## 4. Full-Screen Mermaid Carousel

Click any rendered Mermaid diagram to open a borderless full-screen carousel collecting all Mermaid diagrams in the current note—with zoom/reset, **Copy as Image** (transparent HD PNG), and **Open in Lumina Canvas**.
