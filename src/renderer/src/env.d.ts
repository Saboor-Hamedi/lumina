/// <reference types="vite/client" />
/// <reference types="react" />
/// <reference types="react/jsx-runtime" />

declare module 'd3-force-3d'
declare module 'three' {
  export const SphereGeometry: any
  export const OctahedronGeometry: any
  export const IcosahedronGeometry: any
  export const BufferGeometry: any
  export const BufferAttribute: any
  export type MeshBasicMaterial = any
  export const MeshBasicMaterial: any
  export type MeshLambertMaterial = any
  export const MeshLambertMaterial: any
  export type PointsMaterial = any
  export const PointsMaterial: any
  export type Mesh = any
  export const Mesh: any
  export type Points = any
  export const Points: any
  export type Color = any
  export const Color: any
  export type FogExp2 = any
  export const FogExp2: any
  export type CanvasTexture = any
  export const CanvasTexture: any
}

declare module '*.css' {
  const content: Record<string, string>
  export default content
}

declare module '*.png' {
  const content: string
  export default content
}

declare module '*.jpg' {
  const content: string
  export default content
}

declare module '*.jpeg' {
  const content: string
  export default content
}

declare module '*.svg' {
  const content: string
  export default content
}

interface Window {
  api?: any
  __lastVoiceToggleDispatch?: number
  [key: string]: any
}
