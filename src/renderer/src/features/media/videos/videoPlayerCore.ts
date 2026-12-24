/**
 * Shared Lightweight Video Player Core (`media/videos/videoPlayerCore.ts`)
 *
 * Reusable frosted-glass video player DOM builder shared across:
 * - Standalone videos (`videoExtension.ts`)
 * - Grouped video carousels (`videoCarouselWidget.ts`)
 * - Side-by-side ` ```videos ` column grids (`videoGridWidget.ts`)
 */

import {
  getCachedAssetUrl,
  isDirectImageUrl,
  resolveLocalAssetUrl
} from '../hooks/imageExtension'

export const VIDEO_ICONS = {
  loop: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>`,
  drag: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/></svg>`,
  play: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><polygon points="7 4 20 12 7 20 7 4"/></svg>`,
  pause: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`,
  volumeOn: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`,
  volumeOff: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`,
  fullscreen: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`,
  prev: `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`,
  next: `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`
}

export function formatVideoTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const total = Math.floor(sec)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

export interface VideoPlayerOptions {
  url: string
  loop: boolean
  compact?: boolean
  inCarousel?: boolean
  onRemove?: () => void
}

export interface VideoPlayerHandle {
  frame: HTMLDivElement
  video: HTMLVideoElement
  setSource: (url: string, loop: boolean) => void
  pause: () => void
}

/** Builds a lightweight, borderless Lumina video player with frosted hover controls. */
export function createVideoPlayerFrame(opts: VideoPlayerOptions): VideoPlayerHandle {
  const frame = document.createElement('div')
  frame.className = `cm-video-frame is-loading${opts.compact ? ' is-compact' : ''}${opts.inCarousel ? ' is-carousel' : ''}`

  const video = document.createElement('video')
  video.className = 'cm-video-el'
  video.playsInline = true
  video.controls = false

  const fallbackBox = document.createElement('div')
  fallbackBox.className = 'cm-video-fallback'
  const fallbackText = document.createElement('span')
  fallbackText.textContent = 'Video unavailable'
  const retryBtn = document.createElement('button')
  retryBtn.type = 'button'
  retryBtn.className = 'cm-video-fallback-btn'
  retryBtn.textContent = 'Retry'
  fallbackBox.appendChild(fallbackText)
  fallbackBox.appendChild(retryBtn)

  if (opts.onRemove) {
    const removeBtn = document.createElement('button')
    removeBtn.type = 'button'
    removeBtn.className = 'cm-video-fallback-btn danger'
    removeBtn.textContent = 'Remove'
    removeBtn.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      opts.onRemove?.()
    }
    fallbackBox.appendChild(removeBtn)
  }

  const centerPlay = document.createElement('button')
  centerPlay.type = 'button'
  centerPlay.className = 'cm-video-center-play'
  centerPlay.innerHTML = VIDEO_ICONS.play
  centerPlay.setAttribute('aria-label', 'Play video')

  const durationPill = document.createElement('span')
  durationPill.className = 'cm-video-duration-pill'

  const loopBadge = document.createElement('span')
  loopBadge.className = 'cm-video-loop-badge'
  loopBadge.textContent = 'LOOP'

  const controlsBar = document.createElement('div')
  controlsBar.className = 'cm-video-controls-bar'
  controlsBar.addEventListener('pointerdown', (e) => e.stopPropagation())
  controlsBar.addEventListener('click', (e) => e.stopPropagation())

  const playBtn = document.createElement('button')
  playBtn.type = 'button'
  playBtn.className = 'cm-video-ctrl-btn'
  playBtn.innerHTML = VIDEO_ICONS.play
  playBtn.setAttribute('aria-label', 'Play or pause')

  const progressTrack = document.createElement('div')
  progressTrack.className = 'cm-video-progress-track'
  const progressFill = document.createElement('div')
  progressFill.className = 'cm-video-progress-fill'
  progressTrack.appendChild(progressFill)

  const timeLabel = document.createElement('span')
  timeLabel.className = 'cm-video-time'
  timeLabel.textContent = '0:00'

  const muteBtn = document.createElement('button')
  muteBtn.type = 'button'
  muteBtn.className = 'cm-video-ctrl-btn'
  muteBtn.setAttribute('aria-label', 'Toggle mute')

  const fsBtn = document.createElement('button')
  fsBtn.type = 'button'
  fsBtn.className = 'cm-video-ctrl-btn'
  fsBtn.innerHTML = VIDEO_ICONS.fullscreen
  fsBtn.setAttribute('data-lumina-tooltip', 'Fullscreen')
  fsBtn.setAttribute('aria-label', 'Fullscreen')

  controlsBar.appendChild(playBtn)
  controlsBar.appendChild(progressTrack)
  controlsBar.appendChild(timeLabel)
  controlsBar.appendChild(muteBtn)
  controlsBar.appendChild(fsBtn)

  let currentUrl = opts.url
  let currentLoop = opts.loop
  let loadToken = 0

  const syncMuteUi = () => {
    muteBtn.innerHTML = video.muted ? VIDEO_ICONS.volumeOff : VIDEO_ICONS.volumeOn
    muteBtn.setAttribute('data-lumina-tooltip', video.muted ? 'Unmute' : 'Mute')
  }

  const syncPlayUi = () => {
    const playing = !video.paused && !video.ended
    frame.classList.toggle('is-playing', playing)
    playBtn.innerHTML = playing ? VIDEO_ICONS.pause : VIDEO_ICONS.play
  }

  const syncTimeUi = () => {
    const dur = video.duration || 0
    const cur = video.currentTime || 0
    const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0
    progressFill.style.width = `${pct}%`
    timeLabel.textContent =
      dur > 0 ? `${formatVideoTime(cur)} / ${formatVideoTime(dur)}` : formatVideoTime(cur)
  }

  const togglePlay = () => {
    if (video.paused || video.ended) void video.play().catch(() => {})
    else video.pause()
  }

  const loadSource = (url: string, loop: boolean, isSlideSwitch = false) => {
    currentUrl = url
    currentLoop = loop
    const token = ++loadToken

    // Lock current rendered dimensions during slide switch so the frame NEVER collapses or shakes
    if (isSlideSwitch) {
      const rect = frame.getBoundingClientRect()
      if (rect.width > 40 && rect.height > 40) {
        frame.style.minWidth = `${Math.round(rect.width)}px`
        frame.style.minHeight = `${Math.round(rect.height)}px`
      }
      frame.classList.add('is-switching')
    } else {
      frame.classList.add('is-loading')
    }

    video.pause()
    video.loop = loop
    video.muted = loop
    video.autoplay = loop
    video.preload = loop ? 'auto' : 'metadata'
    loopBadge.style.display = loop ? '' : 'none'
    durationPill.classList.remove('has-duration')
    progressFill.style.width = '0%'
    timeLabel.textContent = '0:00'
    syncMuteUi()
    syncPlayUi()

    frame.classList.remove('is-broken')

    const applySrc = (resolved: string | null) => {
      if (token !== loadToken) return
      if (!resolved) {
        frame.classList.remove('is-loading', 'is-switching')
        frame.style.minWidth = ''
        frame.style.minHeight = ''
        frame.classList.add('is-broken')
        return
      }
      if (video.src !== resolved) {
        video.src = resolved
        video.load()
      }
      if (loop) {
        void video.play().catch(() => {})
      }
    }

    if (isDirectImageUrl(url)) {
      applySrc(url)
    } else {
      const cached = getCachedAssetUrl(url)
      if (cached) applySrc(cached)
      else void resolveLocalAssetUrl(url).then(applySrc)
    }
  }

  playBtn.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    togglePlay()
  }
  centerPlay.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    togglePlay()
  }
  video.addEventListener('click', (e) => {
    e.stopPropagation()
    togglePlay()
  })
  video.addEventListener('dblclick', (e) => {
    e.preventDefault()
    e.stopPropagation()
    void video.requestFullscreen?.().catch(() => {})
  })
  muteBtn.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    video.muted = !video.muted
    syncMuteUi()
  }
  fsBtn.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    void video.requestFullscreen?.().catch(() => {})
  }

  const seekAtClientX = (clientX: number) => {
    const rect = progressTrack.getBoundingClientRect()
    if (rect.width <= 0 || !Number.isFinite(video.duration) || video.duration <= 0) return
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    video.currentTime = ratio * video.duration
    syncTimeUi()
  }
  progressTrack.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    seekAtClientX(e.clientX)
    const onMove = (ev: PointerEvent) => seekAtClientX(ev.clientX)
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  })

  video.addEventListener('play', syncPlayUi)
  video.addEventListener('pause', syncPlayUi)
  video.addEventListener('ended', syncPlayUi)
  video.addEventListener('timeupdate', syncTimeUi)
  video.addEventListener('loadedmetadata', () => {
    frame.classList.remove('is-loading', 'is-broken')
    if (Number.isFinite(video.duration) && video.duration > 0) {
      durationPill.textContent = formatVideoTime(video.duration)
      durationPill.classList.add('has-duration')
    }
    syncTimeUi()
    syncPlayUi()
  })
  video.addEventListener('loadeddata', () => {
    frame.classList.remove('is-loading', 'is-switching', 'is-broken')
    frame.style.minWidth = ''
    frame.style.minHeight = ''
  })
  video.addEventListener('error', () => {
    frame.classList.remove('is-loading', 'is-switching')
    frame.style.minWidth = ''
    frame.style.minHeight = ''
    frame.classList.add('is-broken')
  })
  retryBtn.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    loadSource(currentUrl, currentLoop, false)
  }

  frame.appendChild(video)
  frame.appendChild(fallbackBox)
  frame.appendChild(centerPlay)
  frame.appendChild(durationPill)
  frame.appendChild(loopBadge)
  frame.appendChild(controlsBar)

  loadSource(opts.url, opts.loop, false)

  return {
    frame,
    video,
    setSource: (url: string, loop: boolean) => loadSource(url, loop, true),
    pause: () => video.pause()
  }
}
