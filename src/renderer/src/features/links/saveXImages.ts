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

export function extractXStatusId(url: string): string | null {
  const m = (url || '').trim().match(X_STATUS_URL_RE)
  return m ? m[1] : null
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

export async function saveXPostImagesOffline(
  tweetUrl: string,
  onInsertAboveUrl: (markdownImagesBlock: string) => void,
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
    const relPath = await invoke<string>('download_remote_image_asset', {
      url: rawUrl,
      name: filename
    })
    if (relPath) {
      savedPaths.push(relPath)
      // Notify sidebar immediately as each image lands in .lumina/assets/
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
      }
    }
  }

  if (savedPaths.length === 0) {
    throw new Error('Failed to download images from this post.')
  }

  const mdLines = savedPaths.map((p, idx) => `![X image ${idx + 1}](${p})`).join('\n')
  onInsertAboveUrl(mdLines)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
  }
  return savedPaths.length
}

/**
 * Downloads a single remote HTTPS image (e.g. Pinterest pin or any link thumbnail)
 * into `.lumina/assets/` and inserts it directly above the source link offline.
 */
export async function saveSingleLinkImageOffline(
  imageUrl: string,
  altText: string,
  onInsertAboveUrl: (markdownImageLine: string) => void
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
  const relPath = await invoke<string>('download_remote_image_asset', {
    url: imageUrl,
    name: filename
  })
  if (!relPath) {
    throw new Error('Failed to save image offline.')
  }
  const cleanAlt = (altText || 'Saved image').replace(/[[\]]/g, '').trim()
  onInsertAboveUrl(`![${cleanAlt}](${relPath})`)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
  }
  return relPath
}
