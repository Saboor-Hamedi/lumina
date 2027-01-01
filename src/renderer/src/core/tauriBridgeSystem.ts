/**
 * tauriBridgeSystem.ts
 *
 * Native window management (resize freeze, opacity, drag/move, maximize sync),
 * ConPTY terminal engine, global voice/spotlight hotkeys, and GitHub auto-updater.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If updater or terminal logic grows, split them into their own sibling modules.
 */

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow, PhysicalPosition } from '@tauri-apps/api/window'
import { getCurrentWebview } from '@tauri-apps/api/webview'

const isTauriRuntime = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

let resizeFreezeTimer: ReturnType<typeof setTimeout> | null = null

/** Temporarily marks `<html>` as resizing to pause heavy CSS transitions during window drag/resize. */
export function markWindowResizing(): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (!root.classList.contains('is-window-resizing')) {
    root.classList.add('is-window-resizing')
  }
  if (resizeFreezeTimer) clearTimeout(resizeFreezeTimer)
  resizeFreezeTimer = setTimeout(() => {
    root.classList.remove('is-window-resizing')
    resizeFreezeTimer = null
  }, 120)
}

/** Normalizes hex (#rgb, #rrggbb) or rgb()/rgba() strings into a 6-digit hex color for native windows. */
function normalizeHexColor(color: string): string | null {
  const trimmed = color.trim()
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed
  const shortHex = trimmed.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i)
  if (shortHex) {
    return `#${shortHex[1]}${shortHex[1]}${shortHex[2]}${shortHex[2]}${shortHex[3]}${shortHex[3]}`
  }
  const rgb = trimmed.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i)
  if (rgb) {
    const toHex = (n: string) =>
      Math.max(0, Math.min(255, Number(n)))
        .toString(16)
        .padStart(2, '0')
    return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`
  }
  return null
}

/** Syncs the native Tauri window and WebView background color to prevent white flashes on resize. */
export async function setWindowBackgroundColor(color: string): Promise<void> {
  if (!isTauriRuntime) return
  const hex = normalizeHexColor(color)
  if (!hex) return
  await getCurrentWindow().setBackgroundColor(hex).catch(() => {})
  await getCurrentWebview().setBackgroundColor(hex).catch(() => {})
}

/** Minimizes the active desktop window. */
export async function minimizeWindow(): Promise<void> {
  if (isTauriRuntime) {
    await getCurrentWindow().minimize()
  } else {
    ;(window as any).api?.minimize?.()
  }
}

/** Toggles maximized window state and updates `data-window-maximized` on `<html>`. */
export async function toggleMaximizeWindow(): Promise<void> {
  markWindowResizing()
  if (isTauriRuntime) {
    const win = getCurrentWindow()
    await win.toggleMaximize()
    try {
      const max = await win.isMaximized()
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-window-maximized', String(max))
      }
    } catch {}
  } else {
    ;(window as any).api?.toggleMaximize?.()
  }
}

/** Closes the active desktop window. */
export async function closeWindow(): Promise<void> {
  if (isTauriRuntime) {
    await getCurrentWindow().close()
  } else {
    ;(window as any).api?.closeWindow?.()
  }
}

/** Compares two semantic version strings (`v1.2.3` vs `1.2.4`), returning 1, -1, or 0. */
function compareSemver(a: string, b: string): number {
  const pa = a
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
  const pb = b
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length, 3)
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

/** Picks the best matching installer asset for the current OS from a GitHub release asset list. */
function pickPlatformAsset(
  assets: any[]
): { url: string; name: string; size: number; sha256?: string | null } | null {
  if (!Array.isArray(assets) || assets.length === 0) return null
  const ua =
    typeof navigator !== 'undefined'
      ? (navigator.platform || navigator.userAgent || '').toLowerCase()
      : ''
  const findBy = (pred: (name: string) => boolean) =>
    assets.find((a) => typeof a?.name === 'string' && pred(a.name.toLowerCase()))

  let chosen: any = null
  if (ua.includes('win')) {
    chosen =
      findBy((n) => n.endsWith('-setup.exe') || n.endsWith('.exe')) ||
      findBy((n) => n.endsWith('.msi'))
  } else if (ua.includes('mac')) {
    chosen =
      findBy((n) => n.includes('universal') && n.endsWith('.dmg')) ||
      findBy((n) => n.endsWith('.dmg'))
  } else {
    chosen = findBy((n) => n.endsWith('.appimage')) || findBy((n) => n.endsWith('.deb'))
  }

  const downloadUrl = chosen?.browserDownloadUrl || chosen?.browser_download_url
  if (!downloadUrl) return null
  return {
    url: String(downloadUrl),
    name: String(chosen.name),
    size: Number(chosen.size) || 0,
    sha256: chosen?.sha256 || null
  }
}

export interface SystemBridgeDeps {
  updateListeners: Set<(payload: { status: string; data?: any }) => void>
  notifyUpdateStatus: (status: string, data?: any) => void
}

/** Builds window controls, updater, terminal PTY, and global shortcut methods for `window.api`. */
export function createSystemBridge({ updateListeners, notifyUpdateStatus }: SystemBridgeDeps) {
  let latestReleaseInfo: {
    version: string
    releaseNotes: string
    releaseDate: string
    url: string
    assetUrl?: string
    assetName?: string
    assetSize?: number
    assetSha256?: string | null
  } | null = null
  let downloadedInstallerPath: string | null = null
  let downloadedInstallerVersion: string | null = null
  let activeDownloadPromise: Promise<void> | null = null

  /** Resolves the installed desktop app version from Tauri metadata. */
  const getAppVersion = async (): Promise<string> => {
    if (isTauriRuntime) {
      try {
        const mod = await import('@tauri-apps/api/app')
        const ver = await mod.getVersion()
        if (ver) return ver
      } catch {}
    }
    return '1.1.2'
  }

  /** Downloads the platform release installer with progress events and SHA-256 verification. */
  const downloadReleaseAsset = async (openBrowserFallback = false): Promise<void> => {
    if (activeDownloadPromise) return activeDownloadPromise

    if (latestReleaseInfo?.assetUrl && latestReleaseInfo?.assetName) {
      if (downloadedInstallerPath && downloadedInstallerVersion === latestReleaseInfo.version) {
        notifyUpdateStatus('ready', latestReleaseInfo)
        return
      }

      activeDownloadPromise = (async () => {
        let unlisten: (() => void) | null = null
        try {
          notifyUpdateStatus('downloading', {
            percent: 0,
            transferred: 0,
            total: latestReleaseInfo.assetSize || 0
          })
          unlisten = await listen<any>('update-download-progress', (ev) => {
            notifyUpdateStatus('downloading', ev.payload || { percent: 0 })
          })
          const savedPath = await invoke<string>('download_app_update', {
            url: latestReleaseInfo.assetUrl,
            fileName: latestReleaseInfo.assetName,
            expectedSha256: latestReleaseInfo.assetSha256 || null
          })
          downloadedInstallerPath = savedPath
          downloadedInstallerVersion = latestReleaseInfo.version || null
          notifyUpdateStatus('ready', latestReleaseInfo)
        } catch (err: any) {
          const msg = String(err || '')
          if (msg.includes('cancelled')) {
            notifyUpdateStatus('available', latestReleaseInfo)
          } else if (openBrowserFallback) {
            const fallbackUrl =
              latestReleaseInfo?.assetUrl ||
              latestReleaseInfo?.url ||
              'https://github.com/Saboor-Hamedi/brinsharp/releases'
            try {
              await invoke('open_path_in_os', { path: fallbackUrl })
            } catch {
              if (typeof window !== 'undefined') {
                window.open(fallbackUrl, '_blank', 'noopener,noreferrer')
              }
            }
            notifyUpdateStatus('available', latestReleaseInfo)
          } else {
            notifyUpdateStatus('error', msg || 'Download failed')
          }
        } finally {
          if (unlisten) unlisten()
          activeDownloadPromise = null
        }
      })()

      return activeDownloadPromise
    }

    if (openBrowserFallback) {
      const targetUrl =
        latestReleaseInfo?.assetUrl ||
        latestReleaseInfo?.url ||
        'https://github.com/Saboor-Hamedi/brinsharp/releases'
      try {
        await invoke('open_path_in_os', { path: targetUrl })
      } catch {
        if (typeof window !== 'undefined') window.open(targetUrl, '_blank', 'noopener,noreferrer')
      }
      if (latestReleaseInfo) {
        notifyUpdateStatus('available', latestReleaseInfo)
      } else {
        notifyUpdateStatus('not-available')
      }
    }
  }

  return {
    // Dialogs
    confirmDelete: async (msg: string) => window.confirm(msg || 'Are you sure?'),
    confirmWorkspaceChange: async () => true,
    openFile: () => invoke('open_file_dialog'),

    // Window Controls
    minimize: () => minimizeWindow(),
    toggleMaximize: () => toggleMaximizeWindow(),
    isMaximized: async () => (isTauriRuntime ? getCurrentWindow().isMaximized() : false),
    setWindowBackgroundColor: (color: string) => setWindowBackgroundColor(color),
    /** Subscribes to native window maximize/restore changes with debounced resize detection. */
    onMaximizedChange: (cb: (isMax: boolean) => void) => {
      if (!isTauriRuntime) return () => {}
      let unlisten: (() => void) | null = null
      let checkTimer: ReturnType<typeof setTimeout> | null = null
      let lastMax: boolean | null = null
      getCurrentWindow()
        .onResized(() => {
          markWindowResizing()
          if (checkTimer) clearTimeout(checkTimer)
          checkTimer = setTimeout(async () => {
            checkTimer = null
            try {
              const max = await getCurrentWindow().isMaximized()
              if (max !== lastMax) {
                lastMax = max
                if (typeof document !== 'undefined') {
                  document.documentElement.setAttribute('data-window-maximized', String(max))
                }
                cb(max)
              }
            } catch {}
          }, 60)
        })
        .then((fn) => {
          unlisten = fn
        })
        .catch(() => {})
      return () => {
        if (checkTimer) clearTimeout(checkTimer)
        if (unlisten) unlisten()
      }
    },
    openDevTools: async () => {},
    closeWindow: () => closeWindow(),
    quitApp: () => closeWindow(),
    /** Applies clamped window opacity (0.2–1.0) both via CSS variable and native OS opacity API. */
    setWindowOpacity: async (opacity: number) => {
      const num = typeof opacity === 'number' ? opacity : parseFloat(String(opacity))
      const normalized = isNaN(num)
        ? 1.0
        : num > 1.0
          ? Math.max(0.2, Math.min(1.0, num / 100))
          : Math.max(0.2, Math.min(1.0, num))
      ;(window as any).__luminaWindowOpacity = normalized
      if (typeof document !== 'undefined') {
        document.documentElement.style.setProperty('--app-opacity', String(normalized))
      }
      if (!isTauriRuntime) return true
      try {
        await invoke('set_window_opacity', { opacity: normalized })
        if (typeof document !== 'undefined') {
          document.documentElement.setAttribute('data-native-opacity', 'true')
        }
        return true
      } catch {
        if (typeof document !== 'undefined') {
          document.documentElement.removeAttribute('data-native-opacity')
        }
        return false
      }
    },
    getWindowOpacity: async () => {
      return typeof (window as any).__luminaWindowOpacity === 'number'
        ? (window as any).__luminaWindowOpacity
        : 1.0
    },
    startWindowDrag: async () => {
      if (!isTauriRuntime) return
      await getCurrentWindow().startDragging()
    },
    /** Coalesces rapid relative window drag deltas into smooth physical-pixel moves. */
    moveWindow: (() => {
      let cachedPos: { x: number; y: number } | null = null
      let lastSyncAt = 0
      let pendingDeltaX = 0
      let pendingDeltaY = 0
      let inFlight = false

      const flushMove = async () => {
        if (inFlight || !isTauriRuntime) return
        inFlight = true
        try {
          const win = getCurrentWindow()
          const now = Date.now()
          if (!cachedPos || now - lastSyncAt > 400) {
            const p = await win.outerPosition()
            cachedPos = { x: p.x, y: p.y }
          }
          while (pendingDeltaX !== 0 || pendingDeltaY !== 0) {
            const dx = pendingDeltaX
            const dy = pendingDeltaY
            pendingDeltaX = 0
            pendingDeltaY = 0
            const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
            cachedPos.x = Math.round(cachedPos.x + dx * dpr)
            cachedPos.y = Math.round(cachedPos.y + dy * dpr)
            lastSyncAt = Date.now()
            await win.setPosition(new PhysicalPosition(cachedPos.x, cachedPos.y))
          }
        } catch {
          cachedPos = null
        } finally {
          inFlight = false
          if (pendingDeltaX !== 0 || pendingDeltaY !== 0) {
            void flushMove()
          }
        }
      }

      return async (deltaX: number, deltaY: number) => {
        if (!isTauriRuntime) return
        pendingDeltaX += deltaX
        pendingDeltaY += deltaY
        await flushMove()
      }
    })(),
    getWindowPosition: async () => {
      if (!isTauriRuntime) return { x: 0, y: 0 }
      const pos = await getCurrentWindow().outerPosition()
      return { x: pos.x, y: pos.y }
    },
    setWindowPosition: async (x: number, y: number) => {
      if (!isTauriRuntime) return
      await getCurrentWindow().setPosition(new PhysicalPosition(Math.round(x), Math.round(y)))
    },
    onToggleCommandPalette: () => () => {},
    getVersion: () => getAppVersion(),
    isPackaged: async () => !import.meta.env.DEV,
    onAppError: () => () => {},

    // GitHub Releases & Native App Auto-Updater
    /** Fetches GitHub releases via Rust ETag cache with a direct GitHub REST API fallback. */
    getGithubReleases: async (force = false) => {
      if (isTauriRuntime) {
        try {
          return await invoke<any>('get_github_releases', { force })
        } catch {}
      }
      const currentVer = await getAppVersion()
      const res = await fetch(
        'https://api.github.com/repos/Saboor-Hamedi/brinsharp/releases?per_page=25',
        { headers: { Accept: 'application/vnd.github+json' } }
      )
      if (!res.ok) return null
      const rawList = await res.json()
      if (!Array.isArray(rawList)) return null
      const releases = rawList
        .filter((r: any) => !r?.draft && r?.tag_name)
        .map((r: any, idx: number) => {
          const ver = String(r.tag_name || '').replace(/^v/i, '')
          return {
            id: Number(r.id) || idx + 1,
            tagName: String(r.tag_name),
            version: ver,
            name: String(r.name || `Brinsharp v${ver}`),
            body: String(r.body || ''),
            htmlUrl: String(r.html_url || 'https://github.com/Saboor-Hamedi/brinsharp/releases'),
            publishedAt: r.published_at || null,
            prerelease: Boolean(r.prerelease),
            isLatest: idx === 0,
            isInstalled: compareSemver(ver, currentVer) === 0,
            isNewerThanCurrent: compareSemver(ver, currentVer) > 0,
            assets: Array.isArray(r.assets)
              ? r.assets.map((a: any) => ({
                  name: String(a.name || ''),
                  browserDownloadUrl: String(a.browser_download_url || ''),
                  size: Number(a.size) || 0,
                  downloadCount: Number(a.download_count) || 0,
                  contentType: a.content_type || null,
                  sha256: typeof a.digest === 'string' ? a.digest.replace(/^sha256:/i, '') : null
                }))
              : []
          }
        })
      const latestVer = releases[0]?.version || currentVer
      return {
        currentVersion: currentVer,
        latestVersion: latestVer,
        updateAvailable: compareSemver(latestVer, currentVer) > 0,
        releases,
        fromCache: false,
        cachedAt: Math.floor(Date.now() / 1000),
        etag: null
      }
    },

    /** Checks GitHub releases for a newer version and broadcasts update status to listeners. */
    checkForUpdates: async () => {
      notifyUpdateStatus('checking')
      try {
        const currentVer = await getAppVersion()
        let latestRelease: any = null

        if (isTauriRuntime) {
          try {
            const payload = await invoke<any>('get_github_releases', { force: false })
            if (payload && Array.isArray(payload.releases) && payload.releases.length > 0) {
              latestRelease =
                payload.releases.find((r: any) => r.isLatest) ||
                payload.releases.find((r: any) => !r.prerelease) ||
                payload.releases[0]
            }
          } catch {}
        }

        if (!latestRelease) {
          const signal =
            typeof AbortSignal !== 'undefined' && typeof (AbortSignal as any).timeout === 'function'
              ? (AbortSignal as any).timeout(8000)
              : undefined
          const res = await fetch(
            'https://api.github.com/repos/Saboor-Hamedi/brinsharp/releases/latest',
            { headers: { Accept: 'application/vnd.github+json' }, signal }
          )
          if (res.ok) {
            latestRelease = await res.json()
          }
        }

        if (!latestRelease) {
          notifyUpdateStatus('not-available', { version: currentVer })
          return { updateAvailable: false }
        }

        const tag = String(
          latestRelease?.tagName || latestRelease?.tag_name || latestRelease?.version || ''
        ).trim()
        const remoteVer = tag.replace(/^v/i, '')
        if (remoteVer && compareSemver(remoteVer, currentVer) > 0) {
          const asset = pickPlatformAsset(latestRelease?.assets)
          latestReleaseInfo = {
            version: remoteVer,
            releaseNotes: String(latestRelease?.body || ''),
            releaseDate: String(latestRelease?.publishedAt || latestRelease?.published_at || ''),
            url: String(
              latestRelease?.htmlUrl ||
                latestRelease?.html_url ||
                'https://github.com/Saboor-Hamedi/brinsharp/releases'
            ),
            assetUrl: asset?.url,
            assetName: asset?.name,
            assetSize: asset?.size,
            assetSha256: asset?.sha256 || null
          }
          if (downloadedInstallerPath && downloadedInstallerVersion === remoteVer) {
            notifyUpdateStatus('ready', latestReleaseInfo)
          } else {
            notifyUpdateStatus('available', latestReleaseInfo)
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('lumina-update-detected', { detail: { version: remoteVer } })
            )
          }
          return { updateAvailable: true, ...latestReleaseInfo }
        }
        notifyUpdateStatus('not-available', { version: currentVer })
        return { updateAvailable: false }
      } catch {
        notifyUpdateStatus('not-available')
        return { updateAvailable: false }
      }
    },
    downloadUpdate: async () => {
      await downloadReleaseAsset(true)
    },
    cancelUpdate: async () => {
      await invoke('cancel_app_update').catch(() => {})
    },
    /** Launches the verified downloaded installer or falls back to opening the release URL. */
    quitAndInstall: async () => {
      if (downloadedInstallerPath) {
        notifyUpdateStatus('installing', latestReleaseInfo)
        try {
          await invoke('install_app_update', { filePath: downloadedInstallerPath })
          notifyUpdateStatus('ready', latestReleaseInfo)
          return
        } catch (err: any) {
          notifyUpdateStatus('error', String(err || 'Failed to launch installer'))
          return
        }
      }
      const targetUrl =
        latestReleaseInfo?.assetUrl ||
        latestReleaseInfo?.url ||
        'https://github.com/Saboor-Hamedi/brinsharp/releases'
      await invoke('open_path_in_os', { path: targetUrl })
    },
    onUpdateStatus: (cb: (payload: { status: string; data?: any }) => void) => {
      updateListeners.add(cb)
      return () => updateListeners.delete(cb)
    },

    // Terminal Engine (ConPTY via Tauri)
    terminalGetAvailableShells: () => invoke('terminal_get_shells'),
    terminalSpawn: (payload: any) => invoke('terminal_spawn', { payload }),
    terminalAttach: async () => ({ exists: false }),
    terminalWrite: ({ sessionId, data }: { sessionId: string; data: string }) =>
      invoke('pty_write_tauri', { sessionId, data }),
    terminalResize: ({
      sessionId,
      cols,
      rows
    }: {
      sessionId: string
      cols: number
      rows: number
    }) => invoke('pty_resize_tauri', { sessionId, cols, rows }),
    terminalKill: (sessionId: string) => invoke('pty_kill_tauri', { sessionId }),
    /** Subscribes to live PTY stdout/stderr output for a terminal session. */
    onTerminalData: (sessionId: string, callback: (data: string) => void) => {
      if (!isTauriRuntime) return () => {}
      let disposed = false
      let unlisten: (() => void) | null = null
      listen<string>(`terminal:data:${sessionId}`, (event) => {
        if (!disposed) callback(event.payload)
      })
        .then((fn) => {
          if (disposed) fn()
          else unlisten = fn
        })
        .catch(() => {})
      return () => {
        disposed = true
        if (unlisten) unlisten()
      }
    },
    /** Subscribes to the PTY process exit code event for a terminal session. */
    onTerminalExit: (sessionId: string, callback: (code: number) => void) => {
      if (!isTauriRuntime) return () => {}
      let disposed = false
      let unlisten: (() => void) | null = null
      listen<number>(`terminal:exit:${sessionId}`, (event) => {
        if (!disposed) callback(event.payload)
      })
        .then((fn) => {
          if (disposed) fn()
          else unlisten = fn
        })
        .catch(() => {})
      return () => {
        disposed = true
        if (unlisten) unlisten()
      }
    },

    // Global OS Shortcuts
    pauseGlobalShortcuts: async () => {
      try {
        await invoke('pause_live_voice_hotkey')
      } catch {
        // ignore in browser mode
      }
    },
    resumeGlobalShortcuts: async () => {
      try {
        await invoke('resume_live_voice_hotkey')
      } catch {
        // ignore in browser mode
      }
    },
    syncGlobalSpotlightShortcut: async (shortcut?: string) => {
      try {
        await invoke('sync_live_voice_hotkey', { shortcut: shortcut ?? null })
      } catch {
        // ignore in browser mode
      }
    },
    isCapsLockOn: async () => false
  }
}
