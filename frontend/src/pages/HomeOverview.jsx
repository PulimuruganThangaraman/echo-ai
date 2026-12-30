import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileCheck2,
  FileText,
  Search,
} from 'lucide-react'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { workspaceService } from '../api/workspaceService'
import { getCurrentUser } from '../api/authService'
import NotificationDropdown from '../components/NotificationDropdown'
import PatientDetailsModal from '../components/PatientDetailsModal'
import {
  getScanStatusOptionsForUser,
  COMPLETED_STAGE_STATUSES,
  getNormalizedScanStatus,
  getScanStatusMeta,
  getScanPriority,
} from '../utils/scanStatus'
import {
  computeHomeCardStats,
  formatShortPatientName,
  formatTimeOnly,
  getAppointmentDate,
  getTodayEligibleRecords,
  isActiveAppointment,
  isExcludedVisitForScans,
  isSameCalendarDay,
  parseScanDate,
} from '../utils/homeCardStats'
import { formatApiError } from '../utils/apiError'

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

function isConsultationVisit(visit) {
  return [visit?.appointment_type, visit?.visit_type, visit?.scan_type]
    .some((t) => String(t || '').toLowerCase().includes('consult'))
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
  const [statusUpdating, setStatusUpdating] = useState(null)
  const statusUpdatingRef = useRef(null)
  const [statusMenuState, setStatusMenuState] = useState(null)
  const statusMenuRef = useRef(null)
  const [previewVisitRecord, setPreviewVisitRecord] = useState(null)
  const [statusToast, setStatusToast] = useState(null)
  const toastTimerRef = useRef(null)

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

  const fetchOverviewData = useCallback(async () => {
    try {
      const [pRes, sRes, vRes, rRes] = await Promise.allSettled([
        patientService.getPatients(),
        scanService.getScans(),
        patientService.getAllVisits(),
        workspaceService.getReports(),
      ])
      setPatients(pRes.status === 'fulfilled' && Array.isArray(pRes.value?.data) ? pRes.value.data : [])
      setScans(sRes.status === 'fulfilled' && Array.isArray(sRes.value?.data) ? sRes.value.data : [])
      setVisits(vRes.status === 'fulfilled' && Array.isArray(vRes.value?.data) ? vRes.value.data : [])
      setReports(rRes.status === 'fulfilled' && Array.isArray(rRes.value?.data) ? rRes.value.data : [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchOverviewData()
    const handleSync = () => fetchOverviewData()
    const pollInterval = window.setInterval(handleSync, 15_000)
    window.addEventListener('focus', handleSync)
    window.addEventListener('echoai_scans_updated', handleSync)
    window.addEventListener('echoai_visits_updated', handleSync)
    window.addEventListener('echoai_patients_updated', handleSync)
    window.addEventListener('echoai_reports_updated', handleSync)
    return () => {
      window.clearInterval(pollInterval)
      window.removeEventListener('focus', handleSync)
      window.removeEventListener('echoai_scans_updated', handleSync)
      window.removeEventListener('echoai_visits_updated', handleSync)
      window.removeEventListener('echoai_patients_updated', handleSync)
      window.removeEventListener('echoai_reports_updated', handleSync)
    }
  }, [fetchOverviewData])

  useEffect(() => {
    if (!statusMenuState) return
    const closeMenu = () => setStatusMenuState(null)
    const handleScroll = (e) => {
      if (statusMenuRef.current && e?.target instanceof Node && statusMenuRef.current.contains(e.target)) {
        return
      }
      closeMenu()
    }
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') closeMenu()
    }
    document.addEventListener('click', closeMenu)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', handleScroll, true)
    return () => {
      document.removeEventListener('click', closeMenu)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [statusMenuState])

  const patientMap = useMemo(() => {
    const map = new Map()
    patients.forEach((p) => {
      if (p?.id !== undefined) map.set(String(p.id), p)
      if (p?.patient_id) map.set(String(p.patient_id), p)
    })
    return map
  }, [patients])

  const uniqueScans = useMemo(() => {
    const idMap = new Map()
    const visitTypeKeys = new Set()
    scans.forEach((s) => {
      if (s && s.id !== undefined && s.id !== null) {
        const key = String(s.id)
        if (idMap.has(key)) return
        const hasVisit = s.visit_id !== undefined && s.visit_id !== null && String(s.visit_id).trim() !== ''
        if (hasVisit) {
          const compositeKey = `${String(s.visit_id)}::${String(s.scan_type || '').trim().toLowerCase()}`
          if (visitTypeKeys.has(compositeKey)) return
          visitTypeKeys.add(compositeKey)
        }
        idMap.set(key, s)
      }
    })
    return Array.from(idMap.values())
  }, [scans])

  const uniqueVisits = useMemo(() => {
    const map = new Map()
    visits.forEach((v) => {
      if (v && v.id !== undefined && v.id !== null) {
        const key = String(v.id)
        if (!map.has(key)) map.set(key, v)
      }
    })
    return Array.from(map.values())
  }, [visits])

  const visitMap = useMemo(() => {
    const map = new Map()
    uniqueVisits.forEach((v) => {
      map.set(String(v.id), v)
    })
    return map
  }, [uniqueVisits])

  const supersededVisitIds = useMemo(() => {
    const ids = new Set()
    uniqueVisits.forEach((v) => {
      if (!isExcludedVisitForScans(v) && v?.source_visit_id !== undefined && v?.source_visit_id !== null) {
        ids.add(String(v.source_visit_id))
      }
    })
    return ids
  }, [uniqueVisits])

  // Surface active visits without a linked scan row (doctor consultations or legacy/unlinked appointments),
  // AND automatically surface the Consultation step once the Echo scan is completed for "Both" (Scan + Consultation) visits.
  const consultationRows = useMemo(() => {
    const scansByVisitId = new Map()
    uniqueScans.forEach((s) => {
      if (s.visit_id !== undefined && s.visit_id !== null) {
        const vid = String(s.visit_id)
        if (!scansByVisitId.has(vid)) scansByVisitId.set(vid, [])
        scansByVisitId.get(vid).push(s)
      }
    })

    const rows = []
    uniqueVisits.forEach((v) => {
      const vid = String(v.id)
      if (supersededVisitIds.has(vid) || !isActiveAppointment(v)) return
      const linkedScans = scansByVisitId.get(vid) || []

      if (linkedScans.length === 0) {
        const isConsult = isConsultationVisit(v)
        rows.push({
          id: isConsult ? `consult-${v.id}` : `visit-${v.id}`,
          isConsultation: isConsult,
          patient_id: v.patient_id,
          patient_display_id: v.patient_display_id,
          visit_id: v.id,
          scan_type: isConsult ? 'Doctor Consultation' : (v.scan_type || 'Adult Echo'),
          status: v.appointment_status || (isConsult ? 'Consultation Not Started' : 'Scan not started'),
          priority: 'normal',
        })
        return
      }

      // Combined "Both" / Scan + Consultation visits display both services
      // independently right away (do not wait for the Echo scan to complete).
      const typeStr = `${v.appointment_type || ''} ${v.scan_type || ''} ${v.visit_type || ''}`.toLowerCase()
      const hasConsultationPart = typeStr.includes('consultation') || typeStr.includes('both')
      if (!hasConsultationPart) return

      const consultStatusLower = String(v.appointment_status || '').trim().toLowerCase()
      const consultDone =
        consultStatusLower === 'consultation completed' ||
        consultStatusLower === 'report finalized' ||
        consultStatusLower === 'report finalised' ||
        consultStatusLower === 'report dispatch' ||
        consultStatusLower === 'report dispatched'
      if (consultDone) return

      rows.push({
        id: `consult-visit-${v.id}`,
        isConsultation: true,
        patient_id: v.patient_id,
        patient_display_id: v.patient_display_id,
        visit_id: v.id,
        scan_type: 'Doctor Consultation',
        status: v.appointment_status || 'Consultation Not Started',
        priority: 'normal',
      })
    })
    return rows
  }, [uniqueScans, uniqueVisits, visitMap, supersededVisitIds])

  const stats = useMemo(
    () =>
      computeHomeCardStats({
        uniqueScans,
        consultationRows,
        uniqueVisits,
        visitMap,
        reports,
        patientMap,
        supersededVisitIds,
        now,
      }),
    [uniqueScans, consultationRows, uniqueVisits, visitMap, reports, patientMap, supersededVisitIds, now]
  )

  const displayedScans = useMemo(() => {
    const term = searchQuery.trim().toLowerCase()
    const eligible = getTodayEligibleRecords({
      uniqueScans,
      consultationRows,
      visitMap,
      supersededVisitIds,
      now,
    })
    const activeIncomplete = eligible.filter((scan) => {
      const normalizedStatus = getNormalizedScanStatus(scan, visitMap)
      if (COMPLETED_STAGE_STATUSES.has(normalizedStatus)) return false
      if (!term) return true
      const p = patientMap.get(String(scan.patient_id)) || patientMap.get(String(scan.patient_display_id))
      const name = formatPatientName(p).toLowerCase()
      const pid = String(p?.patient_id || scan.patient_display_id || '').toLowerCase()
      const scanType = String(scan.isConsultation ? 'consultation' : scan.scan_type || '').toLowerCase()
      return name.includes(term) || pid.includes(term) || scanType.includes(term)
    })

    return activeIncomplete
      .sort((a, b) => {
        const aTime = getAppointmentDate(a, visitMap)?.getTime() || 0
        const bTime = getAppointmentDate(b, visitMap)?.getTime() || 0
        const aUpcoming = aTime >= now ? 0 : 1
        const bUpcoming = bTime >= now ? 0 : 1
        if (aUpcoming !== bUpcoming) return aUpcoming - bUpcoming
        if (aTime !== bTime) return aTime - bTime
        // Keep Echo Scan and Doctor Consultation grouped together for the same visit
        if (String(a.visit_id || '') === String(b.visit_id || '')) {
          return (a.isConsultation ? 1 : 0) - (b.isConsultation ? 1 : 0)
        }
        return (Number(a.id) || 0) - (Number(b.id) || 0)
      })
      .slice(0, HOME_SCAN_LIMIT)
  }, [uniqueScans, consultationRows, patientMap, visitMap, supersededVisitIds, searchQuery, now])

  const handleReviewScan = (scan) => {
    const patient = patientMap.get(String(scan.patient_id)) || null
    const visit =
      scan.visit_id !== undefined && scan.visit_id !== null
        ? visitMap.get(String(scan.visit_id)) || null
        : null
    if (!currentUser?.isFrontDesk && scan.isConsultation) {
      navigate(
        `/consultation-report?patient=${encodeURIComponent(String(scan.patient_id || ''))}&visit=${encodeURIComponent(String(scan.visit_id || ''))}`
      )
      return
    }
    if (currentUser?.isFrontDesk || scan.isConsultation) {
      setPreviewVisitRecord({
        ...(visit || {}),
        id: visit?.id ?? scan.visit_id ?? scan.id,
        patient_id: scan.patient_id,
        patient: patient || visit?.patient || {},
        patientName:
          [patient?.salutation, patient?.first_name, patient?.middle_name, patient?.last_name]
            .filter(Boolean)
            .join(' ')
            .trim() ||
          scan.patientName ||
          'Unknown patient',
        patientDisplayId: patient?.patient_id || scan.patient_display_id || '#',
        patientMobile: patient?.mobile || patient?.phone1 || '',
        scanType: scan.scan_type || visit?.scan_type || visit?.visit_type || 'Echo Scan',
        scan_type: scan.scan_type || visit?.scan_type || 'Echo Scan',
        scanStatus: getNormalizedScanStatus(scan, visitMap),
        appointment_status: visit?.appointment_status || getNormalizedScanStatus(scan, visitMap),
      })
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
    const isSyntheticVisitRow = typeof scan.id === 'string' && scan.id.startsWith('visit-')
    const next = getScanPriority(scan).value === 'urgent' ? 'normal' : 'urgent'
    const setBy = currentUser?.isFrontDesk ? 'frontdesk' : 'doctor'
    const previous = { priority: scan.priority, priority_set_by: scan.priority_set_by }
    const apply = (patch) => {
      if (!isSyntheticVisitRow) {
        setScans((list) => list.map((s) => (s.id === scan.id ? { ...s, ...patch } : s)))
      }
    }

    apply({ priority: next, priority_set_by: setBy })
    setPriorityUpdating(scan.id)
    try {
      const res = isSyntheticVisitRow && scan.visit_id
        ? await scanService.updateVisitPriority(scan.visit_id, next, currentUser?.role)
        : await scanService.updateScanPriority(scan.id, next, currentUser?.role)
      if (res?.data) {
        setScans((list) => {
          const exists = list.some((s) => s.id === res.data.id)
          if (exists) {
            return list.map((s) => (s.id === res.data.id ? { ...s, ...res.data } : s))
          }
          return [res.data, ...list]
        })
      }
    } catch (err) {
      apply(previous)
      window.alert(formatApiError(err, 'Could not update priority. Please try again.'))
    } finally {
      setPriorityUpdating(null)
    }
  }

  const showStatusToast = useCallback((type, message) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    const safeMessage =
      typeof message === 'string'
        ? message
        : formatApiError(message, 'Could not complete action. Please try again.')
    setStatusToast({ type, message: safeMessage })
    toastTimerRef.current = window.setTimeout(() => {
      setStatusToast(null)
    }, 3000)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  const handleSelectScanStatus = async (scan, targetStatus) => {
    setStatusMenuState(null)
    if (!scan || statusUpdatingRef.current === scan.id) return
    const currentStatus = getNormalizedScanStatus(scan, visitMap)
    if (currentStatus === targetStatus) return

    statusUpdatingRef.current = scan.id
    setStatusUpdating(scan.id)

    const prevScans = scans
    const prevVisits = visits
    const linkedVisit =
      scan.visit_id !== undefined && scan.visit_id !== null
        ? visitMap.get(String(scan.visit_id)) || null
        : null
    const linkedTypeStr = `${linkedVisit?.appointment_type || ''} ${linkedVisit?.scan_type || ''} ${linkedVisit?.visit_type || ''}`.toLowerCase()
    const isCombinedVisit = linkedTypeStr.includes('both') || linkedTypeStr.includes('consultation')

    const nextApptStatus = scan.isConsultation
      ? targetStatus
      : COMPLETED_STAGE_STATUSES.has(targetStatus)
        ? 'Completed'
        : 'Scheduled'

    if (scan.isConsultation && scan.visit_id) {
      setVisits((list) =>
        list.map((v) =>
          String(v.id) === String(scan.visit_id) ? { ...v, appointment_status: nextApptStatus } : v
        )
      )
    } else {
      setScans((list) =>
        list.map((s) => (String(s.id) === String(scan.id) ? { ...s, status: targetStatus } : s))
      )
      // Keep Echo Scan and Doctor Consultation statuses independent for combined visits
      if (scan.visit_id && !isCombinedVisit) {
        setVisits((list) =>
          list.map((v) =>
            String(v.id) === String(scan.visit_id) &&
              !['cancelled', 'canceled', 'no show', 'no-show', 'draft'].includes(
                String(v.appointment_status || '').toLowerCase()
              )
              ? { ...v, appointment_status: nextApptStatus }
              : v
          )
        )
      }
    }

    try {
      const isSyntheticVisitRow = typeof scan.id === 'string' && scan.id.startsWith('visit-')
      if (scan.isConsultation && scan.visit_id) {
        await patientService.updateVisit(scan.patient_id, scan.visit_id, {
          appointment_status: nextApptStatus,
        })
      } else if (isSyntheticVisitRow && scan.visit_id) {
        const created = await scanService.createScan({
          patient_id: scan.patient_id,
          patient_display_id: scan.patient_display_id || '',
          visit_id: scan.visit_id,
          scan_type: scan.scan_type || 'Adult Echo',
          status: targetStatus,
          normal: 1,
        })
        const resolvedId = created?.data?.id
        if (resolvedId && created?.data?.status !== targetStatus) {
          await scanService.updateScanStatus(resolvedId, targetStatus, currentUser?.role)
        }
      } else {
        await scanService.updateScanStatus(scan.id, targetStatus, currentUser?.role)
      }
      await fetchOverviewData()
      showStatusToast(
        'success',
        scan.isConsultation
          ? `Consultation marked as ${targetStatus}.`
          : `Scan marked as ${targetStatus}.`
      )
    } catch (err) {
      setScans(prevScans)
      setVisits(prevVisits)
      showStatusToast('error', formatApiError(err, 'Could not update scan status. Please try again.'))
    } finally {
      statusUpdatingRef.current = null
      setStatusUpdating(null)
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
            onClick={() => navigate('/visits?filter=pending-scan')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                navigate('/visits?filter=pending-scan')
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
            onClick={() => navigate('/reports?status=Waiting+for+Doctor+Sign')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                navigate('/reports?status=Waiting+for+Doctor+Sign')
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
            onClick={() => navigate('/reports?status=Unfinished')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                navigate('/reports?status=Unfinished')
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
            {uniqueScans.length > HOME_SCAN_LIMIT && (
              <button
                type="button"
                onClick={() => navigate(currentUser?.isFrontDesk ? '/visits' : '/reports')}
                className="text-[13px] font-semibold text-[#1f6b58] hover:underline cursor-pointer"
              >
                View all {uniqueScans.length} →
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
                  <th className="py-3 px-4">Patient Name</th>
                  <th className="py-3 px-4 whitespace-nowrap">Scan type</th>
                  <th className="py-3 px-4 w-36">Priority</th>
                  <th className="py-3 px-4 w-40">Status</th>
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
                  const scanStatus = getNormalizedScanStatus(scan, visitMap)
                  const statusMeta = getScanStatusMeta(scanStatus)
                  const StatusIcon = statusMeta.icon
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
                      <td className="py-3.5 px-4 font-medium text-slate-700 whitespace-nowrap">
                        {scan.isConsultation ? (
                          <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200/70">
                            Doctor Consultation
                          </span>
                        ) : (
                          scan.scan_type || '—'
                        )}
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
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            if (statusUpdating === scan.id) return
                            const rect = e.currentTarget.getBoundingClientRect()
                            const menuHeight = 276
                            const openUp = rect.bottom + menuHeight > window.innerHeight - 12
                            const top = openUp
                              ? Math.max(12, rect.top - menuHeight - 4)
                              : Math.min(rect.bottom + 4, Math.max(12, window.innerHeight - menuHeight - 12))
                            setStatusMenuState((prev) =>
                              prev?.scan?.id === scan.id
                                ? null
                                : {
                                  scan,
                                  top,
                                  left: Math.max(12, Math.min(rect.left, window.innerWidth - 208)),
                                }
                            )
                          }}
                          disabled={statusUpdating === scan.id}
                          aria-haspopup="listbox"
                          aria-expanded={statusMenuState?.scan?.id === scan.id}
                          className={`echo-status-badge echo-status-tone-${statusMeta.tone} inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold cursor-pointer disabled:cursor-wait disabled:opacity-60 whitespace-nowrap`}
                        >
                          <StatusIcon className="h-3.5 w-3.5 shrink-0" />
                          <span>{statusUpdating === scan.id ? 'Updating…' : scanStatus}</span>
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-75" />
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
                    <td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-500">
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

      {statusMenuState && statusMenuState.scan && (() => {
        const menuScan = statusMenuState.scan
        const currentMenuStatus = getNormalizedScanStatus(menuScan, visitMap)
        return (
          <div
            ref={statusMenuRef}
            role="listbox"
            aria-label="Change scan status"
            style={{ top: `${statusMenuState.top}px`, left: `${statusMenuState.left}px` }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-48 max-h-[calc(100vh-24px)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl text-xs space-y-0.5"
          >
            {getScanStatusOptionsForUser(currentUser, Boolean(menuScan.isConsultation)).map((opt) => {
              const Icon = opt.icon
              const isSelected = currentMenuStatus === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleSelectScanStatus(menuScan, opt.value)}
                  className={`echo-status-option echo-status-tone-${opt.tone} ${isSelected ? 'is-selected font-semibold' : 'font-medium'} flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{opt.label}</span>
                </button>
              )
            })}
          </div>
        )
      })()}
      {previewVisitRecord && (
        <PatientDetailsModal
          open
          initialTab="overview"
          visitRecord={previewVisitRecord}
          isFrontDesk={Boolean(currentUser?.isFrontDesk)}
          onClose={() => setPreviewVisitRecord(null)}
          onEditPatient={(pid) => {
            setPreviewVisitRecord(null)
            navigate(`/patients/${pid}/edit`)
          }}
          onScheduleAppointment={(pid) => {
            setPreviewVisitRecord(null)
            navigate(`/appointments?patient=${encodeURIComponent(String(pid))}&addVisit=1`)
          }}
          onOpenReport={(v) => {
            setPreviewVisitRecord(null)
            navigate(
              `/echo-studies?patient=${v.patient_id}&visit=${v.id || ''}&type=${encodeURIComponent(
                v.scanType || v.scan_type || 'Adult Echo'
              )}`
            )
          }}
        />
      )}
      {statusToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg transition ${statusToast.type === 'error'
            ? 'border-red-200 bg-red-50 text-red-700'
            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
        >
          {statusToast.type !== 'error' && (
            <CheckCircle2 className="h-4 w-4 fill-emerald-600 text-white shrink-0" />
          )}
          <span>{statusToast.message}</span>
        </div>
      )}
    </div>
  )
}
