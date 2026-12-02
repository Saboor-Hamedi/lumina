import React, { useEffect, useRef, useImperativeHandle } from 'react'
import ForceGraph3DRaw from 'react-force-graph-3d'
const ForceGraph3D = ForceGraph3DRaw as any
import { useSettingsStore } from '../../../core/store/SettingStore'
import { forceX, forceY } from 'd3-force'
import { forceCollide } from 'd3-force-3d'

export interface Graph3DProps {
  graphData: {
    nodes: Array<any>
    links: Array<any>
  }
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
  linkDirectionalParticles?: number
  onEngineStop?: () => void
  [key: string]: any
}

const Graph3D = React.forwardRef<any, Graph3DProps>(({ graphData, ...restProps }, ref) => {
  const internalRef = useRef<any>(null)

  useImperativeHandle(ref, () => internalRef.current)

  const reheatTimeoutRef = useRef<NodeJS.Timeout | null>(null)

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

          fg.d3Force('custom_x').strength(0)
          fg.d3Force('custom_y').strength(0)

          fg.d3Force('custom_gravity', (alpha: number) => {
            const strength = centerForce * 0.3
            const maxRadius = 1000
            const orphanPull = 0.5

            graphData.nodes.forEach((n: any) => {
              if (n.val <= 1) {
                const dist = Math.hypot(n.x || 0, n.y || 0, n.z || 0) || 1
                if (dist > maxRadius) {
                  const force = ((dist - maxRadius) * orphanPull * alpha) / dist
                  n.vx -= (n.x || 0) * force
                  n.vy -= (n.y || 0) * force
                  n.vz -= (n.z || 0) * force
                }
              } else {
                n.vx -= (n.x || 0) * strength * alpha
                n.vy -= (n.y || 0) * strength * alpha
                n.vz -= (n.z || 0) * strength * alpha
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

      if (!fg.d3Force('custom_x')) fg.d3Force('custom_x', forceX(0))
      if (!fg.d3Force('custom_y')) fg.d3Force('custom_y', forceY(0))

      fg.d3Force('custom_radial', null)
      fg.d3Force('custom_charge', null)
      fg.d3Force('custom_collide', null)

      fg.d3Force('custom_gravity', (alpha: number) => {
        const strength = centerForce * 0.3
        const maxRadius = 1000
        const orphanPull = 0.5

        graphData.nodes.forEach((n: any) => {
          if (n.val <= 1) {
            const dist = Math.hypot(n.x || 0, n.y || 0, n.z || 0) || 1
            if (dist > maxRadius) {
              const force = ((dist - maxRadius) * orphanPull * alpha) / dist
              n.vx -= (n.x || 0) * force
              n.vy -= (n.y || 0) * force
              n.vz -= (n.z || 0) * force
            }
          } else {
            n.vx -= (n.x || 0) * strength * alpha
            n.vy -= (n.y || 0) * strength * alpha
            n.vz -= (n.z || 0) * strength * alpha
          }
        })
      })

      if (fg.cameraPosition) {
        setTimeout(() => fg.cameraPosition({ z: 2000 }, { x: 0, y: 0, z: 0 }, 0), 100)
      }
      if (fg.controls) {
        const controls = fg.controls()
        if (controls) {
          controls.enableDamping = true
          controls.dampingFactor = 0.1
          controls.autoRotate = true
          controls.autoRotateSpeed = 0.5
        }
      }

      fg.d3Force('x', null)
      fg.d3Force('y', null)
      fg.d3Force('z', null)
      fg.d3Force('radial', null)
      fg.d3Force('center', null)

      fg.d3Force('custom_x').strength(0)
      fg.d3Force('custom_y').strength(0)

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

      if (fg.d3Force('link')) fg.d3Force('link').distance(150).strength(linkForce)
    }, 150)

    return () => {
      unsubscribe()
      clearTimeout(initTimer)
      if (reheatTimeoutRef.current) clearTimeout(reheatTimeoutRef.current)
    }
  }, [graphData])

  // Boost precision trackpad pinch zoom (wheel + ctrlKey) for Three.js TrackballControls
  useEffect(() => {
    let attachedEl: HTMLElement | null = null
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

    const tryAttach = (attemptsLeft: number) => {
      const domEl = internalRef.current?.renderer?.()?.domElement as HTMLElement | undefined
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
      // Explicitly release Three.js WebGL context & GPU resources when the 3D graph tab is closed/unmounted
      try {
        const fg = internalRef.current
        const renderer = fg?.renderer?.()
        if (renderer) {
          renderer.dispose?.()
          renderer.forceContextLoss?.()
        }
      } catch {}
    }
  }, [graphData])

  return (
    <ForceGraph3D
      ref={internalRef}
      graphData={graphData}
      glConfig={{ antialias: false, alpha: true, premultipliedAlpha: false }}
      dpr={typeof window !== 'undefined' && window.devicePixelRatio > 1 ? 1.5 : 1}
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
