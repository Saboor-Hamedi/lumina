import {
  forceSimulation,
  forceManyBody,
  forceLink,
  forceCenter,
  forceCollide,
  forceX,
  forceY,
  Simulation
} from 'd3-force'

type LayoutMode = 'force' | 'cluster' | 'radial' | 'timeline'

let simulation: Simulation<any, any> | undefined
let nodes: any[] = []
let nodeById = new Map<string, any>()
let links: any[] = []
let positionsBuffer: Float32Array
let isBufferLocked = false
let currentLayoutMode: LayoutMode = 'force'
let currentSettings: { repelForce?: number; linkForce?: number; centerForce?: number } = {}

function applyLayoutForces(sim: Simulation<any, any>, mode: LayoutMode) {
  const nodeCount = nodes.length
  const baseCharge = nodeCount <= 8 ? -250 : -800
  const centerStrength = nodeCount <= 8 ? 0.15 : (currentSettings.centerForce ?? 0.05)

  if (mode === 'cluster') {
    // Compute distinct clusters and place their centroids on a clean ring
    const clusterIds = Array.from(new Set(nodes.map((n) => n.clusterId ?? 0)))
    const clusterCount = Math.max(1, clusterIds.length)
    const ringRadius = Math.min(520, Math.max(180, clusterCount * 52))
    const anchorMap = new Map<number, { x: number; y: number }>()
    clusterIds.forEach((cid, idx) => {
      const angle = (idx / clusterCount) * Math.PI * 2
      anchorMap.set(cid, {
        x: Math.cos(angle) * ringRadius,
        y: Math.sin(angle) * ringRadius
      })
    })

    ;(sim.force('charge') as any)?.strength(baseCharge * 0.75 * (currentSettings.repelForce ?? 1))
    sim.force('center', null)
    sim.force(
      'x',
      forceX((d: any) => anchorMap.get(d.clusterId ?? 0)?.x ?? 0).strength(0.24)
    )
    sim.force(
      'y',
      forceY((d: any) => anchorMap.get(d.clusterId ?? 0)?.y ?? 0).strength(0.24)
    )
    return
  }

  if (mode === 'radial') {
    // Concentric PageRank rings: top hubs in center, lower-rank nodes on outer orbits
    const maxRing = Math.min(580, Math.max(220, Math.sqrt(nodeCount) * 38))
    const ringTargets = new Map<string, { x: number; y: number }>()
    const sorted = [...nodes].sort((a, b) => (b.pageRank ?? 0) - (a.pageRank ?? 0))
    sorted.forEach((n, idx) => {
      const rank = typeof n.pageRank === 'number' ? n.pageRank : 1 - idx / Math.max(1, nodeCount)
      const radius = (1 - Math.min(1, Math.max(0, rank))) * maxRing
      const angle = idx * 2.399963229728653 // Golden angle for even angular distribution
      ringTargets.set(n.id, {
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius
      })
    })

    ;(sim.force('charge') as any)?.strength(baseCharge * 0.45 * (currentSettings.repelForce ?? 1))
    sim.force('center', null)
    sim.force(
      'x',
      forceX((d: any) => ringTargets.get(d.id)?.x ?? 0).strength(0.28)
    )
    sim.force(
      'y',
      forceY((d: any) => ringTargets.get(d.id)?.y ?? 0).strength(0.28)
    )
    return
  }

  if (mode === 'timeline') {
    // Chronological stream left -> right by normalized timestamp
    const spanX = Math.min(1200, Math.max(420, nodeCount * 14))
    ;(sim.force('charge') as any)?.strength(baseCharge * 0.4 * (currentSettings.repelForce ?? 1))
    sim.force('center', null)
    sim.force(
      'x',
      forceX((d: any) => ((d.timeNorm ?? 0.5) - 0.5) * spanX).strength(0.45)
    )
    sim.force('y', forceY(0).strength(0.08))
    return
  }

  // Default 'force' galaxy layout
  ;(sim.force('charge') as any)?.strength(baseCharge * (currentSettings.repelForce ?? 1))
  sim.force('center', forceCenter(0, 0))
  sim.force('x', forceX(0).strength(centerStrength))
  sim.force('y', forceY(0).strength(centerStrength))
}

self.onmessage = (e: MessageEvent) => {
  const { type, payload } = e.data

  if (type === 'INIT') {
    nodes = payload.nodes.map((n: any) => ({ ...n }))
    nodeById = new Map()
    for (let i = 0; i < nodes.length; i++) {
      nodeById.set(nodes[i].id, nodes[i])
    }
    links = payload.links.map((l: any) => ({
      source: typeof l.source === 'object' ? l.source.id : l.source,
      target: typeof l.target === 'object' ? l.target.id : l.target,
      value: typeof l.value === 'number' ? l.value : 1,
      type: l.type
    }))
    currentSettings = payload.settings || {}
    currentLayoutMode = (payload.layoutMode as LayoutMode) || 'force'

    if (simulation) simulation.stop()

    const nodeCount = nodes.length
    const baseCharge = nodeCount <= 8 ? -280 : -1100
    const centerStrength = nodeCount <= 8 ? 0.15 : (currentSettings.centerForce ?? 0.04)

    const alphaDecay = nodeCount > 1000 ? 0.08 : nodeCount > 300 ? 0.06 : 0.05

    simulation = forceSimulation(nodes)
      .force(
        'charge',
        forceManyBody()
          .strength(baseCharge * (currentSettings.repelForce ?? 1))
          .distanceMax(nodeCount > 1000 ? 850 : 1200)
      )
      .force(
        'link',
        forceLink(links)
          .id((d: any) => d.id)
          .distance((link: any) => (nodeCount <= 8 ? 72 : 48) + ((link.value ?? 1) * 14))
          .strength(0.08 * (currentSettings.linkForce ?? 1))
      )
      .force('collide', forceCollide().radius(22).iterations(1))
      .force('center', forceCenter(0, 0))
      .force('x', forceX(0).strength(centerStrength))
      .force('y', forceY(0).strength(centerStrength))
      .alphaDecay(alphaDecay)

    if (currentLayoutMode !== 'force') {
      applyLayoutForces(simulation, currentLayoutMode)
    }

    // Pre-warm off the main thread so the very first rendered frame is already settled
    const warmupTicks = nodeCount <= 300 ? 36 : nodeCount <= 1500 ? 18 : 6
    for (let t = 0; t < warmupTicks; t++) {
      simulation.tick()
    }

    positionsBuffer = new Float32Array(nodes.length * 2)
    isBufferLocked = false

    const emitPositions = () => {
      if (isBufferLocked) return
      isBufferLocked = true

      for (let i = 0; i < nodes.length; i++) {
        positionsBuffer[i * 2] = nodes[i].x || 0
        positionsBuffer[i * 2 + 1] = nodes[i].y || 0
      }

      ;(self.postMessage as any)({ type: 'TICK', positions: positionsBuffer }, [positionsBuffer.buffer])
    }

    // Send pre-warmed initial layout immediately
    emitPositions()

    simulation.on('tick', emitPositions)
  } else if (type === 'SET_LAYOUT') {
    if (!simulation) return
    currentLayoutMode = (payload?.layoutMode as LayoutMode) || 'force'
    // Release pinned coordinates when switching to a structured layout so nodes flow cleanly
    if (currentLayoutMode !== 'force') {
      nodes.forEach((n) => {
        n.fx = null
        n.fy = null
      })
    }
    applyLayoutForces(simulation, currentLayoutMode)
    simulation.alpha(1).restart()
  } else if (type === 'UPDATE_SETTINGS') {
    if (!simulation) return
    currentSettings = payload.settings || currentSettings
    ;(simulation.force('link') as any)?.strength(0.1 * (currentSettings.linkForce ?? 1))
    applyLayoutForces(simulation, currentLayoutMode)
    simulation.alpha(1).restart()
  } else if (type === 'RELEASE_BUFFER') {
    if (payload && payload.buffer) {
      positionsBuffer = new Float32Array(payload.buffer)
      isBufferLocked = false
    }
  } else if (type === 'DRAG_START') {
    if (simulation) simulation.alphaTarget(0.3).restart()
  } else if (type === 'DRAG') {
    const node = nodeById.get(payload.id)
    if (node) {
      node.fx = payload.x
      node.fy = payload.y
      node.x = payload.x
      node.y = payload.y
    }
  } else if (type === 'DRAG_END') {
    const node = nodeById.get(payload.id)
    if (node) {
      if (payload.isCentral) {
        node.fx = null
        node.fy = null
        if (simulation) {
          simulation.alphaTarget(0)
          simulation.alpha(0.6).restart()
        }
      } else {
        node.fx = payload.x !== undefined ? payload.x : node.x
        node.fy = payload.y !== undefined ? payload.y : node.y
        if (simulation) {
          simulation.alphaTarget(0)
          simulation.alpha(0.2).restart()
        }
      }
    }
  } else if (type === 'RESET_POSITIONS') {
    nodes.forEach((n) => {
      n.fx = null
      n.fy = null
    })
    if (simulation) simulation.alpha(1).restart()
  } else if (type === 'REHEAT') {
    if (simulation) simulation.alpha(1).restart()
  }
}
