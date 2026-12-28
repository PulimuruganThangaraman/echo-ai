import { COMPLETED_STAGE_STATUSES, getNormalizedScanStatus } from './scanStatus.js'

const INACTIVE_VISIT_STATUSES = new Set(['draft', 'cancelled', 'canceled', 'no show', 'no-show'])
const EXCLUDED_SCAN_VISIT_STATUSES = new Set(['draft', 'cancelled', 'canceled', 'no show', 'no-show'])

export function isActiveAppointment(visit) {
  if (!visit || Number(visit.is_draft) === 1) return false
  const status = String(visit.appointment_status || '').trim().toLowerCase()
  return !['draft', 'cancelled', 'canceled', 'completed', 'no show', 'no-show'].includes(status)
}

export function isExcludedVisitForScans(visit) {
  if (!visit) return false
  if (Number(visit.is_draft) === 1) return true
  const status = String(visit.appointment_status || '').trim().toLowerCase()
  return EXCLUDED_SCAN_VISIT_STATUSES.has(status)
}

export function parseReportData(record) {
  if (record?.findings && typeof record.findings === 'string' && record.findings.trim().startsWith('{')) {
    try {
      return JSON.parse(record.findings) || {}
    } catch {
      return {}
    }
  }
  return {}
}

export function reportKey(patientId, scanType) {
  return `${patientId}|${String(scanType || '').trim().toLowerCase()}`
}

export function parseScanDate(value, isUtc = false) {
  if (!value) return null
  let timestamp = typeof value === 'string' ? value.trim().replace(' ', 'T') : value
  if (
    typeof timestamp === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(timestamp) &&
    !/(Z|[+-]\d{2}:?\d{2})$/i.test(timestamp)
  ) {
    timestamp += isUtc ? 'Z' : '+05:30'
  }
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime()) ? null : date
}

export function isSameCalendarDay(value, ref = new Date()) {
  if (!value) return false
  const dt = new Date(value)
  const refDt = new Date(ref)
  if (Number.isNaN(dt.getTime()) || Number.isNaN(refDt.getTime())) return false
  return (
    dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) ===
    refDt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  )
}

export function formatTimeOnly(value) {
  if (!value) return '—'
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return '—'
  return dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function formatShortPatientName(patient) {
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

/**
 * Computes the 4 Home page workflow summary card counts from persisted visits, scans, and reports.
 */
export function computeHomeCardStats({
  uniqueScans = [],
  uniqueVisits = [],
  visitMap = new Map(),
  reports = [],
  patientMap = new Map(),
  supersededVisitIds = new Set(),
  now = Date.now(),
}) {
  const nowDate = new Date(now)

  // Active (non-superseded, non-draft, non-cancelled, non-no-show) scans
  const activeVisitScans = uniqueScans.filter((s) => {
    if (s.visit_id !== undefined && s.visit_id !== null && String(s.visit_id).trim() !== '') {
      const vidKey = String(s.visit_id)
      if (supersededVisitIds.has(vidKey)) return false
      const linkedVisit = visitMap.get(vidKey)
      if (linkedVisit && isExcludedVisitForScans(linkedVisit)) return false
    }
    return true
  })

  // Group active scans by visit_id so 1 visit with multiple scan types counts as 1 Scheduled Appointment
  const scansByVisitId = new Map()
  activeVisitScans.forEach((s) => {
    if (s.visit_id !== undefined && s.visit_id !== null && String(s.visit_id).trim() !== '') {
      const k = String(s.visit_id)
      if (!scansByVisitId.has(k)) scansByVisitId.set(k, [])
      scansByVisitId.get(k).push(s)
    }
  })

  // Card 1: Scheduled Appointments
  // Active visits whose scan workflow has not yet reached Scan completed
  // (includes Scan not started, Scan In Progress, and Scan pending).
  const scheduledAppointments = uniqueVisits
    .filter((v) => {
      if (!isActiveAppointment(v)) return false
      if (supersededVisitIds.has(String(v.id))) return false
      const linkedScans = scansByVisitId.get(String(v.id)) || []
      if (linkedScans.length > 0) {
        return linkedScans.some((s) => !COMPLETED_STAGE_STATUSES.has(getNormalizedScanStatus(s, visitMap)))
      }
      const apptStatus = String(v.appointment_status || '').trim().toLowerCase()
      return apptStatus !== 'completed'
    })
    .sort((a, b) => (parseScanDate(a.visit_date)?.getTime() || 0) - (parseScanDate(b.visit_date)?.getTime() || 0))

  // Unlinked scans (no visit_id) before Scan completed also count toward Scheduled Appointments
  const unlinkedScheduledScans = activeVisitScans.filter(
    (s) =>
      (s.visit_id === undefined || s.visit_id === null || String(s.visit_id).trim() === '') &&
      !COMPLETED_STAGE_STATUSES.has(getNormalizedScanStatus(s, visitMap))
  )

  // Card 2: Pending Scans (0 for all statuses per workflow counting table)
  const doneScans = activeVisitScans.filter((s) =>
    COMPLETED_STAGE_STATUSES.has(getNormalizedScanStatus(s, visitMap))
  )
  const urgentCount = activeVisitScans.filter(
    (s) => !COMPLETED_STAGE_STATUSES.has(getNormalizedScanStatus(s, visitMap)) && Boolean(s.abnormal)
  ).length

  // Index reports by scan_id (primary) and patient|scan_type (legacy fallback)
  const reportByScanId = new Map()
  const reportByPatientType = new Map()
  reports.forEach((r) => {
    if (r.scan_id !== undefined && r.scan_id !== null && String(r.scan_id).trim() !== '') {
      reportByScanId.set(String(r.scan_id), r)
    }
    reportByPatientType.set(reportKey(r.patient_id, r.scan_type), r)
  })

  // Cards 3 & 4:
  // - Scan completed, Report in progress, Report completed -> 1 in both Waiting for Signature & Report to be Completed
  // - Report finalized, Report dispatch (or finalized report data) -> 0 in both
  let waitingSignOffCount = 0
  let reportsToCompleteCount = 0

  activeVisitScans.forEach((s) => {
    const normStatus = getNormalizedScanStatus(s, visitMap)
    if (!COMPLETED_STAGE_STATUSES.has(normStatus)) return

    const linkedReport =
      (s.id !== undefined && s.id !== null ? reportByScanId.get(String(s.id)) : null) ||
      reportByPatientType.get(reportKey(s.patient_id, s.scan_type)) ||
      null

    const sd = parseReportData(s)
    const rd = parseReportData(linkedReport)

    const isFinalized = Boolean(
      sd.isFinalized ||
      rd.isFinalized ||
      normStatus === 'Report finalized' ||
      normStatus === 'Report dispatch'
    )
    if (isFinalized) return

    const isSigned = Boolean(sd.doctorSignedOff || rd.doctorSignedOff)
    if (!isSigned) waitingSignOffCount += 1
    reportsToCompleteCount += 1
  })

  const nextVisit = scheduledAppointments[0] || null
  const nextPatient = nextVisit ? patientMap.get(String(nextVisit.patient_id)) : null

  return {
    pendingLeft: 0,
    todayTotal: activeVisitScans.length,
    doneCount: doneScans.length,
    scheduledCount: scheduledAppointments.length + unlinkedScheduledScans.length,
    nextVisitTime: nextVisit ? formatTimeOnly(nextVisit.visit_date) : null,
    nextVisitDate:
      nextVisit && !isSameCalendarDay(parseScanDate(nextVisit.visit_date), nowDate)
        ? parseScanDate(nextVisit.visit_date)?.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) || null
        : null,
    nextPatientName: nextPatient ? formatShortPatientName(nextPatient) : null,
    waitingSignOffCount,
    reportsToCompleteCount,
    urgentCount,
  }
}
