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
- **Cluster**: Pulls each detected community toward its own spatial anchor.
- **Radial**: Concentric orbital rings placing **HUBS** in the inner core and **OUTER** / peripheral notes on outer rings.
- **Timeline**: Chronological horizontal axis from **Oldest** (left) to **Newest** (right) with date ticks.
- **2D / 3D Toggle**: Switch between crisp Canvas 2D and interactive Three.js 3D.
- **Time-Travel / Timelapse**: Replay the birth and growth of your workspace over time.
- **Interactions**: Click to open a note, `Alt+Click` to toggle 1-hop / 2-hop focus isolation, `Shift+Click` two nodes to highlight the shortest conceptual path, or use Spotlight filters (**All**, **Hubs**, **Orphans**).
