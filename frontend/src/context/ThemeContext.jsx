import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { getCurrentUser } from '../api/authService'

export const BRAND_THEMES = [
  {
    id: 'echoai-green',
    name: 'EchoAI Green',
    primary: '#1f6b58',
    primaryBtn: '#0b7a53',
    primaryHover: '#096444',
    soft: '#e9f3f0',
    softHover: '#dcebe6',
    border: '#cde3db',
    darkSoft: '#132a24',
    darkSoftHover: '#19372f',
    darkBorder: '#245246',
  },
  {
    id: 'teal',
    name: 'Teal',
    primary: '#0f766e',
    primaryBtn: '#0d9488',
    primaryHover: '#0f766e',
    soft: '#f0fdfa',
    softHover: '#ccfbf1',
    border: '#99f6e4',
    darkSoft: '#112c2b',
    darkSoftHover: '#163937',
    darkBorder: '#1f5350',
  },
  {
    id: 'ocean-blue',
    name: 'Ocean Blue',
    primary: '#1d4ed8',
    primaryBtn: '#2563eb',
    primaryHover: '#1d4ed8',
    soft: '#eff6ff',
    softHover: '#dbeafe',
    border: '#bfdbfe',
    darkSoft: '#14223d',
    darkSoftHover: '#1a2d52',
    darkBorder: '#27447a',
  },
  {
    id: 'indigo',
    name: 'Indigo',
    primary: '#4338ca',
    primaryBtn: '#4f46e5',
    primaryHover: '#4338ca',
    soft: '#eef2ff',
    softHover: '#e0e7ff',
    border: '#c7d2fe',
    darkSoft: '#1c1d3d',
    darkSoftHover: '#252652',
    darkBorder: '#37387a',
  },
  {
    id: 'slate',
    name: 'Slate',
    primary: '#334155',
    primaryBtn: '#475569',
    primaryHover: '#334155',
    soft: '#f1f5f9',
    softHover: '#e2e8f0',
    border: '#cbd5e1',
    darkSoft: '#1e293b',
    darkSoftHover: '#293548',
    darkBorder: '#3d4c63',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    primary: '#047857',
    primaryBtn: '#059669',
    primaryHover: '#047857',
    soft: '#ecfdf5',
    softHover: '#d1fae5',
    border: '#a7f3d0',
    darkSoft: '#102b22',
    darkSoftHover: '#15382c',
    darkBorder: '#1e5441',
  },
  {
    id: 'olive',
    name: 'Olive',
    primary: '#4d7c0f',
    primaryBtn: '#65a30d',
    primaryHover: '#4d7c0f',
    soft: '#f7fee7',
    softHover: '#ecfccb',
    border: '#d9f99d',
    darkSoft: '#1f2b12',
    darkSoftHover: '#283817',
    darkBorder: '#3b5421',
  },
  {
    id: 'cyan',
    name: 'Cyan',
    primary: '#0e7490',
    primaryBtn: '#0891b2',
    primaryHover: '#0e7490',
    soft: '#ecfeff',
    softHover: '#cffafe',
    border: '#a5f3fc',
    darkSoft: '#112a33',
    darkSoftHover: '#163742',
    darkBorder: '#1f5061',
  },
  {
    id: 'purple',
    name: 'Purple',
    primary: '#6d28d9',
    primaryBtn: '#7c3aed',
    primaryHover: '#6d28d9',
    soft: '#f5f3ff',
    softHover: '#ede9fe',
    border: '#ddd6fe',
    darkSoft: '#23193d',
    darkSoftHover: '#2e2152',
    darkBorder: '#45327a',
  },
  {
    id: 'rose',
    name: 'Rose',
    primary: '#be123c',
    primaryBtn: '#e11d48',
    primaryHover: '#be123c',
    soft: '#fff1f2',
    softHover: '#ffe4e6',
    border: '#fecdd3',
    darkSoft: '#351620',
    darkSoftHover: '#461c2a',
    darkBorder: '#69293e',
  },
]

export const DEFAULT_APPEARANCE = {
  mode: 'light',
  brand: 'echoai-green',
}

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
    const validMode = parsed?.mode === 'dark' ? 'dark' : 'light'
    const validBrand = BRAND_THEMES.some((t) => t.id === parsed?.brand)
      ? parsed.brand
      : DEFAULT_APPEARANCE.brand
    return { mode: validMode, brand: validBrand }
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
  const palette = BRAND_THEMES.find((t) => t.id === brandId) || BRAND_THEMES[0]
  const isDark = mode === 'dark'

  root.setAttribute('data-theme', isDark ? 'dark' : 'light')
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

  useEffect(() => {
    applyThemeToDocument(appearance.mode, appearance.brand)
  }, [appearance])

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
        mode: nextPartial.mode === 'dark' ? 'dark' : nextPartial.mode === 'light' ? 'light' : prev.mode,
        brand: BRAND_THEMES.some((t) => t.id === nextPartial.brand) ? nextPartial.brand : prev.brand,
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

  const value = useMemo(
    () => ({
      mode: appearance.mode,
      brand: appearance.brand,
      userKey,
      activePalette,
      themes: BRAND_THEMES,
      setMode: (mode) => updateAppearance({ mode }),
      setBrand: (brand) => updateAppearance({ brand }),
      updateAppearance,
      resetAppearance,
    }),
    [appearance.mode, appearance.brand, userKey, activePalette, updateAppearance, resetAppearance],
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
