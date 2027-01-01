// Prevent Flash of Unstyled Content (FOUC) on First Launch & Refresh
;(function () {
  var isLiveVoiceWindow = false
  try {
    var search = window.location.search || ''
    var hash = window.location.hash || ''
    isLiveVoiceWindow =
      search.indexOf('mode=live-voice') !== -1 || hash.indexOf('live-voice') !== -1
    var tauriLabel =
      window.__TAURI_INTERNALS__ &&
      window.__TAURI_INTERNALS__.metadata &&
      window.__TAURI_INTERNALS__.metadata.currentWindow &&
      window.__TAURI_INTERNALS__.metadata.currentWindow.label
    if (tauriLabel === 'live-voice') isLiveVoiceWindow = true

    var themeId = localStorage.getItem('theme-id') || 'light'
    document.documentElement.setAttribute('data-theme', themeId)

    // Apply cached UI language & direction immediately before React mounts
    var bootLang = localStorage.getItem('lumina-boot-lang')
    var bootDir = localStorage.getItem('lumina-boot-dir')
    if (localStorage.getItem('lumina_logo_motion') === 'off') {
      document.documentElement.setAttribute('data-logo-motion', 'off')
    }
    if (bootLang) {
      document.documentElement.lang = bootLang
      document.documentElement.setAttribute('data-language', bootLang)
    }
    if (bootDir === 'rtl' || bootDir === 'ltr') {
      document.documentElement.setAttribute('data-ui-dir', bootDir)
    }

    if (isLiveVoiceWindow) {
      document.documentElement.classList.add('lumina-live-window-mode')
      document.documentElement.style.background = 'transparent'
      document.documentElement.style.backgroundColor = 'transparent'
      window.__LUMINA_SCREEN_LOADER__ = {
        stopSimulation: function () {}
      }
      return
    }

    var activeColorsRaw = localStorage.getItem('lumina_active_theme_colors')
    if (activeColorsRaw) {
      var activeColors = JSON.parse(activeColorsRaw)
      var bootVars = [
        '--bg-app',
        '--bg-editor',
        '--bg-sidebar',
        '--text-main',
        '--text-muted',
        '--text-faint',
        '--text-accent',
        '--border-dim'
      ]
      for (var i = 0; i < bootVars.length; i++) {
        var key = bootVars[i]
        if (activeColors[key]) {
          document.documentElement.style.setProperty(key, activeColors[key])
        }
      }
    }

    var stored = localStorage.getItem('theme-colors')
    if (stored) {
      var colors = JSON.parse(stored)
      if (colors.themeAccentColor) {
        var accent = colors.themeAccentColor
        if (accent.indexOf('#') !== 0) accent = '#' + accent
        document.documentElement.style.setProperty('--text-accent', accent)
      }
    }
  } catch (_e) {}

  if (isLiveVoiceWindow) return

  // Localize the initial screen loader text & bind early click-to-spin on the logo
  try {
    var bootLoaderStatus = localStorage.getItem('lumina-boot-loader-status')
    var initEarlyLoaderUi = function () {
      if (bootLoaderStatus) {
        var statusEl = document.getElementById('screen-loader-status')
        if (statusEl) statusEl.textContent = bootLoaderStatus
      }
      var logoEl = document.querySelector('[data-brand-logo-3d]')
      if (logoEl && logoEl.dataset.logoClickBound !== '1') {
        logoEl.dataset.logoClickBound = '1'
        var extraDeg = 0
        logoEl.addEventListener('click', function (e) {
          if (e.altKey) return
          e.stopPropagation()
          if (document.documentElement.getAttribute('data-logo-motion') === 'off') return
          extraDeg += 360
          logoEl.style.transform = 'rotate(' + extraDeg + 'deg)'
        })
      }
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initEarlyLoaderUi, { once: true })
    } else {
      initEarlyLoaderUi()
    }
  } catch (_e) {}

  // Instant early progress animation while main.tsx bundles download & parse
  var p = 18
  var timer = setInterval(function () {
    var bar = document.getElementById('screen-loader-bar-fill')
    var pct = document.getElementById('screen-loader-percent')
    if (!bar || !pct) return
    // Respect any higher progress set by controller or scripts
    var currentText = parseInt(pct.textContent || '0', 10) || 0
    if (currentText > p) {
      p = currentText
    }
    if (p < 96) {
      p += Math.max(0.4, (96 - p) * 0.045)
      var rounded = Math.min(96, Math.round(p))
      bar.style.width = rounded + '%'
      pct.textContent = rounded + '%'
    } else {
      clearInterval(timer)
    }
  }, 80)
  window.__LUMINA_SCREEN_LOADER__ = {
    stopSimulation: function () {
      clearInterval(timer)
    }
  }
})()
