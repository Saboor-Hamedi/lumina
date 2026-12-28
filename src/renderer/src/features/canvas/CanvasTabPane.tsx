/**
 * ============================================================================
 * Lumina Canvas Tab Pane (CanvasTabPane)
 * ============================================================================
 * Integrates LuminaDrawWorkspace into Lumina's tabbed workspace with the EXACT
 * same silent auto-save semantics as Markdown notes (zero "Save & Close" modal,
 * instant synchronous initial scene hydration, and live AI/MCP update sync).
 * ============================================================================
 */

import React, { useMemo, useRef, useCallback, useEffect } from 'react'
import { LuminaDrawWorkspace } from '../lumina-draw'
import { normalizeCanvasContentToLuminaDraw } from '../lumina-draw/engine/legacyCanvasAdapter'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { clearCanvasPreview, publishCanvasPreview } from './canvasLivePreview'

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

  // Track every JSON payload we wrote recently so out-of-order auto-save echoes
  // or disk-watcher round-trips NEVER trigger a false "external reload" (which would
  // revert shapes and fire zoomToFit mid-editing).
  const lastSavedJsonRef = useRef<string>(snippet.code ?? '')
  const recentSelfSavesRef = useRef<Set<string>>(new Set([(snippet.code ?? '').trim()]))
  const prevSnippetIdRef = useRef<string>(snippet.id)
  const externalVersionRef = useRef<number>(0)
  const lastSeenRawRef = useRef<string>(snippet.code ?? '')
  const inFlightSavesRef = useRef<number>(0)
  const latestQueuedJsonRef = useRef<string | null>(null)
  const isFlushingQueueRef = useRef<boolean>(false)

  const handlePreview = useCallback((content: string) => {
    const id = snippetRef.current.id
    if (content === lastSavedJsonRef.current && !isFlushingQueueRef.current) {
      clearCanvasPreview(id)
    } else {
      publishCanvasPreview(id, content)
    }
  }, [])
  useEffect(() => {
    const id = snippet.id
    return () => clearCanvasPreview(id)
  }, [snippet.id])

  if (prevSnippetIdRef.current !== snippet.id) {
    prevSnippetIdRef.current = snippet.id
    lastSavedJsonRef.current = snippet.code ?? ''
    lastSeenRawRef.current = snippet.code ?? ''
    recentSelfSavesRef.current = new Set([(snippet.code ?? '').trim()])
    externalVersionRef.current = 0
    inFlightSavesRef.current = 0
    latestQueuedJsonRef.current = null
    isFlushingQueueRef.current = false
  }

  // Initial content computed once per mounted canvas tab (synchronous — zero flash!)
  const initialContent = useMemo(
    () => normalizeCanvasContentToLuminaDraw(snippet.code),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snippet.id]
  )

  // Detect ONLY genuine external updates (e.g., AI Agent or MCP server writing to an open canvas)
  const { externalSceneVersion, externalContent } = useMemo(() => {
    const rawCode = snippet.code ?? ''
    const trimmed = rawCode.trim()
    if (rawCode !== lastSeenRawRef.current) {
      lastSeenRawRef.current = rawCode
      const isOwnEcho =
        rawCode === lastSavedJsonRef.current ||
        recentSelfSavesRef.current.has(trimmed) ||
        inFlightSavesRef.current > 0
      if (!isOwnEcho) {
        lastSavedJsonRef.current = rawCode
        recentSelfSavesRef.current.add(trimmed)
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

      // Record BEFORE awaiting so any store/watcher echo is recognized as our own write
      lastSavedJsonRef.current = serializedJson
      lastSeenRawRef.current = serializedJson
      const trimmed = serializedJson.trim()
      recentSelfSavesRef.current.add(trimmed)
      if (recentSelfSavesRef.current.size > 32) {
        const oldest = recentSelfSavesRef.current.values().next().value
        if (oldest !== undefined) recentSelfSavesRef.current.delete(oldest)
      }

      // Coalesce rapid edits into strictly sequential writes so an earlier slow save
      // can NEVER overwrite or echo back after a newer save.
      latestQueuedJsonRef.current = serializedJson
      if (isFlushingQueueRef.current) return
      isFlushingQueueRef.current = true
      inFlightSavesRef.current += 1

      try {
        while (latestQueuedJsonRef.current !== null) {
          const payloadToWrite = latestQueuedJsonRef.current
          latestQueuedJsonRef.current = null
          const activeCur = snippetRef.current
          await onSave({
            ...activeCur,
            code: payloadToWrite,
            timestamp: Date.now()
          })
          clearCanvasPreview(activeCur.id, payloadToWrite)
        }
        useWorkspaceStore.getState().setDirty?.(snippetRef.current.id, false)
      } catch (err) {
        console.error('[CanvasTabPane] Error auto-saving canvas:', err)
      } finally {
        inFlightSavesRef.current = Math.max(0, inFlightSavesRef.current - 1)
        isFlushingQueueRef.current = false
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
        onPreviewContent={handlePreview}
      />
    </div>
  )
})

CanvasTabPane.displayName = 'CanvasTabPane'

export default CanvasTabPane
