import { useState, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import Sidebar from './Sidebar'
import HeaderActions from './HeaderActions'
import { getCurrentUser } from '../api/authService'

function Layout({ children }) {
  const location = useLocation()
  const isHomePage = location.pathname === '/home'

  // Dynamic user profile info (synced with echoai_user and updates)
  const [currentUser, setCurrentUser] = useState(getCurrentUser())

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

  return (
    <div className="flex h-screen overflow-hidden bg-[#f4f6f8] text-slate-900 font-sans">
      <Sidebar />
      <div className={`flex h-full min-w-0 flex-1 flex-col ${isHomePage ? 'bg-white' : 'px-4 py-4 lg:px-6'}`}>
        {!isHomePage && (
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

            {/* Right Area: 3-Role Switcher + Notifications */}
            <HeaderActions />
          </header>
        )}

        <main className={`flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto no-scrollbar ${isHomePage ? '' : 'pb-4'}`}>
          {children}
        </main>
      </div>
    </div>
  )
}

export default Layout
