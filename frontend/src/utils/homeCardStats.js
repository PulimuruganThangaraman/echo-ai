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

export function getAppointmentDate(scan, visitMap) {
  const visit =
    scan.visit_id !== undefined && scan.visit_id !== null && visitMap
      ? visitMap.get(String(scan.visit_id))
      : null
  return parseScanDate(visit?.visit_date) || parseScanDate(scan.scan_date)
}

export function getTodayEligibleRecords({
  uniqueScans = [],
  consultationRows = [],
  visitMap = new Map(),
  supersededVisitIds = new Set(),
  now = Date.now(),
}) {
  const today = new Date(now)
  return [...uniqueScans, ...consultationRows].filter((scan) => {
    if (scan.visit_id !== undefined && scan.visit_id !== null) {
      const vidKey = String(scan.visit_id)
      if (supersededVisitIds.has(vidKey)) return false
      const linkedVisit = visitMap.get(vidKey)
      if (linkedVisit && (scan.isConsultation ? !isActiveAppointment(linkedVisit) : isExcludedVisitForScans(linkedVisit))) {
        return false
      }
    }
    const apptDate = getAppointmentDate(scan, visitMap)
    return Boolean(apptDate && isSameCalendarDay(apptDate, today))
  })
}

/**
 * Computes the 4 Home page workflow summary card counts from persisted visits, scans, and reports.
 */
export function computeHomeCardStats({
  uniqueScans = [],
  consultationRows = [],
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

  // Card 1: Scheduled Appointments — count unique Today's Scans appointment records
  // whose status is 'Scan not started' (exclude 'Scan In Progress', 'Scan pending', and completed stages).
  const todayRecords = getTodayEligibleRecords({
    uniqueScans,
    consultationRows,
    visitMap,
    supersededVisitIds,
    now,
  })
  const uniqueAppointmentKeys = new Set()
  const scheduledVisitCandidates = []
  todayRecords.forEach((rec) => {
    const normStatus = getNormalizedScanStatus(rec, visitMap)
    if (normStatus !== 'Scan not started' && normStatus !== 'Consultation Not Started') return
    const hasVisit = rec.visit_id !== undefined && rec.visit_id !== null && String(rec.visit_id).trim() !== ''
    const key = hasVisit ? `visit:${rec.visit_id}` : `scan:${rec.id}`
    if (uniqueAppointmentKeys.has(key)) return
    uniqueAppointmentKeys.add(key)
    const linkedVisit = hasVisit ? visitMap.get(String(rec.visit_id)) : null
    if (linkedVisit) scheduledVisitCandidates.push(linkedVisit)
  })
  scheduledVisitCandidates.sort(
    (a, b) => (parseScanDate(a.visit_date)?.getTime() || 0) - (parseScanDate(b.visit_date)?.getTime() || 0)
  )

  // Card 2: Pending Scans (records that have entered the scan/consultation workflow and are not yet completed)
  const pendingScans = [...activeVisitScans, ...consultationRows].filter((s) => {
    const st = getNormalizedScanStatus(s, visitMap)
    return st === 'Scan In Progress' || st === 'Scan pending' || st === 'Consultation In Progress'
  })
  const doneScans = activeVisitScans.filter((s) =>
    COMPLETED_STAGE_STATUSES.has(getNormalizedScanStatus(s, visitMap))
  )
  const urgentCount = pendingScans.filter((s) => Boolean(s.abnormal)).length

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
  // - Scan completed, Report in progress -> 1 in both Waiting for Signature & Report to be Completed
  // - Report completed, Report finalized, Report dispatch (or finalized report data) -> 0 in all four cards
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

    const isReportDoneOrFinalized = Boolean(
      sd.isFinalized ||
      rd.isFinalized ||
      normStatus === 'Report completed' ||
      normStatus === 'Report finalized' ||
      normStatus === 'Report dispatch'
    )
    if (isReportDoneOrFinalized) return

    const isSigned = Boolean(sd.doctorSignedOff || rd.doctorSignedOff)
    const isReportWritten = Boolean(sd.reportDone === 'Completed' || rd.reportDone === 'Completed')
    if (!isSigned) waitingSignOffCount += 1
    if (!isReportWritten) reportsToCompleteCount += 1
  })

  const nextVisit =
    scheduledVisitCandidates.find((v) => !COMPLETED_STAGE_STATUSES.has(String(v.appointment_status || ''))) ||
    scheduledVisitCandidates[0] ||
    null
  const nextPatient = nextVisit ? patientMap.get(String(nextVisit.patient_id)) : null

  return {
    pendingLeft: pendingScans.length,
    todayTotal: pendingScans.length + doneScans.length,
    doneCount: doneScans.length,
    scheduledCount: uniqueAppointmentKeys.size,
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
