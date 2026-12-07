Refine the existing Lumina desktop UI to reduce visual density and clutter without removing any features, panes, or existing color themes. Keep the current 3-pane capability, customizable left/right activity bars, native Lumina Browser, and dark studio styling intact, and apply only these targeted UI cleanups:

1. Unified Full-Width Top Titlebar:
   - Move the main window titlebar and OS window controls (`minimize`, `maximize`, `close`) out of the center editor column and span them cleanly across the full top width of the entire application window so the left AI pane, center editor, and right browser pane sit beneath one unified header.

2. Outer Edge Placement for Activity Bars:
   - Keep both customizable drag-and-hide activity bars (left and right), but anchor them to the outer edges of the main workspace container rather than sandwiching the center editor between nested inner borders.

3. Collapse Empty Cover Image Placeholder by Default:
   - When a note does not have a cover image set, do not render the large empty "Add cover image" box above the note title.
   - Instead, display a subtle, compact "Add cover" action button only on hover near the note's top metadata/icon area so empty notes start closer to the top without wasted vertical space.

4. Declutter the Bottom Status Bar & Save Toast:
   - Simplify the bottom status bar to show only essential editor context by default (e.g., cursor position `Ln X, Col Y` and word count). Move secondary items (`Donate`, `UTF-8`, `0 sel`, character count) into Settings or a hover popover.
   - Make the "Saved" status indicator a subtle inline badge in the header or status bar rather than a floating toast box overlapping the editor content.

5. Prevent Text Clipping in Narrow Panes (Lumina Browser & AI Input):
   - Add responsive flex/min-width handling and clean text truncation (`text-overflow: ellipsis`) in the Lumina Browser address bar, quick-search input (`Search with Google or type @yt, @gh, @wiki`), and bottom AI chat toolbar so labels and placeholders never clip awkwardly when multiple panes are open side by side.

Important constraint: Do not redesign the overall aesthetic, remove the customizable activity bar icons, or change the existing pane splitting functionality—only apply the spacing, alignment, and chrome cleanups listed above.
