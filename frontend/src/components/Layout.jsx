import { useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { ArrowLeftRight, Check, ChevronDown, Mail, Shield, Stethoscope, ClipboardList } from 'lucide-react'
import Sidebar from './Sidebar'
import GlobalSearch from './GlobalSearch'
import NotificationDropdown from './NotificationDropdown'
import { getCurrentUser, switchRole } from '../api/authService'

const ROLE_SWITCH_OPTIONS = [
  { key: 'Founder', label: 'Doctor', subtitle: 'Dr Shanthi · Full Clinical', icon: Stethoscope },
  { key: 'Clinician', label: 'Clinician', subtitle: 'Dr Arjun Nair · Clinical', icon: Shield },
  { key: 'Front desk assistant', label: 'Front Desk Assistant', subtitle: 'Priya Sharma · Intake & Visits', icon: ClipboardList },
]

function Layout({ children }) {
  const navigate = useNavigate()
  const location = useLocation()

  // Dynamic user profile info (synced with echoai_user and updates)
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [showProfileMenu, setShowProfileMenu] = useState(false)
  const [showRoleMenu, setShowRoleMenu] = useState(false)
  const profileRef = useRef(null)
  const roleMenuRef = useRef(null)

  useEffect(() => {
    const handleProfileUpdate = () => {
      setCurrentUser(getCurrentUser())
    }

    window.addEventListener('echoai_user_updated', handleProfileUpdate)
    window.addEventListener('doctor_profile_updated', handleProfileUpdate)
    return () => {
      window.removeEventListener('echoai_user_updated', handleProfileUpdate)
      window.removeEventListener('doctor_profile_updated', handleProfileUpdate)
    }
  }, [])

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setShowProfileMenu(false)
      }
      if (roleMenuRef.current && !roleMenuRef.current.contains(event.target)) {
        setShowRoleMenu(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setShowProfileMenu(false)
        setShowRoleMenu(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  const handleRoleSelect = (targetRole) => {
    const updated = switchRole(targetRole)
    setShowRoleMenu(false)
    if (updated.isFrontDesk) {
      const restrictedPrefixes = ['/echo-studies', '/echo_studies', '/fetal-echo-report', '/adult-echo-report', '/pediatric-echo-report', '/reports', '/measurements', '/analytics', '/settings', '/profile']
      if (restrictedPrefixes.some(p => location.pathname.startsWith(p))) {
        navigate('/dashboard')
      }
    }
  }

  const activeRoleKey = currentUser.isFrontDesk
    ? 'Front desk assistant'
    : currentUser.isClinician
      ? 'Clinician'
      : 'Founder'

  const activeRoleDisplay = currentUser.isFrontDesk
    ? 'Front Desk Assistant'
    : currentUser.isClinician
      ? 'Clinician'
      : 'Doctor'

  return (
    <div className="flex h-screen overflow-hidden bg-[#f4f6f8] text-slate-900 font-sans">
      <Sidebar />
      <div className="flex h-full min-w-0 flex-1 flex-col px-4 py-4 lg:px-6">
        {/* Modern Header Navigation Bar */}
        <header className="no-print mb-4 flex shrink-0 items-center justify-between gap-4">
          {/* Welcome Title (Role badge displayed in Sidebar only) */}
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              Welcome back, {currentUser.name} 👋
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {currentUser.isFrontDesk
                ? 'Patient intake, patient search, and appointment scheduling desk.'
                : "Here's what's happening with your echoAI system today."}
            </p>
          </div>

          {/* Right Area: 3-Role Switcher + Global Search + Notifications + User Avatar */}
          <div className="flex items-center gap-3">
            {/* 3-Role Switcher Dropdown */}
            <div className="relative hidden sm:block" ref={roleMenuRef}>
              <button
                type="button"
                id="header-role-switcher-button"
                onClick={() => {
                  setShowRoleMenu((prev) => !prev)
                  setShowProfileMenu(false)
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition shadow-2xs border cursor-pointer ${
                  currentUser.isFrontDesk
                    ? 'bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                    : currentUser.isClinician
                      ? 'bg-white border-indigo-200 text-indigo-800 hover:bg-indigo-50'
                      : 'bg-white border-blue-200 text-blue-800 hover:bg-blue-50'
                }`}
                title="Switch active role (Doctor, Clinician, Front Desk Assistant)"
                aria-expanded={showRoleMenu}
                aria-haspopup="menu"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>Switch Role: {activeRoleDisplay}</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </button>

              {showRoleMenu && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl z-50"
                >
                  <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Switch Active Role
                  </div>
                  {ROLE_SWITCH_OPTIONS.map((opt) => {
                    const Icon = opt.icon
                    const isActive = activeRoleKey === opt.key
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="menuitem"
                        onClick={() => handleRoleSelect(opt.key)}
                        className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition cursor-pointer ${
                          isActive
                            ? 'bg-teal-50 text-teal-900'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-teal-700' : 'text-slate-400'}`} />
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">{opt.label}</p>
                            <p className="text-[10px] text-slate-500 truncate">{opt.subtitle}</p>
                          </div>
                        </div>
                        {isActive && <Check className="h-3.5 w-3.5 text-teal-600 shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Global Search Component */}
            <div className="w-56 sm:w-72 md:w-80">
              <GlobalSearch />
            </div>

            {/* Interactive Notification Bell Dropdown */}
            <NotificationDropdown />

            {/* User Avatar Circle & Profile Popover */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                id="header-user-avatar-button"
                onClick={() => {
                  setShowProfileMenu((prev) => !prev)
                  setShowRoleMenu(false)
                }}
                className={`group relative flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold text-white shadow-2xs hover:ring-2 transition cursor-pointer ${
                  currentUser.isFrontDesk
                    ? 'bg-teal-700 hover:bg-teal-800 hover:ring-teal-500/50'
                    : currentUser.isClinician
                      ? 'bg-indigo-700 hover:bg-indigo-800 hover:ring-indigo-500/50'
                      : 'bg-emerald-700 hover:bg-emerald-800 hover:ring-emerald-500/50'
                }`}
                title={`${currentUser.name} (${currentUser.roleLabel || currentUser.role})`}
                aria-label="User Profile"
                aria-expanded={showProfileMenu}
              >
                <span>{currentUser.initials}</span>
                <span
                  className={`absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5 rounded-full ring-2 ring-white ${
                    currentUser.isFrontDesk ? 'bg-teal-400' : currentUser.isClinician ? 'bg-indigo-400' : 'bg-emerald-400'
                  }`}
                  title="Online"
                />
              </button>

              {showProfileMenu && (
                <div
                  id="header-user-profile-popover"
                  className="absolute right-0 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl z-50"
                >
                  <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white shadow-xs ${
                        currentUser.isFrontDesk
                          ? 'bg-teal-700'
                          : currentUser.isClinician
                            ? 'bg-indigo-700'
                            : 'bg-emerald-700'
                      }`}
                    >
                      {currentUser.initials}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{currentUser.name}</p>
                      <span
                        className={`mt-0.5 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                          currentUser.isFrontDesk
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : currentUser.isClinician
                              ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                              : 'bg-blue-50 text-blue-800 border-blue-200'
                        }`}
                      >
                        {currentUser.roleLabel || currentUser.role}
                      </span>
                    </div>
                  </div>
                  <div className="pt-3 space-y-2 text-xs">
                    <div className="flex items-center gap-2 text-slate-600">
                      <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{currentUser.email}</span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-600">
                      <Shield className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>Role: <strong className="text-slate-800">{currentUser.roleLabel || currentUser.role}</strong></span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto no-scrollbar pb-4">
          {children}
        </main>
      </div>
    </div>
  )
}

export default Layout
