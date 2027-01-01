# Smart PDFs & Brinsharp Canvas

Brinsharp indexes PDFs locally on your machine and includes **Brinsharp Canvas** for diagrams, visual notes, freehand drawing, and slide presentations.

## Local PDF Indexing

When you open or drop a PDF into Brinsharp, it indexes the file in the background with no cloud upload or extra setup:

1. **Page text extraction**: Text is extracted page by page so exact terms, table numbers (`Table 3`), and equations (`Eq. 4.2`) are searchable right away.
2. **Semantic index**: A compact local embedding model runs in the background so conceptual questions also find the right pages.
3. **Deduplication**: Unchanged PDFs are skipped automatically instead of being re-indexed.

The status pill in the bottom-right corner of the PDF viewer shows when indexing is running (`Indexing...`) and once it finishes (`N pages`).

### Referencing PDFs in Chat

- Type `@` in Brinsharp AI and pick a PDF, or drag a PDF from the Explorer into the composer.
- If a PDF is open in your active tab, you can ask questions about it directly.
- Answers include page references like `[p. 4]` so you can verify the source quickly.

---

## Brinsharp Canvas

Create `.canvas` files from the Explorer's **Canvas** tab (`+` on hover) or with `Ctrl + Shift + ;`. Canvases auto-save just like your Markdown notes.

### Diagramming & Visual Thinking

- **Drag-to-Place Shapes & Cards**: Grab **Rectangle**, **Diamond**, **Ellipse**, **Sticky Note**, or **Knowledge Card** from the top toolbar and drop them anywhere on the board, or click to activate the tool.
- **Smart Connectors & Ports**: Hover any shape to reveal magnetic ports. Drag from a port to draw a connected arrow with obstacle-aware elbow routing, curved arches, and centered labels.
- **Section Frames & Grouping**: Organize regions with **Section Frames** (`F`). Frames move freely by default without trapping drawings; select a frame and click **Group** (or press `Ctrl + G`) to bind shapes together.
- **Auto-Layout & Alignment**: One-click **Left -> Right** or **Top -> Bottom** tidy-up, alignment guides, distribute/pack tools, and **Reset align & tidy**.
- **Live Note Embeds (`![[My Canvas]]` or `![[My Canvas.canvas]]`)**: Embed any canvas inside a Markdown note on its own line. It renders as a full-width preview with a hover-only header, tracks your active Brinsharp theme and per-canvas Paper Tint, and uses lazy offscreen rendering with LRU SVG caching so multiple embeds stay fast. Hover and click **Open** to open the canvas in a tab, or click **Edit** (or move your cursor onto the line) to edit the wikilink.
- **One-Click Mermaid to Canvas**: Click **Open in Canvas** on any Mermaid diagram in your notes or AI chat to turn it into an editable `.canvas` board.

### Brush Studio & Freehand Drawing

- **4 Brushes (`P`)**: Switch between **Pen**, **Marker**, **Crayon**, and **Magic** (rainbow), all supporting single-click dots and custom cursors.
- **Mirror Symmetry & Paint Bucket (`B`)**: Turn on **Mirror 2x / 4x** for symmetrical sketches, and use the **Paint Bucket** to flood-fill closed shapes.
- **5 Color Palettes**: Switch between **Std**, **Crayons**, **Pastel**, **Neon**, and **Ocean** inside the color picker.
- **Coloring Art & Stickers**: Drag grouped coloring pages and stickers directly onto the canvas.
- **Touchscreen & Stylus Support**: Includes a **Stylus Palm Rejection** toggle and smooth touch/pinch zoom in 10% steps.

### Paper Surfaces, Paper Tint & Focus Mode

- **Surface Grid Modes**: Starts on a clean whiteboard and cycles through **Dots -> Lines -> Ruled Notebook Paper -> Clean** (saved in `settings.json`).
- **Per-Canvas Paper Tint**: Choose a per-board background (**Auto**, **Warm Cream**, **Soft Sky**, **Mint Paper**, **Chalkboard**, or **Midnight**) from the top-left menu. The tint is saved inside the `.canvas` file and preserved in PNG, SVG, and PDF exports.
- **Canvas Command Palette (`Ctrl + K` / `/`)**: Fuzzy-search any canvas action, template, or element on the board.
- **Focus Mode (`Shift + F`) & Undo Clear Guard**: Hide all toolbars while drawing, and recover with the one-click **Undo** banner if you accidentally clear a board.

### Slide Decks & Export

- **Present Slides**: Draw **Section Frames** (`F`) around each part of your canvas (auto-ordered top-to-bottom, left-to-right), then choose **Present slides** from the top-left menu. Step with Left/Right arrows or `Space`, and press `Esc` to exit.
- **Export Slides to PDF**: Choose **Export slides (PDF)** from the top-left menu (or click **PDF** on the floating slide HUD) to save each Section Frame, or the full board, as a landscape vector PDF.
- **All Export Formats**: Native file-picker exports for **PNG (2x)**, **Selection-Only PNG/SVG**, **Copy PNG to clipboard**, **Vector SVG**, **`.lumina.json`**, and **`.excalidraw`** (import and export).

---

## Generating `.canvas` Diagrams with AI & MCP

Ask Brinsharp AI (or any connected MCP client via `lumina_create_diagram`) to diagram a note, folder, or PDF and it creates a native `.canvas` file styled to match your active theme. Brinsharp AI also reads your open `.canvas` tab so you can ask it to explain, critique, or expand a diagram you are looking at.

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
