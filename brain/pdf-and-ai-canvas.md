# Smart PDFs & AI Canvas

Lumina indexes PDFs locally on your computer and can turn notes or PDFs into editable `.canvas` diagrams.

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

## Generating Native `.canvas` Diagrams

Ask Lumina AI to diagram a note, folder, or PDF and it creates a native `.canvas` file using Lumina's own shapes, frames, and connectors. Once generated, you can drag nodes, edit labels, change colors, sketch over it, or export to PNG/SVG just like a hand-made canvas.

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
