import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Calendar, Clock, FileCheck2, FileText, Search } from 'lucide-react'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { getCurrentUser } from '../api/authService'
import NotificationDropdown from '../components/NotificationDropdown'

const HOME_SCAN_LIMIT = 5

function formatPatientName(patient) {
  if (!patient) return 'Unknown Patient'
  return (
    [patient.salutation, patient.first_name, patient.middle_name, patient.last_name]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    patient.patient_id ||
    'Unknown Patient'
  )
}

function formatTimeOnly(value) {
  if (!value) return '—'
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return '—'
  return dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
}

function parseScanDate(value, isUtc = false) {
  if (!value) return null
  let timestamp = typeof value === 'string' ? value.trim().replace(' ', 'T') : value
  if (
    isUtc && typeof timestamp === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(timestamp) &&
    !/(Z|[+-]\d{2}:?\d{2})$/i.test(timestamp)
  ) {
    timestamp += 'Z'
  }
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime()) ? null : date
}

function getScanDate(scan) {
  // scan_date is the recorded local scan time; SQLite audit timestamps are UTC.
  return parseScanDate(scan.scan_date) ||
    parseScanDate(scan.created_at, true) ||
    parseScanDate(scan.updated_at, true)
}

function getScanBookingDate(scan) {
  // Booking order is based on creation, independent of the scheduled scan or later edits.
  return parseScanDate(scan.created_at, true) || parseScanDate(scan.scan_date)
}

function isSameCalendarDay(value, ref = new Date()) {
  if (!value) return false
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return false
  return (
    dt.getFullYear() === ref.getFullYear() &&
    dt.getMonth() === ref.getMonth() &&
    dt.getDate() === ref.getDate()
  )
}

export default function HomeOverview() {
  const navigate = useNavigate()
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [patients, setPatients] = useState([])
  const [scans, setScans] = useState([])
  const [visits, setVisits] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const handleUserUpdate = () => setCurrentUser(getCurrentUser())
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    return () => window.removeEventListener('echoai_user_updated', handleUserUpdate)
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.allSettled([
      patientService.getPatients(),
      scanService.getScans(),
      patientService.getAllVisits(),
    ])
      .then(([pRes, sRes, vRes]) => {
        if (cancelled) return
        setPatients(pRes.status === 'fulfilled' ? pRes.value?.data || [] : [])
        setScans(sRes.status === 'fulfilled' ? sRes.value?.data || [] : [])
        setVisits(vRes.status === 'fulfilled' ? vRes.value?.data || [] : [])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const patientMap = useMemo(() => {
    const map = new Map()
    patients.forEach((p) => {
      if (p?.id !== undefined) map.set(String(p.id), p)
      if (p?.patient_id) map.set(String(p.patient_id), p)
    })
    return map
  }, [patients])

  const stats = useMemo(() => {
    const now = new Date()
    const todayScans = scans.filter((s) => isSameCalendarDay(getScanDate(s), now))
    const activeSet = todayScans.length > 0 ? todayScans : scans
    const doneCount = activeSet.filter((s) => String(s.status || '').toLowerCase() === 'completed').length
    const pendingScans = activeSet.filter((s) => String(s.status || '').toLowerCase() !== 'completed')

    const waitingSignOff = scans.filter((s) => String(s.status || '').toLowerCase() !== 'completed')
    const urgentCount = waitingSignOff.filter((s) => Boolean(s.abnormal)).length

    const upcomingVisits = visits
      .filter((v) => {
        const dt = v.visit_date ? new Date(v.visit_date) : null
        return dt && !Number.isNaN(dt.getTime()) && dt.getTime() >= now.getTime()
      })
      .sort((a, b) => new Date(a.visit_date) - new Date(b.visit_date))

    const nextVisit = upcomingVisits[0] || null
    const nextPatient = nextVisit ? patientMap.get(String(nextVisit.patient_id)) : null

    return {
      pendingLeft: pendingScans.length,
      todayTotal: activeSet.length,
      doneCount,
      scheduledCount: upcomingVisits.length,
      nextVisitTime: nextVisit ? formatTimeOnly(nextVisit.visit_date) : null,
      nextVisitDate: nextVisit && !isSameCalendarDay(nextVisit.visit_date, now)
        ? new Date(nextVisit.visit_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
        : null,
      nextPatientName: nextPatient ? formatPatientName(nextPatient) : null,
      waitingSignOffCount: waitingSignOff.length,
      reportsToCompleteCount: waitingSignOff.length,
      urgentCount,
    }
  }, [scans, visits, patientMap])

  const displayedScans = useMemo(() => {
    const term = searchQuery.trim().toLowerCase()
    const seenPatients = new Set()
    const list = scans.filter((scan) => {
      if (!term) return true
      const p = patientMap.get(String(scan.patient_id)) || patientMap.get(String(scan.patient_display_id))
      const name = formatPatientName(p).toLowerCase()
      const pid = String(p?.patient_id || scan.patient_display_id || '').toLowerCase()
      const scanType = String(scan.scan_type || '').toLowerCase()
      return name.includes(term) || pid.includes(term) || scanType.includes(term)
    })
    return list
      .sort((a, b) => (
        (getScanBookingDate(b)?.getTime() || 0) -
        (getScanBookingDate(a)?.getTime() || 0) ||
        (Number(b.id) || 0) - (Number(a.id) || 0)
      ))
      .filter((scan) => {
        const patient = patientMap.get(String(scan.patient_id)) || patientMap.get(String(scan.patient_display_id))
        const patientId = String(patient?.patient_id || scan.patient_display_id || scan.patient_id || '').trim()
        if (!patientId) return true
        if (seenPatients.has(patientId)) return false
        seenPatients.add(patientId)
        return true
      })
      .slice(0, HOME_SCAN_LIMIT)
  }, [scans, patientMap, searchQuery])

  const handleReviewScan = (scan) => {
    if (currentUser?.isFrontDesk) {
      navigate(`/visits?patient=${scan.patient_id}`)
      return
    }
    navigate(
      `/echo-studies?patient=${scan.patient_id}&visit=${scan.visit_id || ''}&type=${encodeURIComponent(
        scan.scan_type || 'Adult Echo'
      )}`
    )
  }

  const handleSearchSubmit = (e) => {
    e.preventDefault()
    if (displayedScans.length > 0) {
      handleReviewScan(displayedScans[0])
      return
    }
    if (searchQuery.trim()) {
      navigate('/patients')
    }
  }

  return (
    <div className="w-full min-w-0 flex-1 shrink-0 bg-white px-5 py-6 sm:px-8 sm:py-7">
      <div className="mb-5 flex flex-wrap items-center justify-end gap-3">
        <NotificationDropdown />
      </div>

      <div className="w-full">
        {/* Wide Search Bar */}
        <form onSubmit={handleSearchSubmit} className="mx-auto max-w-2xl">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search for a patient / ID / Scan"
              className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-11 pr-4 text-sm text-slate-800 placeholder:text-slate-400 shadow-2xs outline-none transition focus:border-[#1f6b58] focus:ring-2 focus:ring-[#1f6b58]/15"
            />
          </div>
        </form>

        {/* Summary Cards */}
        <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* 1. Pending Scans */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => navigate(currentUser?.isFrontDesk ? '/visits' : '/reports?status=Pending')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                navigate(currentUser?.isFrontDesk ? '/visits' : '/reports?status=Pending')
              }
            }}
            className="group flex cursor-pointer flex-col rounded-2xl border border-[#1f6b58]/50 bg-[#eef6f3] p-5 transition hover:border-[#1f6b58] hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
              <span>Pending scans</span>
              <Clock className="h-4 w-4 shrink-0 text-[#1f6b58]" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : `${stats.pendingLeft} left`}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              of {stats.todayTotal} today, {stats.doneCount} already done
            </p>
            <div className="mt-auto pt-3 text-xs font-semibold text-[#1f6b58] group-hover:underline">
              Open worklist →
            </div>
          </div>

          {/* 2. Scheduled Appointments */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => navigate('/visits')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                navigate('/visits')
              }
            }}
            className="group flex cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-[#1f6b58]/60 hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
              <span>Scheduled appointments</span>
              <Calendar className="h-4 w-4 shrink-0 text-slate-500" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : stats.scheduledCount}
            </div>
            <p className="mt-1 truncate text-xs text-slate-500">
              {stats.nextVisitTime
                ? `Next ${stats.nextVisitDate ? `on ${stats.nextVisitDate} at` : 'at'} ${stats.nextVisitTime}${stats.nextPatientName ? `, ${stats.nextPatientName}` : ''}`
                : 'No upcoming appointments'}
            </p>
            <div className="mt-auto pt-3 text-xs font-semibold text-[#1f6b58] group-hover:underline">
              Open schedule →
            </div>
          </div>

          {/* 3. Report Waiting for Signature */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => navigate(currentUser?.isFrontDesk ? '/visits' : '/reports?status=Pending')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                navigate(currentUser?.isFrontDesk ? '/visits' : '/reports?status=Pending')
              }
            }}
            className="group flex cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-[#1f6b58]/60 hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
              <span>Report Waiting for Signature</span>
              <FileCheck2 className="h-4 w-4 shrink-0 text-slate-500" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : stats.waitingSignOffCount}
            </div>
            {/* <p className="mt-1 text-xs font-medium text-rose-700">
              {stats.urgentCount} marked urgent by AI
            </p> */}
            <div className="mt-auto pt-3 text-xs font-semibold text-[#1f6b58] group-hover:underline">
              Start reviewing →
            </div>
          </div>

          {/* 4. Report to be Completed */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => navigate(currentUser?.isFrontDesk ? '/visits' : '/reports?status=Pending')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                navigate(currentUser?.isFrontDesk ? '/visits' : '/reports?status=Pending')
              }
            }}
            className="group flex cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-[#1f6b58]/60 hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
              <span>Report to be Completed</span>
              <FileText className="h-4 w-4 shrink-0 text-slate-500" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : stats.reportsToCompleteCount}
            </div>
            <p className="mt-1 text-xs text-slate-500">Unfinished reports</p>
            <div className="mt-auto pt-3 text-xs font-semibold text-[#1f6b58] group-hover:underline">
              Open reports →
            </div>
          </div>
        </div>

        {/* Today's Scans Table */}
        <div className="mt-9">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
            <h2 className="text-base font-bold text-slate-900">Today&apos;s scans</h2>
            {scans.length > HOME_SCAN_LIMIT && (
              <button
                type="button"
                onClick={() => navigate(currentUser?.isFrontDesk ? '/visits' : '/reports')}
                className="text-xs font-semibold text-[#1f6b58] hover:underline cursor-pointer"
              >
                View all {scans.length} →
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <th className="py-3 pr-4 w-24">Time</th>
                  <th className="py-3 px-4 whitespace-nowrap">Patient ID</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4 whitespace-nowrap">Scan type</th>
                  <th className="py-3 px-4 w-40">Priority</th>
                  <th className="py-3 pl-4 text-right w-28" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedScans.map((scan) => {
                  const patient =
                    patientMap.get(String(scan.patient_id)) ||
                    patientMap.get(String(scan.patient_display_id))
                  const patientName = formatPatientName(patient)
                  const isUrgent = Boolean(scan.abnormal)
                  return (
                    <tr key={scan.id} className="hover:bg-slate-50/60 transition">
                      <td className="py-3.5 pr-4 font-medium text-slate-700 whitespace-nowrap">
                        {formatTimeOnly(getScanBookingDate(scan))}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-700 whitespace-nowrap">
                        {patient?.patient_id || scan.patient_display_id || '—'}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900">
                        {patientName}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">
                        {scan.scan_type || '—'}
                      </td>
                      <td className="py-3.5 px-4">
                        {isUrgent ? (
                          <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 border border-rose-200/70">
                            Urgent by AI
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                            Normal
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 pl-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleReviewScan(scan)}
                          className="rounded-lg bg-[#1f6b58] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#185647] transition cursor-pointer"
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  )
                })}

                {!loading && displayedScans.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                      No scans found matching your search.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
