import { useCallback, useEffect, useMemo, useState } from 'react'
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
  Trash2,
} from 'lucide-react'
import { getCurrentUser } from '../api/authService'
import { workspaceService } from '../api/workspaceService'

function formatNotifTimestamp(value) {
  if (!value) return '—'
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

function getNotifMeta(item) {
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

export default function Notifications() {
  const navigate = useNavigate()
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [notifications, setNotifications] = useState([])
  const [filter, setFilter] = useState('all') // 'all' | 'unread' | 'urgent'
  const [loading, setLoading] = useState(true)

  const loadNotifications = useCallback(async (userOverride = null) => {
    const user = userOverride || getCurrentUser()
    setLoading(true)
    try {
      const res = await workspaceService.getNotifications(user, { limit: 200 })
      setNotifications(Array.isArray(res?.data) ? res.data : [])
    } catch {
      setNotifications([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadNotifications(currentUser)
    const handleUserUpdate = () => {
      const next = getCurrentUser()
      setCurrentUser(next)
      loadNotifications(next)
    }
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    return () => window.removeEventListener('echoai_user_updated', handleUserUpdate)
  }, [currentUser, loadNotifications])

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications]
  )

  const filtered = useMemo(() => {
    if (filter === 'unread') return notifications.filter((n) => !n.is_read)
    if (filter === 'urgent') return notifications.filter((n) => n.priority === 'urgent')
    return notifications
  }, [notifications, filter])

  const handleMarkRead = async (id, e) => {
    if (e) e.stopPropagation()
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)))
    await workspaceService.markNotificationRead(id, currentUser).catch(() => {})
    window.dispatchEvent(new Event('notifications_updated'))
  }

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })))
    await workspaceService.markAllNotificationsRead(currentUser).catch(() => {})
    window.dispatchEvent(new Event('notifications_updated'))
  }

  const handleDelete = async (id, e) => {
    if (e) e.stopPropagation()
    setNotifications((prev) => prev.filter((n) => n.id !== id))
    await workspaceService.deleteNotification(id, currentUser).catch(() => {})
    window.dispatchEvent(new Event('notifications_updated'))
  }

  const handleOpen = async (item) => {
    if (!item.is_read) {
      await handleMarkRead(item.id)
    }
    if (item.link) {
      navigate(item.link)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e9f3f0] text-[#1f6b58]">
              <Bell className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Notification History</h1>
              <p className="text-xs text-slate-500">
                Role: {currentUser.roleLabel || currentUser.role} · {unreadCount} unread of {notifications.length} total
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1f6b58] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#185647] transition cursor-pointer"
              >
                <CheckCheck className="h-4 w-4" />
                <span>Mark All as Read</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {[
            { key: 'all', label: `All (${notifications.length})` },
            { key: 'unread', label: `Unread (${unreadCount})` },
            {
              key: 'urgent',
              label: `Urgent (${notifications.filter((n) => n.priority === 'urgent').length})`,
            },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                filter === tab.key
                  ? 'bg-[#1f6b58] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Loading notifications...
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center">
              <BellOff className="mx-auto h-8 w-8 text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-500">No notifications found</p>
            </div>
          ) : (
            filtered.map((item) => {
              const { Icon, bg } = getNotifMeta(item)
              const isUnread = !item.is_read
              const isUrgent = item.priority === 'urgent'
              return (
                <div
                  key={item.id}
                  onClick={() => handleOpen(item)}
                  className={`flex items-start gap-4 px-4 py-3.5 cursor-pointer transition ${
                    isUnread
                      ? isUrgent
                        ? 'bg-rose-50/40 hover:bg-rose-50/70'
                        : 'bg-[#e9f3f0]/40 hover:bg-[#e9f3f0]/70'
                      : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${bg}`}>
                    <Icon className="h-4 w-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-0.5">
                      {isUnread && (
                        <span className={`h-2 w-2 rounded-full ${isUrgent ? 'bg-rose-600' : 'bg-[#1f6b58]'}`} />
                      )}
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        {item.category || 'Notification'}
                      </span>
                      {isUrgent && (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          Urgent
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400 ml-auto">
                        {formatNotifTimestamp(item.created_at)}
                      </span>
                    </div>

                    <h3 className={`text-sm ${isUnread ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}>
                      {item.title}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">{item.message}</p>
                    {item.link && (
                      <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#1f6b58] hover:underline">
                        Open details <ExternalLink className="h-3 w-3" />
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isUnread && (
                      <button
                        type="button"
                        onClick={(e) => handleMarkRead(item.id, e)}
                        title="Mark as read"
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700 transition cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleDelete(item.id, e)}
                      title="Delete notification"
                      className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
