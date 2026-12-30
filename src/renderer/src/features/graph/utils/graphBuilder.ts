/**
 * graphBuilder.ts
 *
 * Project Structure Standard:
 *   features/<Feature>/utils/ — Feature-scoped TypeScript utilities & helpers (.ts)
 *   features/<Feature>/css/   — Feature-scoped stylesheets (.css)
 *   core/utils/               — Strictly cross-feature shared utilities only
 *   Rule: Keep every file under 700 lines; split into focused sibling modules if larger.
 */
import { normalizeWikilinkTarget } from '../../../core/i18n'

export type GraphNodeGroup = 'note' | 'ghost' | 'tag' | 'mention'

export interface GraphNode {
  id: string
  group: GraphNodeGroup
  val: number
  snippetId?: string
  label?: string
  primaryTag?: string
  folder?: string
  timestamp?: number
  ageFactor?: number
  linkCount?: number
  pageRank?: number
  clusterId?: number
  clusterColor?: string
  clusterLabel?: string
  timeNorm?: number
  timelapseOrder?: number
  x?: number
  y?: number
  z?: number
  fx?: number
  fy?: number
  fz?: number
}

export interface GraphLink {
  source: string | GraphNode
  target: string | GraphNode
  value: number
  type?: string
}

export interface GraphSnippetInput {
  id?: string
  title?: string
  code?: string
  folderId?: string
  tags?: string | string[] | null
}

export type BuildGraphOptions = Record<string, unknown>

export interface GraphData {
  nodes: GraphNode[]
  links: GraphLink[]
}

export type EmbeddingsCache = Record<string, ArrayLike<number>>

export interface SuggestedBridge {
  sourceId: string
  sourceSnippetId: string
  sourceTitle: string
  targetId: string
  targetSnippetId: string
  targetTitle: string
  score: number
}

export const buildGraphData = (
  snippets: GraphSnippetInput[] | null | undefined,
  _options: BuildGraphOptions = {}
): GraphData => {
  const safeSnippets = Array.isArray(snippets) ? snippets : []
  const nodes: GraphNode[] = []
  const links: GraphLink[] = []
  const nodeMap = new Map<string, GraphNode>()
  const nodeMapLower = new Map<string, GraphNode>() // Optimization for O(1) normalized canonical lookups
  const snippetNodeId = new Map<number, string>()

  // 1. Create Nodes (Existing Notes) — preserve title as ID when unique, disambiguate duplicates
  safeSnippets.forEach((snippet, idx) => {
    const baseTitle = snippet.title || 'Untitled'
    let id = baseTitle
    if (nodeMap.has(id)) {
      const qualifier = snippet.folderId
        ? String(snippet.folderId).split('/').filter(Boolean).pop()
        : snippet.id
          ? String(snippet.id).slice(-4)
          : String(idx + 1)
      id = `${baseTitle} (${qualifier || idx + 1})`
      let suffix = 2
      while (nodeMap.has(id)) {
        id = `${baseTitle} (${qualifier || idx + 1}-${suffix++})`
      }
    }
    const node: GraphNode = { id, group: 'note', val: 1, snippetId: snippet.id, label: baseTitle }
    nodeMap.set(id, node)
    const normKey = normalizeWikilinkTarget(baseTitle)
    if (!nodeMapLower.has(normKey)) {
      nodeMapLower.set(normKey, node)
    }
    snippetNodeId.set(idx, id)
    nodes.push(node)
  })

  // Track edge keys so duplicate mentions in one note don't inflate mass or stack curves
  const seenLinks = new Set<string>()
  const pushUniqueLink = (source: string, target: string, value: number) => {
    if (!source || !target || source === target) return
    const key = `${source}|${target}`
    if (seenLinks.has(key)) return
    seenLinks.add(key)
    links.push({ source, target, value })
  }

  // 2. Parse Links
  safeSnippets.forEach((snippet, idx) => {
    const sourceId = snippetNodeId.get(idx) || snippet.title || 'Untitled'
    let code = snippet.code || ''

    // Remove code blocks and inline code so bash syntax like [[ $dir ]] isn't parsed as a wikilink
    code = code.replace(/```[\s\S]*?```/g, '')
    code = code.replace(/`[^`]+`/g, '')
    const wikiRegex = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g

    let match: RegExpExecArray | null
    while ((match = wikiRegex.exec(code)) !== null) {
      const targetTitle = match[1].trim()
      if (!targetTitle) continue
      const targetKey = normalizeWikilinkTarget(targetTitle)

      // If target doesn't exist as a node yet (Ghost Node), create it
      // but mark it as 'ghost' (not a real file yet)
      let targetNode = nodeMapLower.get(targetKey)

      if (!targetNode) {
        // Create a ghost node
        const ghostId = targetTitle // Use the casing from the link
        if (!nodeMapLower.has(targetKey)) {
          const ghostNode: GraphNode = { id: ghostId, group: 'ghost', val: 0.5 }
          nodeMap.set(ghostId, ghostNode)
          nodeMapLower.set(targetKey, ghostNode)
          nodes.push(ghostNode)
        }
        targetNode = nodeMapLower.get(targetKey)!
      }

      // Create Link (deduplicated, no self-loops)
      pushUniqueLink(sourceId, targetNode.id, 1)
    }

    const ensureEntityNode = (rawId: string, group: 'tag' | 'mention'): GraphNode => {
      const lowerKey = rawId.toLowerCase()
      const existing = nodeMapLower.get(lowerKey)
      if (existing) return existing
      const entityNode: GraphNode = { id: rawId, group, val: 1, label: rawId }
      nodeMap.set(rawId, entityNode)
      nodeMapLower.set(lowerKey, entityNode)
      nodes.push(entityNode)
      return entityNode
    }

    // 2.5 Parse Metadata Tags (from snippet.tags)
    if (snippet.tags) {
      const rawTags: unknown[] = Array.isArray(snippet.tags)
        ? snippet.tags
        : typeof snippet.tags === 'string'
          ? snippet.tags.split(',')
          : []
      const tags = rawTags.map((t) => String(t).trim()).filter(Boolean)
      tags.forEach((tag) => {
        const tagId = tag.startsWith('#') ? tag : `#${tag}` // Prefix with hash
        const tagNode = ensureEntityNode(tagId, 'tag')
        pushUniqueLink(sourceId, tagNode.id, 0.5)
      })
    }

    // 2.6 Parse Inline Tags (#tag) and Mentions (@mention)
    const tagRegex = /(?:^|\s)(#[\w-]+)/g
    const mentionRegex = /(?:^|\s)(@[\w-]+)/g

    let inlineMatch: RegExpExecArray | null
    while ((inlineMatch = tagRegex.exec(code)) !== null) {
      const tagNode = ensureEntityNode(inlineMatch[1], 'tag')
      pushUniqueLink(sourceId, tagNode.id, 0.5)
    }

    while ((inlineMatch = mentionRegex.exec(code)) !== null) {
      const mentionNode = ensureEntityNode(inlineMatch[1], 'mention')
      pushUniqueLink(sourceId, mentionNode.id, 0.5)
    }
  })

  // 3. Calculate "Mass" (Centrality) — capped to prevent hub nodes from becoming huge
  links.forEach((link) => {
    const sourceKey = typeof link.source === 'string' ? link.source : link.source.id
    const targetKey = typeof link.target === 'string' ? link.target : link.target.id
    const source = nodeMap.get(sourceKey)
    const target = nodeMap.get(targetKey)
    if (source) source.val += 0.5
    if (target) target.val += 0.5
  })

  // Hard cap: no node can exceed val 8 — keeps the visual size reasonable
  nodes.forEach((n) => {
    if (n.val > 8) n.val = 8
  })

  // Sort nodes by mass so larger nodes render on top of smaller ones
  nodes.sort((a, b) => a.val - b.val)

  return { nodes, links }
}

export const buildSemanticLinks = (
  nodes: GraphNode[],
  links: GraphLink[],
  _snippets: GraphSnippetInput[] | null | undefined,
  embeddingsCache: EmbeddingsCache | null | undefined
): GraphLink[] => {
  if (
    !embeddingsCache ||
    typeof embeddingsCache !== 'object' ||
    Object.keys(embeddingsCache).length === 0
  ) {
    return []
  }

  const semanticLinks: GraphLink[] = []
  const THRESHOLD = 0.82

  const realNodes = nodes.filter((n) => n.group === 'note')

  // 1. Pre-normalize embeddings into highly optimized Float32Arrays
  // This completely eliminates square roots, divisions, and array allocations in the O(N^2) loop
  const normalizedCache = new Map<string, Float32Array>()
  for (let i = 0; i < realNodes.length; i++) {
    const snipId = realNodes[i].snippetId
    if (snipId && embeddingsCache[snipId]) {
      const vec = embeddingsCache[snipId]
      let magSq = 0
      for (let k = 0; k < vec.length; k++) magSq += vec[k] * vec[k]
      const mag = Math.sqrt(magSq)

      const normVec = new Float32Array(vec.length)
      if (mag > 0) {
        for (let k = 0; k < vec.length; k++) normVec[k] = vec[k] / mag
      }
      normalizedCache.set(realNodes[i].id, normVec)
    }
  }

  // 2. Pre-index existing links into a Set for O(1) lookups
  // Handles both string IDs and d3-force mutated GraphNode objects
  const linkSet = new Set<string>()
  for (let i = 0; i < links.length; i++) {
    const l = links[i]
    const s = typeof l.source === 'object' ? l.source.id : l.source
    const t = typeof l.target === 'object' ? l.target.id : l.target
    linkSet.add(`${s}|${t}`)
    linkSet.add(`${t}|${s}`)
  }

  // 3. Ultra-fast inner loop
  for (let i = 0; i < realNodes.length; i++) {
    const nodeA = realNodes[i]
    const vecA = normalizedCache.get(nodeA.id)
    if (!vecA) continue

    const vecLength = vecA.length

    for (let j = i + 1; j < realNodes.length; j++) {
      const nodeB = realNodes[j]
      const vecB = normalizedCache.get(nodeB.id)
      if (!vecB) continue

      // Bare-metal dot product using Float32Arrays (V8 compiles this down to extremely fast machine code)
      let score = 0
      for (let k = 0; k < vecLength; k++) {
        score += vecA[k] * vecB[k]
      }

      if (score > THRESHOLD) {
        if (!linkSet.has(`${nodeA.id}|${nodeB.id}`)) {
          semanticLinks.push({
            source: nodeA.id,
            target: nodeB.id,
            value: 0.2,
            type: 'semantic'
          })
        }
      }
    }
  }

  return semanticLinks
}

/**
 * Surfaces the top unlinked note pairs that are semantically similar,
 * ready for one-click `[[wikilink]]` insertion. Bounded to <= 400 embedded
 * notes so huge vaults never block the main thread.
 */
export const findSuggestedBridges = (
  nodes: GraphNode[],
  links: GraphLink[],
  embeddingsCache: EmbeddingsCache | null | undefined,
  limit = 5,
  threshold = 0.72
): SuggestedBridge[] => {
  if (
    !embeddingsCache ||
    typeof embeddingsCache !== 'object' ||
    Object.keys(embeddingsCache).length === 0
  ) {
    return []
  }

  const realNodes = nodes.filter((n) => n.group === 'note' && n.snippetId && embeddingsCache[n.snippetId])
  if (realNodes.length < 2 || realNodes.length > 400) return []

  const normalized = new Map<string, Float32Array>()
  for (let i = 0; i < realNodes.length; i++) {
    const snipId = realNodes[i].snippetId!
    const vec = embeddingsCache[snipId]
    if (!vec || vec.length === 0) continue
    let magSq = 0
    for (let k = 0; k < vec.length; k++) magSq += vec[k] * vec[k]
    const mag = Math.sqrt(magSq)
    if (mag === 0) continue
    const norm = new Float32Array(vec.length)
    for (let k = 0; k < vec.length; k++) norm[k] = vec[k] / mag
    normalized.set(realNodes[i].id, norm)
  }

  const linked = new Set<string>()
  for (let i = 0; i < links.length; i++) {
    const l = links[i]
    if (l.type === 'semantic') continue // Semantic-only pairs are still unlinked in Markdown!
    const s = typeof l.source === 'object' ? l.source.id : l.source
    const t = typeof l.target === 'object' ? l.target.id : l.target
    linked.add(`${s}|${t}`)
    linked.add(`${t}|${s}`)
  }

  const candidates: SuggestedBridge[] = []
  for (let i = 0; i < realNodes.length; i++) {
    const a = realNodes[i]
    const vecA = normalized.get(a.id)
    if (!vecA) continue
    for (let j = i + 1; j < realNodes.length; j++) {
      const b = realNodes[j]
      if (a.snippetId === b.snippetId) continue
      if (linked.has(`${a.id}|${b.id}`)) continue
      const vecB = normalized.get(b.id)
      if (!vecB || vecB.length !== vecA.length) continue
      let score = 0
      for (let k = 0; k < vecA.length; k++) score += vecA[k] * vecB[k]
      if (score >= threshold) {
        candidates.push({
          sourceId: a.id,
          sourceSnippetId: a.snippetId!,
          sourceTitle: a.label || a.id,
          targetId: b.id,
          targetSnippetId: b.snippetId!,
          targetTitle: b.label || b.id,
          score
        })
      }
    }
  }

  candidates.sort((x, y) => y.score - x.score)
  return candidates.slice(0, limit)
}
