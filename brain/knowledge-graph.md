# Brinsharp Knowledge Graph Guide

Brinsharp's Knowledge Graph turns your workspace into an interactive 2D or 3D network of your notes, `[[wikilinks]]`, `#tags`, and `@mentions`.

## Node Colors

- **White (dark themes) or Theme Accent (light themes)**: The note currently open in your editor.
- **Blue or Theme Accent**: A standard note without a primary tag in **Default** color mode (or a top-level note in **Folder** mode).
- **Teal (rotated diamond)**: A **Tag** node (`#tag`).
- **Pink (hexagon)**: A **Mention** node (`@mention`).
- **Faint Translucent Gray (hollow dashed circle)**: A **Ghost / Unresolved note** created by a `[[wikilink]]` pointing to a note that does not exist yet.
- **Amber / Gold (with glowing ring)**:
  - Active **Shortest Path** nodes and links when you `Shift + Click` two nodes to trace how two ideas connect.
  - High-connection **Hub notes** in **Centrality** color mode.
- **Color Modes**:
  - **Default**: Colored by each note's primary `#tag`.
  - **Cluster**: Colored by detected topic group. When Semantic Territories (Cluster Hulls) are enabled, soft labeled regions wrap each group.
  - **Folder**: Colored by workspace folder.
  - **Recency**: Emerald green for recently updated notes, fading to cool slate blue for older notes.
  - **Centrality**: Warm amber/gold for your most connected hub notes, fading to cool indigo/blue for outer notes.

## Node Shapes, Sizes, and Rings

- **Solid Circle**: A Markdown note. Larger circles have more links and act as stronger hubs.
- **Outer Orbital Ring + Dot**: A **Hub note** that serves as a major anchor in your workspace.
- **Glowing Accent Ring**: The **Focus Root** (from `Alt + Click` focus isolation) or the currently hovered/active note.
- **Hollow Dashed Circle**: A **Ghost / unresolved `[[wikilink]]`**.
- **Rotated Diamond**: A `#tag` node.
- **Hexagon**: An `@mention` node.
- **Dimmed Nodes**: Non-matching nodes when searching, hovering another note's neighborhood, or isolating a focus view.

## Links & Connections

- **Soft Accent Line**: A direct connection (`[[wikilink]]`, tag membership, or mention) between two nodes.
- **Bright Highlighted Line**: Links connected to the hovered or currently open note (unrelated links dim automatically so the immediate neighborhood stands out).
- **Bright Amber / Gold Line**: The **Shortest Path** between two `Shift + Click`ed nodes.
- **Energy Pulses**: Optional directional particles moving along active links (toggleable in the Graph sidebar). Turning them off saves battery and CPU when the graph is idle.

## Layout Modes & Interactions

Your selected layout mode is remembered automatically when you reopen the graph, and cluster regions adapt smoothly when switching layouts.

- **Force**: A natural physics-driven network where connected notes pull together and unlinked notes drift outward. In 3D, notes settle into a balanced sphere.
- **Cluster**: Organizes topic clusters into neat, non-overlapping islands with the largest cluster centered and labeled above each region.
- **Radial**: Places your most connected **Hubs** near the center and arranges related clusters in concentric rings around them.
- **Timeline**: Arranges notes chronologically from **Oldest** (left) to **Newest** (right) across cluster lanes with date markers.
- **2D / 3D Toggle**: Switch seamlessly between 2D and 3D views at any time.
- **Time-Travel / Timelapse**: Replay how your workspace grew over time.

### Mouse & Keyboard Actions

- **Click a note**: Opens the note in your editor.
- **Click an unresolved Ghost node**: Creates a real note pre-filled with a `## Referenced by` list of every note that links to it.
- **`Alt + Click`**: Toggles 1-hop or 2-hop focus isolation around a note, with a `<- Back` breadcrumb trail to retrace your steps.
- **`Shift + Click` two nodes**: Highlights the shortest path connecting those two ideas.
- **Spotlight Filters**: Quickly filter by **All**, **Hubs**, or **Orphans**.

## Helpful Workflows

- **Pinned Views (Camera Landmarks)**: Save and jump back to up to 12 favorite 2D or 3D camera views in the Graph sidebar. Pinned views are remembered per workspace.
- **Suggested Bridges**: Surfaces up to 5 unlinked pairs of closely related notes with one-click **Link** insertion (`See also: [[Target]]`).
- **Compact Hover Card**: Hovering any node shows a compact badge (**Hub**, **Unresolved**, **Tag**, or **Mention**) and quick action hints without blocking neighboring nodes.
- **Fast on Large Workspaces**: Built to stay smooth and responsive even on workspaces with thousands of notes, with kinetic panning, crisp compact labels when zoomed in, and automatic pausing when the graph tab is in the background.
