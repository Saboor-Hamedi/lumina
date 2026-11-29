import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  applyTheme as applyThemeUtil,
  getTheme,
  THEMES,
  ThemeDefinition
} from './themeDefinitions'
import { useSettingStore } from '../../../core/store/SettingStore'

export interface ThemeChangeOrigin {
  x: number
  y: number
}

export interface UseThemeReturn {
  theme: string
  setTheme: (themeId: string, origin?: ThemeChangeOrigin) => void
  themeData: ThemeDefinition
  allThemes: ThemeDefinition[]
}

// Static theme list reference (computed once at module load, zero allocation on renders)
const ALL_THEMES_ARRAY = Array.from(new Set(Object.values(THEMES)))

let saveThemeTimer: ReturnType<typeof setTimeout> | null = null
let themeSwitchRaf: number | null = null
const themeListeners = new Set<(themeId: string) => void>()

const notifyThemeListeners = (themeId: string) => {
  themeListeners.forEach((listener) => listener(themeId))
}

/**
 * useTheme Hook
 * Manages theme selection and application with synchronized state across all consumers.
 */
export const useTheme = (): UseThemeReturn => {
  const [currentTheme, setCurrentTheme] = useState<string>(() => {
    if (typeof document !== 'undefined') {
      return (
        document.documentElement.getAttribute('data-theme') ||
        localStorage.getItem('theme-id') ||
        'dark'
      )
    }
    return localStorage.getItem('theme-id') || 'dark'
  })

  // Subscribe to shared theme changes across TitleBar toggle, Theme sidebar & external events
  useEffect(() => {
    themeListeners.add(setCurrentTheme)
    const handleExternalChange = (e: Event) => {
      const id = (e as CustomEvent)?.detail?.themeId
      if (typeof id === 'string' && id) {
        setCurrentTheme(id)
      }
    }
    window.addEventListener('theme-changed', handleExternalChange)
    return () => {
      themeListeners.delete(setCurrentTheme)
      window.removeEventListener('theme-changed', handleExternalChange)
    }
  }, [])

  // Apply theme on mount only if not already applied to documentElement
  useEffect(() => {
    if (document.documentElement.getAttribute('data-theme') !== currentTheme) {
      applyThemeUtil(currentTheme)
    }
  }, [])

  /**
   * Change theme and apply all colors instantaneously without locking
   * pointer events or cursor state, enabling rapid consecutive theme switches.
   */
  const setTheme = useCallback((themeId: string, _origin?: ThemeChangeOrigin): void => {
    let target = themeId
    let themeObj = THEMES[target] || Object.values(THEMES).find((t) => t.id === target)
    if (!themeObj) {
      const camel = target.replace(/_([a-z])/g, (_, g) => g.toUpperCase())
      themeObj = THEMES[camel] || Object.values(THEMES).find((t) => t.id === camel)
    }
    if (!themeObj) {
      console.warn(`Theme "${target}" not found, using "dark"`)
      target = 'dark'
    } else {
      target = themeObj.id
    }

    if (typeof document !== 'undefined') {
      document.documentElement.classList.add('theme-switching')
      if (themeSwitchRaf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(themeSwitchRaf)
        themeSwitchRaf = null
      }
    }

    localStorage.setItem('theme-id', target)
    applyThemeUtil(target, true, false)
    notifyThemeListeners(target)

    if (typeof document !== 'undefined') {
      if (typeof requestAnimationFrame === 'function') {
        themeSwitchRaf = requestAnimationFrame(() => {
          themeSwitchRaf = requestAnimationFrame(() => {
            document.documentElement.classList.remove('theme-switching')
            themeSwitchRaf = null
          })
        })
      } else {
        document.documentElement.classList.remove('theme-switching')
      }
    }

    const persistTheme = () => {
      try {
        useSettingStore.getState().updateSetting('theme', target).catch(() => {})
        const api = (window as any).api
        if (api?.saveTheme) {
          api.saveTheme(target).catch(() => {})
        }
        api?.getSetting?.('cursor')
          .then((currCursor: any) => {
            if (currCursor && typeof currCursor === 'object' && currCursor.themeAccentColor) {
              delete currCursor.themeAccentColor
              api.saveSetting('cursor', currCursor).catch(() => {})
            }
          })
          .catch(() => {})
      } catch {
        // Ignore if store is inaccessible
      }
    }

    if (saveThemeTimer) {
      clearTimeout(saveThemeTimer)
      saveThemeTimer = null
    }
    saveThemeTimer = setTimeout(persistTheme, 120)
  }, [])

  const themeData = useMemo(() => getTheme(currentTheme), [currentTheme])

  return {
    theme: currentTheme,
    setTheme,
    themeData,
    allThemes: ALL_THEMES_ARRAY
  }
}

export default useTheme
