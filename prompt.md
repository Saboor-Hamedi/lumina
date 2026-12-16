Upgrade our existing Lumina Canvas (`src/lumina-draw/`) and desktop shell (`src/App.tsx`, `src/services/appSettingsStore.ts`) with the following polish, rendering, UX, and persistence improvements. Keep our existing local-first Tauri architecture and OS app-data `settings.json` persistence (never use `localStorage` for user settings).

### 1. Canvas Grid: 2 Grid Modes (`Dots`, `Lines`) + `Clean` (No Grid), Persisted in `settings.json`

- Narrow `GridStyleMode` in `src/lumina-draw/types/draw.ts` to `'dots' | 'lines'` (remove `'blueprint'` from active cycling; in `parseSceneJson`, map legacy `'blueprint'` to `'lines'` so older saved files still open cleanly).
- Add `drawGridMode: 'dots' | 'lines' | 'clean'` (default `'dots'`) to `src/services/appSettingsStore.ts` (`AppSettingsPayload`, `StoredSettingsFile`, `DEFAULT_STORED`, `getAppSettings`, and `updateAppSettings`).
- In `LuminaDrawWorkspace.tsx`:
  - On mount, hydrate `drawGridMode` from `GET /api/settings` (`'clean'` -> `gridEnabled = false`; `'dots' | 'lines'` -> `gridEnabled = true, gridStyle = mode`).
  - Cycle grid mode strictly as `Dots -> Lines -> Clean -> Dots` and immediately persist via `PATCH /api/settings` with `{ drawGridMode: nextMode }`.
  - Do not let loading/importing a vault scene overwrite the user's saved `settings.json` `drawGridMode`.
- Update grid labels in `DrawActionsBar.tsx` and `DrawCommandPalette.tsx` to `Dots`, `Lines`, and `Clean`.

### 2. True Full-Edge Zen Mode (Remove Titlebar)

- In `src/App.tsx`, conditionally hide `<Titlebar />` whenever `zenMode` is `true` (`{!zenMode && <Titlebar ... />}`) so the canvas fills 100% of the window edge-to-edge while the ghost top-right `Exit Zen` chip and global Zen shortcut remain active.

### 3. Deep Drawing Engine & Visual Polish

- **Canvas Surface & Adaptive Grid (`src/lumina-draw/engine/canvasOverlays.ts`)**:
  - Use refined `#0f1219` (dark) / `#f9fafc` (light) surface tones (also match in `LuminaDrawWorkspace.tsx` container and PNG/SVG export backgrounds).
  - Add adaptive multi-scale grid pitch (`while (step * camera.zoom < 14) step *= 2`) with smooth density fade, batched minor + major (`5x`) dots/lines, and a subtle origin crosshair at scene `(0, 0)`.
- **Shape, Connector & Ink Rendering (`src/lumina-draw/engine/roughRenderer.ts` & `inkSmoothing.ts`)**:
  - **Rounded Decision Diamonds**: When `el.roundness === 'round'`, draw diamonds with smooth quadratic corner fillets (`cornerFrac = 0.14`) instead of sharp points.
  - **Rounded Elbow Connectors**: Add `traceRoundedPolyline(ctx, pts, maxRadius)` (quadratic corner fillets with `r = Math.min(maxRadius, len1 * 0.42, len2 * 0.42)`, radius `14` clean / `12` organic) for elbow/polyline connectors when `roundness !== 'sharp'`.
  - **Tip-Compensated Triangle Arrowheads**: Pull back the connector shaft by `Math.max(4, strokeWidth * 1.45)` when `startArrowhead === 'triangle'` or `endArrowhead === 'triangle'` so round stroke caps never poke past sharp tips.
  - **Subtle Elevation on Clean Shapes**: When `roughness === 0` on solid/tinted fills, apply a soft ambient drop shadow.
  - **Calligraphic Ink Smoothing (`inkSmoothing.ts`)**: Streamline freedraw strokes, subdivide fast-mouse spans with quadratic midpoints, blend normals on sharp hairpin turns to avoid ribbon twisting, and cap both ends with semicircular caps.
  - **Toolbar Micro-Polish (`DrawToolbar.tsx`)**: Refine glass elevation shadow, `ring-1 ring-inset ring-white/20` on the active tool, and tactile `active:scale-[0.94]` press feedback.

### 4. Full SVG Export Parity (`src/lumina-draw/engine/exportScene.ts`)

- Upgrade `exportToSvgString` to match the canvas renderer:
  - Emit rounded `<path>` curves for diamonds with `roundness === 'round'`.
  - Export freedraw strokes as filled calligraphic ribbon `<path>` elements via `buildInkRibbonOutline` (quadratic midpoint curve path).
  - Export elbow/polyline connectors with rounded quadratic bends (`radius = 14` when `roundness !== 'sharp'`).
  - Support both `startArrowhead` and `endArrowhead` (`arrow`, `triangle`, `dot`, `none`) with triangle shaft pullback.
  - Render connector label pill backgrounds with a crisp `1px` hairline stroke border.

### 5. Smooth Animated Camera Transitions (`src/lumina-draw/hooks/useCanvasViewport.ts`)

- Add a shared `animateCameraTo(targetCam, durationMs)` helper using cubic ease-out (`1 - (1 - t)^3`) that respects `prefers-reduced-motion: reduce` and cancels immediately on manual pan or wheel zoom.
- Use `animateCameraTo` for `zoomByFactor` (~150ms), `resetZoom` (~180ms), `centerOnPoint` (~190ms), `zoomToFit` (~210ms), and `animateToBounds` (~400ms).

### 6. Floating Selection Mini-Toolbar (`src/lumina-draw/components/DrawSelectionMiniBar.tsx`)

- Create a compact contextual floating bar anchored centered above the selected element(s) bounding box (auto-flipping below if near the top toolbar and clamped within canvas viewport bounds).
- Hide during presentation mode, active drag/resize (`interaction.isInteracting`), text editing, or open context menu.
- Include: 5 quick theme-aware stroke color swatches, contextual connector routing toggle (Elbow/Curved) or shape corner toggle (Rounded/Sharp), Duplicate (`Ctrl+D`), Bring to Front (`Ctrl+]`), Lock/Unlock (`Ctrl+Shift+L`), Inspector toggle (`I`), and Delete (`Del`).

### 7. Cross-Board / Cross-Vault Copy-Paste & Auto-Save Flush Guard

- **Cross-Vault Clipboard (`useDrawKeyboard.ts` + `LuminaDrawWorkspace.tsx`)**:
  - Share a module-level clipboard AND serialize/deserialize a prefixed payload (`__LUMINA_DRAW_CLIPBOARD_V1__:`) via the system clipboard on `Ctrl+C` / `paste` so copying a subgraph in one board or vault file and pasting into another preserves internal connector bindings and groups.
  - Handle `paste` in `LuminaDrawWorkspace.tsx` with priority: external clipboard images first, then `__LUMINA_DRAW_CLIPBOARD_V1__:` payload, then shared in-memory clipboard fallback (plus a short `Ctrl+V` keydown fallback if a non-editable canvas doesn't dispatch a native `paste` event).
- **Zero-Loss Auto-Save Flush on Vault Switch (`App.tsx` + `LuminaDrawWorkspace.tsx`)**:
  - Pass a `flushVaultSaveRef` from `App.tsx` to `LuminaDrawWorkspace.tsx` that tracks pending debounced autosave edits (`pendingVaultDirtyRef` + `autosaveTimerRef`) and immediately flushes them to disk.
  - Await that flush before opening another vault file, creating a new vault drawing, importing an Excalidraw file, or switching the vault root directory.

### Verification

- Add unit tests in `src/lumina-draw/__tests__/whiteboard.test.ts` verifying SVG export parity (rounded diamond, rounded elbow bends, dot/triangle arrowheads, ink ribbons) and cross-vault clipboard + legacy `'blueprint'` migration.
- Run TypeScript check (`tsc --noEmit`), build, and `node --import tsx --test src/lumina-draw/__tests__/whiteboard.test.ts` to verify everything passes with zero errors.
