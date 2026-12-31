# CodeMirror 6: Wikilink Boundary Click Crash (`RangeError: Invalid child in posBefore`)

## 1. Symptom & Error Signature
Clicking at the boundary or end of a `[[wikilink]]`, or in the empty line space immediately following a wikilink, throws:
```text
Uncaught RangeError: Invalid child in posBefore
    at _LineTile.posBefore (chunk-XXXXX.js:1800)
    at posAtCoordsInline (chunk-XXXXX.js:3829)
    at EditorView.posAtCoords
```

---

## 2. Root Cause Analysis

### How Wikilinks Are Rendered in `@atomic-editor/editor`
A label-less wikilink (`[[Note Name]]`) uses two decorations:
1. `Decoration.mark({ class: 'cm-atomic-wiki-link-hidden-syntax' })` over the raw text (for example, index `0` to `13`).
2. `Decoration.widget({ widget: new WikiLinkWidget(...), side: -1 })` placed at `link.to` (`13`) as a zero-width `PointWidget` (the visible badge).

The stylesheet hides the raw text with `font-size: 0; color: transparent;`.

### Why CodeMirror 6 Crashes
When you click at the end of a wikilink or on the empty space beside it:
1. CodeMirror's `basicMouseSelection` handler calls `posAtCoords` -> `posAtCoordsInline`.
2. Inside `posAtCoordsInline`, CodeMirror walks all child tiles on the line to find the tile whose `DOMRect` is closest to `(e.clientX, e.clientY)`.
3. CodeMirror skips `PointWidget` tiles during this loop:
   ```javascript
   if (child.flags & 48 /* TileFlag.PointWidget */) continue;
   ```
4. It then checks the hidden syntax tile (`cm-atomic-wiki-link-hidden-syntax`). Because `font-size: 0` collapses the element, `getClientRects()` returns `[]`.
5. Since every child was either skipped or returned empty rects, `closest` stays `-1`.
6. CodeMirror then executes:
   ```javascript
   let inner = tile.children[closest]; // undefined
   let innerOff = tile.posBefore(inner, offset); // throws Invalid child in posBefore
   ```
7. Inside `posBefore(tile)`:
   ```javascript
   posBefore(tile, start = this.posAtStart) {
       let pos = start;
       for (let child of this.children) {
           if (child == tile) return pos;
           pos += child.length + child.breakAfter;
       }
       throw new RangeError("Invalid child in posBefore");
   }
   ```

---

## 3. Failed Workarounds & Regressions

| Workaround Attempted | Result | Why It Failed |
| :--- | :--- | :--- |
| **`WikiLinkWidget.prototype.ignoreEvent = () => true`** | Still crashed | Only handled clicks directly on the widget span. Clicks hitting hidden syntax or line space still triggered `basicMouseSelection`. |
| **`letter-spacing: -100em; font-size: 1em;` in CSS** | Stopped crash, visual bug | Kept measurable width for CodeMirror, but stacked characters on top of position 0 (rendering ghost letters like `AA` on `Annual Review`). |
| **`font-size: 0.0001px` in CSS** | Still crashed | Sub-pixel fonts below `0.5px` round to `0` in the browser layout engine, returning empty rects again. |
| **Narrow `target.closest('.cm-atomic-wiki-link')` interceptor** | Still crashed on edge clicks | Boundary clicks hit `.cm-line` or `.cm-atomic-wiki-link-hidden-syntax`, bypassing the handler. |

---

## 4. Working Solution

### A. Clean CSS (`src/renderer/src/assets/wikilink.css`)
Keep the hidden syntax zero-width and invisible without negative `letter-spacing`:
```css
.cm-atomic-wiki-link-hidden-syntax {
  color: transparent !important;
  font-size: 0 !important;
  line-height: 0 !important;
  letter-spacing: 0 !important;
  user-select: none !important;
  pointer-events: none !important;
}
```

### B. Full Click Interceptor (`src/renderer/src/features/Editor/wikilinkCaret.js`)
Intercept clicks on the widget, on hidden syntax, and on any `.cm-line` containing a wikilink:
```javascript
export const wikilinkCaretFix = EditorView.domEventHandlers({
  mousedown(e, view) {
    const target = e.target
    if (!target || target.closest('.cm-atomic-table')) return false

    let wikilink =
      target.closest('.cm-atomic-wiki-link') ||
      target.closest('.cm-atomic-wikilink-wrap') ||
      target.closest('.cm-atomic-wiki-link-hidden-syntax')

    const parentLine = target.closest('.cm-line')

    // If clicking on line space before/after a wikilink on that line
    if (!wikilink && parentLine) {
      const linksOnLine = Array.from(
        parentLine.querySelectorAll('.cm-atomic-wiki-link, .cm-atomic-wikilink-wrap, .cm-atomic-wiki-link-hidden-syntax')
      )
      if (linksOnLine.length > 0) {
        wikilink = linksOnLine.reduce((closest, el) => {
          const r = el.getBoundingClientRect()
          const dist = Math.min(Math.abs(e.clientX - r.left), Math.abs(e.clientX - r.right))
          const closestDist = Math.min(
            Math.abs(e.clientX - closest.getBoundingClientRect().left),
            Math.abs(e.clientX - closest.getBoundingClientRect().right)
          )
          return dist < closestDist ? el : closest
        }, linksOnLine[0])
      }
    }

    if (!wikilink) return false

    // Prevent CodeMirror's basicMouseSelection from running posAtCoordsInline
    e.preventDefault()
    e.stopPropagation()

    const rect = wikilink.getBoundingClientRect()
    const isRightHalf = e.clientX >= (rect.left + rect.width / 2)

    let linePos = 0
    try {
      if (parentLine) {
        linePos = view.posAtDOM(parentLine)
      } else {
        const coords = view.posAtCoords({ x: Math.max(0, rect.left - 5), y: rect.top + (rect.height / 2) })
        linePos = coords?.pos ?? 0
      }
    } catch {
      linePos = 0
    }

    const line = view.state.doc.lineAt(linePos)
    const lineText = line.text

    let linkFrom = line.from
    let linkTo = line.to

    try {
      if (wikilink.classList.contains('cm-atomic-wiki-link-hidden-syntax')) {
        const domPos = view.posAtDOM(wikilink)
        if (domPos >= line.from && domPos <= line.to) {
          const offsetInLine = domPos - line.from
          const remaining = lineText.slice(offsetInLine)
          const m = remaining.match(/^\[\[(.*?)\]\]/)
          if (m) {
            linkFrom = domPos
            linkTo = domPos + m[0].length
          }
        }
      }
    } catch {}

    if (linkTo === line.to && linkFrom === line.from) {
      const linksInLine = parentLine
        ? Array.from(parentLine.querySelectorAll('.cm-atomic-wiki-link, .cm-atomic-wikilink-wrap, .cm-atomic-wiki-link-hidden-syntax'))
        : [wikilink]
      const linkIndex = linksInLine.indexOf(wikilink)

      const regex = /\[\[(.*?)\]\]/g
      let match
      let count = 0

      while ((match = regex.exec(lineText)) !== null) {
        if (count === linkIndex || linkIndex === -1) {
          linkFrom = line.from + match.index
          linkTo = linkFrom + match[0].length
          break
        }
        count++
      }
    }

    const targetPos = isRightHalf ? linkTo : linkFrom

    safeDispatch(view, {
      selection: { anchor: targetPos, head: targetPos },
      userEvent: 'select'
    })
    view.focus()
    return true
  }
})
```

---

## 5. Rules to Remember
1. **Never patch `node_modules` directly.**
2. **Avoid negative `letter-spacing`** on hidden text elements (causes overlapping ghost characters).
3. **Call `preventDefault()` and `stopPropagation()`** when custom caret handlers resolve positions for point widgets so CodeMirror's `basicMouseSelection` does not run.
4. **Check the parent `.cm-line`** in target matching so boundary clicks are caught too.

---

# Vite PostCSS HMR Crash (`[postcss] postcss-import: Unexpected }`)

## 1. Symptom & Error Signature
During Vite hot module replacement (HMR), the dev server throws an error overlay:
```text
client:892 [vite] Internal Server Error
[postcss] postcss-import: B:\electron\lumina\src\renderer\src\features\canvas\css\canvas-studio.css:546:1: Unexpected }
    at Input.error (
```
Refreshing clears it temporarily, but it comes back on later edits.

## 2. Root Cause
- Large stylesheets that pull in sub-stylesheets via `@import` rules (such as `@import './css/canvas-studio.css';`) go through Vite's `postcss-import` plugin.
- During rapid file saves, `postcss-import` can read a target CSS file mid-flush or race with Vite's cache invalidation, hitting an apparent unmatched brace (`Unexpected }`).

## 3. Resolution
- **Avoid `@import` chains inside CSS files.**
- Import each modular CSS file directly in the React entry component as standard ES module imports:
  ```typescript
  import './css/canvas-base.css'
  import './css/canvas-studio.css'
  import './css/canvas-minimap.css'
  import './css/canvas-toolbar.css'
  import './css/canvas-nodes.css'
  import './css/canvas-connectors.css'
  import './css/canvas-drawing.css'
  ```
- Vite processes direct `.css` ES imports independently without `postcss-import`, avoiding cache collisions and false syntax errors during HMR.
