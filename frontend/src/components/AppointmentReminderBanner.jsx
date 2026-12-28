import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BellRing, Calendar, Clock, Stethoscope, User, X } from 'lucide-react'
import { getCurrentUser } from '../api/authService'
import { patientService } from '../api/patientService'
import {
  getActiveAppointmentReminders,
  getReminderDismissKey,
  getReminderUserKey,
  isVisitEligibleForUser,
  REMINDER_WINDOW_MS,
} from '../utils/appointmentReminder'
import { parseTimestamp } from '../utils/dateTime'

const STORAGE_PREFIX = 'echoai_dismissed_appt_reminders:'

function loadDismissedKeys(userKey) {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userKey}`)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed) : new Set()
  } catch {
    return new Set()
  }
}

function saveDismissedKeys(userKey, keysSet) {
  try {
    // Keep only the most recent 100 entries so localStorage stays bounded
    const arr = Array.from(keysSet).slice(-100)
    localStorage.setItem(`${STORAGE_PREFIX}${userKey}`, JSON.stringify(arr))
  } catch {
    // Ignore storage quota errors
  }
}

export default function AppointmentReminderBanner() {
  const navigate = useNavigate()
  const [currentUser, setCurrentUser] = useState(() => getCurrentUser())
  const userKey = useMemo(() => getReminderUserKey(currentUser), [currentUser])

  const [visits, setVisits] = useState([])
  const [patients, setPatients] = useState([])
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [dismissedKeys, setDismissedKeys] = useState(() => loadDismissedKeys(getReminderUserKey(getCurrentUser())))

  // Reload per-user dismissed keys when the logged-in user/role changes
  useEffect(() => {
    setDismissedKeys(loadDismissedKeys(userKey))
  }, [userKey])

  const fetchReminderData = useCallback(async () => {
    try {
      const [visitsRes, patientsRes] = await Promise.all([
        patientService.getAllVisits(),
        patientService.getPatients(),
      ])
      setVisits(Array.isArray(visitsRes?.data) ? visitsRes.data : [])
      setPatients(Array.isArray(patientsRes?.data) ? patientsRes.data : [])
    } catch {
      // Keep existing state on transient network error
    }
  }, [])

  // Fetch on mount, poll every 30s, and sync on visit/patient/user updates
  useEffect(() => {
    fetchReminderData()
    const pollInterval = setInterval(fetchReminderData, 30000)

    const handleVisitsUpdated = () => fetchReminderData()
    const handleUserUpdated = () => {
      setCurrentUser(getCurrentUser())
      fetchReminderData()
    }

    window.addEventListener('echoai_visits_updated', handleVisitsUpdated)
    window.addEventListener('echoai_patients_updated', handleVisitsUpdated)
    window.addEventListener('echoai_user_updated', handleUserUpdated)
    return () => {
      clearInterval(pollInterval)
      window.removeEventListener('echoai_visits_updated', handleVisitsUpdated)
      window.removeEventListener('echoai_patients_updated', handleVisitsUpdated)
      window.removeEventListener('echoai_user_updated', handleUserUpdated)
    }
  }, [fetchReminderData])

  const patientsMap = useMemo(() => {
    const map = new Map()
    for (const p of patients) {
      if (p?.id != null) map.set(String(p.id), p)
    }
    return map
  }, [patients])

  const activeReminders = useMemo(
    () =>
      getActiveAppointmentReminders({
        visits,
        patientsMap,
        user: currentUser,
        dismissedKeys,
        nowMs,
      }),
    [visits, patientsMap, currentUser, dismissedKeys, nowMs]
  )

  const hasActiveReminder = activeReminders.length > 0

  // Run 1-second countdown interval only while a reminder is active; clean up on dismiss/expire
  useEffect(() => {
    if (hasActiveReminder) {
      const tick = setInterval(() => {
        setNowMs(Date.now())
      }, 1000)
      return () => clearInterval(tick)
    }

    // When no reminder is active, wake up when the next upcoming appointment enters the 5-min window
    let soonestDelayMs = Infinity
    const now = Date.now()
    for (const visit of visits) {
      if (!isVisitEligibleForUser(visit, currentUser)) continue
      if (dismissedKeys.has(getReminderDismissKey(visit))) continue
      const { date, dateOnly } = parseTimestamp(visit.visit_date)
      if (!date || dateOnly) continue
      const triggerAt = date.getTime() - REMINDER_WINDOW_MS
      const remainingToStart = date.getTime() - now
      if (remainingToStart > 0) {
        const delay = Math.max(0, triggerAt - now)
        if (delay < soonestDelayMs) soonestDelayMs = delay
      }
    }
    if (!Number.isFinite(soonestDelayMs)) return undefined

    const wakeTimer = setTimeout(() => {
      setNowMs(Date.now())
    }, Math.min(soonestDelayMs, 60000))
    return () => clearTimeout(wakeTimer)
  }, [hasActiveReminder, visits, currentUser, dismissedKeys])

  const currentReminder = activeReminders[0] || null
  if (!currentReminder) return null

  const handleDismiss = (e) => {
    e.stopPropagation()
    setDismissedKeys((prev) => {
      const next = new Set(prev)
      next.add(currentReminder.dismissKey)
      saveDismissedKeys(userKey, next)
      return next
    })
  }

  const handleOpenAppointment = () => {
    navigate(`/appointments?patient=${encodeURIComponent(String(currentReminder.visit.patient_id))}`)
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed top-3 right-14 lg:right-16 z-40 w-96 max-w-[calc(100vw-4.5rem)] rounded-2xl border border-[#1f6b58]/30 bg-white shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-2"
    >
      {/* Header bar */}
      <div className="flex items-center justify-between gap-2 bg-[#0b7a53] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/15">
            <BellRing className="h-3.5 w-3.5" />
          </span>
          <span className="text-xs font-bold tracking-wide truncate">
            {currentReminder.headline}
          </span>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss appointment reminder"
          className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white transition cursor-pointer shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div
        onClick={handleOpenAppointment}
        className="p-4 space-y-3 cursor-pointer hover:bg-slate-50/70 transition"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 truncate">
              <User className="h-3.5 w-3.5 text-[#1f6b58] shrink-0" />
              <span className="truncate">{currentReminder.patientName}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 truncate">
              <Stethoscope className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{currentReminder.scanType}</span>
            </div>
          </div>

          <div
            className={`shrink-0 rounded-xl border px-2.5 py-1.5 text-center ${
              currentReminder.isArrived
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-emerald-200 bg-emerald-50 text-[#0b7a53]'
            }`}
          >
            <div className="font-mono text-sm font-extrabold leading-none tabular-nums">
              {currentReminder.countdownText}
            </div>
            <div className="mt-0.5 text-[9px] font-semibold uppercase tracking-wider">
              {currentReminder.isArrived ? 'Starting now' : 'Remaining'}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1 font-medium text-slate-700">
            <Clock className="h-3.5 w-3.5 text-[#1f6b58]" />
            Scheduled: {currentReminder.scheduledTimeText}
          </span>
          {activeReminders.length > 1 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
              <Calendar className="h-3 w-3" />+{activeReminders.length - 1} more
            </span>
          ) : (
            <span className="text-[10px] font-semibold text-[#1f6b58]">View appointment →</span>
          )}
        </div>
      </div>
    </div>
  )
}
