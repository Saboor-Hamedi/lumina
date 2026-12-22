import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { imageWidgetExtension } from '../../../../../src/renderer/src/features/media/hooks/imageExtension'
import { useSettingsStore } from '../../../../../src/renderer/src/core/store/SettingStore'

describe('imageWidgetExtension carousel grouping', () => {
  let parent: HTMLDivElement
  let view: EditorView | null = null

  beforeEach(() => {
    useSettingsStore.setState((s) => ({
      settings: { ...s.settings, separatedCarouselGroups: [] }
    }))
    parent = document.createElement('div')
    document.body.appendChild(parent)
  })

  afterEach(() => {
    view?.destroy()
    view = null
    parent.remove()
  })

  it('groups consecutive pasted images into a single Instagram-style album when cursor is outside', () => {
    const doc = [
      'Intro paragraph',
      '![Pasted image 1.png](.lumina/assets/Pasted%20image%201.png)',
      '![Pasted image 2.png](.lumina/assets/Pasted%20image%202.png)',
      '![Pasted image 3.png](.lumina/assets/Pasted%20image%203.png)'
    ].join('\n')

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    const carousels = parent.querySelectorAll('.cm-image-carousel-wrapper')
    expect(carousels.length).toBe(1)
    expect(parent.querySelector('.cm-image-carousel-counter')?.textContent).toBe('1 / 3')
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(0)
  })

  it('separates and regroups images when clicking the Separate / Group toggle buttons', () => {
    const doc = [
      'Header',
      '![Pasted image 1.png](.lumina/assets/Pasted%20image%201.png)',
      '![Pasted image 2.png](.lumina/assets/Pasted%20image%202.png)'
    ].join('\n')

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)

    const separateBtn = parent.querySelector('[aria-label="Separate images"]') as HTMLButtonElement
    expect(separateBtn).not.toBeNull()
    separateBtn.click()

    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(0)
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(2)

    const groupBtn = parent.querySelector('[aria-label="Group as carousel"]') as HTMLButtonElement
    expect(groupBtn).not.toBeNull()
    groupBtn.click()

    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)
  })

  it('groups consecutive images even when one has |left alignment and blank lines between them', () => {
    const doc = [
      'Intro',
      '![48 laws|251px|left](.lumina/assets/Pasted%20image%201797912441887.png)',
      '',
      '![Pasted image 1797918198045.png](.lumina/assets/Pasted%20image%201797918198045.png)'
    ].join('\n')

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [imageWidgetExtension]
      })
    })

    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)
    expect(parent.querySelector('.cm-image-carousel-counter')?.textContent).toBe('1 / 2')
    expect(parent.querySelectorAll('.cm-image-widget-wrapper').length).toBe(0)
  })

  it('collapses into preview immediately when moving cursor off blank line between images', () => {
    const img1 = '![48 laws|251px|left](.lumina/assets/Pasted%20image%201797912441887.png)'
    const img2 = '![Pasted image 1797918198045.png](.lumina/assets/Pasted%20image%201797918198045.png)'
    const doc = ['Intro', img1, '', img2].join('\n')
    const blankLinePos = 'Intro\n'.length + img1.length + 1

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: blankLinePos },
        extensions: [imageWidgetExtension]
      })
    })

    // Cursor on blank line between images exposes source
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(0)

    // Clicking another part of the editor immediately collapses into single album preview
    view.dispatch({ selection: { anchor: 0 } })
    expect(parent.querySelectorAll('.cm-image-carousel-wrapper').length).toBe(1)
    expect(parent.querySelector('.cm-image-carousel-counter')?.textContent).toBe('1 / 2')
  })
})
