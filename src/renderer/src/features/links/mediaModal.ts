/**
 * Borderless Cinema & Visual Peek Modals (`mediaModal.ts`)
 *
 * - `openYouTubeModal`: Borderless 16:9 YouTube iframe modal with instant audio stop on close.
 * - `openMediaPeekModal`: Borderless high-res image/pin peek modal for Pinterest, social posts & OG media.
 * - `openExternalUrl` & `handleExternalLinkClick`: Shared validated external link router.
 */

import {
  buildYouTubeEmbedUrl,
  extractYouTubeId,
  extractYouTubeStartSeconds,
  isHttpUrl,
  normalizeClickableUrl
} from './urlParser'
import { useSettingStore } from '../../core/store/SettingStore'
import { resolveLinkCardSettings } from './linkCardConfig'
import { createIconButton, LINK_ICONS } from './linkIcons'
import { openUrlInBrowserTab } from '../browser'
import './linkEmbed.css'

let activeCloseFn: (() => void) | null = null

export function closeYouTubeModal(): void {
  if (activeCloseFn) {
    activeCloseFn()
  }
}

export function openExternalUrl(url: string): void {
  const normalized = normalizeClickableUrl(url)
  if (!normalized) return
  const api = (window as any).api
  if (api?.openExternal) {
    api.openExternal(normalized)
  } else if (typeof window !== 'undefined') {
    window.open(normalized, '_blank', 'noopener,noreferrer')
  }
}

/**
 * Opens a URL inside Lumina's dedicated multi-tab embedded browser workspace tab (`Lumina Browser`),
 * shared by both Note Links and Lumina Chat links.
 */
export function openInLuminaBrowser(url: string, title?: string): void {
  const normalized = normalizeClickableUrl(url)
  if (!normalized) return
  closeYouTubeModal()
  openUrlInBrowserTab(normalized, title)
}

/**
 * Legacy modal-based native WebView helper (retained for reference).
 */
export function openInLuminaBrowserModal(url: string, title?: string): void {
  const normalized = normalizeClickableUrl(url)
  if (!normalized) return
  url = normalized
  const api = (window as any).api
  if (!api?.openInAppBrowser || typeof document === 'undefined') {
    if (!openWebModal(url, title)) openExternalUrl(url)
    return
  }

  closeYouTubeModal()

  const overlay = document.createElement('div')
  overlay.className = 'yt-modal-overlay native-web-overlay'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', title || 'Lumina Browser')

  let closed = false
  let unlistenNative: (() => void) | null = null
  let unlistenBounds: (() => void) | null = null

  const applyFrameBounds = (bounds?: { x: number; y: number; width: number; height: number } | null) => {
    if (!bounds || typeof bounds.x !== 'number' || typeof bounds.width !== 'number') return
    frame.style.position = 'fixed'
    frame.style.left = `${Math.round(bounds.x)}px`
    frame.style.top = `${Math.round(bounds.y)}px`
    frame.style.width = `${Math.round(bounds.width)}px`
    frame.style.height = `${Math.round(bounds.height)}px`
    frame.style.transform = 'none'
  }

  const close = (fromNative = false) => {
    if (closed) return
    closed = true
    if (activeCloseFn === closeModal) activeCloseFn = null
    if (unlistenNative) {
      unlistenNative()
      unlistenNative = null
    }
    if (unlistenBounds) {
      unlistenBounds()
      unlistenBounds = null
    }
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('close-lightbox', closeModal)
    // Remove overlay immediately so closing the native WebView never flashes a lingering backdrop
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay)
    if (!fromNative && api.closeInAppBrowser) {
      Promise.resolve(api.closeInAppBrowser()).catch(() => {})
    }
  }

  const closeModal = () => close(false)
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      closeModal()
    }
  }

  const frame = document.createElement('div')
  frame.className = 'native-web-frame'

  const controls = document.createElement('div')
  controls.className = 'yt-modal-controls native-web-controls'
  controls.appendChild(
    createIconButton('yt-modal-ctrl-btn', LINK_ICONS.externalLg, 'Open in system browser', () => {
      openExternalUrl(url)
      closeModal()
    })
  )
  controls.appendChild(
    createIconButton('yt-modal-ctrl-btn', LINK_ICONS.closeLg, 'Close (Esc)', closeModal)
  )
  controls.addEventListener('click', (e) => e.stopPropagation())
  frame.appendChild(controls)
  overlay.appendChild(frame)

  document.body.appendChild(overlay)

  activeCloseFn = closeModal
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal()
  })
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('close-lightbox', closeModal)

  if (typeof api.onInAppBrowserClosed === 'function') {
    unlistenNative = api.onInAppBrowserClosed(() => close(true))
  }
  if (typeof api.onInAppBrowserBounds === 'function') {
    unlistenBounds = api.onInAppBrowserBounds((bounds: any) => applyFrameBounds(bounds))
  }

  requestAnimationFrame(() => overlay.classList.add('show'))

  Promise.resolve(api.openInAppBrowser(url, title))
    .then((bounds: any) => {
      if (!closed && bounds) applyFrameBounds(bounds)
    })
    .catch(() => {
      close(true)
      if (!openWebModal(url, title)) openExternalUrl(url)
    })
}

function mountModalOverlay(
  overlay: HTMLElement,
  stage: HTMLElement,
  externalUrl: string,
  externalLabel: string,
  onBeforeClose?: () => void
): () => void {
  closeYouTubeModal()

  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    if (activeCloseFn === close) activeCloseFn = null
    overlay.classList.remove('show')
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('close-lightbox', close)
    onBeforeClose?.()
    setTimeout(() => {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay)
    }, 160)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      close()
    }
  }

  const controls = document.createElement('div')
  controls.className = 'yt-modal-controls'
  controls.appendChild(
    createIconButton('yt-modal-ctrl-btn', LINK_ICONS.externalLg, externalLabel, () =>
      openExternalUrl(externalUrl)
    )
  )
  controls.appendChild(
    createIconButton('yt-modal-ctrl-btn', LINK_ICONS.closeLg, 'Close (Esc)', close)
  )
  stage.appendChild(controls)
  overlay.appendChild(stage)
  document.body.appendChild(overlay)

  activeCloseFn = close
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close()
  })
  stage.addEventListener('click', (e) => e.stopPropagation())
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('close-lightbox', close)

  requestAnimationFrame(() => overlay.classList.add('show'))
  return close
}

/**
 * Opens a borderless 16:9 YouTube iframe modal for the given URL or 11-char video ID.
 */
export function openYouTubeModal(urlOrId: string, title?: string): boolean {
  const videoId = extractYouTubeId(urlOrId, { allowRawId: true })
  if (!videoId || typeof document === 'undefined') return false

  const startSec = extractYouTubeStartSeconds(urlOrId)
  const embedUrl = buildYouTubeEmbedUrl(videoId, startSec)
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}${startSec ? `&t=${startSec}s` : ''}`

  const overlay = document.createElement('div')
  overlay.className = 'yt-modal-overlay image-lightbox-overlay'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', title || 'YouTube Video')

  const stage = document.createElement('div')
  stage.className = 'yt-modal-stage'

  const iframe = document.createElement('iframe')
  iframe.className = 'yt-modal-iframe'
  iframe.src = embedUrl
  iframe.title = title || 'YouTube video player'
  iframe.allow =
    'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'
  iframe.allowFullscreen = true
  iframe.referrerPolicy = 'strict-origin-when-cross-origin'
  stage.appendChild(iframe)

  mountModalOverlay(overlay, stage, watchUrl, 'Open on YouTube', () => {
    iframe.src = 'about:blank'
  })
  return true
}

export interface MediaPeekOptions {
  imageUrl: string
  url: string
  title?: string
  subtitle?: string
}

/**
 * Opens a borderless high-res Visual Media Peek modal (Pinterest pins, social posts, OG visuals).
 */
export function openMediaPeekModal(opts: MediaPeekOptions): boolean {
  if (!opts.imageUrl || !isHttpUrl(opts.imageUrl) || typeof document === 'undefined') {
    return false
  }

  const overlay = document.createElement('div')
  overlay.className = 'yt-modal-overlay peek-modal-overlay image-lightbox-overlay'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', opts.title || 'Media preview')

  const stage = document.createElement('div')
  stage.className = 'peek-modal-stage'

  const img = document.createElement('img')
  img.className = 'peek-modal-img'
  img.src = opts.imageUrl
  img.alt = opts.title || ''
  img.decoding = 'async'
  stage.appendChild(img)

  if (opts.title || opts.subtitle) {
    const caption = document.createElement('div')
    caption.className = 'peek-modal-caption'
    if (opts.title) {
      const t = document.createElement('div')
      t.className = 'peek-modal-title'
      t.textContent = opts.title
      caption.appendChild(t)
    }
    if (opts.subtitle) {
      const s = document.createElement('div')
      s.className = 'peek-modal-sub'
      s.textContent = opts.subtitle
      caption.appendChild(s)
    }
    stage.appendChild(caption)
  }

  mountModalOverlay(overlay, stage, opts.url, 'Open original link')
  return true
}

/**
 * Opens a borderless centered in-app website modal matching the YouTube cinema modal.
 * Includes floating top-right controls to pop out to Lumina Browser / system browser or close (Esc).
 */
export function openWebModal(url: string, title?: string): boolean {
  if (!url || !isHttpUrl(url) || typeof document === 'undefined') return false

  const overlay = document.createElement('div')
  overlay.className = 'yt-modal-overlay web-modal-overlay image-lightbox-overlay'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', title || 'Website Preview')

  const stage = document.createElement('div')
  stage.className = 'web-modal-stage'

  const iframe = document.createElement('iframe')
  iframe.className = 'web-modal-iframe'
  iframe.src = url
  iframe.title = title || 'Website preview'
  iframe.setAttribute(
    'sandbox',
    'allow-scripts allow-same-origin allow-forms allow-popups allow-presentation'
  )
  iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture'
  iframe.allowFullscreen = true
  iframe.referrerPolicy = 'strict-origin-when-cross-origin'
  stage.appendChild(iframe)

  mountModalOverlay(overlay, stage, url, 'Open in browser', () => {
    iframe.src = 'about:blank'
  })
  return true
}

/**
 * Shared external link click router:
 * - Direct YouTube video URLs -> opens the borderless 16:9 YouTube iframe modal (when enabled).
 * - All other websites -> opens Lumina's borderless centered native WebView modal (when
 *   `openLinksInApp` is enabled), falling back to the iframe modal or system browser.
 */
export function handleExternalLinkClick(url: string, title?: string): void {
  const normalized = normalizeClickableUrl(url)
  if (!normalized) return
  const cfg = resolveLinkCardSettings(useSettingStore.getState().settings)
  if (cfg.youtubeOpenInModal && extractYouTubeId(normalized) && openYouTubeModal(normalized, title)) {
    return
  }
  if (cfg.openLinksInApp) {
    openInLuminaBrowser(normalized, title)
    return
  }
  openExternalUrl(normalized)
}
