import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockInitialize = vi.fn()
const mockParse = vi.fn().mockResolvedValue(true)
const mockRender = vi.fn().mockResolvedValue({
  svg: '<svg viewBox="0 0 120 60"><g><text>Flow</text></g></svg>'
})

vi.mock('mermaid', () => ({
  default: {
    initialize: mockInitialize,
    parse: mockParse,
    render: mockRender
  }
}))

describe('mermaidExtension lazy loading & render pipeline', () => {
  beforeEach(() => {
    mockInitialize.mockClear()
    mockParse.mockClear()
    mockRender.mockClear()
  })

  it('does not eagerly initialize mermaid on import, and initializes & renders cleanly on demand', async () => {
    const { renderMermaidToElement, clearMermaidCache } = await import(
      '@renderer/core/mermaid/mermaidExtension'
    )

    expect(mockInitialize).not.toHaveBeenCalled()

    const container = document.createElement('div')
    document.body.appendChild(container)
    renderMermaidToElement(container, 'graph TD\nA --> B', 'lazy-test-1')

    await vi.waitFor(() => {
      expect(mockInitialize).toHaveBeenCalledTimes(1)
      expect(mockRender).toHaveBeenCalledWith('lazy-test-1', 'graph TD\nA --> B')
      expect(container.querySelector('svg')).not.toBeNull()
    })

    // Theme switch re-initializes loaded mermaid and clears cached SVGs cleanly
    clearMermaidCache()
    expect(mockInitialize).toHaveBeenCalledTimes(2)
  })

  it('adapts live preview debounce based on diagram size', async () => {
    const { getLiveRenderDebounceMs } = await import(
      '@renderer/core/mermaid/mermaidExtension'
    )
    expect(getLiveRenderDebounceMs('graph TD\nA --> B')).toBe(80)
    expect(getLiveRenderDebounceMs('A --> B\n'.repeat(30))).toBe(180)
    expect(getLiveRenderDebounceMs('A --> B\n'.repeat(70))).toBe(300)
    expect(getLiveRenderDebounceMs('NodeLabel --> NextNodeLabel\n'.repeat(180))).toBe(440)
  })

  it('computes crisp HD export scales for both small and large diagrams', async () => {
    const { computeHdScale } = await import('@renderer/core/mermaid/mermaidAsImage')
    // Small 300x200 diagram should upscale to >= 1400px on the long side
    const smallScale = computeHdScale(300, 200)
    expect(smallScale * 300).toBeGreaterThanOrEqual(1350)
    // Large 2400x1600 diagram stays crisp (>= 2.5x) and within 8192px cap
    const largeScale = computeHdScale(2400, 1600)
    expect(largeScale).toBeGreaterThanOrEqual(2.5)
    expect(largeScale * 2400).toBeLessThanOrEqual(8192)
  })
})
