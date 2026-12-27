/**
 * saveXImages.ts — One-click offline image saver for public X.com / Twitter status links.
 *
 * Fetches full-res photo URLs via Rust `fetch_x_post_images` (fxtwitter/vxtwitter, no API key),
 * downloads every image into `.lumina/assets/` via `download_telegram_asset`, and inserts
 * them as consecutive Markdown image lines directly above the original X.com URL so Lumina
 * renders them offline as an Image Carousel while keeping the source link right underneath.
 */

import { invoke } from '@tauri-apps/api/core'

const X_STATUS_URL_RE =
  /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status\/(\d+)/i
const PINTEREST_URL_RE =
  /^https?:\/\/(?:[a-z0-9-]+\.)?(?:pinterest\.[a-z.]+|pin\.it)\//i
const DIRECT_VIDEO_URL_RE = /\.(?:mp4|webm|mov|m4v|ogv)(?:[?#].*)?$/i

export function extractXStatusId(url: string): string | null {
  const m = (url || '').trim().match(X_STATUS_URL_RE)
  return m ? m[1] : null
}

export function isPinterestUrl(url: string): boolean {
  return PINTEREST_URL_RE.test((url || '').trim())
}

export function isDirectVideoUrl(url: string): boolean {
  return DIRECT_VIDEO_URL_RE.test((url || '').trim())
}

function guessVideoExt(videoUrl: string): string {
  const clean = videoUrl.toLowerCase().split('?')[0].split('#')[0]
  const m = clean.match(/\.(mp4|webm|mov|m4v|ogv)$/)
  return m ? m[1] : 'mp4'
}

function guessImageExt(imgUrl: string): string {
  const clean = imgUrl.toLowerCase()
  const fmtMatch = clean.match(/[?&]format=([a-z0-9]+)/)
  if (fmtMatch && ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(fmtMatch[1])) {
    return fmtMatch[1] === 'jpeg' ? 'jpg' : fmtMatch[1]
  }
  const extMatch = clean.split('?')[0].match(/\.([a-z0-9]{3,4})$/)
  if (extMatch && ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(extMatch[1])) {
    return extMatch[1] === 'jpeg' ? 'jpg' : extMatch[1]
  }
  return 'jpg'
}

/**
 * Upgrades known CDN image URLs (X/Twitter, Pinterest, etc.) to full original HD resolution.
 */
function upgradeToHdImageUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()

    // X / Twitter CDN: force `name=orig` for full original HD resolution
    if (host === 'pbs.twimg.com' && parsed.pathname.includes('/media/')) {
      parsed.searchParams.set('name', 'orig')
      if (!parsed.searchParams.has('format')) {
        const extMatch = parsed.pathname.match(/\.(jpg|jpeg|png|webp)$/i)
        if (extMatch) {
          parsed.pathname = parsed.pathname.replace(/\.(jpg|jpeg|png|webp)$/i, '')
          parsed.searchParams.set('format', extMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : extMatch[1].toLowerCase())
        }
      }
      return parsed.toString()
    }

    // Pinterest CDN: upgrade thumbnail sizes (236x / 474x / 564x / 736x) to `originals`
    if (host === 'i.pinimg.com' && /^\/(?:236x|474x|564x|736x)\//.test(parsed.pathname)) {
      parsed.pathname = parsed.pathname.replace(/^\/(?:236x|474x|564x|736x)\//, '/originals/')
      return parsed.toString()
    }
  } catch {
    // Keep original URL if parsing fails
  }
  return rawUrl
}

async function downloadWithHdFallback(rawUrl: string, filename: string): Promise<string> {
  const hdUrl = upgradeToHdImageUrl(rawUrl)
  if (hdUrl !== rawUrl) {
    try {
      const rel = await invoke<string>('download_remote_image_asset', {
        url: hdUrl,
        name: filename
      })
      if (rel) return rel
    } catch {
      // Fall back to original URL if HD variant isn't available
    }
  }
  return invoke<string>('download_remote_image_asset', {
    url: rawUrl,
    name: filename
  })
}

export async function saveXPostImagesOffline(
  tweetUrl: string,
  onInsertAboveUrl?: (markdownImagesBlock: string) => void,
  onProgress?: (current: number, total: number) => void
): Promise<number> {
  const statusId = extractXStatusId(tweetUrl)
  if (!statusId) throw new Error('Not a valid X.com status link.')

  onProgress?.(0, 0)
  const imageUrls = await invoke<string[]>('fetch_x_post_images', { url: tweetUrl })
  if (!imageUrls || imageUrls.length === 0) {
    throw new Error('No images found in this post.')
  }

  const savedPaths: string[] = []
  for (let i = 0; i < imageUrls.length; i++) {
    onProgress?.(i + 1, imageUrls.length)
    const rawUrl = imageUrls[i]
    const ext = guessImageExt(rawUrl)
    const filename = `x-${statusId}-${i + 1}.${ext}`
    const relPath = await downloadWithHdFallback(rawUrl, filename)
    if (relPath) {
      savedPaths.push(relPath)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
      }
    }
  }

  if (savedPaths.length === 0) {
    throw new Error('Failed to download images from this post.')
  }

  if (onInsertAboveUrl) {
    const mdLines = savedPaths.map((p, idx) => `![X image ${idx + 1}](${p})`).join('\n')
    onInsertAboveUrl(mdLines)
  }
  return savedPaths.length
}

/**
 * Downloads a single remote HTTPS image (e.g. Pinterest pin or any link thumbnail)
 * into `.lumina/assets/` (Sidebar Images panel).
 */
export async function saveSingleLinkImageOffline(
  imageUrl: string,
  altText: string,
  onInsertAboveUrl?: (markdownImageLine: string) => void
): Promise<string> {
  if (!imageUrl || !imageUrl.startsWith('https://')) {
    throw new Error('No downloadable HTTPS image found for this link.')
  }
  const ext = guessImageExt(imageUrl)
  const slug = (altText || 'link-image')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'link-image'
  const filename = `${slug}-${Date.now()}.${ext}`
  const relPath = await downloadWithHdFallback(imageUrl, filename)
  if (!relPath) {
    throw new Error('Failed to save image offline.')
  }
  if (onInsertAboveUrl) {
    const cleanAlt = (altText || 'Saved image').replace(/[[\]]/g, '').trim()
    onInsertAboveUrl(`![${cleanAlt}](${relPath})`)
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
  }
  return relPath
}

export interface SavedMediaSummary {
  imagesCount: number
  videosCount: number
  savedPaths: string[]
}

/**
 * Unified one-click media downloader for X/Twitter (videos + photos), Pinterest (video pins + images),
 * direct `.mp4`/`.webm`/`.mov` URLs, and general web link cards. Saves straight to `.lumina/assets/`
 * (Images/Media sidebar) without inserting into the editor.
 */
export async function saveLinkMediaOffline(
  postUrl: string,
  fallbackImageUrl?: string | null,
  altText?: string,
  onProgress?: (current: number, total: number) => void
): Promise<SavedMediaSummary> {
  onProgress?.(0, 0)

  const xId = extractXStatusId(postUrl)
  const isPin = isPinterestUrl(postUrl)
  const isDirectVid = isDirectVideoUrl(postUrl)

  let videos: string[] = []
  let images: string[] = []

  // Fetch videos/images via Rust `fetch_post_media` for X, Pinterest, direct video URLs, or any link
  if (xId || isPin || isDirectVid) {
    try {
      const res = await invoke<{ images?: string[]; videos?: string[] }>('fetch_post_media', {
        url: postUrl
      })
      videos = Array.isArray(res?.videos) ? res.videos : []
      images = Array.isArray(res?.images) ? res.images : []
    } catch (err) {
      // If Pinterest or page scan had no video, fall back to the card's thumbnail image if available
      if (fallbackImageUrl && fallbackImageUrl.startsWith('https://')) {
        images = [fallbackImageUrl]
      } else {
        throw err
      }
    }
  } else if (fallbackImageUrl && fallbackImageUrl.startsWith('https://')) {
    images = [fallbackImageUrl]
  } else {
    const res = await invoke<{ images?: string[]; videos?: string[] }>('fetch_post_media', {
      url: postUrl
    })
    videos = Array.isArray(res?.videos) ? res.videos : []
    images = Array.isArray(res?.images) ? res.images : []
  }

  const total = videos.length + images.length
  if (total === 0) {
    throw new Error('No downloadable videos or images found on this link.')
  }

  const slug =
    (altText || (xId ? `x-${xId}` : isPin ? 'pin' : 'media'))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'media'

  const savedPaths: string[] = []
  let videosCount = 0
  let imagesCount = 0
  let step = 0
  let lastError: unknown = null

  // For single-video pages (Pinterest / general web), `videos` holds ranked quality/variant candidates:
  // try them in order and stop after the first valid video downloads (zero duplicates, resilient fallback).
  const isSingleVideoFallbackList = !xId && !isDirectVid && videos.length > 1
  const effectiveTotal = (isSingleVideoFallbackList ? 1 : videos.length) + images.length

  if (isSingleVideoFallbackList) {
    step += 1
    onProgress?.(step, effectiveTotal)
    for (let i = 0; i < videos.length; i++) {
      const vidUrl = videos[i]
      const ext = guessVideoExt(vidUrl)
      const filename = `${slug}-${Date.now()}.${ext}`
      try {
        const relPath = await invoke<string>('download_remote_image_asset', {
          url: vidUrl,
          name: filename
        })
        if (relPath) {
          savedPaths.push(relPath)
          videosCount += 1
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
          }
          break
        }
      } catch (err) {
        lastError = err
      }
    }
    // If all video candidates failed on a Pinterest/web link, fall back to its HD cover image if available
    if (videosCount === 0 && images.length === 0 && fallbackImageUrl && fallbackImageUrl.startsWith('https://')) {
      images = [fallbackImageUrl]
    }
  } else {
    for (let i = 0; i < videos.length; i++) {
      step += 1
      onProgress?.(step, effectiveTotal)
      const vidUrl = videos[i]
      const ext = guessVideoExt(vidUrl)
      const filename = xId
        ? `x-${xId}-video-${i + 1}.${ext}`
        : `${slug}-${Date.now()}-${i + 1}.${ext}`
      try {
        const relPath = await invoke<string>('download_remote_image_asset', {
          url: vidUrl,
          name: filename
        })
        if (relPath) {
          savedPaths.push(relPath)
          videosCount += 1
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
          }
        }
      } catch (err) {
        lastError = err
      }
    }
  }

  for (let i = 0; i < images.length; i++) {
    step += 1
    onProgress?.(step, Math.max(step, effectiveTotal))
    const imgUrl = images[i]
    const ext = guessImageExt(imgUrl)
    const filename = xId
      ? `x-${xId}-${i + 1}.${ext}`
      : `${slug}-${Date.now()}-${i + 1}.${ext}`
    try {
      const relPath = await downloadWithHdFallback(imgUrl, filename)
      if (relPath) {
        savedPaths.push(relPath)
        imagesCount += 1
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
        }
      }
    } catch (err) {
      lastError = err
    }
  }

  if (savedPaths.length === 0) {
    if (lastError instanceof Error && lastError.message) throw lastError
    if (typeof lastError === 'string' && lastError.trim()) throw new Error(lastError)
    throw new Error('Failed to download media from this link.')
  }

  return { imagesCount, videosCount, savedPaths }
}
