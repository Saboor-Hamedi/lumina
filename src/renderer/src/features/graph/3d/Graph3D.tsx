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
    const layoutModeRef = useRef<GraphLayoutMode>(layoutMode)
    layoutModeRef.current = layoutMode

    // Lightweight O(N) 3D layout force applicator (zero extra WebGL draw calls)
    const apply3DLayoutForce = (fg: any, mode: GraphLayoutMode, nodes: any[]) => {
      if (!fg || typeof fg.d3Force !== 'function') return
      if (mode === 'force') {
        fg.d3Force('custom_layout', null)
        return
      }

      if (mode === 'cluster') {
        const clusterIds = Array.from(new Set(nodes.map((n) => n.clusterId ?? 0)))
        const count = Math.max(1, clusterIds.length)
        const radius = Math.min(480, Math.max(200, count * 46))
        const anchors = new Map<number, { x: number; y: number; z: number }>()
        const goldenAngle = Math.PI * (3 - Math.sqrt(5))
        clusterIds.forEach((cid, i) => {
          const y = count === 1 ? 0 : 1 - (i / (count - 1)) * 2
          const rAtY = Math.sqrt(Math.max(0, 1 - y * y))
          const theta = goldenAngle * i
          anchors.set(cid, {
            x: Math.cos(theta) * rAtY * radius,
            y: y * radius * 0.72,
            z: Math.sin(theta) * rAtY * radius
          })
        })

        fg.d3Force('custom_layout', (alpha: number) => {
          const k = 0.22 * alpha
          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i]
            const a = anchors.get(n.clusterId ?? 0)
            if (!a) continue
            n.vx = (n.vx || 0) + (a.x - (n.x || 0)) * k
            n.vy = (n.vy || 0) + (a.y - (n.y || 0)) * k
            n.vz = (n.vz || 0) + (a.z - (n.z || 0)) * k
          }
        })
        return
      }

      if (mode === 'radial') {
        const maxShell = Math.min(540, Math.max(220, Math.sqrt(nodes.length) * 38))
        fg.d3Force('custom_layout', (alpha: number) => {
          const k = 0.26 * alpha
          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i]
            const rank = Math.min(1, Math.max(0, typeof n.pageRank === 'number' ? n.pageRank : 0.2))
            const targetR = (1 - rank) * maxShell
            const x = n.x || 0.1
            const y = n.y || 0.1
            const z = n.z || 0.1
            const curR = Math.hypot(x, y, z) || 1
            const diff = (targetR - curR) / curR
            n.vx = (n.vx || 0) + x * diff * k
            n.vy = (n.vy || 0) + y * diff * k
            n.vz = (n.vz || 0) + z * diff * k
          }
        })
        return
      }

      if (mode === 'timeline') {
        const spanX = Math.min(1100, Math.max(420, nodes.length * 14))
        fg.d3Force('custom_layout', (alpha: number) => {
          const kx = 0.36 * alpha
          const kyz = 0.08 * alpha
          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i]
            const targetX = ((n.timeNorm ?? 0.5) - 0.5) * spanX
            n.vx = (n.vx || 0) + (targetX - (n.x || 0)) * kx
            n.vy = (n.vy || 0) - (n.y || 0) * kyz
            n.vz = (n.vz || 0) - (n.z || 0) * kyz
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

    const initTimer = setTimeout(() => {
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

      if (fg.cameraPosition && !hasInitCameraRef.current) {
        hasInitCameraRef.current = true
        const camDist = Math.min(1200, Math.max(320, Math.sqrt(Math.max(1, graphData.nodes.length)) * 85))
        setTimeout(() => fg.cameraPosition({ z: camDist }, { x: 0, y: 0, z: 0 }, 0), 100)
      }
      if (fg.controls) {
        const controls = fg.controls()
        if (controls) {
          controls.enableDamping = true
          controls.dampingFactor = 0.1
          controls.autoRotate = initialSettings.graphAnimate !== false
          controls.autoRotateSpeed = 0.5
        }
      }

      fg.d3Force('x', null)
      fg.d3Force('y', null)
      fg.d3Force('z', null)
      fg.d3Force('radial', null)
      fg.d3Force('center', null)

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

      if (fg.d3Force('charge')) {
        fg.d3Force('charge').strength(-500 * repelForce)
      }

      if (fg.d3Force('link')) fg.d3Force('link').distance(140).strength(linkForce)
      apply3DLayoutForce(fg, layoutModeRef.current, graphData.nodes)
    }, 150)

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
    if (layoutMode !== 'force') {
      graphData.nodes.forEach((n: any) => {
        n.fx = null
        n.fy = null
        n.fz = null
      })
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

    tryAttach(10)

    return () => {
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
      nodeResolution={24}
      nodeOpacity={0.94}
      linkOpacity={0.28}
      rendererConfig={{
        antialias: true,
        alpha: true,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true
      }}
      cooldownTicks={150}
      onEngineStop={() => {
        if (typeof window !== 'undefined') (window as any)._luminaPhysicsActive = false
      }}
      {...restProps}
    />
  )
})

Graph3D.displayName = 'Graph3D'

export default React.memo(Graph3D)
