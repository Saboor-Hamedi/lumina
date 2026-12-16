import { EditorView } from '@codemirror/view'

const PATCHED_FLAG = '__luminaSafePosAtCoordsPatched'

/**
 * Guards `@codemirror/view`'s `posAtCoords` / `posAndSideAtCoords` against an
 * upstream race in `InlineCoordsScan.scanTile` (`@codemirror/view` 6.39.x):
 * when an external write (such as an MCP note update or vault watcher reload)
 * replaces document content while a pointer/hover event queries coordinates,
 * `view.docView.lineAt(block.from, -2)` can momentarily return `null`, causing
 * `scanTile(null, offset)` to throw `Cannot read properties of null (reading 'length')`.
 *
 * Returning `null` (or `0` when `precise === false`) matches CodeMirror's contract
 * so callers cleanly skip the stale frame instead of throwing an uncaught runtime error.
 */
export function installSafeCodeMirrorCoordsGuard(): void {
  const proto = EditorView?.prototype as unknown as Record<string, unknown> | undefined
  if (!proto || proto[PATCHED_FLAG]) return
  proto[PATCHED_FLAG] = true

  const origPosAtCoords = proto.posAtCoords as
    | ((this: EditorView, coords: { x: number; y: number }, precise?: boolean) => number | null)
    | undefined
  if (typeof origPosAtCoords === 'function') {
    proto.posAtCoords = function (
      this: EditorView,
      coords: { x: number; y: number },
      precise?: boolean
    ): number | null {
      try {
        return origPosAtCoords.call(this, coords, precise)
      } catch (err) {
        if (err instanceof TypeError) {
          return precise === false ? 0 : null
        }
        throw err
      }
    }
  }

  const origPosAndSide = proto.posAndSideAtCoords as
    | ((
        this: EditorView,
        coords: { x: number; y: number },
        precise?: boolean
      ) => { pos: number; assoc: -1 | 1 } | null)
    | undefined
  if (typeof origPosAndSide === 'function') {
    proto.posAndSideAtCoords = function (
      this: EditorView,
      coords: { x: number; y: number },
      precise?: boolean
    ) {
      try {
        return origPosAndSide.call(this, coords, precise)
      } catch (err) {
        if (err instanceof TypeError) {
          return precise === false ? { pos: 0, assoc: 1 as const } : null
        }
        throw err
      }
    }
  }
}

installSafeCodeMirrorCoordsGuard()
