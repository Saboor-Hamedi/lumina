# Images, Side-by-Side Columns, Albums & Media

Lumina treats images and diagrams as first-class visual media built directly on clean, portable Markdown—with zero lock-in, unified Editor ↔ Sidebar sync, and smooth drag-and-drop layouts.

## 1. Unified Editor ↔ Sidebar `Images` Panel

All workspace images live in `.lumina/assets/` and stay automatically synchronized between the editor and the **Images** section in the File Explorer sidebar:

- **Upload, Paste, Drag-and-Drop, or Download**: Any image pasted from clipboard, dropped from your computer, imported via the sidebar `+` button, or saved offline from a Link Card (X.com / web links) is saved to `.lumina/assets/` and appears immediately in the sidebar `Images` panel.
- **Unified Delete**: Deleting an image from the editor, from the sidebar `Images` panel, or directly from `.lumina/assets/` on disk keeps everything in sync cleanly without leaving stale broken images, shaking, or exposing adjacent Mermaid/Link source.
- **Drag from Sidebar to Editor**: Drag any thumbnail from the sidebar `Images` panel straight into a note, carousel, or side-by-side column grid.

## 2. Three Visual Layouts (100% Portable Markdown)

Every multi-image group supports three instant layouts via its hover toolbar:

### A. Side-by-Side Columns (`2`, `3`, or `4` Columns)
Two ways to create a side-by-side column grid:

1. **Same-line Markdown (fastest):** Place 2–4 images on the same line:
   ```markdown
   ![Photo 1](.lumina/assets/a.png) ![Photo 2](.lumina/assets/b.png) ![Photo 3](.lumina/assets/c.png)
   ```
2. **Fenced ` ```images ` block (explicit column count, matching ` ```links `):**
   ````markdown
   ```images 3
   ![Photo 1](.lumina/assets/a.png)
   ![Photo 2](.lumina/assets/b.png)
   ![Photo 3](.lumina/assets/c.png)
   ```
   ````
   *(Supports ` ```images 2 `, ` ```images 3 `, ` ```images 4 `, ` ```images `, or ` ```gallery 3 `.)*

- **Grid Features**: Equal-aspect tiles, drag any tile onto another tile to reorder columns smoothly, drop images from the editor, sidebar, or desktop directly into the grid, click any tile for the Lightbox, hover to delete a single tile, or switch the entire row to **Carousel** or **Stacked** in one click.

### B. Image Albums (Instagram-Style Carousel)
Place 2 or more consecutive image-only lines (`![a](u1)\n![b](u2)`) and Lumina automatically groups them into a swipeable album:

- **Controls**: `1 / N` counter, `<` / `>` arrows, touch swipe, 2-finger trackpad horizontal swipe, pagination dots, and click-to-rename caption.
- **Toolbar**: **Align Left / Center / Right** (preserved even when removing a slide), **Live Edge Resize** (spaced cleanly outside the frame away from the `<`/`>` icons), **`+` Add images**, **Side-by-Side Columns**, **Separate (Stack)**, **Edit Source (`<>`)**, **Copy**, and **Remove Slide**.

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
