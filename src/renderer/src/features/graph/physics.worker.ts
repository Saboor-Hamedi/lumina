import {
  forceSimulation,
  forceManyBody,
  forceLink,
  forceCenter,
  forceCollide,
  forceRadial,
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
let isDraggingNode = false
let currentLayoutMode: LayoutMode = 'force'
let currentSettings: { repelForce?: number; linkForce?: number; centerForce?: number } = {}

function applyLayoutForces(sim: Simulation<any, any>, mode: LayoutMode) {
  const nodeCount = nodes.length
  const baseCharge = nodeCount <= 8 ? -280 : -1100
  const centerStrength = nodeCount <= 8 ? 0.15 : (currentSettings.centerForce ?? 0.04)

  // Group nodes by clusterId once (shared by cluster, radial, and timeline modes)
  const clusterGroups = new Map<number, any[]>()
  for (let i = 0; i < nodes.length; i++) {
    const cid = nodes[i].clusterId ?? 0
    let list = clusterGroups.get(cid)
    if (!list) {
      list = []
      clusterGroups.set(cid, list)
    }
    list.push(nodes[i])
  }
  const sortedClusters = Array.from(clusterGroups.entries()).sort(
    (a, b) => b[1].length - a[1].length
  )

  if (mode === 'cluster') {
    // Non-overlapping size-aware island packing (largest cluster anchors the center)
    const gap = Math.max(58, Math.min(120, Math.sqrt(nodeCount) * 4.5))
    const placed: Array<{ cid: number; x: number; y: number; r: number }> = []
    const anchorMap = new Map<number, { x: number; y: number; r: number }>()
    const GOLDEN_ANGLE = 2.399963229728653

    sortedClusters.forEach(([cid, members], idx) => {
      const r = Math.max(46, Math.sqrt(members.length) * 34)
      if (idx === 0 && sortedClusters.length >= 3) {
        const entry = { cid, x: 0, y: 0, r }
        placed.push(entry)
        anchorMap.set(cid, entry)
        return
      }

      // Spiral outward from origin until clear of every previously placed island
      let bestX = 0
      let bestY = 0
      const baseAngle = idx * GOLDEN_ANGLE
      let dist = (placed[0]?.r ?? 0) + r + gap
      let found = false
      for (let step = 0; step < 96; step++) {
        const angle = baseAngle + step * 0.42
        const cx = Math.cos(angle) * dist
        const cy = Math.sin(angle) * dist
        let collides = false
        for (let p = 0; p < placed.length; p++) {
          const other = placed[p]
          const minDist = r + other.r + gap
          const dx = cx - other.x
          const dy = cy - other.y
          if (dx * dx + dy * dy < minDist * minDist) {
            collides = true
            break
          }
        }
        if (!collides) {
          bestX = cx
          bestY = cy
          found = true
          break
        }
        if (step % 12 === 11) dist += 42
      }
      if (!found) {
        bestX = Math.cos(baseAngle) * dist
        bestY = Math.sin(baseAngle) * dist
      }
      const entry = { cid, x: bestX, y: bestY, r }
      placed.push(entry)
      anchorMap.set(cid, entry)
    })

    // Assign each node a clean internal orbit inside its island (hub at island center)
    const nodeTarget = new Map<string, { x: number; y: number }>()
    sortedClusters.forEach(([cid, members]) => {
      const anchor = anchorMap.get(cid)
      if (!anchor) return
      const ordered = [...members].sort((a, b) => (b.pageRank ?? 0) - (a.pageRank ?? 0))
      const innerStep = Math.max(18, Math.min(34, (anchor.r * 0.82) / Math.sqrt(Math.max(1, ordered.length))))
      ordered.forEach((n, i) => {
        if (i === 0) {
          nodeTarget.set(n.id, { x: anchor.x, y: anchor.y })
        } else {
          const orbitR = innerStep * Math.sqrt(i + 0.4)
          const angle = i * GOLDEN_ANGLE
          nodeTarget.set(n.id, {
            x: anchor.x + Math.cos(angle) * orbitR,
            y: anchor.y + Math.sin(angle) * orbitR
          })
        }
      })
    })

    ;(sim.force('charge') as any)?.strength(baseCharge * 0.55 * (currentSettings.repelForce ?? 1))
    sim.force('center', null)
    sim.force('radial', null)
    sim.force(
      'x',
      forceX((d: any) => nodeTarget.get(d.id)?.x ?? 0).strength(0.32)
    )
    sim.force(
      'y',
      forceY((d: any) => nodeTarget.get(d.id)?.y ?? 0).strength(0.32)
    )
    return
  }

  if (mode === 'radial') {
    // Concentric PageRank rings partitioned into clean proportional cluster sectors
    const maxRing = Math.min(640, Math.max(240, Math.sqrt(nodeCount) * 40))
    const ringTargets = new Map<string, { x: number; y: number }>()
    const totalNodes = Math.max(1, nodeCount)
    let cursorAngle = -Math.PI / 2

    sortedClusters.forEach(([, members]) => {
      const sectorSpan = (members.length / totalNodes) * Math.PI * 2
      const ordered = [...members].sort((a, b) => (b.pageRank ?? 0) - (a.pageRank ?? 0))
      const innerPad = sectorSpan * 0.08
      const usableSpan = Math.max(0.04, sectorSpan - innerPad * 2)

      ordered.forEach((n, idx) => {
        const rank = typeof n.pageRank === 'number' ? n.pageRank : 1 - idx / Math.max(1, ordered.length)
        const radius = (1 - Math.min(1, Math.max(0, rank))) * maxRing
        const t = ordered.length === 1 ? 0.5 : idx / (ordered.length - 1)
        const angle = cursorAngle + innerPad + t * usableSpan
        ringTargets.set(n.id, {
          x: Math.cos(angle) * radius,
          y: Math.sin(angle) * radius
        })
      })
      cursorAngle += sectorSpan
    })

    ;(sim.force('charge') as any)?.strength(baseCharge * 0.4 * (currentSettings.repelForce ?? 1))
    sim.force('center', null)
    sim.force('radial', null)
    sim.force(
      'x',
      forceX((d: any) => ringTargets.get(d.id)?.x ?? 0).strength(0.34)
    )
    sim.force(
      'y',
      forceY((d: any) => ringTargets.get(d.id)?.y ?? 0).strength(0.34)
    )
    return
  }

  if (mode === 'timeline') {
    // Chronological horizontal swimlanes grouped by cluster (no more crushed flat bar)
    const spanX = Math.min(1300, Math.max(460, nodeCount * 15))
    const laneCount = Math.max(1, sortedClusters.length)
    const laneGap = Math.max(68, Math.min(120, 520 / laneCount))
    const laneMap = new Map<number, number>()
    sortedClusters.forEach(([cid], idx) => {
      laneMap.set(cid, (idx - (laneCount - 1) / 2) * laneGap)
    })

    ;(sim.force('charge') as any)?.strength(baseCharge * 0.35 * (currentSettings.repelForce ?? 1))
    sim.force('center', null)
    sim.force('radial', null)
    sim.force(
      'x',
      forceX((d: any) => ((d.timeNorm ?? 0.5) - 0.5) * spanX).strength(0.46)
    )
    sim.force(
      'y',
      forceY((d: any) => laneMap.get(d.clusterId ?? 0) ?? 0).strength(0.28)
    )
    return
  }

  // Default 'force' galaxy layout — preserve balanced circular shape
  const orbitRadius = Math.min(460, Math.max(180, Math.sqrt(Math.max(1, nodeCount)) * 32))
  const balancedCharge = (nodeCount <= 8 ? -220 : -520) * (currentSettings.repelForce ?? 1)
  const circularCenterStrength = Math.max(0.08, centerStrength)
  ;(sim.force('charge') as any)?.strength(balancedCharge)
  sim.force('center', forceCenter(0, 0))
  sim.force(
    'radial',
    forceRadial(
      (d: any) => (d.val && d.val > 3 ? orbitRadius * 0.48 : orbitRadius * 0.9),
      0,
      0
    ).strength(0.16)
  )
  sim.force('x', forceX(0).strength(circularCenterStrength))
  sim.force('y', forceY(0).strength(circularCenterStrength))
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

    const alphaDecay = nodeCount > 2000 ? 0.1 : nodeCount > 1000 ? 0.08 : nodeCount > 300 ? 0.06 : 0.05
    const chargeForce = forceManyBody()
      .strength(baseCharge * (currentSettings.repelForce ?? 1))
      .distanceMax(nodeCount > 2000 ? 550 : nodeCount > 1000 ? 800 : 1200)
    // Higher Barnes-Hut theta dramatically speeds up repulsion on thousands of nodes
    if (typeof (chargeForce as any).theta === 'function') {
      ;(chargeForce as any).theta(nodeCount > 2000 ? 1.45 : nodeCount > 800 ? 1.2 : 0.9)
    }

    simulation = forceSimulation(nodes)
      .force('charge', chargeForce)
      .force(
        'link',
        forceLink(links)
          .id((d: any) => d.id)
          .distance((link: any) => (nodeCount <= 8 ? 72 : 48) + ((link.value ?? 1) * 14))
          .strength(0.08 * (currentSettings.linkForce ?? 1))
      )
      .force('collide', nodeCount > 2500 ? null : forceCollide().radius(22).iterations(1))
      .force('center', forceCenter(0, 0))
      .force('x', forceX(0).strength(centerStrength))
      .force('y', forceY(0).strength(centerStrength))
      .alphaDecay(alphaDecay)

    if (currentLayoutMode !== 'force') {
      applyLayoutForces(simulation, currentLayoutMode)
    } else {
      applyLayoutForces(simulation, 'force')
    }

    // Pre-warm off the main thread so the very first rendered frame is already settled
    const warmupTicks = nodeCount <= 300 ? 36 : nodeCount <= 1500 ? 18 : 6
    for (let t = 0; t < warmupTicks; t++) {
      simulation.tick()
    }

    positionsBuffer = new Float32Array(nodes.length * 2)
    isBufferLocked = false
    let lastEmitTs = 0

    const emitPositions = () => {
      if (isBufferLocked) return
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      // Throttle emits on huge graphs so the worker never starves the main thread
      if (nodes.length > 1000 && lastEmitTs > 0 && now - lastEmitTs < 16) return
      lastEmitTs = now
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
    const nCount = nodes.length
    simulation.alphaDecay(nCount > 1000 ? 0.095 : nCount > 300 ? 0.065 : 0.05)
    simulation.alpha(1)
    const switchWarmup = nCount > 1500 ? 3 : nCount > 500 ? 5 : 8
    for (let t = 0; t < switchWarmup; t++) {
      simulation.tick()
    }
    simulation.restart()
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
    if (!isDraggingNode) {
      isDraggingNode = true
      if (simulation) {
        const nCount = nodes.length
        const dragAlphaTarget = nCount > 2000 ? 0.08 : nCount > 500 ? 0.15 : 0.3
        if (nCount > 1200) simulation.force('collide', null)
        simulation.alphaTarget(dragAlphaTarget).restart()
      }
    }
  } else if (type === 'DRAG') {
    const node = nodeById.get(payload.id)
    if (node) {
      node.fx = payload.x
      node.fy = payload.y
      node.x = payload.x
      node.y = payload.y
    }
  } else if (type === 'DRAG_END') {
    isDraggingNode = false
    if (simulation && nodes.length > 1200 && nodes.length <= 2500) {
      simulation.force('collide', forceCollide().radius(22).iterations(1))
    }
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
