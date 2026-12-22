import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Calendar, Clock, FileCheck2, FileText, Search } from 'lucide-react'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { workspaceService } from '../api/workspaceService'
import { getCurrentUser } from '../api/authService'
import NotificationDropdown from '../components/NotificationDropdown'

const HOME_SCAN_LIMIT = 5
// Appointments stay on the Home table until 30 min after their booked time.
const APPOINTMENT_GRACE_MS = 30 * 60 * 1000

function getTimeGreeting() {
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

// Display name: salutation + first name only (e.g. "Mrs. Mega").
function formatShortPatientName(patient) {
  if (!patient) return 'Unknown Patient'
  return (
    [patient.salutation, patient.first_name]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    patient.patient_id ||
    'Unknown Patient'
  )
}

// Manual priority wins; before anyone sets it, fall back to the AI abnormal flag.
function getScanPriority(scan) {
  const manual = String(scan?.priority || '').toLowerCase()
  if (manual === 'urgent' || manual === 'normal') return { value: manual, byAi: false }
  return { value: scan?.abnormal ? 'urgent' : 'normal', byAi: Boolean(scan?.abnormal) }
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

function getAppointmentDate(scan, visitMap) {
  // Appointment time comes from the linked visit; fall back to the scan's own date.
  const visit = scan.visit_id !== undefined && scan.visit_id !== null
    ? visitMap.get(String(scan.visit_id))
    : null
  return parseScanDate(visit?.visit_date) || parseScanDate(scan.scan_date)
}

// Booked (non-draft, not cancelled/completed) appointment.
function isActiveAppointment(visit) {
  if (!visit || Number(visit.is_draft) === 1) return false
  const status = String(visit.appointment_status || '').toLowerCase()
  return !['draft', 'cancelled', 'canceled', 'completed', 'no show', 'no-show'].includes(status)
}

function isConsultationVisit(visit) {
  return [visit?.appointment_type, visit?.visit_type, visit?.scan_type]
    .some((t) => String(t || '').toLowerCase().includes('consult'))
}

function reportKey(patientId, scanType) {
  return `${patientId}|${String(scanType || '').trim().toLowerCase()}`
}

function parseReportData(report) {
  if (report?.findings && typeof report.findings === 'string' && report.findings.trim().startsWith('{')) {
    try {
      return JSON.parse(report.findings) || {}
    } catch {
      return {}
    }
  }
  return {}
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
  const [greeting, setGreeting] = useState(getTimeGreeting)
  const [now, setNow] = useState(() => Date.now())
  const [patients, setPatients] = useState([])
  const [scans, setScans] = useState([])
  const [visits, setVisits] = useState([])
  const [reports, setReports] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [priorityUpdating, setPriorityUpdating] = useState(null)

  const greetingName = currentUser.isFrontDesk
    ? 'Priya Sharma'
    : currentUser.isClinician
      ? currentUser.name
      : 'Dr. Shanti'

  useEffect(() => {
    const updateGreeting = () => {
      setGreeting(getTimeGreeting())
      setNow(Date.now())
    }
    const interval = window.setInterval(updateGreeting, 60_000)
    window.addEventListener('focus', updateGreeting)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', updateGreeting)
    }
  }, [])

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
      workspaceService.getReports(),
    ])
      .then(([pRes, sRes, vRes, rRes]) => {
        if (cancelled) return
        setPatients(pRes.status === 'fulfilled' ? pRes.value?.data || [] : [])
        setScans(sRes.status === 'fulfilled' ? sRes.value?.data || [] : [])
        setVisits(vRes.status === 'fulfilled' ? vRes.value?.data || [] : [])
        setReports(rRes.status === 'fulfilled' ? rRes.value?.data || [] : [])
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

  const visitMap = useMemo(() => {
    const map = new Map()
    visits.forEach((v) => {
      if (v?.id !== undefined) map.set(String(v.id), v)
    })
    return map
  }, [visits])

  // Doctor consultations have no scan record, so surface them from visits as table rows.
  const consultationRows = useMemo(() => {
    const linkedVisitIds = new Set(
      scans.filter((s) => s.visit_id !== undefined && s.visit_id !== null).map((s) => String(s.visit_id))
    )
    return visits
      .filter((v) => isActiveAppointment(v) && isConsultationVisit(v) && !linkedVisitIds.has(String(v.id)))
      .map((v) => ({
        id: `consult-${v.id}`,
        isConsultation: true,
        patient_id: v.patient_id,
        patient_display_id: v.patient_display_id,
        visit_id: v.id,
        scan_type: null,
        priority: 'normal',
      }))
  }, [scans, visits])

  const stats = useMemo(() => {
    const nowDate = new Date(now)
    const todayScans = scans.filter((s) => isSameCalendarDay(getScanDate(s), nowDate))
    const activeSet = todayScans.length > 0 ? todayScans : scans
    const doneCount = activeSet.filter((s) => String(s.status || '').toLowerCase() === 'completed').length
    const pendingScans = activeSet.filter((s) => String(s.status || '').toLowerCase() !== 'completed')

    const waitingSignOff = scans.filter((s) => String(s.status || '').toLowerCase() !== 'completed')
    const urgentCount = waitingSignOff.filter((s) => Boolean(s.abnormal)).length
    // Reports are keyed by patient + scan type (same match ClinicalWorkspace uses).
    //  - Doctor ticks "Complete"          -> signed off  -> leaves "Waiting for Signature"
    //  - Report done set to "Completed"   -> written up  -> leaves "Report to be Completed"
    const signedKeys = new Set()
    const doneKeys = new Set()
    reports.forEach((r) => {
      const d = parseReportData(r)
      const key = reportKey(r.patient_id, r.scan_type)
      const signed = d.doctorSignedOff ?? Boolean(d.reportCompleted) // legacy fallback
      if (signed) signedKeys.add(key)
      if (d.reportDone === 'Completed') doneKeys.add(key)
    })
    const awaitingSignature = waitingSignOff.filter(
      (s) => !signedKeys.has(reportKey(s.patient_id, s.scan_type))
    )
    const toBeCompleted = waitingSignOff.filter(
      (s) => !doneKeys.has(reportKey(s.patient_id, s.scan_type))
    )

    // Same grace window as the table, so an appointment booked for "now" still counts.
    const cutoff = now - APPOINTMENT_GRACE_MS
    const upcomingVisits = visits
      .filter((v) => {
        if (!isActiveAppointment(v)) return false
        const dt = parseScanDate(v.visit_date)
        return dt && dt.getTime() >= cutoff
      })
      .sort((a, b) => parseScanDate(a.visit_date) - parseScanDate(b.visit_date))

    const nextVisit = upcomingVisits[0] || null
    const nextPatient = nextVisit ? patientMap.get(String(nextVisit.patient_id)) : null

    return {
      pendingLeft: pendingScans.length,
      todayTotal: activeSet.length,
      doneCount,
      scheduledCount: upcomingVisits.length,
      nextVisitTime: nextVisit ? formatTimeOnly(nextVisit.visit_date) : null,
      nextVisitDate: nextVisit && !isSameCalendarDay(parseScanDate(nextVisit.visit_date), nowDate)
        ? parseScanDate(nextVisit.visit_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
        : null,
      nextPatientName: nextPatient ? formatShortPatientName(nextPatient) : null,
      waitingSignOffCount: awaitingSignature.length,
      reportsToCompleteCount: toBeCompleted.length,
      urgentCount,
    }
  }, [scans, visits, reports, patientMap, now])

  const displayedScans = useMemo(() => {
    const term = searchQuery.trim().toLowerCase()
    const cutoff = now - APPOINTMENT_GRACE_MS
    const today = new Date(now)
    const list = [...scans, ...consultationRows].filter((scan) => {
      const apptDate = getAppointmentDate(scan, visitMap)
      if (!apptDate || !isSameCalendarDay(apptDate, today)) return false
      if (apptDate.getTime() < cutoff) return false
      if (!term) return true
      const p = patientMap.get(String(scan.patient_id)) || patientMap.get(String(scan.patient_display_id))
      const name = formatPatientName(p).toLowerCase()
      const pid = String(p?.patient_id || scan.patient_display_id || '').toLowerCase()
      const scanType = String(scan.isConsultation ? 'consultation' : scan.scan_type || '').toLowerCase()
      return name.includes(term) || pid.includes(term) || scanType.includes(term)
    })
    return list
      .sort((a, b) => (
        (getAppointmentDate(a, visitMap)?.getTime() || 0) -
        (getAppointmentDate(b, visitMap)?.getTime() || 0) ||
        (Number(a.id) || 0) - (Number(b.id) || 0)
      ))
      .slice(0, HOME_SCAN_LIMIT)
  }, [scans, consultationRows, patientMap, visitMap, searchQuery, now])

  const handleReviewScan = (scan) => {
    if (currentUser?.isFrontDesk || scan.isConsultation) {
      navigate(`/visits?patient=${scan.patient_id}`)
      return
    }
    const isCompleted = String(scan?.status || '').trim().toLowerCase() === 'completed'
    navigate(
      `/echo-studies?patient=${scan.patient_id}&visit=${scan.visit_id || ''}&type=${encodeURIComponent(
        scan.scan_type || 'Adult Echo'
      )}${isCompleted ? '&tab=Preview' : ''}`
    )
  }

  const canChangePriority = (scan) => {
    if (scan.isConsultation) return false // no scan record to store priority on
    if (currentUser?.isFrontDesk) return scan.priority_set_by !== 'doctor'
    return true
  }

  const handleTogglePriority = async (scan) => {
    if (!canChangePriority(scan) || priorityUpdating === scan.id) return
    const next = getScanPriority(scan).value === 'urgent' ? 'normal' : 'urgent'
    const setBy = currentUser?.isFrontDesk ? 'frontdesk' : 'doctor'
    const previous = { priority: scan.priority, priority_set_by: scan.priority_set_by }
    const apply = (patch) =>
      setScans((list) => list.map((s) => (s.id === scan.id ? { ...s, ...patch } : s)))

    apply({ priority: next, priority_set_by: setBy })
    setPriorityUpdating(scan.id)
    try {
      const res = await scanService.updateScanPriority(scan.id, next, currentUser?.role)
      if (res?.data) apply({ priority: res.data.priority, priority_set_by: res.data.priority_set_by })
    } catch (err) {
      apply(previous)
      window.alert(err?.response?.data?.detail || 'Could not update priority. Please try again.')
    } finally {
      setPriorityUpdating(null)
    }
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
    <div className="box-border w-full min-w-0 shrink-0 min-h-full rounded-[22px] border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] sm:px-8 sm:py-7">
      <div className="w-full">
        {/* Centered Greeting */}
        <h1 className="mb-5 py-0.5 text-center font-sans text-[26px] font-bold leading-[1.35] tracking-tight text-slate-900 sm:text-[32px]">
          {greeting}, {greetingName}
        </h1>

        {/* Centered Search Bar */}
        <form onSubmit={handleSearchSubmit} className="mx-auto max-w-xl">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search for a patient / ID / Scan"
              className="w-full rounded-[14px] border border-slate-200 bg-white py-2.5 pl-11 pr-4 text-sm text-slate-900 placeholder:text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition focus:border-[#1f6b58] focus:ring-2 focus:ring-[#1f6b58]/15"
            />
          </div>
        </form>

        {/* Summary Cards */}
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* 1. Scheduled Appointments */}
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
            className="group flex cursor-pointer flex-col overflow-hidden rounded-[18px] border border-[#1f6b58]/35 bg-[#eef6f3] p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition hover:border-[#1f6b58] hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 text-[13px] font-medium text-slate-700">
              <span>Scheduled appointments</span>
              <Calendar className="h-4 w-4 shrink-0 text-[#1f6b58]" />
            </div>
            <div className="mt-2 text-[26px] font-bold leading-tight tracking-tight text-slate-900">
              {loading ? '—' : stats.scheduledCount}
            </div>
            <p className="mt-1 truncate text-[13px] text-slate-600">
              {stats.nextVisitTime
                ? `Next ${stats.nextVisitDate ? `on ${stats.nextVisitDate} at` : 'at'} ${stats.nextVisitTime}${stats.nextPatientName ? `, ${stats.nextPatientName}` : ''}`
                : 'No upcoming appointments'}
            </p>
            <div className="mt-auto pt-3 text-[13px] font-semibold text-[#1f6b58] group-hover:underline">
              Open schedule →
            </div>
          </div>

          {/* 2. Pending Scans */}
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
            className="group flex cursor-pointer flex-col overflow-hidden rounded-[18px] border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition hover:border-[#1f6b58]/60 hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 text-[13px] font-medium text-slate-600">
              <span>Pending scans</span>
              <Clock className="h-4 w-4 shrink-0 text-slate-500" />
            </div>
            <div className="mt-2 text-[26px] font-bold leading-tight tracking-tight text-slate-900">
              {loading ? '—' : stats.pendingLeft}
            </div>
            <p className="mt-1 text-[13px] text-slate-500">
              of {stats.todayTotal} today, {stats.doneCount} already done
            </p>
            <div className="mt-auto pt-3 text-[13px] font-semibold text-[#1f6b58] group-hover:underline">
              Open worklist →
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
            className="group flex cursor-pointer flex-col overflow-hidden rounded-[18px] border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition hover:border-[#1f6b58]/60 hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 text-[13px] font-medium text-slate-600">
              <span>Report Waiting for Signature</span>
              <FileCheck2 className="h-4 w-4 shrink-0 text-slate-500" />
            </div>
            <div className="mt-2 text-[26px] font-bold leading-tight tracking-tight text-slate-900">
              {loading ? '—' : stats.waitingSignOffCount}
            </div>
            <div className="mt-auto pt-3 text-[13px] font-semibold text-[#1f6b58] group-hover:underline">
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
            className="group flex cursor-pointer flex-col overflow-hidden rounded-[18px] border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition hover:border-[#1f6b58]/60 hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 text-[13px] font-medium text-slate-600">
              <span>Report to be Completed</span>
              <FileText className="h-4 w-4 shrink-0 text-slate-500" />
            </div>
            <div className="mt-2 text-[26px] font-bold leading-tight tracking-tight text-slate-900">
              {loading ? '—' : stats.reportsToCompleteCount}
            </div>
            <p className="mt-1 text-[13px] text-slate-500">Unfinished reports</p>
            <div className="mt-auto pt-3 text-[13px] font-semibold text-[#1f6b58] group-hover:underline">
              Open reports →
            </div>
          </div>
        </div>

        {/* Today's Scans Table */}
        <div className="mt-9 overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between border-b border-slate-200/80 p-4">
            <h2 className="text-base font-bold text-slate-900">Today&apos;s scans</h2>
            {scans.length > HOME_SCAN_LIMIT && (
              <button
                type="button"
                onClick={() => navigate(currentUser?.isFrontDesk ? '/visits' : '/reports')}
                className="text-[13px] font-semibold text-[#1f6b58] hover:underline cursor-pointer"
              >
                View all {scans.length} →
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/50 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4 w-16 whitespace-nowrap">S.No</th>
                  <th className="py-3 px-4 w-24">Time</th>
                  <th className="py-3 px-4 whitespace-nowrap">Patient ID</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4 whitespace-nowrap">Scan type</th>
                  <th className="py-3 px-4 w-40">Priority</th>
                  <th className="py-3 px-4 text-right w-28">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {displayedScans.map((scan, index) => {
                  const patient =
                    patientMap.get(String(scan.patient_id)) ||
                    patientMap.get(String(scan.patient_display_id))
                  const patientName = formatShortPatientName(patient)
                  const { value: priority, byAi } = getScanPriority(scan)
                  const isUrgent = priority === 'urgent'
                  const editable = canChangePriority(scan)
                  const lockedTitle = scan.isConsultation
                    ? 'Doctor consultation — no scan priority'
                    : 'Priority set by doctor; front desk cannot change it'
                  return (
                    <tr key={scan.id} className="transition hover:bg-slate-50/80">
                      <td className="py-3.5 px-4 font-semibold text-slate-400 whitespace-nowrap">
                        {index + 1}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-700 whitespace-nowrap">
                        {formatTimeOnly(getAppointmentDate(scan, visitMap))}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-700 whitespace-nowrap">
                        {patient?.patient_id || scan.patient_display_id || '—'}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900">
                        {patientName}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">
                        {scan.isConsultation ? '—' : scan.scan_type || '—'}
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => handleTogglePriority(scan)}
                          disabled={!editable || priorityUpdating === scan.id}
                          title={editable ? `Click to mark as ${isUrgent ? 'Normal' : 'Urgent'}` : lockedTitle}
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs transition ${isUrgent
                            ? 'border-rose-200/70 bg-rose-50 font-semibold text-rose-700'
                            : 'border-transparent bg-slate-100 font-medium text-slate-600'
                            } ${editable
                              ? isUrgent
                                ? 'cursor-pointer hover:bg-rose-100'
                                : 'cursor-pointer hover:bg-slate-200'
                              : 'cursor-not-allowed opacity-70'
                            }`}
                        >
                          {isUrgent ? (byAi ? 'Urgent by AI' : 'Urgent') : 'Normal'}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleReviewScan(scan)}
                          className="rounded-[12px] bg-[#1f6b58] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#185647] transition cursor-pointer"
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  )
                })}

                {!loading && displayedScans.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-xs text-slate-500">
                      {searchQuery.trim()
                        ? 'No scans found matching your search.'
                        : 'No upcoming scans for today.'}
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
