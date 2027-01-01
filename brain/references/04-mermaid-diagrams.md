# Mermaid Diagrams

Brinsharp includes a built-in Mermaid renderer that turns plain-text diagram definitions into SVG graphics with transparent PNG export.

- **Full-Screen Mermaid Carousel**: Click any Mermaid diagram to open it in a full-screen carousel that collects every diagram in the current note, with `<` / `>` arrows, keyboard navigation, two-finger trackpad swipe, pagination dots, zoom/reset, **Copy as Image**, and **Open in Brinsharp Canvas**.

## Diagram Authoring Guidelines (Agents & Authors)

When writing `mermaid` blocks for Brinsharp notes, follow these practices so diagrams stay readable on both light and dark themes:
- **Orientation & Type**: Use `flowchart LR` for pipelines and workflows, `flowchart TD` for layered architectures, `sequenceDiagram` (with `autonumber` and `rect` phases) for request flows, `stateDiagram-v2` for lifecycles, and `erDiagram` for schemas.
- **Grouping**: Organize related nodes into 2 to 4 `subgraph` layers with short 2 to 5 word labels (use `<br/>` for brief subtitles instead of long single-line labels).
- **Color Tiers (`classDef`)**: Apply consistent semantic classes instead of unstyled boxes:
  - `classDef entry fill:#1e3a5f,stroke:#38bdf8,color:#f8fafc`
  - `classDef core fill:#1e293b,stroke:#818cf8,color:#f8fafc`
  - `classDef store fill:#13382c,stroke:#34d399,color:#f8fafc`
  - `classDef accent fill:#3b1f3a,stroke:#f472b6,color:#f8fafc`
- **Quoting**: Double-quote any label containing parentheses, colons, brackets, or slashes (for example, `api["API Gateway (v2)"]`).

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
    participant App as Brinsharp UI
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
    title Brinsharp Polish Roadmap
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
