import { describe, it, expect, vi, afterEach } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  imageWidgetExtension,
  ImageWidget,
  markAssetDeleted,
  isAssetKnownMissing,
  invalidateAssetCache,
  reconcileWorkspaceAssets
} from '@renderer/features/media/hooks/imageExtension'
import { useSettingsStore } from '@renderer/core/store/SettingStore'

function createEditor(doc: string, anchor = 0): EditorView {
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  const state = EditorState.create({
    doc,
    selection: { anchor },
    extensions: [imageWidgetExtension]
  })
  return new EditorView({ state, parent })
}

describe('imageExtension sleek widget & side-by-side layout', () => {
  const originalApi = (window as any).api
  const originalCreateObjectURL = URL.createObjectURL

  afterEach(() => {
    ;(window as any).api = originalApi
    URL.createObjectURL = originalCreateObjectURL
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('renders hover toolbar and slim resize handle without bulky permanent header', () => {
    const view = createEditor('![Photo](https://example.com/photo.png)')
    const wrapper = view.dom.querySelector('.cm-image-widget-wrapper') as HTMLElement
    expect(wrapper).not.toBeNull()
    expect(wrapper.classList.contains('align-center')).toBe(true)
    expect(wrapper.classList.contains('is-floated')).toBe(false)
    expect(wrapper.querySelector('.image-widget-header')).toBeNull()
    expect(wrapper.querySelector('.image-widget-toolbar')).not.toBeNull()
    expect(wrapper.querySelector('.image-widget-resize-handle')).not.toBeNull()
    expect(wrapper.querySelector('.image-widget-size-badge')).not.toBeNull()
    view.destroy()
  })

  it('uses inline floated placement for left/right images so text remains editable beside the image', () => {
    const lineText = 'Notes on left ![diagram|240px|left](https://example.com/a.png) notes on right'
    const view = createEditor(lineText, 0)

    const wrapper = view.dom.querySelector('.cm-image-widget-wrapper') as HTMLElement
    expect(wrapper).not.toBeNull()
    expect(wrapper.classList.contains('align-left')).toBe(true)
    expect(wrapper.classList.contains('is-floated')).toBe(true)
    expect(wrapper.classList.contains('is-inline')).toBe(true)
    expect(view.dom.textContent).toContain('Notes on left ')
    expect(view.dom.textContent).toContain(' notes on right')

    // Moving cursor immediately after the image token keeps the image rendered (non-intersecting)
    const endOfImg = lineText.indexOf(')') + 1
    view.dispatch({ selection: { anchor: endOfImg + 2 } })
    expect(view.dom.querySelector('.cm-image-widget-wrapper')).not.toBeNull()
    view.destroy()
  })

  it('parses right-aligned standalone image as floated inline widget for adjacent paragraph flow', () => {
    const doc = '![chart|300px|right](https://example.com/chart.png)\nParagraph flowing beside image'
    const view = createEditor(doc, doc.indexOf('Paragraph'))

    const wrapper = view.dom.querySelector('.cm-image-widget-wrapper') as HTMLElement
    expect(wrapper).not.toBeNull()
    expect(wrapper.classList.contains('align-right')).toBe(true)
    expect(wrapper.classList.contains('is-floated')).toBe(true)
    expect(view.dom.textContent).toContain('Paragraph flowing beside image')
    view.destroy()
  })

  it('shows PulseLoader while loading a local asset and creates Blob with inferred MIME type', async () => {
    let resolveAsset!: (val: Uint8Array) => void
    const pendingAsset = new Promise<Uint8Array>((resolve) => {
      resolveAsset = resolve
    })
    const readAsset = vi.fn(() => pendingAsset)
    const createObjectURL = vi.fn((_blob: Blob | MediaSource) => 'blob:mock-webp')
    ;(window as any).api = { readAsset }
    URL.createObjectURL = createObjectURL

    const widget = new ImageWidget('WebP Shot', 'assets/shot.webp', 0, 29, null, true)
    const mockView = { state: { readOnly: false }, requestMeasure: vi.fn() } as unknown as EditorView
    const dom = widget.toDOM(mockView)

    expect(dom.querySelector('.image-widget-loading [data-testid="pulse-loader"]')).not.toBeNull()
    expect(readAsset).toHaveBeenCalledWith('assets/shot.webp')

    resolveAsset(new Uint8Array([82, 73, 70, 70]))
    await new Promise((r) => setTimeout(r, 10))

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const blobArg = createObjectURL.mock.calls[0][0] as Blob
    expect(blobArg.type).toBe('image/webp')
    const img = dom.querySelector('img') as HTMLImageElement
    expect(img.src).toContain('blob:mock-webp')
  })

  it('removes deleted sidebar asset from open editor without scroll jump and uses compact estimatedHeight', () => {
    const assetPath = '.lumina/assets/deleted-shot.png'
    invalidateAssetCache(assetPath)

    const scroller = document.createElement('div')
    scroller.className = 'editor-scroller'
    Object.defineProperty(scroller, 'scrollTop', {
      value: 320,
      writable: true,
      configurable: true
    })
    const parent = document.createElement('div')
    scroller.appendChild(parent)
    document.body.appendChild(scroller)

    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: `Intro\n![Shot](${assetPath})\nAfter`,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    markAssetDeleted(assetPath)
    expect(isAssetKnownMissing(assetPath)).toBe(true)

    // Removed cleanly from the open editor without jumping scroll
    expect(view.state.doc.toString()).toBe('Intro\nAfter')
    expect(scroller.scrollTop).toBe(320)
    expect(parent.querySelector('.cm-image-widget-wrapper')).toBeNull()

    const widget = new ImageWidget('Shot', assetPath, 0, 35, null, true)
    expect(widget.estimatedHeight).toBe(56)

    view.destroy()
    invalidateAssetCache(assetPath)
  })

  it('preserves .editor-scroller scrollTop and separated group state when deleting an image', () => {
    const img1 = '.lumina/assets/sep-1.png'
    const img2 = '.lumina/assets/sep-2.png'
    const img3 = '.lumina/assets/sep-3.png'
    markAssetDeleted(img2)

    const groupKey = [img1, img2, img3].slice().sort().join('|')
    useSettingsStore.setState((s) => ({
      settings: { ...s.settings, separatedCarouselGroups: [groupKey] }
    }))

    const scroller = document.createElement('div')
    scroller.className = 'editor-scroller'
    Object.defineProperty(scroller, 'scrollTop', {
      value: 480,
      writable: true,
      configurable: true
    })
    const parent = document.createElement('div')
    scroller.appendChild(parent)
    document.body.appendChild(scroller)

    const doc = [`![One](${img1})`, `![Two](${img2})`, `![Three](${img3})`].join('\n')
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(3)
    const removeBtn = parent.querySelector('.image-error-remove-btn') as HTMLButtonElement
    expect(removeBtn).not.toBeNull()

    removeBtn.click()

    expect(scroller.scrollTop).toBe(480)
    expect(view.state.doc.toString()).not.toContain(img2)
    // Remaining two images stay separated instead of collapsing into a carousel and jumping up
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(0)
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(2)

    view.destroy()
    invalidateAssetCache(img2)
  })

  it('reconciles externally deleted .lumina/assets files and removes them without touching adjacent mermaid/URL blocks', () => {
    const img1 = '.lumina/assets/ext-deleted-1.png'
    const img2 = '.lumina/assets/ext-kept-2.png'
    invalidateAssetCache(img1)
    invalidateAssetCache(img2)

    const parent = document.createElement('div')
    document.body.appendChild(parent)

    const doc = [
      `![Gone](${img1})`,
      '```mermaid',
      'graph TD; A-->B',
      '```',
      'https://example.com',
      `![Kept](${img2})`
    ].join('\n')

    // Cursor sits at pos 0 right on the deleted image line above the mermaid fence
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    // Simulate OS filesystem deletion: only img2 remains in .lumina/assets/
    reconcileWorkspaceAssets([img2])

    const nextDoc = view.state.doc.toString()
    expect(nextDoc).not.toContain(img1)
    expect(nextDoc).toContain(img2)
    expect(nextDoc).toContain('```mermaid')
    expect(nextDoc).toContain('https://example.com')

    // Cursor must stay on an empty line rather than landing on ```mermaid and exposing its source
    const cursorLine = view.state.doc.lineAt(view.state.selection.main.head)
    expect(cursorLine.text).toBe('')

    view.destroy()
    invalidateAssetCache(img1)
    invalidateAssetCache(img2)
  })
})
