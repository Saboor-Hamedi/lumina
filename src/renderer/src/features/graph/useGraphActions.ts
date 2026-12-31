/**
 * useGraphActions.ts
 *
 * Encapsulates workspace-mutating and navigation actions for the Knowledge Graph:
 * - Workspace-scoped camera landmarks (`app_config.json`) with unmount timer cleanup
 * - Instant ghost-to-note creation with backlinks and double-click deduplication
 * - Suggested semantic bridges with one-click `[[wikilink]]` insertion & in-flight guard
 *
 * Keeps `Graph.tsx` well under the 700-line project standard.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { findSuggestedBridges, type SuggestedBridge } from './utils/graphBuilder'
import {
  captureCurrentLandmark,
  loadGraphLandmarks,
  saveGraphLandmarks,
  type GraphLandmark
} from './utils/graphLandmarks'

export interface UseGraphActionsParams {
  graphRef: React.MutableRefObject<any>
  is3DMode: boolean
  isOpen: boolean
  snippets: any[]
  rawGraphData: { nodes: any[]; links: any[] }
  embeddingsCache: any
  onNavigate?: (snippet: any) => void
  updateSetting: (key: string, value: any) => void
}

export function useGraphActions({
  graphRef,
  is3DMode,
  isOpen,
  snippets,
  rawGraphData,
  embeddingsCache,
  onNavigate,
  updateSetting
}: UseGraphActionsParams) {
  const [landmarks, setLandmarks] = useState<GraphLandmark[]>([])
  const creatingGhostsRef = useRef<Set<string>>(new Set())
  const connectingBridgesRef = useRef<Set<string>>(new Set())
  const landmarkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadGraphLandmarks().then((loaded) => {
      if (!cancelled) setLandmarks(loaded)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    return () => {
      if (landmarkTimerRef.current) {
        clearTimeout(landmarkTimerRef.current)
        landmarkTimerRef.current = null
      }
    }
  }, [])

  const handleSaveLandmark = useCallback(
    (name: string) => {
      const lm = captureCurrentLandmark(graphRef.current, is3DMode, name)
      if (!lm) return
      setLandmarks((prev) => {
        const next = [lm, ...prev].slice(0, 12)
        void saveGraphLandmarks(next)
        return next
      })
    },
    [graphRef, is3DMode]
  )

  const handleJumpLandmark = useCallback(
    (lm: GraphLandmark) => {
      if (!lm) return
      const targetIs3D = lm.mode === '3d'
      const applyView = () => {
        const fg = graphRef.current
        if (!fg) return
        if (targetIs3D && lm.view3d && fg.cameraPosition) {
          fg.cameraPosition(
            { x: lm.view3d.x, y: lm.view3d.y, z: lm.view3d.z },
            { x: lm.view3d.targetX, y: lm.view3d.targetY, z: lm.view3d.targetZ },
            600
          )
        } else if (!targetIs3D && lm.view2d) {
          fg.centerAt?.(lm.view2d.x, lm.view2d.y, 500)
          fg.zoom?.(lm.view2d.zoom, 500)
        }
      }

      if (targetIs3D !== is3DMode) {
        if (landmarkTimerRef.current) clearTimeout(landmarkTimerRef.current)
        updateSetting('graph3DMode', targetIs3D)
        landmarkTimerRef.current = setTimeout(() => {
          landmarkTimerRef.current = null
          applyView()
        }, 450)
      } else {
        applyView()
      }
    },
    [graphRef, is3DMode, updateSetting]
  )

  const handleDeleteLandmark = useCallback((id: string) => {
    setLandmarks((prev) => {
      const next = prev.filter((lm) => lm.id !== id)
      void saveGraphLandmarks(next)
      return next
    })
  }, [])

  const handleCreateNoteFromGhost = useCallback(
    async (ghostTitle: string) => {
      const cleanTitle = String(ghostTitle || '').trim()
      if (!cleanTitle) return
      const key = cleanTitle.toLowerCase()
      if (creatingGhostsRef.current.has(key)) return

      const existing = snippets.find(
        (sn) => String(sn.title || '').trim().toLowerCase() === key
      )
      if (existing) {
        onNavigate?.(existing)
        return
      }

      // Collect every real note referencing this ghost so the new note starts connected
      const backlinks = new Set<string>()
      for (const l of rawGraphData.links) {
        const s = typeof l.source === 'object' ? l.source.id : l.source
        const t = typeof l.target === 'object' ? l.target.id : l.target
        if (t === cleanTitle && s && s !== cleanTitle) backlinks.add(String(s))
        else if (s === cleanTitle && t && t !== cleanTitle) backlinks.add(String(t))
      }

      const backlinkBlock =
        backlinks.size > 0
          ? `\n## Referenced by\n${Array.from(backlinks)
              .sort((a, b) => a.localeCompare(b))
              .map((title) => `- [[${title}]]`)
              .join('\n')}\n`
          : ''

      const newId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `note-${crypto.randomUUID()}`
          : `note-${Date.now().toString(36)}`
      const nowIso = new Date().toISOString()

      creatingGhostsRef.current.add(key)
      try {
        const saved = await useWorkspaceStore.getState().saveNote({
          id: newId,
          title: cleanTitle,
          code: `# ${cleanTitle}\n${backlinkBlock}`,
          tags: '',
          timestamp: Date.now(),
          createdAt: nowIso
        })
        if (saved && onNavigate) onNavigate(saved)
      } catch (err) {
        console.error('[Graph] Failed to create note from ghost node:', err)
      } finally {
        creatingGhostsRef.current.delete(key)
      }
    },
    [onNavigate, rawGraphData.links, snippets]
  )

  const suggestedBridges = useMemo(() => {
    if (isOpen === false) return []
    return findSuggestedBridges(rawGraphData.nodes, rawGraphData.links, embeddingsCache, 5, 0.72)
  }, [embeddingsCache, isOpen, rawGraphData.links, rawGraphData.nodes])

  const handleConnectBridge = useCallback(
    async (bridge: SuggestedBridge) => {
      const bridgeKey = `${bridge.sourceSnippetId}|${bridge.targetSnippetId}`
      if (connectingBridgesRef.current.has(bridgeKey)) return
      const sourceNote = snippets.find((sn) => sn.id === bridge.sourceSnippetId)
      if (!sourceNote) return
      const existingCode = String(sourceNote.code || '')
      const targetWiki = `[[${bridge.targetTitle}]]`
      if (existingCode.includes(targetWiki)) return
      const suffix = existingCode.endsWith('\n') ? '' : '\n'

      connectingBridgesRef.current.add(bridgeKey)
      try {
        await useWorkspaceStore.getState().saveNote({
          ...sourceNote,
          code: `${existingCode}${suffix}\nSee also: ${targetWiki}\n`,
          timestamp: Date.now()
        })
      } catch (err) {
        console.error('[Graph] Failed to insert suggested bridge link:', err)
      } finally {
        connectingBridgesRef.current.delete(bridgeKey)
      }
    },
    [snippets]
  )

  return {
    landmarks,
    handleSaveLandmark,
    handleJumpLandmark,
    handleDeleteLandmark,
    handleCreateNoteFromGhost,
    suggestedBridges,
    handleConnectBridge
  }
}
