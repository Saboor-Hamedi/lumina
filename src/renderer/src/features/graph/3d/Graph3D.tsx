import React, { useEffect, useRef, useImperativeHandle } from 'react'
import * as THREE from 'three'
import ForceGraph3DRaw from 'react-force-graph-3d'
const ForceGraph3D = ForceGraph3DRaw as any
import { useSettingsStore } from '../../../core/store/SettingStore'
import { forceCollide } from 'd3-force-3d'
import type { GraphLayoutMode } from '../utils/graphAnalytics'
import { getCanvasThemePalette } from '../graphs'
import { createStarfieldPoints } from '../utils/graphAtmosphere'

export interface Graph3DProps {
  graphData: {
    nodes: Array<any>
    links: Array<any>
  }
  layoutMode?: GraphLayoutMode
  width?: number
  height?: number
  nodeColor?: (node: any) => string
  nodeRelSize?: number
  nodeThreeObject?: (node: any) => any
  linkVisibility?: (link: any) => boolean
  linkColor?: (link: any) => string
  linkWidth?: number
  onNodeHover?: (node: any) => void
  onNodeClick?: (node: any) => void
  onNodeDrag?: (node: any) => void
  onNodeDragEnd?: (node: any) => void
  onRenderFramePre?: () => void
  onRenderFramePost?: () => void
  backgroundColor?: string
  d3AlphaDecay?: number
  d3VelocityDecay?: number
  showNavInfo?: boolean
  linkDirectionalParticles?: number | ((link: any) => number)
  onEngineStop?: () => void
  [key: string]: any
}

const Graph3D = React.forwardRef<any, Graph3DProps>(
  ({ graphData, layoutMode = 'force', ...restProps }, ref) => {
    const internalRef = useRef<any>(null)

    useImperativeHandle(ref, () => internalRef.current)

    const reheatTimeoutRef = useRef<NodeJS.Timeout | null>(null)
    const hasInitCameraRef = useRef(false)
    const isInitialLayoutMountRef = useRef(true)
    const layoutModeRef = useRef<GraphLayoutMode>(layoutMode)
    layoutModeRef.current = layoutMode

    // Lightweight O(N) 3D layout force applicator (zero extra WebGL draw calls)
    const apply3DLayoutForce = (fg: any, mode: GraphLayoutMode, nodes: any[]) => {
      if (!fg || typeof fg.d3Force !== 'function') return
      const nodeCount = Math.max(1, nodes.length)
      if (mode === 'force') {
        // Maintain a balanced, full-round 3D spherical globe (hubs inner shell, leaves outer shell)
        const sphereR = Math.min(480, Math.max(200, Math.cbrt(nodeCount) * 62))
        fg.d3Force('custom_layout', (alpha: number) => {
          const k = 0.22 * alpha
          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i]
            const x = Number.isFinite(n.x) ? n.x : 0
            const y = Number.isFinite(n.y) ? n.y : 0
            const z = Number.isFinite(n.z) ? n.z : 0
            const dist = Math.hypot(x, y, z) || 1
            const targetR = n.val && n.val > 3 ? sphereR * 0.45 : sphereR * 0.88
            const diff = ((targetR - dist) / dist) * k
            n.vx = (n.vx || 0) + x * diff
            n.vy = (n.vy || 0) + y * diff
            n.vz = (n.vz || 0) + z * diff
          }
        })
        return
      }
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
      const goldenAngle = Math.PI * (3 - Math.sqrt(5))

      if (mode === 'cluster') {
        // Non-overlapping size-aware 3D island packing (largest cluster anchors the origin)
        const gap = Math.max(60, Math.min(130, Math.sqrt(nodeCount) * 4.5))
        const placed: Array<{ cid: number; x: number; y: number; z: number; r: number }> = []
        const anchorMap = new Map<number, { x: number; y: number; z: number; r: number }>()
        const outerCount = Math.max(1, sortedClusters.length - (sortedClusters.length >= 3 ? 1 : 0))

        sortedClusters.forEach(([cid, members], idx) => {
          const r = Math.max(44, Math.sqrt(members.length) * 32)
          if (idx === 0 && sortedClusters.length >= 3) {
            const entry = { cid, x: 0, y: 0, z: 0, r }
            placed.push(entry)
            anchorMap.set(cid, entry)
            return
          }

          const shellIdx = sortedClusters.length >= 3 ? idx - 1 : idx
          const ny = outerCount === 1 ? 0 : 1 - (shellIdx / (outerCount - 1)) * 2
          const rAtY = Math.sqrt(Math.max(0, 1 - ny * ny))
          const theta = goldenAngle * shellIdx
          const dirX = Math.cos(theta) * rAtY
          const dirY = ny * 0.78
          const dirZ = Math.sin(theta) * rAtY
          const dirLen = Math.hypot(dirX, dirY, dirZ) || 1
          const ux = dirX / dirLen
          const uy = dirY / dirLen
          const uz = dirZ / dirLen

          // Push outward along Fibonacci direction until clear of every placed island
          let dist = (placed[0]?.r ?? 0) + r + gap
          for (let step = 0; step < 64; step++) {
            const cx = ux * dist
            const cy = uy * dist
            const cz = uz * dist
            let collides = false
            for (let p = 0; p < placed.length; p++) {
              const other = placed[p]
              const minDist = r + other.r + gap
              const dx = cx - other.x
              const dy = cy - other.y
              const dz = cz - other.z
              if (dx * dx + dy * dy + dz * dz < minDist * minDist) {
                collides = true
                break
              }
            }
            if (!collides) break
            dist += 36
          }

          const entry = { cid, x: ux * dist, y: uy * dist, z: uz * dist, r }
          placed.push(entry)
          anchorMap.set(cid, entry)
        })

        // Internal Fibonacci constellation per island (top hub sits at island center)
        const nodeTargets = new Map<string, { x: number; y: number; z: number }>()
        sortedClusters.forEach(([cid, members]) => {
          const anchor = anchorMap.get(cid)
          if (!anchor) return
          const ordered = [...members].sort((a, b) => (b.pageRank ?? 0) - (a.pageRank ?? 0))
          const innerStep = Math.max(
            16,
            Math.min(30, (anchor.r * 0.85) / Math.sqrt(Math.max(1, ordered.length)))
          )
          ordered.forEach((n, i) => {
            if (i === 0) {
              nodeTargets.set(n.id, { x: anchor.x, y: anchor.y, z: anchor.z })
            } else {
              const ny = ordered.length <= 2 ? 0 : 1 - (i / (ordered.length - 1)) * 2
              const rAtY = Math.sqrt(Math.max(0, 1 - ny * ny))
              const angle = i * goldenAngle
              const orbitR = innerStep * Math.cbrt(i + 0.5) * 1.45
              nodeTargets.set(n.id, {
                x: anchor.x + Math.cos(angle) * rAtY * orbitR,
                y: anchor.y + ny * orbitR * 0.82,
                z: anchor.z + Math.sin(angle) * rAtY * orbitR
              })
            }
          })
        })

        fg.d3Force('custom_layout', (alpha: number) => {
          const k = 0.28 * alpha
          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i]
            const t = nodeTargets.get(n.id) ?? anchorMap.get(n.clusterId ?? 0)
            if (!t) continue
            n.vx = (n.vx || 0) + (t.x - (n.x || 0)) * k
            n.vy = (n.vy || 0) + (t.y - (n.y || 0)) * k
            n.vz = (n.vz || 0) + (t.z - (n.z || 0)) * k
          }
        })
        return
      }

      if (mode === 'radial') {
        // Concentric PageRank shells partitioned into proportional cluster angular sectors
        const maxShell = Math.min(580, Math.max(240, Math.sqrt(nodeCount) * 40))
        const ringTargets = new Map<string, { x: number; y: number; z: number }>()
        let cursorAngle = -Math.PI / 2

        sortedClusters.forEach(([, members], cIdx) => {
          const sectorSpan = (members.length / nodeCount) * Math.PI * 2
          const ordered = [...members].sort((a, b) => (b.pageRank ?? 0) - (a.pageRank ?? 0))
          const innerPad = sectorSpan * 0.08
          const usableSpan = Math.max(0.04, sectorSpan - innerPad * 2)
          const sectorTilt =
            sortedClusters.length <= 1 ? 0 : ((cIdx % 3) - 1) * Math.min(48, maxShell * 0.1)

          ordered.forEach((n, idx) => {
            const rank = Math.min(
              1,
              Math.max(0, typeof n.pageRank === 'number' ? n.pageRank : 1 - idx / Math.max(1, ordered.length))
            )
            const targetR = (1 - rank) * maxShell
            const t = ordered.length === 1 ? 0.5 : idx / (ordered.length - 1)
            const angle = cursorAngle + innerPad + t * usableSpan
            ringTargets.set(n.id, {
              x: Math.cos(angle) * targetR,
              y: sectorTilt * (1 - rank * 0.6) + (rank - 0.5) * 60,
              z: Math.sin(angle) * targetR
            })
          })
          cursorAngle += sectorSpan
        })

        fg.d3Force('custom_layout', (alpha: number) => {
          const k = 0.28 * alpha
          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i]
            const t = ringTargets.get(n.id)
            if (!t) continue
            n.vx = (n.vx || 0) + (t.x - (n.x || 0)) * k
            n.vy = (n.vy || 0) + (t.y - (n.y || 0)) * k
            n.vz = (n.vz || 0) + (t.z - (n.z || 0)) * k
          }
        })
        return
      }

      if (mode === 'timeline') {
        // Chronological horizontal swimlanes grouped by cluster, depth by PageRank
        const spanX = Math.min(1300, Math.max(460, nodeCount * 15))
        const laneCount = Math.max(1, sortedClusters.length)
        const laneGap = Math.max(68, Math.min(120, 520 / laneCount))
        const laneMap = new Map<number, number>()
        sortedClusters.forEach(([cid], idx) => {
          laneMap.set(cid, ((laneCount - 1) / 2 - idx) * laneGap)
        })

        fg.d3Force('custom_layout', (alpha: number) => {
          const kx = 0.38 * alpha
          const ky = 0.26 * alpha
          const kz = 0.14 * alpha
          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i]
            const targetX = ((n.timeNorm ?? 0.5) - 0.5) * spanX
            const targetY = laneMap.get(n.clusterId ?? 0) ?? 0
            const rank = Math.min(1, Math.max(0, typeof n.pageRank === 'number' ? n.pageRank : 0.2))
            const targetZ = (rank - 0.35) * 140
            n.vx = (n.vx || 0) + (targetX - (n.x || 0)) * kx
            n.vy = (n.vy || 0) + (targetY - (n.y || 0)) * ky
            n.vz = (n.vz || 0) + (targetZ - (n.z || 0)) * kz
          }
        })
      }
    }

  // Physics Engine Setup
  useEffect(() => {
    const unsubscribe = useSettingsStore.subscribe((state, prevState) => {
      const { settings } = state
      const prev = prevState.settings

      if (settings.graphAnimate !== prev.graphAnimate && internalRef.current?.controls) {
        const controls = internalRef.current.controls()
        if (controls) {
          controls.autoRotate = settings.graphAnimate !== false
        }
      }

      if (
        settings.graphNodeSize !== prev.graphNodeSize ||
        settings.graphCenterForce !== prev.graphCenterForce ||
        settings.graphRepelForce !== prev.graphRepelForce ||
        settings.graphLinkForce !== prev.graphLinkForce
      ) {
        if (!internalRef.current) return
        const fg = internalRef.current

        setTimeout(() => {
          const centerForce = settings.graphCenterForce ?? 0.05
          const repelForce = settings.graphRepelForce ?? 0.3
          const linkForce = settings.graphLinkForce ?? 0.05

          fg.d3Force('custom_gravity', (alpha: number) => {
            const strength = centerForce * 0.3
            const maxRadius = 1000
            const orphanPull = 0.5

            graphData.nodes.forEach((n: any) => {
              const nx = Number.isFinite(n.x) ? n.x : 0
              const ny = Number.isFinite(n.y) ? n.y : 0
              const nz = Number.isFinite(n.z) ? n.z : 0
              const vx = Number.isFinite(n.vx) ? n.vx : 0
              const vy = Number.isFinite(n.vy) ? n.vy : 0
              const vz = Number.isFinite(n.vz) ? n.vz : 0

              if (n.val <= 1) {
                const dist = Math.hypot(nx, ny, nz) || 1
                if (dist > maxRadius) {
                  const force = ((dist - maxRadius) * orphanPull * alpha) / dist
                  n.vx = vx - nx * force
                  n.vy = vy - ny * force
                  n.vz = vz - nz * force
                }
              } else {
                n.vx = vx - nx * strength * alpha
                n.vy = vy - ny * strength * alpha
                n.vz = vz - nz * strength * alpha
              }
            })
          })
          if (fg.d3Force('custom_radial')) fg.d3Force('custom_radial', null)
          if (fg.d3Force('custom_charge')) fg.d3Force('custom_charge', null)

          fg.d3Force(
            'custom_collide',
            forceCollide()
              .radius((n: any) => {
                const base = n.val ? Math.max(2, Math.sqrt(n.val) * 2.5) : 2
                const sizeMult = settings.graphNodeSize || 1.5
                return base * sizeMult + 2
              })
              .strength(0.8)
              .iterations(1)
          )

          if (fg.d3Force('charge')) fg.d3Force('charge').strength(-500 * repelForce)
          if (fg.d3Force('link')) fg.d3Force('link').strength(linkForce)

          if (reheatTimeoutRef.current) clearTimeout(reheatTimeoutRef.current)
          reheatTimeoutRef.current = setTimeout(() => {
            if (internalRef.current) internalRef.current.d3ReheatSimulation()
          }, 300)
        }, 50)
      }
    })

    if (!internalRef.current) return
    const fg = internalRef.current

    const applyInitialSetup = () => {
      const fg = internalRef.current
      if (!fg) return
      const initialSettings = useSettingsStore.getState().settings

      const centerForce = initialSettings.graphCenterForce ?? 0.05
      const repelForce = initialSettings.graphRepelForce ?? 0.3
      const linkForce = initialSettings.graphLinkForce ?? 0.05

      // Sanitize any 2D-originated nodes so z/vz are always finite numbers in 3D space
      graphData.nodes.forEach((n: any) => {
        if (!Number.isFinite(n.x)) n.x = (Math.random() - 0.5) * 80
        if (!Number.isFinite(n.y)) n.y = (Math.random() - 0.5) * 80
        if (!Number.isFinite(n.z)) n.z = (Math.random() - 0.5) * 80
        if (!Number.isFinite(n.vx)) n.vx = 0
        if (!Number.isFinite(n.vy)) n.vy = 0
        if (!Number.isFinite(n.vz)) n.vz = 0
      })

      const renderer = fg.renderer?.()
      if (renderer && typeof window !== 'undefined') {
        renderer.setPixelRatio?.(Math.min(window.devicePixelRatio || 1, 1.5))
      }

      fg.d3Force('custom_radial', null)
      fg.d3Force('custom_charge', null)
      fg.d3Force('custom_collide', null)

      fg.d3Force('custom_gravity', (alpha: number) => {
        const strength = centerForce * 0.3
        const maxRadius = 1000
        const orphanPull = 0.5

        for (let i = 0; i < graphData.nodes.length; i++) {
          const n = graphData.nodes[i]
          const nx = Number.isFinite(n.x) ? n.x : 0
          const ny = Number.isFinite(n.y) ? n.y : 0
          const nz = Number.isFinite(n.z) ? n.z : 0
          const vx = Number.isFinite(n.vx) ? n.vx : 0
          const vy = Number.isFinite(n.vy) ? n.vy : 0
          const vz = Number.isFinite(n.vz) ? n.vz : 0

          if (n.val <= 1) {
            const dist = Math.hypot(nx, ny, nz) || 1
            if (dist > maxRadius) {
              const force = ((dist - maxRadius) * orphanPull * alpha) / dist
              n.vx = vx - nx * force
              n.vy = vy - ny * force
              n.vz = vz - nz * force
            }
          } else {
            n.vx = vx - nx * strength * alpha
            n.vy = vy - ny * strength * alpha
            n.vz = vz - nz * strength * alpha
          }
        }
      })

      if (fg.cameraPosition && !hasInitCameraRef.current) {
        hasInitCameraRef.current = true
        const camDist = Math.min(1200, Math.max(320, Math.sqrt(Math.max(1, graphData.nodes.length)) * 85))
        fg.cameraPosition({ z: camDist }, { x: 0, y: 0, z: 0 }, 0)
      }
      if (fg.controls) {
        const controls = fg.controls()
        if (controls) {
          controls.staticMoving = false
          controls.dynamicDampingFactor = 0.14
          controls.enableDamping = true
          controls.dampingFactor = 0.12
          controls.panSpeed = 0.9
          controls.rotateSpeed = 1.4
          controls.zoomSpeed = 1.15
          controls.autoRotate = initialSettings.graphAnimate !== false
          controls.autoRotateSpeed = 0.45
        }
      }

      fg.d3Force('x', null)
      fg.d3Force('y', null)
      fg.d3Force('z', null)
      fg.d3Force('radial', null)
      fg.d3Force('center', null)

      if (graphData.nodes.length <= 1500) {
        fg.d3Force(
          'custom_collide',
          forceCollide()
            .radius((n: any) => {
              const base = n.val ? Math.min(8, Math.max(2, Math.sqrt(n.val) * 2.2)) : 2
              const sizeMult = initialSettings.graphNodeSize || 1.5
              return base * sizeMult + 2
            })
            .strength(0.8)
            .iterations(1)
        )
      }

      if (fg.d3Force('charge')) {
        const cf = fg.d3Force('charge')
        cf.strength(-500 * repelForce)
        if (typeof cf.theta === 'function') {
          cf.theta(graphData.nodes.length > 1500 ? 1.4 : graphData.nodes.length > 600 ? 1.2 : 0.9)
        }
        if (typeof cf.distanceMax === 'function') {
          cf.distanceMax(graphData.nodes.length > 1500 ? 600 : 1100)
        }
      }

      if (fg.d3Force('link')) fg.d3Force('link').distance(140).strength(linkForce)
      apply3DLayoutForce(fg, layoutModeRef.current, graphData.nodes)
    }

    applyInitialSetup()
    const initTimer = setTimeout(applyInitialSetup, 0)

    return () => {
      unsubscribe()
      clearTimeout(initTimer)
      if (reheatTimeoutRef.current) clearTimeout(reheatTimeoutRef.current)
    }
  }, [graphData])

  // Smoothly switch 3D layout mode without touching the WebGL context
  useEffect(() => {
    const fg = internalRef.current
    if (!fg) return
    if (isInitialLayoutMountRef.current) {
      isInitialLayoutMountRef.current = false
      return
    }
    if (layoutMode !== 'force') {
      const nodes = graphData.nodes
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].fx = null
        nodes[i].fy = null
        nodes[i].fz = null
      }
    }
    apply3DLayoutForce(fg, layoutMode, graphData.nodes)
    fg.d3ReheatSimulation?.()
  }, [layoutMode, graphData])

  // Boost precision trackpad pinch zoom (wheel + ctrlKey) for Three.js TrackballControls
  useEffect(() => {
    let attachedEl: HTMLElement | null = null
    let attachedRenderer: any = null
    let retryTimer: ReturnType<typeof setTimeout> | null = null

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey || e.deltaMode !== 0 || e.deltaY === 0) return
      const fg = internalRef.current
      if (!fg) return
      e.preventDefault()
      e.stopPropagation()

      const camera = fg.camera?.()
      const controls = fg.controls?.()
      if (camera?.position && controls?.target) {
        const dx = camera.position.x - controls.target.x
        const dy = camera.position.y - controls.target.y
        const dz = camera.position.z - controls.target.z
        const dist = Math.hypot(dx, dy, dz)
        if (dist > 0) {
          const scale = Math.exp(Math.max(-40, Math.min(40, e.deltaY)) * 0.012)
          const minDist = Math.max(10, controls.minDistance || 10)
          const maxDist = Math.min(10000, controls.maxDistance || 10000)
          const nextDist = Math.max(minDist, Math.min(maxDist, dist * scale))
          const ratio = nextDist / dist
          camera.position.set(
            controls.target.x + dx * ratio,
            controls.target.y + dy * ratio,
            controls.target.z + dz * ratio
          )
          controls.update?.()
        }
      }
    }

    let attachedStarfield: any = null

    const tryAttach = (attemptsLeft: number) => {
      const fg = internalRef.current
      const controls = fg?.controls?.()
      if (controls) {
        controls.staticMoving = false
        controls.dynamicDampingFactor = 0.14
        controls.enableDamping = true
        controls.dampingFactor = 0.12
        controls.panSpeed = 0.9
        controls.rotateSpeed = 1.4
        controls.zoomSpeed = 1.15
      }
      const renderer = fg?.renderer?.()
      if (renderer) {
        attachedRenderer = renderer
      }
      const scene = fg?.scene?.()
      if (scene && !attachedStarfield && typeof scene.getObjectByName === 'function') {
        const existing = scene.getObjectByName('lumina-starfield')
        if (existing) {
          attachedStarfield = existing
        } else {
          const stars = createStarfieldPoints(480)
          scene.add(stars)
          attachedStarfield = stars
        }
        // Subtle depth fog in dark mode so foreground clusters pop (zero draw-call cost)
        const palette = getCanvasThemePalette()
        if (!palette.isLight && !scene.fog) {
          scene.fog = new THREE.FogExp2(0x090b12, 0.00045)
        }
      }
      const domEl = renderer?.domElement as HTMLElement | undefined
      if (domEl) {
        attachedEl = domEl
        domEl.addEventListener('wheel', handleWheel, { capture: true, passive: false })
      } else if (attemptsLeft > 0) {
        retryTimer = setTimeout(() => tryAttach(attemptsLeft - 1), 100)
      }
    }

    const handleReleaseDrag = () => {
      if ((window as any)._luminaIsDragging) {
        ;(window as any)._luminaIsDragging = false
        document.body.style.cursor = ''
      }
    }
    window.addEventListener('pointerup', handleReleaseDrag)
    window.addEventListener('mouseup', handleReleaseDrag)
    window.addEventListener('blur', handleReleaseDrag)

    tryAttach(10)

    return () => {
      window.removeEventListener('pointerup', handleReleaseDrag)
      window.removeEventListener('mouseup', handleReleaseDrag)
      window.removeEventListener('blur', handleReleaseDrag)
      handleReleaseDrag()
      if (retryTimer) clearTimeout(retryTimer)
      if (attachedEl) {
        attachedEl.removeEventListener('wheel', handleWheel, { capture: true })
      }
      // Dispose the WebGL renderer and release GPU context only on real unmount.
      // Under React 19 StrictMode double-effect invocation, the canvas remains connected
      // to the document (`domElement.isConnected === true`), so skipping disposal there
      // prevents killing the live WebGL context while still freeing GPU memory on real unmount.
      const renderer = attachedRenderer ?? internalRef.current?.renderer?.()
      if (renderer && renderer.domElement?.isConnected !== true) {
        if (attachedStarfield) {
          try {
            attachedStarfield.parent?.remove?.(attachedStarfield)
            attachedStarfield.geometry?.dispose?.()
            attachedStarfield.material?.dispose?.()
          } catch {
            // Ignore starfield cleanup errors during teardown
          }
          attachedStarfield = null
        }
        try {
          renderer.dispose?.()
          if (typeof renderer.forceContextLoss === 'function') {
            renderer.forceContextLoss()
          }
        } catch {
          // Ignore disposal errors during teardown
        }
      }
    }
  }, [])

  return (
    <ForceGraph3D
      ref={internalRef}
      graphData={graphData}
      nodeResolution={graphData.nodes.length > 500 ? 10 : 12}
      nodeOpacity={0.94}
      linkOpacity={0.28}
      rendererConfig={{
        antialias: graphData.nodes.length <= 800,
        alpha: true,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance'
      }}
      warmupTicks={graphData.nodes.length > 1000 ? 18 : 32}
      cooldownTicks={graphData.nodes.length > 1000 ? 28 : 45}
      onEngineStop={() => {
        if (typeof window !== 'undefined') (window as any)._luminaPhysicsActive = false
      }}
      {...restProps}
    />
  )
})

Graph3D.displayName = 'Graph3D'

export default React.memo(Graph3D)
