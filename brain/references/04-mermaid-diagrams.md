# Mermaid Diagrams

Lumina embeds a native Mermaid engine that renders text-defined diagrams directly into high-fidelity SVG graphics with transparent HD PNG export.

- **Full-Screen Mermaid Carousel**: Click any Mermaid diagram to open it in a borderless full-screen carousel that auto-collects every diagram in the note (without grouping them in the editor), complete with `<`/`>` arrows, keyboard navigation, 2-finger trackpad swipe, bottom dots, zoom/reset, **Copy as Image**, and **Open in Lumina Canvas**.

## Lumina Mermaid Design Standards (Internal & External Agents)

When authoring `mermaid` blocks for Lumina notes, follow these standards for clean, publication-grade visuals:
- **Orientation & Type**: Use `flowchart LR` for pipelines/workflows, `flowchart TD` for layered architectures, `sequenceDiagram` (with `autonumber` & `rect` phases) for request flows, `stateDiagram-v2` for lifecycles, and `erDiagram` for schemas.
- **Structure**: Group related nodes into **2–4 clean `subgraph` layers** with concise 2–5 word labels (use `<br/>` for short subtitles instead of long single-line text).
- **Semantic Tiers (`classDef`)**: Apply cohesive semantic color tiers instead of unstyled flat boxes:
  - `classDef entry fill:#1e3a5f,stroke:#38bdf8,color:#f8fafc`
  - `classDef core fill:#1e293b,stroke:#818cf8,color:#f8fafc`
  - `classDef store fill:#13382c,stroke:#34d399,color:#f8fafc`
  - `classDef accent fill:#3b1f3a,stroke:#f472b6,color:#f8fafc`
- **Strict Quoting**: Always double-quote labels containing parentheses, colons, brackets, or slashes (e.g. `api["API Gateway (v2)"]`).

---

## Flowcharts

Create flowcharts with `graph TD` (top-down) or `graph LR` (left-to-right):

````markdown
```mermaid
graph TD
    A[Start Planning] --> B{Approved?}
    B -->|Yes| C[Execute Implementation]
    B -->|No| D[Refine Strategy]
    D --> B
    C --> E[Verify & Test]
    E --> F[Deploy]
```
````

### Node Shapes
- `[Rectangle]`
- `(Rounded Rectangle)`
- `([Pill Shape])`
- `[[Subroutine]]`
- `[(Database)]`
- `((Circle))`
- `>Asymmetric Flag]`
- `{Rhombus / Decision}`

---

## Sequence Diagrams

````markdown
```mermaid
sequenceDiagram
    autonumber
    actor User
    participant App as Lumina UI
    participant Vault as VaultStore
    participant FS as Local Filesystem

    User->>App: Open Note (Ctrl+P)
    App->>Vault: Query Note by Title
    Vault->>FS: Read Markdown Source
    FS-->>Vault: Raw Markdown Content
    Vault-->>App: Parse & Render AST
    App-->>User: Display Note in Editor
```
````

---

## Class Diagrams

````markdown
```mermaid
classDiagram
    class Note {
        +String id
        +String title
        +String code
        +Number updatedAt
        +save() Boolean
    }

    class VaultStore {
        +List~Note~ snippets
        +Note activeSnippet
        +selectNote(id)
        +deleteNote(id)
    }

    VaultStore "1" *-- "*" Note : manages
```
````

---

## State Diagrams

````markdown
```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Editing : User types
    Editing --> Saving : Debounce timer expires
    Saving --> Idle : Save acknowledged
    Saving --> Error : Write failure
    Error --> Idle : Retry
```
````

---

## Gantt Charts

````markdown
```mermaid
gantt
    title Lumina Polish Roadmap
    dateFormat  YYYY-MM-DD
    section Core Hooks
    Modular Extractions   :done,    des1, 2026-08-30, 2026-08-31
    Unit Test Coverage    :done,    des2, 2026-08-31, 2026-09-01
    section Features
    Documentation Engine  :active,  des3, 2026-09-01, 2d
    Graph Optimization    :         des4, after des3, 3d
```
````

---

## Entity Relationship Diagrams (ERD)

````markdown
```mermaid
erDiagram
    WORKSPACE ||--o{ NOTE : contains
    NOTE ||--o{ TAG : categorized_by
    NOTE ||--o{ ASSET : embeds
    
    NOTE {
        string id PK
        string title
        string content
        datetime created_at
    }
```
````
