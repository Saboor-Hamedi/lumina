import React, { useEffect, useRef, useState } from 'react'

export interface AutoSizerDimensions {
  width: number
  height: number
}

export interface AutoSizerProps {
  children: (dimensions: AutoSizerDimensions) => React.ReactNode
}

/**
 * Robust AutoSizer (Zero-Dependency)
 * Replaces flaky npm packages with a native ResizeObserver implementation.
 * Ensures strict pixel-perfect layout for virtual lists.
 */
export const AutoSizer: React.FC<AutoSizerProps> = ({ children }) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [dimensions, setDimensions] = useState<AutoSizerDimensions>({ width: 0, height: 0 })

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    let rafId = 0
    let pendingW = 0
    let pendingH = 0

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect) {
          pendingW = Math.round(entry.contentRect.width)
          pendingH = Math.round(entry.contentRect.height)
        }
      }
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        setDimensions((prev) => {
          if (prev.width === pendingW && prev.height === pendingH) return prev
          return { width: pendingW, height: pendingH }
        })
      })
    })

    observer.observe(el)

    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [])

  return (
    <div
      ref={containerRef}
      style={{
        flex: 1,
        width: '100%',
        height: '100%',
        overflow: 'hidden'
      }}
    >
      {dimensions.width > 0 && dimensions.height > 0 && children(dimensions)}
    </div>
  )
}
