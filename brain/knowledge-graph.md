# Brinsharp Knowledge Graph Guide

Brinsharp's Knowledge Graph renders your workspace as an interactive 2D or 3D network of notes, `[[wikilinks]]`, `#tags`, and `@mentions`.

## Node Colors

- **White (`#ffffff` on dark themes) or Theme Accent (on light themes)**: The currently open note in your editor.
- **Blue (`#40bafa`) or Active Theme Accent**: A standard Markdown note without a primary tag in **Default** color mode (or an uncategorized root note in **Folder** mode).
- **Teal (`#14b8a6`, rotated diamond)**: A **Tag** node (`#tag`).
- **Pink (`#ff79c6`, hexagon)**: A **Mention** node (`@mention`).
- **Faint Translucent Gray (`rgba(150,150,150,0.3)`, hollow dashed circle)**: A **Ghost / Unresolved note**, created by a `[[wikilink]]` pointing to a note that does not exist yet.
- **Amber / Gold (`#fbbf24`, with glowing ring)**:
  - Active **Shortest Path** nodes and edges when you `Shift + Click` two nodes to trace how two ideas connect.
  - High-centrality **Hub notes** in **Centrality** color mode.
- **Dynamic Multi-Color Hues**:
  - **Default mode**: Colored by each note's primary `#tag`.
  - **Cluster mode**: Colored by detected community/cluster. When Semantic Territories (Cluster Hulls) are enabled, tinted regions with cluster labels wrap each group.
  - **Folder mode**: Colored by workspace folder.
  - **Recency mode**: Emerald green for recently updated notes, fading to cool slate blue for older notes.
  - **Centrality mode**: Warm amber/gold for high-PageRank hub notes, fading to cool indigo/blue for peripheral notes.

## Node Shapes, Sizes, and Rings

- **Solid Circle**: A Markdown note. Larger radius means more links and higher PageRank centrality.
- **Outer Orbital Ring + Satellite Dot**: A **Hub note** (PageRank >= 0.72 and at least 2 links) acting as a major anchor in the workspace.
- **Glowing Accent Ring**: The **Focus Root** (from `Alt + Click` N-hop isolation) or the currently hovered/active note.
- **Hollow Dashed Circle**: A **Ghost / unresolved `[[wikilink]]`**.
- **Rotated Diamond**: A `#tag` node.
- **Hexagon**: An `@mention` node.
- **Dimmed Nodes**: Non-matching nodes when searching, hovering another node's neighborhood, or isolating an N-hop focus view.

## Edges & Links

- **Translucent Accent Line**: A direct connection (`[[wikilink]]`, tag membership, or mention) between two nodes.
- **Bright Highlighted Line**: Links connected to the hovered or currently open note (unrelated edges dim automatically so the immediate neighborhood stands out).
- **Bright Amber / Gold Line (`#fbbf24`)**: The **Shortest Path** between two `Shift + Click`ed nodes.
- **Energy Pulses**: Optional directional particles moving along active edges (toggleable in the Graph sidebar).

## Layout Modes & Interactions

Your selected layout mode is remembered automatically when you reopen the graph, and cluster hulls morph dynamically when switching between layouts.

- **Force**: Physics-driven network where connected notes pull together and orphans drift outward. In 3D, a gentle radial force keeps the graph in a balanced sphere.
- **Cluster**: Non-overlapping, size-aware island packing in 2D (golden-angle spiral with the largest cluster at the center) and 3D (scaled Fibonacci shell), with hubs centered in each island and `LABEL - N` titles above each hull.
- **Radial**: Concentric orbital rings split into proportional cluster sectors, placing **HUBS** near the center and peripheral notes on outer rings.
- **Timeline**: Chronological horizontal swimlanes grouped by cluster from **Oldest** (left) to **Newest** (right) with date ticks (and `z` depth by PageRank in 3D).
- **2D / 3D Toggle**: Switch between Canvas 2D and Three.js 3D with a brief `PulseLoader` transition while the new view settles.
- **Time-Travel / Timelapse**: Replay how your workspace grew over time.
- **Click & Modifier Actions**:
  - Click a note node to open it.
  - Click an unresolved **Ghost node** to create it as a real `.md` note pre-filled with a `## Referenced by` backlink list.
  - `Alt + Click` to toggle 1-hop / 2-hop focus isolation (with a `<- Back` breadcrumb trail).
  - `Shift + Click` two nodes to highlight the shortest path between them.
  - Use Spotlight filters (**All**, **Hubs**, **Orphans**) to narrow the view.

## Performance Architecture

The graph is built to stay responsive on vaults with thousands of notes and links:

- **Batched 2D Link Rendering & Spatial Indexing**: Links are flattened into a typed-array edge cache (`buildFlatEdgeCache` + `SegmentScratchBuffer`) and drawn in batched canvas passes instead of per-edge draw calls. Pointer hover and clicks query a spatial hash grid (`GraphSpatialIndex`) rather than scanning every node, and viewport culling reads `ctx.getTransform()` in O(1).
- **Screen-Space LOD & Kinetic Panning**: Solid opaque-backed 2D nodes prevent edges from bleeding through. When zoomed far out, redundant backing disks (`< 3.5px`), radial gradients (`< 5.5px`), and dashed strokes are skipped automatically. Dragging the canvas uses kinetic pan inertia for smooth coasting, and node titles stay compact even when zoomed in closely.
- **Lightweight 3D WebGL**: Uses shared low-poly geometries (`SphereGeometry`, `OctahedronGeometry`, `IcosahedronGeometry`) with matte `MeshLambertMaterial`, a single-draw-call starfield, dark-mode `FogExp2` depth fade, and faster `alphaDecay` on large graphs.
- **Snappy Controls & Background Tab Isolation**: Sliders throttle on animation frames, filter toggles (`Tags`, `Unresolved`, `Orphans`) run inside React transitions so clicks stay responsive, and inactive graph tabs unmount their canvas so open notes and tables are never slowed down.
- **Rust-Accelerated Graph Building**: Vaults with 150 or more notes offload graph construction (notes, ghosts, `#tags`, `@mentions`, deduplicated links) to the async `build_rich_graph_data` Tauri IPC command in `lumina_core`, falling back to the JS builder outside Tauri.
- **No Rectangle Spawn Flash**: Unpositioned nodes initialize on a deterministic golden-angle spiral (2D) or Fibonacci sphere (3D) while `physics.worker.ts` pre-warms layouts off-thread.
- **Energy Pulses**: When enabled, particles flow along shortest paths (`3` amber orbs), hovered/selected links (`2` cluster-colored orbs), and hub-to-hub highways (`1` subtle orb, throttled above 1,000 links). Turning Pulses off pauses idle 2D redraws to save CPU.

## Actionable Workflows & Persistence

- **Exploration Breadcrumbs**: `Alt + Click` navigation keeps a session-only `focusHistory` stack (up to 10 entries) with a `<- Back` button in the Focus HUD pill.
- **Ghost-to-Note Creation**: Clicking a ghost node creates a real `.md` file with backlinks to every note that referenced it, guarded against duplicate clicks and existing titles.
- **Pinned Views (Camera Landmarks)**: Save and restore up to 12 favorite 2D (`x, y, zoom`) or 3D (`position` + `target`) camera positions in the compact Graph Sidebar. Saved per workspace under `graphLandmarks` in `<app_data_dir>/app_config.json`.
- **Suggested Bridges**: Finds up to 5 unlinked note pairs with high cosine similarity (`>= 0.72`, computed with pre-normalized `Float32Array` dot products and bounded to 400 embedded notes) with one-click **Link** insertion (`See also: [[Target]]`).
- **Compact Hover Card**: A `224px` hover card shows **Hub**, **Unresolved**, **Tag**, or **Mention** badges and quick action hints without blocking neighboring nodes.
- **Duplicate-Title Safety**: Unique note titles keep their title as node ID; duplicate titles across folders are disambiguated automatically while still displaying `node.label`.

## Reliability & Modules

- **Scoped Canvas Error Boundary**: `GraphCanvasErrorBoundary` wraps only `<GraphCanvasView />`, so a 2D or 3D canvas error never hides `GraphSidebar` or controls. You can retry or switch modes inline.
- **Module Layout**:
  - `Graph.tsx`: Top-level shell and state wiring.
  - `useGraphActions.ts`: Landmarks, ghost creation, and Suggested Bridges.
  - `graphs.ts` & `utils/graphGuides.ts`: 2D node painting, batched links, cluster hulls, and radial/timeline guides.
  - `utils/spatialIndex.ts`: Spatial hash grid for fast pointer hit-testing.
  - `utils/graphAtmosphere.ts`: Link curvature, cluster edge tinting, dot grid, and 3D starfield.
  - `utils/graphBuilder.ts`: Deduplicated graph builder, duplicate-title disambiguation, and `findSuggestedBridges`.
  - `utils/graphLandmarks.ts`: Validated `app_config.json` landmark persistence.
  - `physics.worker.ts`: Off-thread `d3-force` worker with O(1) `nodeById` lookup, link weight preservation, and pre-warming.
  - `crates/lumina_core/src/graph.rs`: Rust core exposing `build_graph_data` and `build_rich_graph_data` via Tauri IPC.
