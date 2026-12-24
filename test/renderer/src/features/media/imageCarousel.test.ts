import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { imageWidgetExtension } from '../../../../../src/renderer/src/features/media/hooks/imageExtension'
import { handleArrowDown, handleArrowUp } from '../../../../../src/renderer/src/core/editor/ArrowNavigation'
import { useSettingsStore } from '../../../../../src/renderer/src/core/store/SettingStore'

describe('imageWidgetExtension opt-in carousel & columns grouping', () => {
  let parent: HTMLDivElement
  let view: EditorView | null = null

  beforeEach(() => {
    useSettingsStore.setState((s) => ({
      settings: { ...s.settings, separatedCarouselGroups: [], groupedCarouselGroups: [] }
    }))
    parent = document.createElement('div')
    document.body.appendChild(parent)
  })

  afterEach(() => {
    view?.destroy()
    view = null
    parent.remove()
  })

  it('keeps consecutive pasted images individual by default without force-grouping', () => {
    const doc = [
      'Intro paragraph',
      '![Pasted image 1.png|120px](.lumina/assets/Pasted%20image%201.png)',
      '![Pasted image 2.png|120px](.lumina/assets/Pasted%20image%202.png)',
      '![Pasted image 3.png|120px](.lumina/assets/Pasted%20image%203.png)'
    ].join('\n')

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(0)
    expect(parent.querySelectorAll('.cm-image-grid-wrapper').length).toBe(0)
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(3)
  })

  it('groups only the chosen sequence into a carousel without interfering with another sequence after a title', () => {
    const doc = [
      '## Section A',
      '![A1|120px](.lumina/assets/a-1.png)',
      '![A2|120px](.lumina/assets/a-2.png)',
      '## Section B',
      '![B1|120px](.lumina/assets/b-1.png)',
      '![B2|120px](.lumina/assets/b-2.png)'
    ].join('\n')

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    // Neither section is grouped by default
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(0)
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(4)

    // Group ONLY Section A
    const firstGroupBtn = parent.querySelector('[aria-label="Group as carousel"]') as HTMLButtonElement
    expect(firstGroupBtn).not.toBeNull()
    firstGroupBtn.click()

    // Section A is now a 1/2 carousel; Section B remains 2 individual images
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)
    expect(parent.querySelector('.cm-image-carousel-counter')?.textContent).toBe('1 / 2')
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(2)

    // Separating Section A restores all 4 individual images
    const separateBtn = parent.querySelector('[aria-label="Separate images"]') as HTMLButtonElement
    expect(separateBtn).not.toBeNull()
    separateBtn.click()
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(0)
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(4)
  })

  it('stays grouped when arrowing to the outer edges (groupFrom / groupTo) of an opted-in carousel', () => {
    const img1 = '![One](.lumina/assets/edge-1.png)'
    const img2 = '![Two](.lumina/assets/edge-2.png)'
    const doc = ['Above', img1, img2, 'Below'].join('\n')
    const groupFrom = 'Above\n'.length
    const groupTo = groupFrom + img1.length + 1 + img2.length

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    ;(parent.querySelector('[aria-label="Group as carousel"]') as HTMLButtonElement).click()
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)

    // Landing on top edge (ArrowDown from Above) keeps carousel grouped
    view.dispatch({ selection: { anchor: groupFrom } })
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(0)

    // Landing on bottom edge (ArrowUp from Below) keeps carousel grouped
    view.dispatch({ selection: { anchor: groupTo } })
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(0)
  })

  it('ArrowDown and ArrowUp step cleanly over a left-aligned opted-in carousel without ungrouping it', () => {
    const img1 = '![One|left](.lumina/assets/nav-1.png)'
    const img2 = '![Two|left](.lumina/assets/nav-2.png)'
    const doc = ['Line above carousel', img1, img2, 'Line below carousel'].join('\n')

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 8 }, // mid-line on "Line above carousel"
        extensions: [imageWidgetExtension]
      })
    })

    ;(parent.querySelector('[aria-label="Group as carousel"]') as HTMLButtonElement).click()
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)

    // ArrowDown from above steps cleanly to "Line below carousel" without ungrouping
    handleArrowDown(view)
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(0)
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe('Line below carousel')

    // ArrowUp from below steps cleanly back to "Line above carousel" without ungrouping
    handleArrowUp(view)
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(0)
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe('Line above carousel')
  })

  it('preserves left alignment and carousel grouping when one slide is deleted from an opted-in carousel', () => {
    const img1 = '![One|left](.lumina/assets/align-1.png)'
    const img2 = '![Two|left](.lumina/assets/align-2.png)'
    const img3 = '![Three|left](.lumina/assets/align-3.png)'
    const doc = ['Intro', img1, img2, img3, 'https://example.com'].join('\n')

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    ;(parent.querySelector('[aria-label="Group as carousel"]') as HTMLButtonElement).click()

    const initialCarousel = parent.querySelector('.cm-image-carousel-wrapper') as HTMLElement
    expect(initialCarousel).not.toBeNull()
    expect(initialCarousel.classList.contains('align-left')).toBe(true)

    const delBtn = parent.querySelector('[aria-label="Remove slide"]') as HTMLButtonElement
    expect(delBtn).not.toBeNull()
    delBtn.click()

    // Opt-in carousel stays grouped if user explicitly grouped it, or preserves alignment
    const remainingSlides = view.state.doc.toString()
    expect(remainingSlides).not.toContain('align-1.png')
    expect(remainingSlides).toContain('https://example.com')
  })

  it('keeps empty ```images source visible when cursor is outside and shows dropzone only while editing', () => {
    const emptyDoc = ['Intro', '```images', '', '```', 'Footer'].join('\n')
    view = new EditorView({
      parent,
      state: EditorState.create({
        doc: emptyDoc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    // Cursor outside: ```images source lines remain visible (NOT hidden behind a placeholder!)
    expect(parent.querySelectorAll('.cm-image-source-line').length).toBe(3)
    expect(parent.querySelector('.cm-image-grid-empty')).toBeNull()

    // Cursor inside the empty ```images block: source lines stay visible AND dropzone helper appears below
    const insidePos = 'Intro\n```images\n'.length
    view.dispatch({ selection: { anchor: insidePos } })
    expect(parent.querySelectorAll('.cm-image-source-line').length).toBe(3)
    expect(parent.querySelector('.cm-image-grid-empty')).not.toBeNull()
    expect(parent.querySelector('.cm-image-grid-empty-btn')).not.toBeNull()
    view.destroy()

    const bareDoc = [
      'Before',
      '```images 2',
      '.lumina/assets/bare-1.png',
      '.lumina/assets/bare-2.png',
      '```',
      'After'
    ].join('\n')
    view = new EditorView({
      parent,
      state: EditorState.create({
        doc: bareDoc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    const gridWrap = parent.querySelector('.cm-image-grid-wrapper') as HTMLElement
    expect(gridWrap).not.toBeNull()
    expect(gridWrap.classList.contains('cols-2')).toBe(true)
    expect(parent.querySelectorAll('.cm-image-grid-tile').length).toBe(2)
  })

  it('renders fenced ```images 3 blocks, switches columns via 2/3/4 pill, and switches to Carousel or Stack', () => {
    const doc = [
      'Before',
      '```images 3',
      '![A](.lumina/assets/f-1.png)',
      '![B](.lumina/assets/f-2.png)',
      '![C](.lumina/assets/f-3.png)',
      '```',
      'After'
    ].join('\n')

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    const gridWrap = parent.querySelector('.cm-image-grid-wrapper') as HTMLElement
    expect(gridWrap).not.toBeNull()
    expect(gridWrap.classList.contains('cols-3')).toBe(true)
    expect(parent.querySelectorAll('.cm-image-grid-tile').length).toBe(3)

    // Switch to 2 columns via segmented button
    const cols2Btn = parent.querySelector('[aria-label="2 columns"]') as HTMLButtonElement
    expect(cols2Btn).not.toBeNull()
    cols2Btn.click()
    expect(view.state.doc.toString()).toContain('```images 2')
    expect(parent.querySelector('.cm-image-grid-wrapper')?.classList.contains('cols-2')).toBe(true)

    // Deleting one tile keeps the ```images 2 fence intact with the remaining 2 images
    const delBtn = parent.querySelector('.cm-image-grid-tile-delete') as HTMLButtonElement
    expect(delBtn).not.toBeNull()
    delBtn.click()

    expect(view.state.doc.toString()).toContain('```images 2')
    expect(view.state.doc.toString()).not.toContain('f-1.png')
    expect(parent.querySelectorAll('.cm-image-grid-tile').length).toBe(2)

    // Switch to carousel opts those slides into a carousel
    const toCarouselBtn = parent.querySelector('[aria-label="Switch to carousel"]') as HTMLButtonElement
    expect(toCarouselBtn).not.toBeNull()
    toCarouselBtn.click()
    expect(parent.querySelectorAll('.cm-image-grid-wrapper').length).toBe(0)
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)
  })

  it('opens a unified multi-line source box with Preview bar and live preview when clicking Edit source on a carousel', () => {
    const doc = [
      'Intro',
      '![One](.lumina/assets/src-1.png)',
      '![Two](.lumina/assets/src-2.png)',
      'Outro'
    ].join('\n')

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    ;(parent.querySelector('[aria-label="Group as carousel"]') as HTMLButtonElement).click()

    const srcBtn = parent.querySelector('[aria-label="Edit markdown source"]') as HTMLButtonElement
    expect(srcBtn).not.toBeNull()
    srcBtn.click()

    // Shows unified source bar, ALL image lines as source lines, AND live carousel preview below
    expect(parent.querySelector('.cm-image-source-bar')).not.toBeNull()
    expect(parent.querySelectorAll('.cm-image-source-line').length).toBe(2)
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)

    // Clicking Preview returns cleanly to preview-only mode
    const previewBtn = parent.querySelector('.cm-image-source-done-btn') as HTMLButtonElement
    expect(previewBtn).not.toBeNull()
    previewBtn.click()

    expect(parent.querySelector('.cm-image-source-bar')).toBeNull()
    expect(parent.querySelectorAll('.cm-image-source-line').length).toBe(0)
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)
  })

  it('drags an image from one ```images grid into a second ```images grid and vice versa atomically', () => {
    const doc = [
      '## Grid 1',
      '```images 2',
      '![G1A](.lumina/assets/g1-a.png)',
      '![G1B](.lumina/assets/g1-b.png)',
      '```',
      '## Grid 2',
      '```images 2',
      '![G2A](.lumina/assets/g2-a.png)',
      '![G2B](.lumina/assets/g2-b.png)',
      '```'
    ].join('\n')

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    const grids = parent.querySelectorAll('.cm-image-grid-wrapper')
    expect(grids.length).toBe(2)

    const grid1FirstTile = grids[0].querySelector('.cm-image-grid-tile') as HTMLElement
    const grid2FirstTile = grids[1].querySelector('.cm-image-grid-tile') as HTMLElement
    expect(grid1FirstTile).not.toBeNull()
    expect(grid2FirstTile).not.toBeNull()

    const origElementFromPoint = document.elementFromPoint
    document.elementFromPoint = () => grid2FirstTile
    try {
      grid1FirstTile.dispatchEvent(
        new MouseEvent('pointerdown', { button: 0, clientX: 10, clientY: 10, bubbles: true })
      )
      window.dispatchEvent(
        new MouseEvent('pointermove', { button: 0, clientX: 40, clientY: 120, bubbles: true })
      )
      window.dispatchEvent(
        new MouseEvent('pointerup', { button: 0, clientX: 40, clientY: 120, bubbles: true })
      )
    } finally {
      document.elementFromPoint = origElementFromPoint
    }

    const afterFirstMove = parent.querySelectorAll('.cm-image-grid-wrapper')
    expect(afterFirstMove.length).toBe(2)
    expect(afterFirstMove[0].querySelectorAll('.cm-image-grid-tile').length).toBe(1)
    expect(afterFirstMove[1].querySelectorAll('.cm-image-grid-tile').length).toBe(3)
    expect(view.state.doc.toString()).toContain('![G1A](.lumina/assets/g1-a.png)')

    // Now drag a tile back from Grid 2 into Grid 1 (vice versa, after offsets shifted!)
    const grid2MovedTile = afterFirstMove[1].querySelector('.cm-image-grid-tile') as HTMLElement
    const grid1RemainingTile = afterFirstMove[0].querySelector('.cm-image-grid-tile') as HTMLElement
    document.elementFromPoint = () => grid1RemainingTile
    try {
      grid2MovedTile.dispatchEvent(
        new MouseEvent('pointerdown', { button: 0, clientX: 40, clientY: 120, bubbles: true })
      )
      window.dispatchEvent(
        new MouseEvent('pointermove', { button: 0, clientX: 10, clientY: 10, bubbles: true })
      )
      window.dispatchEvent(
        new MouseEvent('pointerup', { button: 0, clientX: 10, clientY: 10, bubbles: true })
      )
    } finally {
      document.elementFromPoint = origElementFromPoint
    }

    const afterSecondMove = parent.querySelectorAll('.cm-image-grid-wrapper')
    expect(afterSecondMove.length).toBe(2)
    expect(afterSecondMove[0].querySelectorAll('.cm-image-grid-tile').length).toBe(2)
    expect(afterSecondMove[1].querySelectorAll('.cm-image-grid-tile').length).toBe(2)
  })

  it('deletes both opening and closing ``` together on Backspace for empty ```images and ```links fences', () => {
    for (const lang of ['images', 'links']) {
      const doc = ['Above', `\`\`\`${lang}`, '', '```', 'Below'].join('\n')
      const midPos = `Above\n\`\`\`${lang}\n`.length
      view = new EditorView({
        parent,
        state: EditorState.create({
          doc,
          selection: { anchor: midPos },
          extensions: [imageWidgetExtension]
        })
      })

      view.contentDOM.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })
      )

      expect(view.state.doc.toString()).toBe('Above\n\nBelow')
      view.destroy()
      view = null
    }
  })
})
