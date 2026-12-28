import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { getCurrentUser } from '../api/authService'
import {
  BRAND_CATEGORIES,
  BRAND_THEMES,
  DEFAULT_APPEARANCE,
  getSystemResolvedMode,
  normalizeMode,
  resolveBrandId,
  resolveEffectiveMode,
} from '../utils/themePalettes'

export { BRAND_CATEGORIES, BRAND_THEMES, DEFAULT_APPEARANCE, resolveEffectiveMode }

function getUserAppearanceKey(user) {
  const identifier = (user?.email || user?.userName || user?.role || 'default').trim().toLowerCase()
  return `echoai_appearance:${identifier}`
}

function loadAppearanceForUser(user) {
  try {
    const key = getUserAppearanceKey(user)
    const raw = localStorage.getItem(key)
    if (!raw) return DEFAULT_APPEARANCE
    const parsed = JSON.parse(raw)
    return {
      mode: normalizeMode(parsed?.mode),
      brand: resolveBrandId(parsed?.brand),
    }
  } catch {
    return DEFAULT_APPEARANCE
  }
}

function saveAppearanceForUser(user, prefs) {
  try {
    const key = getUserAppearanceKey(user)
    localStorage.setItem(key, JSON.stringify(prefs))
  } catch {
    // Ignore storage quota errors
  }
}

export function applyThemeToDocument(mode, brandId) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const palette = BRAND_THEMES.find((t) => t.id === resolveBrandId(brandId)) || BRAND_THEMES[0]
  const effectiveMode = resolveEffectiveMode(mode)
  const isDark = effectiveMode === 'dark'

  root.setAttribute('data-theme', isDark ? 'dark' : 'light')
  root.setAttribute('data-theme-preference', normalizeMode(mode))
  root.setAttribute('data-brand', palette.id)
  root.style.colorScheme = isDark ? 'dark' : 'light'

  root.style.setProperty('--echo-primary', palette.primary)
  root.style.setProperty('--echo-primary-btn', palette.primaryBtn)
  root.style.setProperty('--echo-primary-hover', palette.primaryHover)
  root.style.setProperty('--echo-soft', isDark ? palette.darkSoft : palette.soft)
  root.style.setProperty('--echo-soft-hover', isDark ? palette.darkSoftHover : palette.softHover)
  root.style.setProperty('--echo-primary-border', isDark ? palette.darkBorder : palette.border)
}

const ThemeContext = createContext(null)

export function ThemeProvider({ children }) {
  const [userKey, setUserKey] = useState(() => getUserAppearanceKey(getCurrentUser()))
  const [appearance, setAppearance] = useState(() => loadAppearanceForUser(getCurrentUser()))
  const [systemMode, setSystemMode] = useState(() => getSystemResolvedMode())

  useEffect(() => {
    applyThemeToDocument(appearance.mode, appearance.brand)
  }, [appearance, systemMode])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleMediaChange = (e) => {
      setSystemMode(e.matches ? 'dark' : 'light')
    }
    media.addEventListener('change', handleMediaChange)
    return () => media.removeEventListener('change', handleMediaChange)
  }, [])

  useEffect(() => {
    const syncUserTheme = () => {
      const current = getCurrentUser()
      const nextKey = getUserAppearanceKey(current)
      setUserKey(nextKey)
      setAppearance(loadAppearanceForUser(current))
    }
    window.addEventListener('echoai_user_updated', syncUserTheme)
    window.addEventListener('storage', syncUserTheme)
    return () => {
      window.removeEventListener('echoai_user_updated', syncUserTheme)
      window.removeEventListener('storage', syncUserTheme)
    }
  }, [])

  const updateAppearance = useCallback((nextPartial) => {
    setAppearance((prev) => {
      const next = {
        mode: nextPartial.mode !== undefined ? normalizeMode(nextPartial.mode) : prev.mode,
        brand: nextPartial.brand !== undefined ? resolveBrandId(nextPartial.brand) : prev.brand,
      }
      saveAppearanceForUser(getCurrentUser(), next)
      return next
    })
  }, [])

  const resetAppearance = useCallback(() => {
    saveAppearanceForUser(getCurrentUser(), DEFAULT_APPEARANCE)
    setAppearance(DEFAULT_APPEARANCE)
  }, [])

  const activePalette = useMemo(
    () => BRAND_THEMES.find((t) => t.id === appearance.brand) || BRAND_THEMES[0],
    [appearance.brand],
  )

  const resolvedMode = appearance.mode === 'system' ? systemMode : appearance.mode

  const value = useMemo(
    () => ({
      mode: appearance.mode,
      resolvedMode,
      brand: appearance.brand,
      userKey,
      activePalette,
      themes: BRAND_THEMES,
      categories: BRAND_CATEGORIES,
      setMode: (mode) => updateAppearance({ mode }),
      setBrand: (brand) => updateAppearance({ brand }),
      updateAppearance,
      resetAppearance,
    }),
    [appearance.mode, resolvedMode, appearance.brand, userKey, activePalette, updateAppearance, resetAppearance],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider')
  }
  return ctx
}
