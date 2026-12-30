/**
 * graphAtmosphere.ts
 *
 * Lightweight, zero-dependency visual atmosphere helpers for both 2D Canvas
 * and 3D WebGL knowledge graphs. Designed for 60fps on large vaults without
 * post-processing passes, per-edge gradients, or per-node shadowBlur.
 */

import * as THREE from 'three'
import type { ClusterHull } from './graphAnalytics'
import { getLinkEndpointId } from './graphAnalytics'

const hexToRgbCache = new Map<string, string>()

/** Converts `#rrggbb` or `#rgb` into `"r, g, b"`, cached for O(1) per-frame lookups. */
export function cachedHexToRgb(hex: string | undefined | null): string | null {
  if (!hex) return null
  const hit = hexToRgbCache.get(hex)
  if (hit !== undefined) return hit
  const clean = hex.trim().replace(/^#/, '')
  let r: number
  let g: number
  let b: number
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16)
    g = parseInt(clean[1] + clean[1], 16)
    b = parseInt(clean[2] + clean[2], 16)
  } else if (clean.length === 6) {
    r = parseInt(clean.slice(0, 2), 16)
    g = parseInt(clean.slice(2, 4), 16)
    b = parseInt(clean.slice(4, 6), 16)
  } else {
    return null
  }
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null
  const out = `${r}, ${g}, ${b}`
  if (hexToRgbCache.size < 256) hexToRgbCache.set(hex, out)
  return out
}

/**
 * Deterministic subtle curvature for 2D links so dense & bidirectional edges
 * fan out organically instead of collapsing into a straight-line hairball.
 */
export function getLinkCurvature(link: any): number {
  if (!link) return 0
  const srcId = getLinkEndpointId(link.source)
  const tgtId = getLinkEndpointId(link.target)
  if (!srcId || !tgtId || srcId === tgtId) return 0
  // Semantic links get a subtle, airy arc
  if (link.type === 'semantic') {
    return srcId < tgtId ? 0.12 : -0.12
  }
  // Fast string hash for disciplined, parallel-safe hairline curves (0.04..0.08)
  let hash = 0
  const str = srcId < tgtId ? srcId : tgtId
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0
  }
  const mag = 0.04 + (Math.abs(hash) % 5) * 0.01
  return srcId < tgtId ? mag : -mag
}

/**
 * Tints intra-cluster edges with their cluster's color and keeps cross-cluster
 * bridge edges subtle using `fallbackRgb`. Zero gradient allocations.
 */
export function getClusterEdgeColor(
  link: any,
  alpha: number,
  fallbackRgb: string
): string {
  const srcCluster = typeof link?.source === 'object' ? link.source.clusterId : undefined
  const tgtCluster = typeof link?.target === 'object' ? link.target.clusterId : undefined
  if (srcCluster !== undefined && srcCluster === tgtCluster) {
    const rgb = cachedHexToRgb(link.source.clusterColor)
    if (rgb) return `rgba(${rgb}, ${alpha})`
  }
  return `rgba(${fallbackRgb}, ${alpha * 0.72})`
}

/**
 * Draws soft additive radial nebula blooms behind the largest cluster hulls
 * in dark mode (typically 3-10 gradients total per frame — near-zero cost).
 */
export function drawNebulaGlows(
  ctx: CanvasRenderingContext2D,
  hulls: ClusterHull[],
  isLight: boolean,
  globalScale: number
): void {
  if (isLight || !hulls || hulls.length === 0 || globalScale > 3.2) return
  if (typeof ctx.createRadialGradient !== 'function') return

  const prevOp = ctx.globalCompositeOperation
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'

  const zoomFade = globalScale < 0.35 ? 1 : Math.max(0.25, 1 - (globalScale - 0.35) * 0.25)

  for (let i = 0; i < hulls.length; i++) {
    const hull = hulls[i]
    if (!hull.points || hull.points.length < 3) continue
    // Estimate cluster radius from hull vertices (O(k), tiny k)
    let maxDistSq = 0
    for (let j = 0; j < hull.points.length; j++) {
      const dx = hull.points[j][0] - hull.centroidX
      const dy = hull.points[j][1] - hull.centroidY
      const dSq = dx * dx + dy * dy
      if (dSq > maxDistSq) maxDistSq = dSq
    }
    const radius = Math.max(60, Math.sqrt(maxDistSq) * 1.45)
    const peakAlpha = Math.min(0.11, (0.045 + hull.nodeCount * 0.0025) * zoomFade)

    const grad = ctx.createRadialGradient(
      hull.centroidX,
      hull.centroidY,
      radius * 0.05,
      hull.centroidX,
      hull.centroidY,
      radius
    )
    grad.addColorStop(0, `rgba(${hull.rgb}, ${peakAlpha})`)
    grad.addColorStop(0.55, `rgba(${hull.rgb}, ${peakAlpha * 0.35})`)
    grad.addColorStop(1, `rgba(${hull.rgb}, 0)`)

    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(hull.centroidX, hull.centroidY, radius, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.globalCompositeOperation = prevOp
  ctx.restore()
}

/**
 * Draws ONE single subtle radial ambient glow across the visible viewport in dark mode
 * so the canvas has rich studio depth at essentially zero frame cost.
 */
export function drawAmbientSpotlight(
  ctx: CanvasRenderingContext2D,
  bounds: { minX: number; maxX: number; minY: number; maxY: number } | null,
  accentRgb: string,
  isLight: boolean
): void {
  if (isLight || !bounds || typeof ctx.createRadialGradient !== 'function') return
  const cx = (bounds.minX + bounds.maxX) * 0.5
  const cy = (bounds.minY + bounds.maxY) * 0.5
  const spanX = bounds.maxX - bounds.minX
  const spanY = bounds.maxY - bounds.minY
  const radius = Math.max(200, Math.hypot(spanX, spanY) * 0.48)

  const grad = ctx.createRadialGradient(cx, cy, radius * 0.04, cx, cy, radius)
  grad.addColorStop(0, `rgba(${accentRgb}, 0.065)`)
  grad.addColorStop(0.55, `rgba(${accentRgb}, 0.022)`)
  grad.addColorStop(1, `rgba(${accentRgb}, 0)`)

  ctx.save()
  ctx.fillStyle = grad
  ctx.fillRect(bounds.minX, bounds.minY, spanX, spanY)
  ctx.restore()
}

/**
 * Draws a crisp, adaptive world-space dot grid behind the 2D graph.
 * Grid spacing doubles cleanly when zoomed out so dot count is always bounded.
 */
export function drawAdaptiveDotGrid(
  ctx: CanvasRenderingContext2D,
  bounds: { minX: number; maxX: number; minY: number; maxY: number } | null,
  globalScale: number,
  isLight: boolean
): void {
  if (!bounds || !Number.isFinite(globalScale) || globalScale <= 0) return

  // Pick a world-space spacing that stays visually comfortable (~28-56px on screen)
  let step = 40
  while (step * globalScale < 26) step *= 2
  while (step * globalScale > 80) step *= 0.5

  const startX = Math.floor(bounds.minX / step) * step
  const endX = Math.ceil(bounds.maxX / step) * step
  const startY = Math.floor(bounds.minY / step) * step
  const endY = Math.ceil(bounds.maxY / step) * step

  const cols = (endX - startX) / step
  const rows = (endY - startY) / step
  // Hard safety cap so extreme zoom-outs can never burn frame time
  if (cols * rows > 900) return

  const dotR = Math.max(0.5, 1.05 / Math.max(0.5, globalScale))
  ctx.save()
  ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(226, 232, 240, 0.075)'
  ctx.beginPath()
  for (let x = startX; x <= endX; x += step) {
    for (let y = startY; y <= endY; y += step) {
      ctx.moveTo(x + dotR, y)
      ctx.arc(x, y, dotR, 0, Math.PI * 2)
    }
  }
  ctx.fill()
  ctx.restore()
}

let sharedGlowTexture: THREE.CanvasTexture | null = null

/**
 * Shared 128×128 soft radial glow texture for 3D hub halo sprites.
 * Zero post-processing cost, works transparently over any backdrop.
 */
export function getSharedGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  if (sharedGlowTexture) return sharedGlowTexture
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const half = size / 2
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half)
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.85)')
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.42)')
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.1)')
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  sharedGlowTexture = tex
  return tex
}

/**
 * Creates a single-draw-call subtle cosmic starfield (`THREE.Points`) for 3D depth.
 */
export function createStarfieldPoints(
  count = 480,
  minRadius = 700,
  maxRadius = 2200
): THREE.Points {
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)

  // Deterministic LCG so the starfield stays identical across remounts
  let seed = 0x51a7f1e
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }

  // Subtle astronomical tints: ice blue, pure white, soft violet, pale amber
  const tints: Array<[number, number, number]> = [
    [0.78, 0.86, 1.0],
    [0.95, 0.96, 1.0],
    [0.86, 0.8, 1.0],
    [1.0, 0.92, 0.82]
  ]

  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1
    const theta = rand() * Math.PI * 2
    const r = minRadius + rand() * (maxRadius - minRadius)
    const sinPhi = Math.sqrt(Math.max(0, 1 - u * u))
    positions[i * 3] = r * sinPhi * Math.cos(theta)
    positions[i * 3 + 1] = r * u
    positions[i * 3 + 2] = r * sinPhi * Math.sin(theta)

    const tint = tints[Math.floor(rand() * tints.length)]
    const brightness = 0.55 + rand() * 0.45
    colors[i * 3] = tint[0] * brightness
    colors[i * 3 + 1] = tint[1] * brightness
    colors[i * 3 + 2] = tint[2] * brightness
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  const material = new THREE.PointsMaterial({
    vertexColors: true,
    size: 2.8,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    sizeAttenuation: true
  })
  const points = new THREE.Points(geometry, material)
  points.name = 'lumina-starfield'
  return points
}
