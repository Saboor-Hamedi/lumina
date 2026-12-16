/**
 * ============================================================================
 * Lumina Canvas Tab Pane (CanvasTabPane)
 * ============================================================================
 * Integrates LuminaDrawWorkspace into Lumina's tabbed workspace with the EXACT
 * same silent auto-save semantics as Markdown notes (zero "Save & Close" modal,
 * instant synchronous initial scene hydration, and live AI/MCP update sync).
 * ============================================================================
 */

import React, { useMemo, useRef, useCallback } from 'react'
import { LuminaDrawWorkspace } from '../lumina-draw'
import { normalizeCanvasContentToLuminaDraw } from '../lumina-draw/engine/legacyCanvasAdapter'
import { useWorkspaceStore } from '../../core/store/workspaceStore'

export interface CanvasTabPaneProps {
  snippet: {
    id: string
    title: string
    code?: string
    fileName?: string
    folderId?: string
    timestamp?: number
    [key: string]: any
  }
  onSave?: (snippet: any) => Promise<any>
  isSelected?: boolean
}

export const CanvasTabPane: React.FC<CanvasTabPaneProps> = React.memo(({
  snippet,
  onSave,
  isSelected = true
}) => {
  const snippetRef = useRef(snippet)
  snippetRef.current = snippet

  // Track last JSON we wrote so our own auto-save echo never triggers an external reload
  const lastSavedJsonRef = useRef<string>(snippet.code ?? '')
  const prevSnippetIdRef = useRef<string>(snippet.id)
  const externalVersionRef = useRef<number>(0)
  const lastSeenRawRef = useRef<string>(snippet.code ?? '')

  if (prevSnippetIdRef.current !== snippet.id) {
    prevSnippetIdRef.current = snippet.id
    lastSavedJsonRef.current = snippet.code ?? ''
    lastSeenRawRef.current = snippet.code ?? ''
    externalVersionRef.current = 0
  }

  // Initial content computed once per mounted canvas tab (synchronous — zero flash!)
  const initialContent = useMemo(
    () => normalizeCanvasContentToLuminaDraw(snippet.code),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snippet.id]
  )

  // Detect external updates (e.g., AI Agent or MCP server writing to an already-open canvas)
  const { externalSceneVersion, externalContent } = useMemo(() => {
    const rawCode = snippet.code ?? ''
    if (rawCode !== lastSeenRawRef.current) {
      lastSeenRawRef.current = rawCode
      if (rawCode !== lastSavedJsonRef.current) {
        lastSavedJsonRef.current = rawCode
        externalVersionRef.current += 1
        return {
          externalSceneVersion: externalVersionRef.current,
          externalContent: normalizeCanvasContentToLuminaDraw(rawCode)
        }
      }
    }
    return {
      externalSceneVersion: externalVersionRef.current,
      externalContent: undefined
    }
  }, [snippet.code])

  const handleSaveContent = useCallback(
    async (serializedJson: string) => {
      if (!onSave) return
      const cur = snippetRef.current
      const wsState = useWorkspaceStore.getState() as any
      const storeNotes: any[] = wsState.notes || wsState.snippets || []
      const isStillInStore =
        storeNotes.length > 0 && storeNotes.some((n) => n.id === cur.id)
      if (!isStillInStore) return

      if (serializedJson === lastSavedJsonRef.current) {
        wsState.setDirty?.(cur.id, false)
        return
      }

      // Record before awaiting so the store echo from onSave is recognized as our own write
      lastSavedJsonRef.current = serializedJson
      lastSeenRawRef.current = serializedJson

      try {
        await onSave({
          ...cur,
          code: serializedJson,
          timestamp: Date.now()
        })
        useWorkspaceStore.getState().setDirty?.(cur.id, false)
      } catch (err) {
        console.error('[CanvasTabPane] Error auto-saving canvas:', err)
      }
    },
    [onSave]
  )

  const displayTitle = (snippet.title || 'Untitled Canvas').replace(/\.canvas$/i, '')

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        display: isSelected ? 'block' : 'none'
      }}
    >
      <LuminaDrawWorkspace
        key={snippet.id}
        title={displayTitle}
        isActive={isSelected}
        initialContent={initialContent}
        externalSceneVersion={externalSceneVersion}
        externalContent={externalContent}
        onSaveContent={handleSaveContent}
      />
    </div>
  )
})

CanvasTabPane.displayName = 'CanvasTabPane'

export default CanvasTabPane
