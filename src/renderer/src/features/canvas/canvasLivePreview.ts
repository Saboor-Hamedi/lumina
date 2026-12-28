import { useCallback, useSyncExternalStore } from 'react'

const previews = new Map<string, string>()
const listeners = new Map<string, Set<() => void>>()

export function publishCanvasPreview(id: string, content: string) {
  if (previews.get(id) === content) return
  previews.set(id, content)
  listeners.get(id)?.forEach((notify) => notify())
}

export function clearCanvasPreview(id: string, expected?: string) {
  if (expected !== undefined && previews.get(id) !== expected) return
  if (previews.delete(id)) listeners.get(id)?.forEach((notify) => notify())
}

export function useCanvasPreview(id: string | undefined, fallback?: string) {
  const subscribe = useCallback((notify: () => void) => {
    if (!id) return () => {}
    const group = listeners.get(id) ?? new Set<() => void>()
    group.add(notify)
    listeners.set(id, group)
    return () => {
      group.delete(notify)
      if (!group.size) listeners.delete(id)
    }
  }, [id])
  const getSnapshot = useCallback(() => (id ? previews.get(id) : undefined) ?? fallback, [id, fallback])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
