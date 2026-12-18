import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeftRight, Check, ChevronDown, ClipboardList, Shield, Stethoscope } from 'lucide-react'
import NotificationDropdown from './NotificationDropdown'
import { getCurrentUser, switchRole } from '../api/authService'
import { isMultiTenant } from '../api/session'
import WorkspaceSwitcher from './WorkspaceSwitcher'

const ROLE_SWITCH_OPTIONS = [
  { key: 'Founder', label: 'Doctor', subtitle: 'Dr Shanthi · Full Clinical', icon: Stethoscope },
  { key: 'Clinician', label: 'Clinician', subtitle: 'Dr Arjun Nair · Clinical', icon: Shield },
  { key: 'Front desk assistant', label: 'Front Desk Assistant', subtitle: 'Priya Sharma · Intake & Visits', icon: ClipboardList },
]

export default function HeaderActions() {
  const navigate = useNavigate()
  const location = useLocation()
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [showRoleMenu, setShowRoleMenu] = useState(false)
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
      if (roleMenuRef.current && !roleMenuRef.current.contains(event.target)) {
        setShowRoleMenu(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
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
      const restrictedPrefixes = [
        '/echo-studies',
        '/echo_studies',
        '/fetal-echo-report',
        '/adult-echo-report',
        '/pediatric-echo-report',
        '/reports',
        '/measurements',
        '/analytics',
        '/settings',
        '/profile',
      ]
      if (restrictedPrefixes.some((p) => location.pathname.startsWith(p))) {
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
    <div className="flex items-center gap-3">
      {isMultiTenant() ? (
        <WorkspaceSwitcher />
      ) : (
      <div className="relative" ref={roleMenuRef}>
        <button
          type="button"
          id="header-role-switcher-button"
          onClick={() => setShowRoleMenu((prev) => !prev)}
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
                    isActive ? 'bg-teal-50 text-teal-900' : 'text-slate-700 hover:bg-slate-50'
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
      )}

      <NotificationDropdown />
    </div>
  )
}
