import { useState, useEffect, useRef } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  Home,
  LayoutDashboard,
  UserPlus,
  Users,
  Calendar,
  FileText,
  Settings,
  Power,
  User,
  ChevronUp,
  ChevronDown,
  Mail,
  Shield,
  Building2,
  CheckCircle2,
  Receipt,
} from 'lucide-react'
import EchoAILogo from './EchoAILogo'
import { getCurrentUser } from '../api/authService'

function Sidebar() {
  const location = useLocation()
  const navigate = useNavigate()
  const currentPath = location.pathname
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef(null)

  useEffect(() => {
    const handleUserUpdate = () => {
      setCurrentUser(getCurrentUser())
    }
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    window.addEventListener('doctor_profile_updated', handleUserUpdate)
    return () => {
      window.removeEventListener('echoai_user_updated', handleUserUpdate)
      window.removeEventListener('doctor_profile_updated', handleUserUpdate)
    }
  }, [])

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) {
        setProfileMenuOpen(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setProfileMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  // Preserve role-based menu visibility & routes
  const navItems = currentUser.isFrontDesk
    ? [
      { path: '/home', icon: Home, label: 'Home' },
      { path: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
      { path: '/appointments', icon: Calendar, label: 'Appointment' },
      { path: '/patients/new', icon: UserPlus, label: 'New Patient' },
      { path: '/patients', icon: Users, label: 'Patients' },
      { path: '/reports', icon: FileText, label: 'Reports' },
      { path: '/billing-insurance', icon: Receipt, label: 'Billing' },
    ]
    : [
      { path: '/home', icon: Home, label: 'Home' },
      { path: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
      { path: '/patients/new', icon: UserPlus, label: 'New Patient' },
      { path: '/patients', icon: Users, label: 'Patients' },
      { path: '/visits', icon: Calendar, label: 'Appointment' },
      { path: '/reports', icon: FileText, label: 'Reports' },
      { path: '/settings', icon: Settings, label: 'Settings' },
    ]

  const resolveReportParentPath = () => {
    const isReportRoute =
      currentPath === '/echo-studies' ||
      currentPath.startsWith('/adult-echo-report') ||
      currentPath.startsWith('/pediatric-echo-report') ||
      currentPath.startsWith('/fetal-echo-report') ||
      currentPath.startsWith('/consultation-report')

    if (!isReportRoute) return null

    const params = new URLSearchParams(location.search || '')
    const fromSource = String(params.get('from') || location.state?.from || '')
      .trim()
      .toLowerCase()

    if (fromSource === 'reports') return '/reports'
    if (fromSource === 'appointment' || fromSource === 'visits') {
      return currentUser.isFrontDesk ? '/appointments' : '/visits'
    }
    if (fromSource === 'patients') return '/patients'
    if (fromSource === 'new-patient') return '/patients/new'
    if (fromSource === 'home') return '/home'
    if (fromSource === 'dashboard') return '/dashboard'

    return '/reports'
  }

  const reportParentPath = resolveReportParentPath()

  const isItemActive = (itemPath) => {
    if (reportParentPath) {
      return itemPath === reportParentPath
    }
    if (itemPath === '/home') {
      return currentPath === '/home'
    }
    if (itemPath === '/patients/new') {
      return currentPath === '/patients/new' || currentPath === '/new-patient'
    }
    if (itemPath === '/patients') {
      return (
        currentPath === '/patients' ||
        (currentPath.startsWith('/patients/') && !currentPath.startsWith('/patients/new'))
      )
    }
    if (itemPath === '/appointments' || itemPath === '/visits') {
      return (
        currentPath === '/appointments' ||
        currentPath.startsWith('/appointments/') ||
        currentPath === '/visits' ||
        currentPath.startsWith('/visits/')
      )
    }
    if (itemPath === '/dashboard') {
      return currentPath === '/dashboard' || currentPath === '/'
    }
    return currentPath === itemPath || currentPath.startsWith(itemPath + '/')
  }

  return (
    <aside className="no-print sticky top-0 z-10 flex h-screen w-60 lg:w-64 shrink-0 flex-col justify-between border-r border-slate-100 bg-white shadow-[6px_0_24px_-8px_rgba(15,23,42,0.18)] p-4 font-sans text-slate-700 select-none">
      {/* Top: Logo + Navigation */}
      <div className="flex min-h-0 flex-1 flex-col space-y-5 overflow-y-auto no-scrollbar">
        <div className="px-2 pt-1">
          <EchoAILogo compact />
        </div>

        <nav className="space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon
            const active = isItemActive(item.path)

            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={() => {
                  if (item.path === '/reports') {
                    window.dispatchEvent(new CustomEvent('echoai_reset_reports_view'))
                  }
                }}
                className={`flex items-center space-x-3 rounded-xl px-3.5 py-2.5 text-sm transition-all duration-150 ${active
                  ? 'bg-[#1f6b58] text-white font-semibold shadow-xs'
                  : 'font-medium text-slate-700 hover:bg-[#dcebe6] hover:text-slate-900'
                  }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-600'}`} />
                <span className="truncate">{item.label}</span>
              </NavLink>
            )
          })}
        </nav>
      </div>

      {/* Bottom: Fixed User Profile Pill & Dropdown */}
      <div className="relative pt-3" ref={profileMenuRef}>
        {profileMenuOpen && (
          <div
            id="sidebar-profile-popover"
            className="absolute bottom-full left-0 right-0 mb-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl z-50"
          >
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1f6b58] text-xs font-bold text-white">
                {currentUser.initials}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{currentUser.name}</p>
                <span className="mt-0.5 inline-flex items-center rounded-full bg-[#e9f3f0] px-2 py-0.5 text-[10px] font-semibold text-[#1f6b58]">
                  {currentUser.roleLabel || currentUser.role}
                </span>
              </div>
            </div>

            <div className="py-2.5 space-y-1.5 text-[11px] text-slate-600 border-b border-slate-100">
              {currentUser.email && (
                <div className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{currentUser.email}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Shield className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">
                  Role: <strong className="text-slate-800">{currentUser.roleLabel || currentUser.role}</strong>
                </span>
              </div>
              {currentUser.department && (
                <div className="flex items-center gap-2">
                  <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{currentUser.department}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span>Status: <strong className="text-emerald-700">{currentUser.status || 'Active'}</strong></span>
              </div>
            </div>

            <div className="pt-2 space-y-1">
              {!currentUser.isFrontDesk && (
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false)
                    navigate('/profile')
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-[#e9f3f0] hover:text-[#1f6b58] transition cursor-pointer"
                >
                  <User className="h-3.5 w-3.5" />
                  <span>View Profile</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen(false)
                  navigate('/settings?tab=Preferences&sub=Appearance')
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-[#e9f3f0] hover:text-[#1f6b58] transition cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Settings</span>
              </button>

              <form action="/" method="get">
                <input type="hidden" name="signout" value="1" />
                <button
                  type="submit"
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 transition cursor-pointer"
                >
                  <Power className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </form>
            </div>
          </div>
        )}

        <button
          type="button"
          id="sidebar-profile-trigger"
          onClick={() => setProfileMenuOpen((prev) => !prev)}
          aria-expanded={profileMenuOpen}
          aria-haspopup="menu"
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-transparent bg-[#dcebe6] px-2.5 py-2 hover:border-[#1f6b58]/35 transition cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1f6b58] text-xs font-bold text-white">
              {currentUser.initials}
            </span>
            <span className="truncate text-xs font-semibold text-slate-800">
              {currentUser.name}
            </span>
          </div>
          {profileMenuOpen ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 mr-1" />
          ) : (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-500 mr-1" />
          )}
        </button>
      </div>
    </aside>
  )
}

export default Sidebar
