# Smart PDFs & Lumina Canvas

Lumina indexes PDFs locally on your computer and includes a full-featured **Lumina Canvas** studio for diagrams, visual thinking, freehand sketching, and slide presentations.

## Local PDF Indexing

When you open or drop a PDF into Lumina, it indexes the file in the background—no setup or cloud upload needed:

1. **Page text extraction**: Text is extracted page by page so exact terms, table numbers (`Table 3`), and equations (`Eq. 4.2`) are searchable right away.
2. **Semantic index**: A compact local embedding model runs quietly in the background so conceptual questions also find the right pages.
3. **Deduplication**: Unchanged PDFs are skipped automatically instead of being re-indexed.

The small status pill in the bottom-right corner of the PDF viewer shows when indexing is running (`Indexing…`) and once it is ready (`N pages`).

### Referencing PDFs in Chat

- Type `@` in Lumina AI and choose a PDF, or drag a PDF from the Explorer into the composer.
- If a PDF is open in your active tab, you can ask questions about it directly.
- Answers include page references like `[p. 4]` so you can jump straight to the source.

---

## Lumina Canvas Studio

Create `.canvas` files from the Explorer's **Canvases** section (`+` on hover) or via `Ctrl + Shift + ;`. Canvases use the same instant auto-save as your Markdown notes—no save modals or lost work.

### Diagramming & Visual Thinking

- **Drag-to-Place Shapes & Cards**: Grab **Rectangle**, **Diamond**, **Ellipse**, **Sticky Note**, or **Knowledge Card** directly from the top toolbar dropdowns and drop them anywhere on the board (or click to activate the tool).
- **Smart Connectors & Quick-Connect Ports**: Hover any shape to reveal magnetic ports—drag from a port to spawn a connected arrow, with obstacle-aware elbow routing, curved arches, and centered labels.
- **Section Frames & Grouping**: Organize regions with **Section Frames** (`F`). Frames move freely by default without trapping drawings; select a frame and click **Group** (or `Ctrl + G`) to bind shapes together cleanly.
- **Auto-Layout & Alignment**: One-click **Left → Right** or **Top → Bottom** topological tidy-up, magnetic alignment guides, distribute/pack tools, and **Reset align & tidy**.
- **Live Note Embeds (`![[My Canvas]]` or `![[My Canvas.canvas]]`)**: Embed any canvas directly inside a Markdown note on its own line. It renders as a full-width, seamless preview (matching Lumina's Mermaid & Code blocks with a hover-only header), syncs live with your active Lumina theme and per-canvas Paper Tint, and uses lazy offscreen rendering + LRU SVG caching so embedding multiple canvases in one note stays instant. Hover and click **Open** to open the canvas in a tab, or click **Edit** (or move your cursor onto the line) to edit the wikilink.
- **1-Click Mermaid → Canvas**: Click **Open in Canvas** on any Mermaid diagram in your notes or Lumina AI chat to turn it into a fully editable `.canvas` board.

### Creative Brush Studio & Kid-Friendly Drawing

- **4 Expressive Brushes (`P`)**: Switch between **Pen**, **Marker**, **Crayon**, and **Magic** (rainbow), all supporting single-click dots and custom tool cursors.
- **Mirror Symmetry & Paint Bucket (`B`)**: Turn on **Mirror 2× / 4×** for symmetrical art and mandalas, and use the **Paint Bucket** to flood-fill closed shapes.
- **5 Curated Color Palettes**: Switch instantly between **Std**, **Crayons**, **Pastel**, **Neon**, and **Ocean** inside the lightweight color picker.
- **Coloring Art & Stickers**: Drag-and-drop grouped coloring pages and centered stickers right onto the canvas.
- **Touchscreen & Stylus Ready**: Built-in **Stylus Palm Rejection** toggle and smooth touch/pinch gestures (10% atomic zoom steps).

### Paper Surfaces, Paper Tint & Focus Mode

- **Surface Grid Modes**: Defaults to a clean whiteboard, and cycles through **Dots → Lines → Ruled Notebook Paper → Clean** (persisted in `settings.json`).
- **Per-Canvas Paper Tint**: Pick a per-board background (**Auto**, **Warm Cream**, **Soft Sky**, **Mint Paper**, **Chalkboard**, or **Midnight**) from the top-left menu (`☰`). The tint is saved inside the `.canvas` file and preserved in PNG, SVG, and PDF exports.
- **Canvas Command Palette (`Ctrl + K` / `/`)**: Fuzzy-search any canvas action, template, or element on the board.
- **Focus Mode (`Shift + F`)** & **Undo Clear Guard**: Hide all toolbars for distraction-free drawing, and recover instantly with the 1-click **Undo** banner after clearing a board.

### Multi-Frame Slide Deck & Native Export

- **Present Slides**: Draw **Section Frames** (`F`) around each part of your canvas (auto-ordered top-to-bottom, left-to-right), then open **`☰ → Present slides`**. Step smoothly with `←` / `→` / `Space` and press `Esc` to exit.
- **Export Slides to PDF**: Open **`☰ → Export slides (PDF)`** (or click **PDF** on the floating slide HUD) to save every Section Frame—or the full board—as a crisp landscape vector PDF via the native save dialog.
- **All Export Formats**: Native file-picker exports for **PNG (2×)**, **Selection-Only PNG/SVG**, **Copy PNG to clipboard**, **Vector SVG**, **`.lumina.json`**, and **`.excalidraw`** (both import & export).

---

## Generating Native `.canvas` Diagrams with AI & MCP

Ask Lumina AI (or any connected MCP client via `lumina_create_diagram`) to diagram a note, folder, or PDF and it creates a native `.canvas` file matching your active Lumina theme. Lumina AI is also context-aware of your open `.canvas` tab—ask it to explain, critique, or extend the diagram you're viewing.

### Supported Layouts

| Layout | Best For | Default Flow |
| :--- | :--- | :--- |
| `flowchart` | Processes, decision trees, user flows | Top-to-Bottom (`TB`) |
| `architecture` | System design, services, pipelines | Left-to-Right (`LR`) |
| `mindmap` | Topic breakdowns and study maps | Radial |
| `concept-map` | Connecting ideas across notes or papers | Layered (`TB`) |
| `timeline` | Roadmaps and project phases | Left-to-Right (`LR`) |

### Example Prompt

> *"Read `@paper.pdf` and create an architecture canvas diagram showing its training pipeline, grouped into Data Prep, Model, and Evaluation."*

See [Prompt Engineering](how-to-ask-lumina.md) for more examples.
