# Lumina Knowledge Graph Guide

Lumina's Knowledge Graph visualizes your entire workspace as an interactive 2D or 3D network of notes, `[[wikilinks]]`, `#tags`, and `@mentions`.

## Node Colors — What Each Color Means

- **White (`#ffffff` on dark themes) or Theme Accent (on light themes)**: The **currently open / active note** in your editor.
- **Blue (`#40bafa`) or Active Theme Accent**: A standard Markdown note without a primary tag in **Default** color mode (or a root/uncategorized note in **Folder** mode).
- **Teal (`#14b8a6`, rotated diamond)**: A **Tag node** (`#tag`).
- **Pink (`#ff79c6`, hexagon)**: A **Mention node** (`@mention`).
- **Faint Translucent Gray (`rgba(150,150,150,0.3)`, hollow dashed circle)**: A **Ghost / Unresolved note** — a `[[wikilink]]` pointing to a note title that has not been created yet.
- **Amber / Gold (`#fbbf24`, with glowing ring)**:
  - Active **Shortest Path** nodes and edges when you `Shift+Click` two nodes to trace how two ideas connect.
  - High-centrality **Hub notes** when using the **Centrality** color mode.
- **Dynamic Multi-Color Hues (varying HSL colors)**:
  - **Default mode**: Colored by each note's **primary `#tag`** (notes sharing the same primary tag share the same hue).
  - **Cluster mode**: Colored by **detected semantic community/cluster**. When Semantic Territories (Cluster Hulls) are enabled, translucent tinted regions with cluster titles wrap each community.
  - **Folder mode**: Colored by **workspace folder** so notes in the same folder share a color.
  - **Recency mode**: **Emerald green** = recently updated notes; fades to **cool slate blue** = older notes.
  - **Centrality mode**: **Warm amber/gold** = top PageRank hub notes; fades to **cool indigo/blue** = peripheral or low-link notes.

## Node Shapes, Sizes, and Rings

- **Solid Circle (Orb)**: A Markdown note. Larger radius means more links and higher PageRank centrality.
- **Outer Orbital Ring + Tiny Satellite Dot**: A **Hub note** (PageRank ≥ 0.72 and ≥ 2 links) acting as a major anchor in your workspace.
- **Glowing Accent Ring**: The **Focus Root** (from `Alt+Click` N-hop isolation) or the currently hovered/active note.
- **Hollow Dashed Circle**: A **Ghost / unresolved `[[wikilink]]`**.
- **Rotated Diamond**: A **`#tag`** node.
- **Hexagon**: An **`@mention`** node.
- **Dimmed / Faded Nodes**: Non-matching nodes when searching, hovering another node's neighborhood, or isolating an N-hop focus view.

## Edges / Links — What Each Line Means

- **Translucent Accent Line**: A direct connection (`[[wikilink]]`, tag membership, or mention) between two nodes.
- **Bright Highlighted Line**: Links directly connected to the **hovered** or **currently open** note (unrelated edges automatically dim so the immediate neighborhood stands out).
- **Bright Amber / Gold Line (`#fbbf24`)**: The **Shortest Path** connecting two `Shift+Click`ed nodes.
- **Animated Pulses**: Directional energy pulses traveling along active edges (toggleable in the Graph sidebar).

## Layout Modes & Interactive Controls

- **Force**: Organic physics-driven network where connected notes pull together and orphans drift to the edge.
- **Cluster**: Non-overlapping, size-aware island packing in both 2D (golden-angle spiral, largest cluster anchored at center) and 3D (scaled Fibonacci shell), with hubs centered inside each island and `LABEL · N` titles placed cleanly above each hull.
- **Radial**: Concentric orbital rings partitioned into proportional cluster angular sectors, placing **HUBS** in the inner core and **OUTER** / peripheral notes on outer rings.
- **Timeline**: Chronological horizontal swimlanes grouped by cluster from **Oldest** (left) to **Newest** (right) with date ticks (and `z` depth by PageRank in 3D).
- **2D / 3D Toggle**: Switch between crisp Canvas 2D and interactive Three.js 3D.
- **Time-Travel / Timelapse**: Replay the birth and growth of your workspace over time.
- **Interactions**: Click to open a note, click an unresolved **Ghost node** to create it as a real Markdown note pre-populated with a `## Referenced by` backlink list, `Alt+Click` to toggle 1-hop / 2-hop focus isolation (with a `← Back` breadcrumb trail), `Shift+Click` two nodes to highlight the shortest conceptual path, or use Spotlight filters (**All**, **Hubs**, **Orphans**).

## Visual Style & Performance Design

- **Minimalist Editorial / Swiss Palette**: Uses muted, cohesive cluster tones (slate blue, sage, warm sand, dusty terracotta, muted iris, steel teal, soft clay, pale ochre, cool pewter, dusty rose) and quiet hairline curved edges in 2D (automatically switching to straight lines above 500 nodes for speed).
- **Solid, Shaded 2D Nodes with Screen-Space LOD**: Every 2D node paints a fully opaque backing disk so edges never bleed inside, with subtle spherical shading on notes and solid muted slate fill + dashed rim on ghost notes. When zoomed far out, redundant backing disks (`< 3.5px`) and radial gradients (`< 5.5px`) are skipped automatically for smooth panning/zooming on 2,000+ node vaults.
- **Smooth Semantic 3D Shapes**: Shared WebGL geometries (`SphereGeometry(1, 24, 24)` for notes/hubs, `OctahedronGeometry` for `#tag` diamonds, `IcosahedronGeometry` for `@mention`) with matte `MeshLambertMaterial` + subtle emissive fill, single-draw-call deterministic starfield, dark-mode `FogExp2` depth fade, zero expensive `linkCurvature` in 3D, and faster `alphaDecay` / lower particle resolution (`6`) above 1,000 nodes.
- **Rust-Accelerated Graph Building**: Vaults with ≥ 150 notes offload graph construction (notes, ghosts, `#tags`, `@mentions`, deduped links) to the async `build_rich_graph_data` Tauri IPC command in `lumina_core`, with seamless fallback to the JS builder outside Tauri or on error.
- **Node Count Breakdown**: The footer pill displays `notes / total` (e.g. `1,000 / 2,314`) whenever unresolved ghosts, `#tags`, or `@mentions` are present, with a hover tooltip showing exact counts for each group.
- **No Rectangle Spawn Flash & Snappy Layout Switches**: Unpositioned nodes initialize on a deterministic golden-angle phyllotaxis spiral (2D) / Fibonacci sphere (3D) with hubs at the center, `physics.worker.ts` pre-warms silently off-thread on init and `SET_LAYOUT`, and hull recomputation throttles to `650ms` above 800 nodes.
- **Ambient Energy Pulses**: When **Energy Pulses** is enabled in either 2D or 3D, particles flow along shortest paths (`3` amber orbs), hovered/selected links (`2` cluster-colored orbs), and hub-to-hub backbone highways (`1` subtle orb, tightened above `1,000` links, or all non-ghost links when `<= 120` links). Turning Pulses off pauses idle 2D redraws to save CPU.
- **Adaptive Dot Grid**: Bounded world-space architectural dot grid in 2D that doubles spacing on zoom-out (capped at 900 dots).

## Actionable Workflows & Persistence

- **Exploration Breadcrumbs**: `Alt+Click` navigation builds a session-only `focusHistory` stack (capped at 10) with a `← Back` button inside the Focus HUD pill.
- **Instant Ghost-to-Note Creation**: Clicking a ghost node creates a real `.md` note with backlinks to every note that referenced it (guarded against duplicate clicks and existing titles).
- **Pinned Views (Camera Landmarks)**: Save and restore up to 12 favorite 2D (`x, y, zoom`) or 3D (`position` + `target`) views inside the compact **216px 2-column Graph Sidebar**. Stored per workspace under `graphLandmarks` in `<app_data_dir>/app_config.json` (no separate config file).
- **Suggested Bridges (Missing Links)**: Discovers up to 5 unlinked note pairs with high cosine similarity (`>= 0.72`, computed with pre-normalized `Float32Array` dot products and bounded to `<= 400` embedded notes) with one-click **`Link`** insertion (`See also: [[Target]]`).
- **Contextual Hover Card**: Shows **Hub**, **Unresolved**, **Tag**, or **Mention** badges and action hints (including `Click to create note with backlinks` for ghosts).
- **Duplicate-Title Safety**: Unique note titles keep their title as node ID for compatibility; duplicate titles across folders are cleanly disambiguated while displaying `node.label`.

## Reliability & Architecture

- **Scoped Canvas Error Boundary**: `GraphCanvasErrorBoundary` wraps only `<GraphCanvasView />` so a 2D or 3D canvas error never hides `GraphSidebar` or controls — users can retry or switch between 2D and 3D inline. (`GlobalErrorHandler` is unchanged.)
- **Focused Modules**:
  - `Graph.tsx` — shell composition (under 700 lines)
  - `useGraphActions.ts` — landmarks, ghost creation, and Suggested Bridges with in-flight/timer guards
  - `graphs.ts` & `utils/graphGuides.ts` — 2D node painting, cluster hulls, and radial/timeline layout guides
  - `utils/graphAtmosphere.ts` — link curvature, cluster edge tinting, nebula glows, dot grid, and 3D starfield
  - `utils/graphBuilder.ts` — deduplicated graph builder, duplicate-title disambiguation, and `findSuggestedBridges`
  - `utils/graphLandmarks.ts` — validated `app_config.json` landmark persistence
  - `physics.worker.ts` — off-thread `d3-force` worker with O(1) `nodeById` lookup, link weight preservation, and pre-warming
  - `crates/lumina_core/src/graph.rs` — Rust core exposing both backward-compatible `build_graph_data` and full-parity `build_rich_graph_data` (ghosts, case-insensitive `#tag`/`@mention` dedup, duplicate-title safe IDs) via Tauri IPC (`build_rich_graph_data`).

