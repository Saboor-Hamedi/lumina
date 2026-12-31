/**
 * Project Structure Standard: features/media/utils/imageWidgetToolbar.ts
 * Builds the floating Action Panel and inline Markdown source editor for standalone `ImageWidget`.
 */

import type { EditorView } from '@codemirror/view'
import { copyImageToClipboard } from '../hooks/imageClipboard'
import { decodeAssetPath } from './assetUrl'
import type { CarouselSlide } from '../hooks/imageCarouselWidget'
import {
  IMAGE_TOOLBAR_ICONS,
  createImageToolbar,
  createImageToolbarButton,
  createImageToolbarDivider
} from '../hooks/imageToolbar'
import { parseImageOnlyLine } from '../hooks/imageFenceUtils'
import { requestConfirm } from '../../modals/Confirm'
import { isDirectImageUrl, markAssetDeleted } from './imageAssetCache'
import {
  ensureGroupedCarouselGroupEffect,
  switchGroupToColumns
} from './imageStateFields'
import type { LocatedImageMatch } from './imageWidgetInteractions'

const createIcon = (svgString: string): Node | null => {
  const template = document.createElement('template')
  template.innerHTML = svgString.trim()
  return template.content.firstChild
}

const groupIcons = {
  layers: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 21h10a3 3 0 0 0 3-3V8"/></svg>`,
  columns: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7.5" height="16" rx="1.5"/><rect x="13.5" y="4" width="7.5" height="16" rx="1.5"/></svg>`
}

function createGroupButton(
  svg: string,
  title: string,
  onClick: (e: MouseEvent) => void
): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'image-widget-btn'
  btn.setAttribute('data-lumina-tooltip', title)
  btn.setAttribute('aria-label', title)
  const node = createIcon(svg)
  if (node) btn.appendChild(node)
  btn.onmousedown = (e) => {
    e.preventDefault()
    e.stopPropagation()
  }
  btn.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    onClick(e)
  }
  return btn
}

export interface StandaloneToolbarContext {
  view: EditorView
  wrap: HTMLElement
  card: HTMLElement
  body: HTMLElement
  img: HTMLImageElement
  caption: HTMLElement | null
  altText: string
  actualAlt: string
  url: string
  width: string
  align: string
  pos: number
  carouselGroupKey: string | null
  getLiveGroupKey: () => string | null
  onUpdate: ((newText: string) => void) | null
  locateImageMatch: () => LocatedImageMatch | null
  updateImage: (
    newWidth?: string,
    newAlign?: string,
    newAltText?: string,
    newUrl?: string
  ) => void
  removeImageFromNote: () => void
}

/**
 * Mounts the floating Action Panel, GIF badge, and inline Markdown source editor onto `card`.
 */
export function mountStandaloneToolbarAndSource(ctx: StandaloneToolbarContext): void {
  const {
    view,
    wrap,
    card,
    body,
    img,
    caption,
    altText,
    actualAlt,
    url,
    width,
    align,
    pos,
    carouselGroupKey,
    getLiveGroupKey,
    onUpdate,
    locateImageMatch,
    updateImage,
    removeImageFromNote
  } = ctx

  const toolbar = createImageToolbar()
  if (/\.gif(?:[?#].*)?$/i.test(url)) {
    const gifBadge = document.createElement('span')
    gifBadge.className = 'cm-image-gif-badge'
    gifBadge.textContent = 'GIF'
    card.appendChild(gifBadge)
  }

  const btnLeft = createImageToolbarButton({
    icon: IMAGE_TOOLBAR_ICONS.alignLeft,
    label: 'Align left',
    active: align === 'left',
    onClick: () => updateImage(undefined, 'left')
  })
  const btnCenter = createImageToolbarButton({
    icon: IMAGE_TOOLBAR_ICONS.alignCenter,
    label: 'Center',
    active: align === 'center',
    onClick: () => updateImage(undefined, 'center')
  })
  const btnRight = createImageToolbarButton({
    icon: IMAGE_TOOLBAR_ICONS.alignRight,
    label: 'Align right',
    active: align === 'right',
    onClick: () => updateImage(undefined, 'right')
  })

  let isSourceMode = false
  const btnSource = createImageToolbarButton({
    icon: IMAGE_TOOLBAR_ICONS.edit,
    label: 'Edit name / link'
  })

  const btnCopy = createImageToolbarButton({
    icon: IMAGE_TOOLBAR_ICONS.copy,
    label: 'Copy image',
    onClick: (_e, btn) => {
      const origHtml = btn.innerHTML
      copyImageToClipboard(url, () => {
        btn.innerHTML = IMAGE_TOOLBAR_ICONS.check
        btn.style.color = '#4ade80'
        setTimeout(() => {
          btn.innerHTML = origHtml
          btn.style.color = ''
        }, 2000)
      })
    }
  })

  const btnRemove = createImageToolbarButton({
    icon: IMAGE_TOOLBAR_ICONS.remove,
    label: 'Remove from note (keeps file)',
    onClick: () => removeImageFromNote()
  })

  const isLocalAsset = Boolean(url && !isDirectImageUrl(url))
  const btnDelete = isLocalAsset
    ? createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.trash,
        label: 'Delete image permanently',
        danger: true,
        onClick: async () => {
          if (view.state.readOnly) return
          const label = actualAlt || decodeAssetPath(url).split('/').pop() || 'this image'
          const confirmed = await requestConfirm({
            title: 'Delete image permanently?',
            message: `This will permanently delete "${label}" from your workspace assets and remove it from this note.`,
            confirmText: 'Delete',
            cancelText: 'Cancel',
            danger: true
          })
          if (!confirmed) return
          const cleanUrl = decodeAssetPath(url)
          if ((window as any).api?.deleteAsset) {
            ;(window as any).api
              .deleteAsset(cleanUrl)
              .then(() => {
                markAssetDeleted(cleanUrl)
                window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
              })
              .catch((err: any) => {
                if (!err?.message?.includes('ENOENT')) {
                  console.error('Failed to delete asset:', err)
                }
              })
          }
          removeImageFromNote()
        }
      })
    : null

  toolbar.appendChild(btnLeft)
  toolbar.appendChild(btnCenter)
  toolbar.appendChild(btnRight)
  toolbar.appendChild(createImageToolbarDivider())

  if (carouselGroupKey) {
    const collectAdjacentRun = () => {
      const doc = view.state.doc
      const found = locateImageMatch()
      const anchorPos = Math.min(Math.max(0, found ? found.from : pos), doc.length)
      const currentLine = doc.lineAt(anchorPos)
      let startLineNo = currentLine.number
      while (startLineNo > 1) {
        const prevLine = doc.line(startLineNo - 1)
        if (prevLine.text.trim() === '' || parseImageOnlyLine(prevLine.from, prevLine.text)) {
          startLineNo--
        } else {
          break
        }
      }
      let endLineNo = currentLine.number
      while (endLineNo < doc.lines) {
        const nextLine = doc.line(endLineNo + 1)
        if (nextLine.text.trim() === '' || parseImageOnlyLine(nextLine.from, nextLine.text)) {
          endLineNo++
        } else {
          break
        }
      }
      const slides: CarouselSlide[] = []
      for (let ln = startLineNo; ln <= endLineNo; ln++) {
        const lObj = doc.line(ln)
        const parsed = parseImageOnlyLine(lObj.from, lObj.text)
        if (parsed) slides.push(...parsed)
      }
      return {
        slides,
        groupFrom: doc.line(startLineNo).from,
        groupTo: doc.line(endLineNo).to
      }
    }

    const btnStack = createGroupButton(groupIcons.layers, 'Group as carousel', () => {
      const doc = view.state.doc
      const liveKey = getLiveGroupKey() || carouselGroupKey
      if (!liveKey) return
      const { groupFrom, groupTo } = collectAdjacentRun()
      const sel = view.state.selection.main
      const selInsideGroup = sel.from <= groupTo && sel.to >= groupFrom
      const safeOutside = groupTo < doc.length ? groupTo : groupFrom > 0 ? groupFrom - 1 : 0

      view.dispatch({
        effects: [ensureGroupedCarouselGroupEffect.of(liveKey)],
        ...(selInsideGroup ? { selection: { anchor: safeOutside } } : {})
      })
      if (view.requestMeasure) view.requestMeasure()
    })
    const btnCols = createGroupButton(groupIcons.columns, 'Side-by-side columns', () => {
      const { slides } = collectAdjacentRun()
      if (slides.length >= 2) {
        switchGroupToColumns(view, slides)
      }
    })
    toolbar.appendChild(btnStack)
    toolbar.appendChild(btnCols)
  }

  // Hide the inline source/pencil rename button inside table cells (images there are renamed via caption/lightbox)
  if (!onUpdate) toolbar.appendChild(btnSource)
  toolbar.appendChild(btnCopy)
  toolbar.appendChild(createImageToolbarDivider())
  toolbar.appendChild(btnRemove)
  if (btnDelete) toolbar.appendChild(btnDelete)
  card.appendChild(toolbar)

  // Inline Markdown Source Editor
  const sourceContainer = document.createElement('span')
  sourceContainer.className = 'image-widget-source-container'
  sourceContainer.setAttribute('contenteditable', 'false')

  const sourceTextarea = document.createElement('textarea')
  sourceTextarea.className = 'image-widget-source-textarea'
  sourceTextarea.spellcheck = false
  sourceTextarea.value = `![${altText}](${url})`

  const adjustHeight = () => {
    sourceTextarea.style.height = 'auto'
    sourceTextarea.style.height = `${sourceTextarea.scrollHeight}px`
  }

  const toggleSourceMode = (commit: boolean) => {
    if (!isSourceMode) {
      isSourceMode = true
      btnSource.classList.add('active')
      wrap.classList.add('is-source-mode')
      const currentW = card.offsetWidth || body.offsetWidth
      if (currentW > 0) {
        card.style.width = `${Math.max(240, currentW)}px`
      }
      sourceTextarea.value = `![${altText}](${url})`
      body.style.display = 'none'
      sourceContainer.style.display = 'block'
      if (caption) caption.style.display = 'none'
      adjustHeight()
      sourceTextarea.focus()
      if (view?.requestMeasure) view.requestMeasure()
    } else {
      isSourceMode = false
      btnSource.classList.remove('active')
      wrap.classList.remove('is-source-mode')
      if (commit) {
        const rawText = sourceTextarea.value.trim()
        const allMatches = Array.from(rawText.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g))
        if (allMatches.length >= 2) {
          sourceContainer.style.display = 'none'
          body.style.display = 'flex'
          if (caption) caption.style.display = 'block'
          if (onUpdate) {
            onUpdate(rawText)
          } else {
            const found = locateImageMatch()
            if (found) {
              view.dispatch({
                changes: { from: found.from, to: found.from + found.len, insert: rawText },
                selection: {
                  anchor:
                    found.from + rawText.length < view.state.doc.length
                      ? found.from + rawText.length + 1
                      : found.from + rawText.length
                }
              })
            }
          }
          if (view?.requestMeasure) view.requestMeasure()
          return
        } else if (allMatches.length === 1) {
          const m = allMatches[0]
          const parts = m[1].split('|')
          const newAltText = parts[0] ? parts[0].trim() : ''
          let newWidth: string | undefined = undefined
          let newAlign: string | undefined = undefined
          for (let i = 1; i < parts.length; i++) {
            const p = parts[i].toLowerCase().trim()
            if (['left', 'center', 'right'].includes(p)) newAlign = p
            else newWidth = p
          }
          updateImage(newWidth, newAlign, newAltText, m[2])
        }
      }
      sourceContainer.style.display = 'none'
      body.style.display = 'flex'
      if (caption) caption.style.display = 'block'
      if (width !== 'auto') {
        wrap.classList.add('has-custom-width')
        card.style.width = width
        body.style.width = width
        img.style.maxHeight = 'none'
        img.style.height = 'auto'
      } else {
        wrap.classList.remove('has-custom-width')
        card.style.width = 'fit-content'
        body.style.width = 'auto'
        img.style.maxHeight = ''
        img.style.height = ''
      }
      if (view?.requestMeasure) view.requestMeasure()
    }
  }

  const stopPropagation = (e: Event) => e.stopPropagation()
  sourceTextarea.addEventListener('keyup', stopPropagation)
  sourceTextarea.addEventListener('keypress', stopPropagation)
  sourceTextarea.addEventListener('input', (e) => {
    e.stopPropagation()
    adjustHeight()
  })
  sourceTextarea.addEventListener('beforeinput', stopPropagation)
  sourceTextarea.addEventListener('paste', stopPropagation)
  sourceTextarea.addEventListener('copy', stopPropagation)
  sourceTextarea.addEventListener('cut', stopPropagation)
  sourceTextarea.addEventListener('mousedown', stopPropagation)
  sourceTextarea.addEventListener('mouseup', stopPropagation)
  sourceTextarea.addEventListener('pointerdown', stopPropagation)
  sourceTextarea.addEventListener('pointerup', stopPropagation)
  sourceTextarea.addEventListener('click', stopPropagation)
  sourceTextarea.addEventListener('focus', stopPropagation)
  sourceTextarea.addEventListener('blur', (e) => {
    e.stopPropagation()
    if (!isSourceMode) return
    window.setTimeout(() => {
      if (isSourceMode && document.activeElement !== sourceTextarea) {
        toggleSourceMode(true)
      }
    }, 120)
  })
  sourceTextarea.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      toggleSourceMode(false)
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      toggleSourceMode(true)
    }
  })

  btnSource.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    toggleSourceMode(isSourceMode)
  })

  sourceContainer.addEventListener('mousedown', stopPropagation)
  sourceContainer.addEventListener('pointerdown', stopPropagation)
  sourceContainer.addEventListener('click', stopPropagation)
  sourceContainer.appendChild(sourceTextarea)
  card.appendChild(sourceContainer)
}
