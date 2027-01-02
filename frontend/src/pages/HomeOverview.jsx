import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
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
  getScanToConsultRemainingMs,
  isScanCompletedStage,
  resolveCombinedOverallStatus,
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
import {
  SCAN_COMPLETED_AND_LATER_STATUSES,
  buildConsultationReportRows,
  groupReportsByPatientVisit,
  normalizeReportStatus,
} from '../utils/reportsList'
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
  const transitionedVisitIdsRef = useRef(new Set())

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

  const statusTriggerRef = useRef(null)
  const [menuStyle, setMenuStyle] = useState(null)

  useLayoutEffect(() => {
    if (!statusMenuState?.scan || !statusTriggerRef.current) {
      setMenuStyle(null)
      return undefined
    }
    const updatePosition = () => {
      const triggerEl = statusTriggerRef.current
      if (!triggerEl) return
      const rect = triggerEl.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const margin = 12
      const gap = 4
      const width = 224
      const left = Math.max(margin, Math.min(rect.left, vw - width - margin))
      const spaceBelow = Math.max(0, vh - rect.bottom - gap - margin)
      const spaceAbove = Math.max(0, rect.top - gap - margin)
      const openUp = spaceBelow < 160 && spaceAbove > spaceBelow
      if (openUp) {
        setMenuStyle({
          bottom: Math.round(vh - rect.top + gap),
          top: undefined,
          left: Math.round(left),
          maxHeight: Math.round(Math.max(120, Math.min(320, spaceAbove))),
        })
      } else {
        setMenuStyle({
          top: Math.round(rect.bottom + gap),
          bottom: undefined,
          left: Math.round(left),
          maxHeight: Math.round(Math.max(120, Math.min(320, spaceBelow))),
        })
      }
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [statusMenuState])

  useEffect(() => {
    if (!statusMenuState) return
    const closeMenu = () => {
      statusTriggerRef.current = null
      setStatusMenuState(null)
    }
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') closeMenu()
    }
    document.addEventListener('click', closeMenu)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('click', closeMenu)
      document.removeEventListener('keydown', handleKeyDown)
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

  // Surface active visits without a linked scan row (consultation-only or legacy/unlinked appointments).
  // Combined ("Both" = Echo Scan + Doctor Consultation) visits with a linked scan are rendered
  // as a single consolidated row inside `displayedScans` rather than two separate rows.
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
      }
    })
    return rows
  }, [uniqueScans, uniqueVisits, supersededVisitIds])

  const stats = useMemo(() => {
    const baseStats = computeHomeCardStats({
      uniqueScans,
      consultationRows,
      uniqueVisits,
      visitMap,
      reports,
      patientMap,
      supersededVisitIds,
      now,
    })

    // Sync "Report Waiting for Signature" and "Report to be Completed" counts
    // with the exact same row-grouping logic used by /reports.
    const reportByScanId = new Map()
    reports.forEach((cr) => {
      if (cr?.scan_id !== null && cr?.scan_id !== undefined && cr?.scan_id !== '') {
        reportByScanId.set(String(cr.scan_id), cr)
      }
    })
    const getEchoStatus = (s) => {
      const matched = reportByScanId.get(String(s?.id))
      return normalizeReportStatus(matched?.status || s?.status || 'Draft')
    }
    const isEchoFinalized = (s) => {
      if (s?.is_finalized === 1 || s?.is_finalized === true) return true
      const matched = reportByScanId.get(String(s?.id))
      if (matched?.is_finalized === 1 || matched?.is_finalized === true) return true
      const st = getEchoStatus(s)
      return st === 'Report completed' || st === 'Report finalized' || st === 'Report dispatch'
    }
    const consultRowsForReports = buildConsultationReportRows({ visits: uniqueVisits, clinicalReports: reports })
    const eligibleEchoRows = uniqueScans.filter((s) =>
      SCAN_COMPLETED_AND_LATER_STATUSES.has(getEchoStatus(s))
    )
    const groupedReportRows = groupReportsByPatientVisit({
      echoRows: eligibleEchoRows,
      consultationRows: consultRowsForReports,
      getEchoStatus,
      getEchoFinalized: isEchoFinalized,
    })
    const unfinishedCount = groupedReportRows.filter((row) =>
      row.isCombinedRow ? !row.allFinalized : !isEchoFinalized(row)
    ).length

    return {
      ...baseStats,
      waitingSignOffCount: unfinishedCount,
      reportsToCompleteCount: unfinishedCount,
    }
  }, [uniqueScans, consultationRows, uniqueVisits, visitMap, reports, patientMap, supersededVisitIds, now])

  const displayedScans = useMemo(() => {
    const term = searchQuery.trim().toLowerCase()
    const normalizeCombinedRow = (scan) => {
      if (scan.isConsultation || scan.visit_id === undefined || scan.visit_id === null) {
        return scan
      }
      const linkedVisit = visitMap.get(String(scan.visit_id))
      if (!linkedVisit) return scan
      const typeStr = `${linkedVisit.appointment_type || ''} ${linkedVisit.scan_type || ''} ${linkedVisit.visit_type || ''}`.toLowerCase()
      const isCombined = typeStr.includes('both') || typeStr.includes('consultation')
      if (!isCombined) return scan
      return {
        ...scan,
        isCombined: true,
        isScanDone: isScanCompletedStage(scan.status),
        combinedStatus: resolveCombinedOverallStatus(
          scan.status,
          linkedVisit.appointment_status,
          scan.completed_at,
          now
        ),
      }
    }
    const matchesSearch = (scan) => {
      if (!term) return true
      const p = patientMap.get(String(scan.patient_id)) || patientMap.get(String(scan.patient_display_id))
      const name = formatPatientName(p).toLowerCase()
      const pid = String(p?.patient_id || scan.patient_display_id || '').toLowerCase()
      const scanType = String(
        scan.isCombined
          ? `${scan.scan_type || ''} doctor consultation`
          : scan.isConsultation
            ? 'consultation'
            : scan.scan_type || ''
      ).toLowerCase()
      return name.includes(term) || pid.includes(term) || scanType.includes(term)
    }

    // Always surface any Scan In Progress / Consultation In Progress row at the top
    // (even if scheduled on another day), followed by all remaining today's active scans.
    const inProgressRows = [...uniqueScans, ...consultationRows]
      .map(normalizeCombinedRow)
      .filter((scan) => {
        const displayStatus = scan.isCombined
          ? scan.combinedStatus
          : getNormalizedScanStatus(scan, visitMap)
        return (
          displayStatus === 'Scan In Progress' ||
          displayStatus === 'Consultation In Progress'
        )
      })
      .filter(matchesSearch)
      .sort((a, b) => {
        const aTime = getAppointmentDate(a, visitMap)?.getTime() || 0
        const bTime = getAppointmentDate(b, visitMap)?.getTime() || 0
        if (aTime !== bTime) return aTime - bTime
        return (Number(a.id) || 0) - (Number(b.id) || 0)
      })

    const inProgressKeys = new Set(
      inProgressRows.map((s) => `${s.isConsultation ? 'c' : 's'}::${String(s.id)}`)
    )

    const eligible = getTodayEligibleRecords({
      uniqueScans,
      consultationRows,
      visitMap,
      supersededVisitIds,
      now,
    })
    const activeIncomplete = eligible
      .map(normalizeCombinedRow)
      .filter((scan) => {
        const rowKey = `${scan.isConsultation ? 'c' : 's'}::${String(scan.id)}`
        if (inProgressKeys.has(rowKey)) return false
        const displayStatus = scan.isCombined
          ? scan.combinedStatus
          : getNormalizedScanStatus(scan, visitMap)
        if (scan.isCombined) {
          // Combined row stays visible until Consultation Completed (final step 7)
          if (displayStatus === 'Consultation Completed') return false
        } else if (COMPLETED_STAGE_STATUSES.has(displayStatus)) {
          return false
        }
        return matchesSearch(scan)
      })

    const sortedRemaining = activeIncomplete.sort((a, b) => {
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

    return [...inProgressRows, ...sortedRemaining].slice(0, Math.max(HOME_SCAN_LIMIT, inProgressRows.length))
  }, [uniqueScans, consultationRows, patientMap, visitMap, supersededVisitIds, searchQuery, now])

  // Drive the exact 5-second Scan Completed -> Consultation Not Started transition
  // from the backend-persisted `scans.completed_at` timestamp (survives refreshes).
  useEffect(() => {
    let minDelay = null
    const toPersist = []

    uniqueScans.forEach((scan) => {
      if (scan.visit_id === undefined || scan.visit_id === null) return
      const linkedVisit = visitMap.get(String(scan.visit_id))
      if (!linkedVisit) return
      const typeStr = `${linkedVisit.appointment_type || ''} ${linkedVisit.scan_type || ''} ${linkedVisit.visit_type || ''}`.toLowerCase()
      const isCombined = typeStr.includes('both') || typeStr.includes('consultation')
      if (!isCombined) return

      const remaining = getScanToConsultRemainingMs(
        scan.status,
        linkedVisit.appointment_status,
        scan.completed_at,
        now
      )
      if (remaining === null) return

      if (remaining <= 0) {
        const vidKey = String(scan.visit_id)
        if (!transitionedVisitIdsRef.current.has(vidKey)) {
          toPersist.push({ visitId: scan.visit_id, patientId: scan.patient_id, vidKey })
        }
      } else if (minDelay === null || remaining < minDelay) {
        minDelay = remaining
      }
    })

    if (toPersist.length > 0) {
      toPersist.forEach(({ visitId, patientId, vidKey }) => {
        transitionedVisitIdsRef.current.add(vidKey)
        setVisits((list) =>
          list.map((v) =>
            String(v.id) === vidKey ? { ...v, appointment_status: 'Consultation Not Started' } : v
          )
        )
        patientService
          .updateVisit(patientId, visitId, { appointment_status: 'Consultation Not Started' })
          .catch(() => {
            transitionedVisitIdsRef.current.delete(vidKey)
          })
      })
    }

    if (minDelay === null) return undefined
    const timer = window.setTimeout(() => {
      setNow(Date.now())
    }, minDelay + 50)
    return () => window.clearTimeout(timer)
  }, [uniqueScans, visitMap, now])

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
    if (currentUser?.isFrontDesk) return scan.priority_set_by !== 'doctor'
    return true
  }

  const handleTogglePriority = async (scan) => {
    if (!canChangePriority(scan) || priorityUpdating === scan.id) return
    const isSyntheticVisitRow = typeof scan.id === 'string' && scan.id.startsWith('visit-')
    const isVisitBacked = isSyntheticVisitRow || Boolean(scan.isConsultation)
    const next = getScanPriority(scan).value === 'urgent' ? 'normal' : 'urgent'
    const setBy = currentUser?.isFrontDesk ? 'frontdesk' : 'doctor'
    const previous = { priority: scan.priority, priority_set_by: scan.priority_set_by }
    const apply = (patch) => {
      if (isVisitBacked && scan.visit_id) {
        setVisits((list) =>
          list.map((v) => (String(v.id) === String(scan.visit_id) ? { ...v, ...patch } : v))
        )
      }
      if (!isSyntheticVisitRow && !scan.isConsultation) {
        setScans((list) => list.map((s) => (s.id === scan.id ? { ...s, ...patch } : s)))
      }
    }

    apply({ priority: next, priority_set_by: setBy })
    setPriorityUpdating(scan.id)
    try {
      const res = isVisitBacked && scan.visit_id
        ? await scanService.updateVisitPriority(scan.visit_id, next, currentUser?.role)
        : await scanService.updateScanPriority(scan.id, next, currentUser?.role)
      if (res?.data && !scan.isConsultation) {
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
    const currentStatus = scan.isCombined
      ? scan.combinedStatus
      : getNormalizedScanStatus(scan, visitMap)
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
    const isCombinedVisit = Boolean(scan.isCombined) || linkedTypeStr.includes('both') || linkedTypeStr.includes('consultation')
    const isConsultStepTarget =
      scan.isConsultation ||
      (isCombinedVisit && String(targetStatus || '').toLowerCase().startsWith('consultation'))

    const nextApptStatus = isConsultStepTarget
      ? targetStatus
      : COMPLETED_STAGE_STATUSES.has(targetStatus)
        ? 'Completed'
        : 'Scheduled'

    if (isConsultStepTarget && scan.visit_id) {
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
      if (isConsultStepTarget && scan.visit_id) {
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
        isConsultStepTarget
          ? `Consultation marked as ${targetStatus}.`
          : `Status updated to ${targetStatus}.`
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
            onClick={() => navigate('/visits?filter=pending-scan&scope=today')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                navigate('/visits?filter=pending-scan&scope=today')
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
                onClick={() => navigate('/appointments')}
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
                  <th className="py-3 px-4 whitespace-nowrap">Scan / Consultation</th>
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
                  const patientName = formatPatientName(patient)
                  const visitForPriority =
                    scan.isConsultation && scan.visit_id !== undefined && scan.visit_id !== null
                      ? visitMap.get(String(scan.visit_id)) || scan
                      : scan
                  const { value: priority, byAi } = getScanPriority(visitForPriority)
                  const isUrgent = priority === 'urgent'
                  const editable = canChangePriority(visitForPriority)
                  const lockedTitle = 'Priority set by doctor; front desk cannot change it'
                  const scanStatus = scan.isCombined
                    ? scan.combinedStatus
                    : getNormalizedScanStatus(scan, visitMap)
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
                        {scan.isCombined ? (
                          <>
                            <span className={scan.isScanDone ? 'text-[#0b7a53]' : ''}>
                              {scan.scan_type || 'Adult Echo'}
                            </span>
                            <span> / Doctor Consultation</span>
                          </>
                        ) : scan.isConsultation ? (
                          'Doctor Consultation'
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
                            if (statusMenuState?.scan?.id === scan.id) {
                              statusTriggerRef.current = null
                              setStatusMenuState(null)
                            } else {
                              statusTriggerRef.current = e.currentTarget
                              setStatusMenuState({ scan })
                            }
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

      {statusMenuState && statusMenuState.scan && menuStyle && (() => {
        const menuScan = statusMenuState.scan
        const currentMenuStatus = menuScan.isCombined
          ? menuScan.combinedStatus
          : getNormalizedScanStatus(menuScan, visitMap)
        return createPortal(
          <div
            ref={statusMenuRef}
            role="listbox"
            aria-label="Change status"
            style={{
              position: 'fixed',
              ...(menuStyle.bottom !== undefined
                ? { bottom: `${menuStyle.bottom}px` }
                : { top: `${menuStyle.top}px` }),
              left: `${menuStyle.left}px`,
              maxHeight: `${menuStyle.maxHeight}px`,
              zIndex: 9999,
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl text-xs space-y-0.5"
          >
            {(() => {
              const allOpts = getScanStatusOptionsForUser(
                currentUser,
                Boolean(menuScan.isConsultation),
                Boolean(menuScan.isCombined)
              )
              const currentIdx = allOpts.findIndex((o) => o.value === currentMenuStatus)
              const adjacentOpts =
                currentIdx >= 0
                  ? allOpts.filter((opt, idx) => {
                      if (idx >= currentIdx - 1 && idx <= currentIdx + 1) return true
                      // From Scan In Progress or Scan Pending, also allow completing the scan
                      if (
                        (currentMenuStatus === 'Scan In Progress' || currentMenuStatus === 'Scan pending') &&
                        opt.value === 'Scan completed'
                      ) {
                        return true
                      }
                      return false
                    })
                  : allOpts.slice(0, 2)
              return adjacentOpts
            })().map((opt) => {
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
          </div>,
          document.body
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
