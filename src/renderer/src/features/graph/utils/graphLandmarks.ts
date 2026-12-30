/**
 * graphLandmarks.ts
 *
 * Lightweight localStorage persistence for saved 2D and 3D graph camera views
 * ("Landmarks") so users can jump straight back to important clusters or hubs.
 */

export interface GraphLandmark2D {
  x: number
  y: number
  zoom: number
}

export interface GraphLandmark3D {
  x: number
  y: number
  z: number
  targetX: number
  targetY: number
  targetZ: number
}

export interface GraphLandmark {
  id: string
  name: string
  mode: '2d' | '3d'
  view2d?: GraphLandmark2D
  view3d?: GraphLandmark3D
  createdAt: number
}

const STORAGE_KEY = 'lumina-graph-landmarks-v1'
const MAX_LANDMARKS = 12

function isValidView2D(v: any): v is GraphLandmark2D {
  return Boolean(
    v &&
      Number.isFinite(v.x) &&
      Number.isFinite(v.y) &&
      Number.isFinite(v.zoom) &&
      v.zoom > 0
  )
}

function isValidView3D(v: any): v is GraphLandmark3D {
  return Boolean(
    v &&
      Number.isFinite(v.x) &&
      Number.isFinite(v.y) &&
      Number.isFinite(v.z) &&
      Number.isFinite(v.targetX) &&
      Number.isFinite(v.targetY) &&
      Number.isFinite(v.targetZ)
  )
}

export function loadGraphLandmarks(): GraphLandmark[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is GraphLandmark => {
        if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') return false
        if (item.mode === '2d') return isValidView2D(item.view2d)
        if (item.mode === '3d') return isValidView3D(item.view3d)
        return false
      })
      .slice(0, MAX_LANDMARKS)
  } catch {
    return []
  }
}

export function saveGraphLandmarks(landmarks: GraphLandmark[]): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(landmarks.slice(0, MAX_LANDMARKS)))
  } catch {
    // Ignore quota or storage errors in restricted contexts
  }
}

export function createLandmarkId(): string {
  return `lm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function captureCurrentLandmark(
  graphRef: any,
  is3DMode: boolean,
  name: string
): GraphLandmark | null {
  if (!graphRef) return null
  const cleanName = name.trim().slice(0, 48) || (is3DMode ? '3D View' : '2D View')

  if (is3DMode) {
    try {
      const camera = graphRef.camera?.()
      const controls = graphRef.controls?.()
      if (!camera?.position) return null
      const view3d: GraphLandmark3D = {
        x: Number(camera.position.x) || 0,
        y: Number(camera.position.y) || 0,
        z: Number(camera.position.z) || 0,
        targetX: Number(controls?.target?.x) || 0,
        targetY: Number(controls?.target?.y) || 0,
        targetZ: Number(controls?.target?.z) || 0
      }
      if (!isValidView3D(view3d)) return null
      return {
        id: createLandmarkId(),
        name: cleanName,
        mode: '3d',
        view3d,
        createdAt: Date.now()
      }
    } catch {
      return null
    }
  }

  try {
    const center = graphRef.centerAt?.()
    const zoom = graphRef.zoom?.()
    if (
      !center ||
      !Number.isFinite(center.x) ||
      !Number.isFinite(center.y) ||
      !Number.isFinite(zoom)
    ) {
      return null
    }
    return {
      id: createLandmarkId(),
      name: cleanName,
      mode: '2d',
      view2d: {
        x: center.x,
        y: center.y,
        zoom
      },
      createdAt: Date.now()
    }
  } catch {
    return null
  }
}
