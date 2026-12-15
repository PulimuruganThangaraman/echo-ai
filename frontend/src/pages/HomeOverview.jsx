import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Calendar, Clock, FileCheck2, Search } from 'lucide-react'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { getCurrentUser } from '../api/authService'
import HeaderActions from '../components/HeaderActions'

function getGreetingPrefix() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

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
    const todayScans = scans.filter((s) => isSameCalendarDay(s.created_at || s.updated_at, now))
    const activeSet = todayScans.length > 0 ? todayScans : scans
    const doneCount = activeSet.filter((s) => String(s.status || '').toLowerCase() === 'completed').length
    const pendingScans = activeSet.filter((s) => String(s.status || '').toLowerCase() !== 'completed')

    const waitingSignOff = scans.filter((s) => String(s.status || '').toLowerCase() !== 'completed')
    const urgentCount = waitingSignOff.filter((s) => Boolean(s.abnormal)).length

    const upcomingVisits = visits
      .filter((v) => {
        const dt = v.visit_date ? new Date(v.visit_date) : null
        return dt && !Number.isNaN(dt.getTime()) && dt.getTime() >= now.getTime() - 1000 * 60 * 60 * 12
      })
      .sort((a, b) => new Date(a.visit_date) - new Date(b.visit_date))

    const nextVisit = upcomingVisits[0] || visits[0] || null
    const nextPatient = nextVisit ? patientMap.get(String(nextVisit.patient_id)) : null

    return {
      pendingLeft: pendingScans.length,
      todayTotal: activeSet.length,
      doneCount,
      scheduledCount: upcomingVisits.length || visits.length,
      nextVisitTime: nextVisit ? formatTimeOnly(nextVisit.visit_date) : null,
      nextPatientName: nextPatient ? formatPatientName(nextPatient) : null,
      waitingSignOffCount: waitingSignOff.length,
      urgentCount,
    }
  }, [scans, visits, patientMap])

  const displayedScans = useMemo(() => {
    const term = searchQuery.trim().toLowerCase()
    const list = scans.filter((scan) => {
      if (!term) return true
      const p = patientMap.get(String(scan.patient_id)) || patientMap.get(String(scan.patient_display_id))
      const name = formatPatientName(p).toLowerCase()
      const pid = String(p?.patient_id || scan.patient_display_id || '').toLowerCase()
      const scanType = String(scan.scan_type || '').toLowerCase()
      return name.includes(term) || pid.includes(term) || scanType.includes(term)
    })
    return list.slice(0, 4)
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
    <div className="w-full shrink-0 rounded-2xl border border-slate-200/70 bg-white px-5 py-6 sm:px-8 sm:py-7 shadow-2xs">
      <div className="mb-5 flex flex-wrap items-center justify-end gap-3">
        <HeaderActions />
      </div>

      <div className="mx-auto max-w-5xl">
        {/* Dynamic Time-Based Greeting */}
        <h1
          className="text-center text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900"
          style={{ fontFamily: 'Georgia, Cambria, "Times New Roman", serif' }}
        >
          {getGreetingPrefix()}, {currentUser?.name || 'Doctor'}
        </h1>

        {/* Wide Search Bar */}
        <form onSubmit={handleSearchSubmit} className="mx-auto mt-6 max-w-2xl">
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

        {/* Three Summary Cards */}
        <div className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-3">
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
            className="group cursor-pointer rounded-2xl border border-[#1f6b58]/50 bg-[#eef6f3] p-5 transition hover:border-[#1f6b58] hover:shadow-sm"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-700">
              <span>Pending scans</span>
              <Clock className="h-4 w-4 text-[#1f6b58]" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : `${stats.pendingLeft} left`}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              of {stats.todayTotal} today, {stats.doneCount} already done
            </p>
            <div className="mt-3 text-xs font-semibold text-[#1f6b58] group-hover:underline">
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
            className="group cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-[#1f6b58]/60 hover:shadow-sm"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-600">
              <span>Scheduled appointments</span>
              <Calendar className="h-4 w-4 text-slate-500" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : stats.scheduledCount}
            </div>
            <p className="mt-1 truncate text-xs text-slate-500">
              {stats.nextVisitTime && stats.nextPatientName
                ? `Next at ${stats.nextVisitTime}, ${stats.nextPatientName}`
                : 'View scheduled visits'}
            </p>
            <div className="mt-3 text-xs font-semibold text-[#1f6b58] group-hover:underline">
              Open schedule →
            </div>
          </div>

          {/* 3. Waiting for Your Sign-off */}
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
            className="group cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-[#1f6b58]/60 hover:shadow-sm"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-600">
              <span>Waiting for your sign-off</span>
              <FileCheck2 className="h-4 w-4 text-slate-500" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : stats.waitingSignOffCount}
            </div>
            {/* <p className="mt-1 text-xs font-medium text-rose-700">
              {stats.urgentCount} marked urgent by AI
            </p> */}
            <div className="mt-3 text-xs font-semibold text-[#1f6b58] group-hover:underline">
              Start reviewing →
            </div>
          </div>
        </div>

        {/* Today's Scans Table */}
        <div className="mt-9">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
            <h2 className="text-base font-bold text-slate-900">Today&apos;s scans</h2>
            {scans.length > 4 && (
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
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <th className="py-3 pr-4 w-24">Time</th>
                  <th className="py-3 px-4">Patient</th>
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
                        {formatTimeOnly(scan.created_at || scan.updated_at)}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900">
                        {patientName}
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
                    <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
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
