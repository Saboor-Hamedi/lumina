/**
 * Project Structure Standard: features/media/videos/videoLightbox.ts
 * Borderless floating video player lightbox matching `imageLightbox.ts`.
 * Plays workspace videos (`.mp4`, `.webm`, `.mov`, etc.) with crisp native controls,
 * inline click-to-rename title pill, keyboard shortcuts (Esc to close, Space to play/pause),
 * and backdrop click-to-close.
 */

const CLOSE_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`
const PENCIL_SVG = `<svg width="10.5" height="10.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`

export interface OpenVideoLightboxOptions {
  title?: string
  onRename?: (newTitle: string) => void
}

export function openVideoLightbox(
  src: string,
  titleOrOptions?: string | OpenVideoLightboxOptions
): void {
  if (!src || typeof document === 'undefined') return

  const opts: OpenVideoLightboxOptions =
    typeof titleOrOptions === 'string' ? { title: titleOrOptions } : titleOrOptions || {}

  let currentTitle = (opts.title || 'Video').trim() || 'Video'
  let isRenaming = false
  let renameInput: HTMLInputElement | null = null

  const overlay = document.createElement('div')
  overlay.className = 'lumina-img-lightbox-overlay'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', currentTitle)
  overlay.tabIndex = 0
  overlay.style.cursor = 'default'

  const stage = document.createElement('div')
  stage.style.cssText =
    'position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;max-width:min(86vw,1080px);max-height:86vh;padding:16px;box-sizing:border-box;'
  stage.addEventListener('click', (e) => e.stopPropagation())

  const topPill = document.createElement('div')
  topPill.style.cssText =
    'display:inline-flex;align-items:center;gap:6px;max-width:min(76vw,640px);height:32px;padding:0 6px 0 10px;border-radius:999px;background:rgba(14,16,22,0.82);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 8px 24px rgba(0,0,0,0.38);'

  const renameWrap = document.createElement('div')
  renameWrap.className = 'lumina-img-lightbox-rename-wrap'

  const titleBtn = document.createElement('button')
  titleBtn.type = 'button'
  titleBtn.className = 'lumina-img-lightbox-title-btn'
  if (opts.onRename) {
    titleBtn.setAttribute('data-lumina-tooltip', 'Rename video')
    titleBtn.setAttribute('aria-label', 'Rename video')
  } else {
    titleBtn.style.cursor = 'default'
  }

  const titleText = document.createElement('span')
  titleText.className = 'lumina-img-lightbox-title-text'
  titleText.textContent = currentTitle
  titleBtn.appendChild(titleText)

  if (opts.onRename) {
    const editIcon = document.createElement('span')
    editIcon.className = 'lumina-img-lightbox-edit-icon'
    editIcon.innerHTML = PENCIL_SVG
    titleBtn.appendChild(editIcon)
  }

  const stopRename = (commit: boolean) => {
    if (!isRenaming || !renameInput) return
    const val = renameInput.value.trim()
    const toRemove = renameInput
    renameInput = null
    isRenaming = false
    toRemove.remove()
    titleBtn.style.display = 'inline-flex'

    if (commit && val && val !== currentTitle) {
      currentTitle = val
      titleText.textContent = currentTitle
      opts.onRename?.(currentTitle)
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: { message: `Renamed to "${currentTitle}"`, type: 'success', duration: 1800 }
        })
      )
    }
    overlay.focus()
  }

  const startRename = () => {
    if (!opts.onRename || isRenaming) return
    isRenaming = true
    titleBtn.style.display = 'none'

    const input = document.createElement('input')
    input.type = 'text'
    input.className = 'lumina-img-lightbox-rename-input'
    input.value = currentTitle
    input.placeholder = 'Video name…'
    input.setAttribute('aria-label', 'Rename video')
    renameInput = input

    input.addEventListener('mousedown', (e) => e.stopPropagation())
    input.addEventListener('click', (e) => e.stopPropagation())
    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') {
        e.preventDefault()
        stopRename(true)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        stopRename(false)
      }
    })
    input.addEventListener('blur', () => {
      if (isRenaming) stopRename(true)
    })

    renameWrap.appendChild(input)
    input.focus()
    input.select()
  }

  if (opts.onRename) {
    titleBtn.addEventListener('mousedown', (e) => e.stopPropagation())
    titleBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      startRename()
    })
  }

  renameWrap.appendChild(titleBtn)

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'lumina-img-lightbox-close'
  closeBtn.setAttribute('data-lumina-tooltip', 'Close (Esc)')
  closeBtn.setAttribute('aria-label', 'Close video player')
  closeBtn.innerHTML = CLOSE_SVG

  topPill.appendChild(renameWrap)
  topPill.appendChild(closeBtn)

  const video = document.createElement('video')
  video.src = src
  video.controls = true
  video.autoplay = true
  video.playsInline = true
  video.style.cssText =
    'display:block;max-width:min(84vw,1040px);max-height:76vh;width:auto;height:auto;border-radius:10px;background:#000;box-shadow:0 20px 60px rgba(0,0,0,0.55);outline:none;'

  stage.appendChild(topPill)
  stage.appendChild(video)
  overlay.appendChild(stage)

  const close = () => {
    if (isRenaming) stopRename(true)
    window.removeEventListener('keydown', onKeyDown, true)
    try {
      video.pause()
      video.removeAttribute('src')
      video.load()
    } catch {
      // Ignore media cleanup error
    }
    overlay.classList.remove('show')
    window.setTimeout(() => overlay.remove(), 140)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (isRenaming) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === ' ' && document.activeElement !== video) {
      e.preventDefault()
      if (video.paused) void video.play()
      else video.pause()
    }
  }

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    close()
  })
  overlay.addEventListener('click', () => close())
  window.addEventListener('keydown', onKeyDown, true)

  document.body.appendChild(overlay)
  requestAnimationFrame(() => {
    overlay.classList.add('show')
    overlay.focus()
  })
}
