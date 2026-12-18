// Super Admin console (multi-tenant mode only). Platform totals, hospital
// workspaces, onboarding, plans and billing, and the platform audit log.
// It never shows patient records: the platform API returns counts only.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Building2, CreditCard, LayoutDashboard, LogOut, Menu, PlusCircle, ScrollText, Search, ShieldCheck, X } from 'lucide-react'
import * as session from '../api/session'
import EchoAILogo from '../components/EchoAILogo'
import { PlatformContext, usePlatform } from '../components/platform/context'
import { ToastProvider, cx, useDialogFocus } from '../components/platform/ui'
import { initials, num } from '../components/platform/format'
import OverviewView from '../components/platform/OverviewView'
import HospitalsView from '../components/platform/HospitalsView'
import OnboardView from '../components/platform/OnboardView'
import BillingView from '../components/platform/BillingView'
import AuditView from '../components/platform/AuditView'

const api = session.authApi

const darkFocus = 'outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5EEAD4]'
const lightFocus = 'outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D9488]'
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '')

const NAV = [
  {
    section: 'Platform',
    items: [
      { to: '/platform', label: 'Overview', icon: LayoutDashboard, end: true, perm: 'platform.dashboard.view' },
      { to: '/platform/hospitals', label: 'Hospitals', icon: Building2, perm: 'platform.tenants.view', badge: 'hospitals' },
      { to: '/platform/onboard', label: 'Onboard hospital', icon: PlusCircle, perm: 'platform.tenants.create' },
    ],
  },
  {
    section: 'Business',
    items: [{ to: '/platform/billing', label: 'Plans & billing', icon: CreditCard, perm: 'platform.billing.view' }],
  },
  {
    section: 'Governance',
    items: [{ to: '/platform/audit', label: 'Audit log', icon: ScrollText, perm: 'platform.audit.view' }],
  },
]

const TITLES = {
  '/platform': 'Overview',
  '/platform/hospitals': 'Hospitals',
  '/platform/onboard': 'Onboard hospital',
  '/platform/billing': 'Plans & billing',
  '/platform/audit': 'Audit log',
}

// Mirrors the server's platform role grants (app/core/permissions.py), used
// only until GET /auth/me returns the real list.
const ROLE_DEFAULTS = {
  support_admin: ['platform.dashboard.view', 'platform.tenants.view', 'platform.subscriptions.view', 'platform.audit.view'],
}

function roleName(role) {
  const s = String(role || '').replace(/_/g, ' ')
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Platform'
}

function usePlatformState() {
  const user = useMemo(() => session.getSessionUser() || {}, [])
  const [permissions, setPermissions] = useState(null)
  const [dashboard, setDashboard] = useState(null)
  const [dashboardError, setDashboardError] = useState('')
  const latest = useRef(0)

  useEffect(() => {
    let alive = true
    api
      .get('/auth/me')
      .then((res) => alive && setPermissions(res.data?.data?.platform_permissions || []))
      .catch(() => alive && setPermissions(null))
    return () => {
      alive = false
    }
  }, [])

  // Until the server's list arrives, assume what the role grants; the API
  // enforces permissions either way.
  const can = useCallback(
    (permission) =>
      permissions
        ? permissions.includes(permission)
        : user.platform_role === 'super_admin' || Boolean(ROLE_DEFAULTS[user.platform_role]?.includes(permission)),
    [permissions, user.platform_role],
  )

  const reloadDashboard = useCallback(() => {
    latest.current += 1
    const id = latest.current
    return api
      .get('/platform/dashboard')
      .then((res) => {
        if (id !== latest.current) return
        setDashboard(res.data.data)
        setDashboardError('')
      })
      .catch((err) => {
        if (id === latest.current) setDashboardError(session.errorMessage(err, 'Could not load the platform dashboard.'))
      })
  }, [])

  useEffect(() => {
    reloadDashboard()
  }, [reloadDashboard])

  return useMemo(
    () => ({ api, user, can, dashboard, dashboardError, reloadDashboard }),
    [user, can, dashboard, dashboardError, reloadDashboard],
  )
}

function Sidebar({ onNavigate, onClose }) {
  const navigate = useNavigate()
  const { user, can, dashboard } = usePlatform()
  const badges = { hospitals: dashboard?.hospitals?.total }

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-gradient-to-b from-[#12324A] via-[#0F2A3F] to-[#0B2133] text-slate-300">
      <div className="pointer-events-none absolute -top-24 -left-16 h-64 w-64 rounded-full bg-[#0D9488]/20 blur-3xl" aria-hidden="true" />
      <div className="relative flex items-center justify-between px-5 pt-5 pb-4">
        <EchoAILogo compact light showSubtitle={false} />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className={cx('h-9 w-9 cursor-pointer rounded-lg text-slate-300 hover:bg-white/10 hover:text-white', darkFocus)}
            aria-label="Close menu"
          >
            <X className="mx-auto h-5 w-5" />
          </button>
        )}
      </div>
      <div className="relative mx-5 mb-5 flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5">
        <ShieldCheck className="h-3.5 w-3.5 text-[#5EEAD4]" aria-hidden="true" />
        <span className="text-[11px] font-semibold tracking-wide text-slate-200">Platform console</span>
      </div>

      <nav className="relative flex-1 space-y-6 overflow-y-auto px-3" aria-label="Platform">
        {NAV.map((group) => {
          const items = group.items.filter((item) => can(item.perm))
          if (!items.length) return null
          return (
            <div key={group.section}>
              <p className="px-3 pb-2 text-[10.5px] font-semibold tracking-[0.12em] text-[#A9B8C9] uppercase">{group.section}</p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon
                  const badge = item.badge ? badges[item.badge] : undefined
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.end}
                        onClick={onNavigate}
                        className={({ isActive }) =>
                          cx(
                            'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                            darkFocus,
                            isActive ? 'bg-white/[0.09] text-white' : 'text-slate-300 hover:bg-white/[0.05] hover:text-white',
                          )
                        }
                      >
                        {({ isActive }) => (
                          <>
                            {isActive && <span className="absolute top-1/2 left-0 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2DD4BF]" aria-hidden="true" />}
                            <Icon className={cx('h-[18px] w-[18px] shrink-0', isActive ? 'text-[#5EEAD4]' : 'text-slate-400 group-hover:text-slate-200')} aria-hidden="true" />
                            <span className="truncate">{item.label}</span>
                            {badge !== undefined && (
                              <span className="ml-auto rounded-md bg-white/10 px-1.5 py-px text-[11px] font-semibold text-slate-200 tabular-nums">{num(badge)}</span>
                            )}
                          </>
                        )}
                      </NavLink>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </nav>

      <div className="relative space-y-3 p-3">
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-[#5EEAD4]" aria-hidden="true" /> Privacy by design
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">The platform sees counts only. Patient records stay inside each hospital.</p>
        </div>
        <div className="flex items-center gap-3 rounded-xl px-2 py-1.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#14B8A6] to-[#0D9488] text-xs font-bold text-white ring-2 ring-white/10">
            {user.initials || initials(user.name)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{user.name || 'Platform admin'}</p>
            <p className="truncate text-xs text-slate-400">{roleName(user.platform_role)}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate('/?signout=1', { replace: true })}
          className={cx('flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/[0.06] hover:text-white', darkFocus)}
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign out
        </button>
      </div>
    </div>
  )
}

function TopBar({ title, onMenu }) {
  const navigate = useNavigate()
  const { user, can } = usePlatform()
  const [query, setQuery] = useState('')
  const inputRef = useRef(null)

  // Ctrl+K (Cmd+K on a Mac) focuses the hospital search. A modifier key is
  // required, so a stray keypress never moves focus (WCAG 2.1.4).
  useEffect(() => {
    const onKey = (e) => {
      if (String(e.key || '').toLowerCase() !== 'k' || !(isMac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey) return
      if (!inputRef.current || inputRef.current.getClientRects().length === 0) return
      if (document.querySelector('[aria-modal="true"]')) return
      e.preventDefault()
      inputRef.current.focus()
      inputRef.current.select()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const submit = (e) => {
    e.preventDefault()
    const q = query.trim()
    navigate(q ? `/platform/hospitals?q=${encodeURIComponent(q)}` : '/platform/hospitals')
    setQuery('')
    inputRef.current?.blur()
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200/70 bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onMenu}
        className={cx('-ml-1 h-9 w-9 shrink-0 cursor-pointer rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden', lightFocus)}
        aria-label="Open menu"
      >
        <Menu className="mx-auto h-5 w-5" />
      </button>
      <nav aria-label="Breadcrumb" className="min-w-0">
        <ol className="flex items-center gap-2 text-sm">
          <li className="hidden text-slate-500 sm:block">Platform</li>
          <li className="hidden text-slate-400 sm:block" aria-hidden="true">
            /
          </li>
          <li className="truncate font-semibold text-[#102A43]" aria-current="page">
            {title}
          </li>
        </ol>
      </nav>
      <div className="ml-auto flex items-center gap-3">
        {can('platform.tenants.view') && (
          <form onSubmit={submit} role="search" className="hidden md:block">
            <label className="flex h-9 w-72 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 text-sm transition focus-within:border-[#0D9488] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#0D9488]/10 xl:w-80">
              <Search className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="sr-only">Find a hospital</span>
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a hospital…"
                maxLength={100}
                aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
                className="min-w-0 flex-1 bg-transparent text-[#102A43] outline-none placeholder:text-slate-500"
              />
              <kbd className="shrink-0 rounded border border-slate-200 bg-white px-1.5 text-[10px] font-semibold whitespace-nowrap text-slate-600" aria-hidden="true">
                {isMac ? '⌘K' : 'Ctrl K'}
              </kbd>
            </label>
          </form>
        )}
        <div className="flex items-center gap-2.5 border-l border-slate-200 pl-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#102A43] text-[11px] font-bold text-white">
            {user.initials || initials(user.name)}
          </span>
          <div className="hidden leading-tight xl:block">
            <p className="text-xs font-semibold text-[#102A43]">{user.name}</p>
            <p className="text-[11px] text-slate-500">{roleName(user.platform_role)}</p>
          </div>
        </div>
      </div>
    </header>
  )
}

// The sidebar as a slide-over dialog below the lg breakpoint.
function MobileMenu({ open, onClose }) {
  const panelRef = useRef(null)
  useDialogFocus(open, panelRef, onClose)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      <div className="pa-fade-in absolute inset-0 bg-[#0B1F33]/50" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        tabIndex={-1}
        className="pa-slide-in-left absolute inset-y-0 left-0 w-[280px] max-w-[85vw] shadow-2xl outline-none"
      >
        <Sidebar onNavigate={onClose} onClose={onClose} />
      </div>
    </div>
  )
}

function Shell() {
  const location = useLocation()
  const { can } = usePlatform()
  const [menuOpen, setMenuOpen] = useState(false)
  const path = location.pathname.replace(/\/+$/, '') || '/platform'
  const title = TITLES[path] || 'Overview'

  useEffect(() => setMenuOpen(false), [location.pathname])
  // The phone menu is hidden from the lg breakpoint up; close it there so it
  // never stays open (holding focus and page scroll) while invisible.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const wide = window.matchMedia('(min-width: 1024px)')
    const onChange = () => wide.matches && setMenuOpen(false)
    wide.addEventListener('change', onChange)
    return () => wide.removeEventListener('change', onChange)
  }, [])
  useEffect(() => {
    const previous = document.title
    document.title = `${title} · EchoAI Platform`
    return () => {
      document.title = previous
    }
  }, [title])

  const guard = (permission, element) => (can(permission) ? element : <Navigate to="/platform" replace />)
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const skipToContent = (e) => {
    e.preventDefault()
    document.getElementById('pa-main')?.focus()
  }

  return (
    <div className="min-h-screen bg-[#F4F7F8] text-[#102A43] lg:flex">
      <a
        href="#pa-main"
        onClick={skipToContent}
        className="sr-only z-[90] rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#0B6E66] shadow-lg focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-screen w-[264px] shrink-0 lg:block">
        <Sidebar />
      </aside>
      <MobileMenu open={menuOpen} onClose={closeMenu} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar title={title} onMenu={() => setMenuOpen(true)} />
        <main id="pa-main" tabIndex={-1} className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8">
          <Routes>
            <Route index element={<OverviewView />} />
            <Route path="hospitals" element={guard('platform.tenants.view', <HospitalsView />)} />
            <Route path="onboard" element={guard('platform.tenants.create', <OnboardView />)} />
            <Route path="billing" element={guard('platform.billing.view', <BillingView />)} />
            <Route path="audit" element={guard('platform.audit.view', <AuditView />)} />
            <Route path="*" element={<Navigate to="/platform" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}

function PlatformAdmin() {
  const value = usePlatformState()
  return (
    <PlatformContext.Provider value={value}>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </PlatformContext.Provider>
  )
}

export default PlatformAdmin
