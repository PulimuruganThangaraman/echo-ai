import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Bell,
  BellOff,
  Calendar,
  Check,
  CheckCheck,
  ExternalLink,
  FileCheck2,
  Info,
  Stethoscope,
  X,
} from 'lucide-react'
import { getCurrentUser } from '../api/authService'
import { workspaceService } from '../api/workspaceService'

function formatNotifTimestamp(value) {
  if (!value) return ''
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return String(value)
  return dt.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

function getNotifIcon(item) {
  if (item.priority === 'urgent' || item.category === 'Urgent') {
    return { Icon: AlertTriangle, bg: 'bg-rose-50 text-rose-600 border-rose-200' }
  }
  if (item.category === 'Appointment' || item.category === 'Reminder') {
    return { Icon: Calendar, bg: 'bg-teal-50 text-teal-700 border-teal-200' }
  }
  if (item.category === 'Signature' || item.category === 'Report') {
    return { Icon: FileCheck2, bg: 'bg-amber-50 text-amber-700 border-amber-200' }
  }
  if (item.category === 'Study') {
    return { Icon: Stethoscope, bg: 'bg-indigo-50 text-indigo-700 border-indigo-200' }
  }
  return { Icon: Info, bg: 'bg-slate-50 text-slate-600 border-slate-200' }
}

export default function NotificationDropdown() {
  const navigate = useNavigate()
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [isOpen, setIsOpen] = useState(false)
  const [activeTab, setActiveTab] = useState('unread') // 'unread' | 'all'
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const dropdownRef = useRef(null)

  const loadNotifications = useCallback(async (userOverride = null) => {
    const user = userOverride || getCurrentUser()
    try {
      const res = await workspaceService.getNotifications(user, { limit: 40 })
      const list = Array.isArray(res?.data) ? res.data : []
      setNotifications(list)
      setUnreadCount(
        typeof res?.unread_count === 'number'
          ? res.unread_count
          : list.filter((n) => !n.is_read).length
      )
    } catch {
      // Keep current list on transient failure
    }
  }, [])

  useEffect(() => {
    loadNotifications(currentUser)
    const interval = setInterval(() => loadNotifications(), 30000)

    const handleUserUpdate = () => {
      const nextUser = getCurrentUser()
      setCurrentUser(nextUser)
      loadNotifications(nextUser)
    }
    const handleRefresh = () => loadNotifications()

    window.addEventListener('echoai_user_updated', handleUserUpdate)
    window.addEventListener('notifications_updated', handleRefresh)
    return () => {
      clearInterval(interval)
      window.removeEventListener('echoai_user_updated', handleUserUpdate)
      window.removeEventListener('notifications_updated', handleRefresh)
    }
  }, [currentUser, loadNotifications])

  useEffect(() => {
    if (isOpen) {
      loadNotifications()
    }
  }, [isOpen, loadNotifications])

  useEffect(() => {
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false)
      }
    }
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleKeyDown)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  const displayedNotifications =
    activeTab === 'unread'
      ? notifications.filter((n) => !n.is_read)
      : notifications

  const handleMarkAsRead = async (id, e) => {
    if (e) e.stopPropagation()
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)))
    setUnreadCount((c) => Math.max(0, c - 1))
    try {
      await workspaceService.markNotificationRead(id, currentUser)
    } catch {
      loadNotifications()
    }
  }

  const handleMarkAllAsRead = async (e) => {
    if (e) e.stopPropagation()
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })))
    setUnreadCount(0)
    try {
      await workspaceService.markAllNotificationsRead(currentUser)
    } catch {
      loadNotifications()
    }
  }

  const handleRemove = async (id, e) => {
    if (e) e.stopPropagation()
    const target = notifications.find((n) => n.id === id)
    setNotifications((prev) => prev.filter((n) => n.id !== id))
    if (target && !target.is_read) {
      setUnreadCount((c) => Math.max(0, c - 1))
    }
    try {
      await workspaceService.deleteNotification(id, currentUser)
    } catch {
      loadNotifications()
    }
  }

  const handleNotificationClick = async (item) => {
    if (!item.is_read) {
      await handleMarkAsRead(item.id)
    }
    setIsOpen(false)
    if (item.link) {
      navigate(item.link)
    }
  }

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`relative flex h-8 w-8 items-center justify-center rounded-full border transition shadow-2xs cursor-pointer ${
          isOpen
            ? 'border-[#1f6b58] bg-[#e9f3f0] text-[#1f6b58]'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
        aria-label="Notifications"
        aria-expanded={isOpen}
      >
        <Bell className="h-3.5 w-3.5" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold leading-none text-white ring-2 ring-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-96 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
          {/* Header */}
          <div className="border-b border-slate-100 px-4 py-3 flex items-center justify-between bg-slate-50/60">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Notifications</h3>
              <p className="text-[11px] text-slate-500">
                {currentUser.roleLabel || currentUser.role} · {unreadCount} unread
              </p>
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#1f6b58] hover:bg-[#e9f3f0] transition cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          {/* Filter Tabs */}
          <div className="flex border-b border-slate-100 px-4 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('unread')}
              className={`py-2 px-3 font-semibold border-b-2 transition cursor-pointer ${
                activeTab === 'unread'
                  ? 'border-[#1f6b58] text-[#1f6b58]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Unread ({unreadCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`py-2 px-3 font-semibold border-b-2 transition cursor-pointer ${
                activeTab === 'all'
                  ? 'border-[#1f6b58] text-[#1f6b58]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              All ({notifications.length})
            </button>
          </div>

          {/* Notification List */}
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {displayedNotifications.length === 0 ? (
              <div className="py-10 px-4 text-center">
                <BellOff className="mx-auto h-7 w-7 text-slate-300 mb-2" />
                <p className="text-xs font-medium text-slate-500">
                  {activeTab === 'unread' ? 'No unread notifications' : 'No notifications yet'}
                </p>
              </div>
            ) : (
              displayedNotifications.map((item) => {
                const { Icon, bg } = getNotifIcon(item)
                const isUnread = !item.is_read
                const isUrgent = item.priority === 'urgent'
                return (
                  <div
                    key={item.id}
                    onClick={() => handleNotificationClick(item)}
                    className={`group flex items-start gap-3 px-4 py-3 cursor-pointer transition ${
                      isUnread
                        ? isUrgent
                          ? 'bg-rose-50/40 hover:bg-rose-50/70'
                          : 'bg-[#e9f3f0]/40 hover:bg-[#e9f3f0]/70'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${bg}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isUnread && (
                            <span
                              className={`h-2 w-2 rounded-full shrink-0 ${
                                isUrgent ? 'bg-rose-600' : 'bg-[#1f6b58]'
                              }`}
                            />
                          )}
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                            {item.category || 'Notification'}
                          </span>
                          {isUrgent && (
                            <span className="rounded-full bg-rose-100 px-1.5 py-0.2 text-[9px] font-bold uppercase text-rose-700">
                              Urgent
                            </span>
                          )}
                        </div>
                      </div>

                      <h4
                        className={`text-xs leading-snug ${
                          isUnread ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                        }`}
                      >
                        {item.title}
                      </h4>

                      <p className="mt-0.5 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {item.message}
                      </p>

                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                        <span>{formatNotifTimestamp(item.created_at)}</span>
                        {item.link && (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#1f6b58] group-hover:underline">
                            Open <ExternalLink className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0 pt-0.5">
                      {isUnread && (
                        <button
                          type="button"
                          onClick={(e) => handleMarkAsRead(item.id, e)}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 transition cursor-pointer"
                          title="Mark as read"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => handleRemove(item.id, e)}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-slate-300 hover:text-red-600 hover:bg-red-50 transition opacity-60 group-hover:opacity-100 cursor-pointer"
                        title="Dismiss"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Footer */}
          <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 flex items-center justify-between text-xs">
            <span className="text-[11px] text-slate-500">
              Click item to open &amp; mark read
            </span>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false)
                navigate('/notifications')
              }}
              className="font-semibold text-[#1f6b58] hover:underline cursor-pointer"
            >
              View All →
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
