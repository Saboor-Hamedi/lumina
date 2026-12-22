import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { openImageLightbox } from '../../../../../src/renderer/src/core/mermaid/imageLightbox'

describe('imageLightbox', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    vi.useFakeTimers()
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('opens single image in borderless view without carousel arrows or dots', () => {
    openImageLightbox('https://example.com/photo.png', { title: 'Sunset' })

    expect(document.querySelector('.lumina-img-lightbox-overlay')).not.toBeNull()
    expect(document.querySelector('.lumina-img-lightbox-dialog')).toBeNull()
    expect(document.querySelector('.lumina-img-lightbox-title-text')?.textContent).toBe('Sunset')
    expect(document.querySelector('.lumina-img-lightbox-nav')).toBeNull()
    expect(document.querySelector('.lumina-img-lightbox-dots')).toBeNull()

    const closeBtn = document.querySelector('.lumina-img-lightbox-close') as HTMLButtonElement
    closeBtn.click()
    vi.advanceTimersByTime(250)
    expect(document.querySelector('.lumina-img-lightbox-overlay')).toBeNull()
  })

  it('renders multi-image carousel with < > arrows, dots, and keyboard navigation', () => {
    openImageLightbox('', {
      items: [
        { src: 'https://example.com/a.png', title: 'Alpha' },
        { src: 'https://example.com/b.png', title: 'Beta' },
        { src: 'https://example.com/c.png', title: 'Gamma' }
      ],
      initialIndex: 0
    })

    expect(document.querySelector('.lumina-img-lightbox-counter')?.textContent).toBe('1 / 3')
    expect(document.querySelectorAll('.lumina-img-lightbox-dot').length).toBe(3)
    expect(document.querySelector('.lumina-img-lightbox-nav.prev')).not.toBeNull()
    expect(document.querySelector('.lumina-img-lightbox-nav.next')).not.toBeNull()
    expect(document.querySelector('.lumina-img-lightbox-title-text')?.textContent).toBe('Alpha')

    const nextBtn = document.querySelector('.lumina-img-lightbox-nav.next') as HTMLButtonElement
    nextBtn.click()
    expect(document.querySelector('.lumina-img-lightbox-counter')?.textContent).toBe('2 / 3')
    expect(document.querySelector('.lumina-img-lightbox-title-text')?.textContent).toBe('Beta')

    const thirdDot = document.querySelectorAll('.lumina-img-lightbox-dot')[2] as HTMLButtonElement
    thirdDot.click()
    expect(document.querySelector('.lumina-img-lightbox-counter')?.textContent).toBe('3 / 3')
    expect(document.querySelector('.lumina-img-lightbox-title-text')?.textContent).toBe('Gamma')

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(document.querySelector('.lumina-img-lightbox-counter')?.textContent).toBe('1 / 3')
  })

  it('supports subtle click-to-rename without hijacking F2', () => {
    const onRename = vi.fn()
    openImageLightbox('https://example.com/a.png', { title: 'Old Name', onRename })

    // F2 must NOT enter rename mode (reserved for file rename in app)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))
    expect(document.querySelector('.lumina-img-lightbox-rename-input')).toBeNull()

    const titleBtn = document.querySelector('.lumina-img-lightbox-title-btn') as HTMLButtonElement
    titleBtn.click()

    const input = document.querySelector('.lumina-img-lightbox-rename-input') as HTMLInputElement
    expect(input).not.toBeNull()
    expect(input.value).toBe('Old Name')

    // Escape cancels rename without closing lightbox
    input.value = 'Canceled'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(onRename).not.toHaveBeenCalled()
    expect(document.querySelector('.lumina-img-lightbox-overlay')).not.toBeNull()
    expect(document.querySelector('.lumina-img-lightbox-title-text')?.textContent).toBe('Old Name')

    // Click again and commit with Enter
    titleBtn.click()
    const input2 = document.querySelector('.lumina-img-lightbox-rename-input') as HTMLInputElement
    input2.value = 'New Name'
    input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    expect(onRename).toHaveBeenCalledWith('New Name')
    expect(document.querySelector('.lumina-img-lightbox-title-text')?.textContent).toBe('New Name')
  })

  it('switches slides on 2-finger horizontal trackpad swipe', () => {
    openImageLightbox('', {
      items: [
        { src: 'https://example.com/a.png', title: 'One' },
        { src: 'https://example.com/b.png', title: 'Two' },
        { src: 'https://example.com/c.png', title: 'Three' }
      ],
      initialIndex: 0
    })

    const stage = document.querySelector('.lumina-img-lightbox-stage') as HTMLDivElement
    stage.dispatchEvent(new WheelEvent('wheel', { deltaX: 60, deltaY: 0, bubbles: true, cancelable: true }))
    expect(document.querySelector('.lumina-img-lightbox-counter')?.textContent).toBe('2 / 3')

    // Within cooldown window, extra momentum events must NOT skip slides
    stage.dispatchEvent(new WheelEvent('wheel', { deltaX: 80, deltaY: 0, bubbles: true, cancelable: true }))
    expect(document.querySelector('.lumina-img-lightbox-counter')?.textContent).toBe('2 / 3')

    vi.advanceTimersByTime(400)
    stage.dispatchEvent(new WheelEvent('wheel', { deltaX: -60, deltaY: 0, bubbles: true, cancelable: true }))
    expect(document.querySelector('.lumina-img-lightbox-counter')?.textContent).toBe('1 / 3')
  })

  it('opens all-images grid overview and jumps to selected slide', () => {
    openImageLightbox('', {
      items: [
        { src: 'https://example.com/a.png', title: 'First' },
        { src: 'https://example.com/b.png', title: 'Second' },
        { src: 'https://example.com/c.png', title: 'Third' }
      ],
      initialIndex: 0
    })

    const gridBtn = document.querySelector('[data-lumina-tooltip="All images & reorder grid"]') as HTMLButtonElement
    expect(gridBtn).not.toBeNull()
    gridBtn.click()

    const grid = document.querySelector('.lumina-img-lightbox-grid') as HTMLDivElement
    expect(grid.classList.contains('is-open')).toBe(true)

    const tiles = grid.querySelectorAll('.lumina-img-lightbox-grid-item')
    expect(tiles.length).toBe(3)
    ;(tiles[2] as HTMLButtonElement).click()

    expect(grid.classList.contains('is-open')).toBe(false)
    expect(document.querySelector('.lumina-img-lightbox-counter')?.textContent).toBe('3 / 3')
    expect(document.querySelector('.lumina-img-lightbox-title-text')?.textContent).toBe('Third')
  })
})
