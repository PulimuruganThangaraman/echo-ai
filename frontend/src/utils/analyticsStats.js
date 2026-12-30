import {
  isExcludedVisitForScans,
  parseReportData,
  parseScanDate,
  reportKey,
} from './homeCardStats.js'
import {
  COMPLETED_STAGE_STATUSES,
  SCAN_STATUS_OPTIONS,
  getNormalizedScanStatus,
} from './scanStatus.js'

const DAY_MS = 24 * 60 * 60 * 1000

export const DATE_RANGE_PRESETS = [
  { value: '7d', label: 'Last 7 Days' },
  { value: '30d', label: 'Last 30 Days' },
  { value: '90d', label: 'Last 90 Days' },
  { value: 'ytd', label: 'Year to Date' },
  { value: '1y', label: 'Last 12 Months' },
  { value: 'all', label: 'All Time' },
  { value: 'custom', label: 'Custom Range' },
]

export const GRANULARITY_OPTIONS = [
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
]

export function isRegisteredPatient(patient) {
  if (!patient) return false
  const regStatus = String(patient.registration_status || 'registered').trim().toLowerCase()
  if (regStatus === 'pending' || regStatus === 'unregistered') return false
  const pid = String(patient.patient_id || '').trim().toUpperCase()
  if (!pid || pid === '#' || pid === 'AUTO' || pid === 'PENDING') return false
  return true
}

function startOfDay(date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d
}

function endOfDay(date) {
  const d = new Date(date)
  d.setHours(23, 59, 59, 999)
  return d
}

export function getDateRangeBounds(preset = '30d', customFrom = '', customTo = '', now = Date.now()) {
  const nowDate = new Date(now)
  const todayEnd = endOfDay(nowDate)
  const todayStart = startOfDay(nowDate)

  if (preset === 'all') {
    return { start: null, end: null, prevStart: null, prevEnd: null, label: 'All Time' }
  }

  let start = null
  let end = todayEnd
  let label = 'Last 30 Days'

  if (preset === '7d') {
    start = new Date(todayStart.getTime() - 6 * DAY_MS)
    label = 'Last 7 Days'
  } else if (preset === '30d') {
    start = new Date(todayStart.getTime() - 29 * DAY_MS)
    label = 'Last 30 Days'
  } else if (preset === '90d') {
    start = new Date(todayStart.getTime() - 89 * DAY_MS)
    label = 'Last 90 Days'
  } else if (preset === 'ytd') {
    start = new Date(nowDate.getFullYear(), 0, 1, 0, 0, 0, 0)
    label = 'Year to Date'
  } else if (preset === '1y') {
    start = new Date(todayStart.getTime() - 364 * DAY_MS)
    label = 'Last 12 Months'
  } else if (preset === 'custom') {
    start = customFrom ? startOfDay(new Date(`${customFrom}T00:00:00`)) : null
    end = customTo ? endOfDay(new Date(`${customTo}T00:00:00`)) : null
    if (start && Number.isNaN(start.getTime())) start = null
    if (end && Number.isNaN(end.getTime())) end = null
    if (start && end && start.getTime() > end.getTime()) {
      return { start, end, prevStart: null, prevEnd: null, label: 'Invalid Custom Range', invalidRange: true }
    }
    label = 'Custom Range'
  }

  let prevStart = null
  let prevEnd = null
  if (start && end && end.getTime() >= start.getTime()) {
    const duration = end.getTime() - start.getTime() + 1
    prevEnd = new Date(start.getTime() - 1)
    prevStart = new Date(prevEnd.getTime() - duration + 1)
  }

  return { start, end, prevStart, prevEnd, label }
}

export function isWithinBounds(date, start, end) {
  if (start && end && start.getTime() > end.getTime()) return false
  if (!date || Number.isNaN(date.getTime())) return !start && !end
  if (start && date.getTime() < start.getTime()) return false
  if (end && date.getTime() > end.getTime()) return false
  return true
}

export function computePeriodDelta(current, previous) {
  if (previous === null || previous === undefined) return null
  const delta = current - previous
  if (previous === 0) {
    return {
      delta,
      percent: null,
      direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat',
    }
  }
  const percent = Number(((delta / previous) * 100).toFixed(1))
  return {
    delta,
    percent,
    direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat',
  }
}

export function getRecordDate(record, fields = []) {
  for (const field of fields) {
    const raw = record?.[field]
    if (!raw) continue
    const isUtc = field === 'created_at' || field === 'updated_at' || field === 'completed_at'
    const parsed = parseScanDate(raw, isUtc)
    if (parsed) return parsed
  }
  return null
}

function getISTDateParts(date) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const parts = formatter.formatToParts(date)
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]))
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
  }
}

export function bucketKeyAndLabel(date, granularity = 'day') {
  if (!date || Number.isNaN(date.getTime())) return null
  const { year, month, day } = getISTDateParts(date)
  const pad = (n) => String(n).padStart(2, '0')
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

  if (granularity === 'month') {
    return {
      key: `${year}-${pad(month)}`,
      label: `${monthNames[month - 1]} ${year}`,
    }
  }

  if (granularity === 'week') {
    const utcDay = new Date(Date.UTC(year, month - 1, day))
    const dow = utcDay.getUTCDay() || 7
    utcDay.setUTCDate(utcDay.getUTCDate() - (dow - 1))
    const wy = utcDay.getUTCFullYear()
    const wm = utcDay.getUTCMonth() + 1
    const wd = utcDay.getUTCDate()
    return {
      key: `${wy}-${pad(wm)}-${pad(wd)}`,
      label: `${pad(wd)} ${monthNames[wm - 1]}`,
    }
  }

  return {
    key: `${year}-${pad(month)}-${pad(day)}`,
    label: `${pad(day)} ${monthNames[month - 1]}`,
  }
}

function normalizeGender(raw) {
  const g = String(raw || '').trim().toLowerCase()
  if (g === 'm' || g === 'male') return 'Male'
  if (g === 'f' || g === 'female') return 'Female'
  return 'Other / Unspecified'
}

function getAgeBand(patient) {
  const rawAge = patient?.age
  if (rawAge === null || rawAge === undefined || rawAge === '') return 'Unspecified'
  const age = Number(rawAge)
  if (!Number.isFinite(age) || age < 0) return 'Unspecified'
  const unit = String(patient?.age_unit || 'Years').trim().toLowerCase()
  const years = unit.startsWith('month')
    ? age / 12
    : unit.startsWith('week')
      ? age / 52
      : unit.startsWith('day')
        ? age / 365
        : age

  if (years < 1) return '< 1 yr'
  if (years <= 12) return '1–12 yrs'
  if (years <= 17) return '13–17 yrs'
  if (years <= 39) return '18–39 yrs'
  if (years <= 59) return '40–59 yrs'
  return '60+ yrs'
}

function normalizeAppointmentStatus(visit) {
  if (!visit) return 'Unknown'
  if (Number(visit.is_draft) === 1) return 'Draft'
  const raw = String(visit.appointment_status || '').trim()
  const lower = raw.toLowerCase()
  if (!lower || lower === 'not started' || lower === 'scheduled') return 'Scheduled / Not Started'
  if (lower === 'in progress' || lower === 'in_progress') return 'In Progress'
  if (lower === 'completed' || lower === 'done') return 'Completed'
  if (lower === 'cancelled' || lower === 'canceled') return 'Cancelled'
  if (lower === 'no show' || lower === 'no-show') return 'No Show'
  if (lower === 'draft') return 'Draft'
  return raw
}

function classifyReportStage(scan, linkedReport, visitMap) {
  const normStatus = getNormalizedScanStatus(scan, visitMap)
  const sd = parseReportData(scan)
  const rd = parseReportData(linkedReport)
  const reportStatusRaw = String(linkedReport?.status || '').trim().toLowerCase()

  if (normStatus === 'Report dispatch') return 'Dispatched'
  if (sd.isFinalized || rd.isFinalized || normStatus === 'Report finalized' || reportStatusRaw === 'finalized') {
    return 'Finalized'
  }
  if (
    sd.reportDone === 'Completed' ||
    rd.reportDone === 'Completed' ||
    normStatus === 'Report completed' ||
    reportStatusRaw === 'completed'
  ) {
    return 'Completed'
  }
  if (normStatus === 'Report in progress' || reportStatusRaw === 'in progress') {
    return 'In Progress'
  }
  if (normStatus === 'Scan completed' || COMPLETED_STAGE_STATUSES.has(normStatus)) {
    return 'Pending Report'
  }
  return 'Scan Incomplete'
}

export function classifyVisitCategory(visit, linkedScans = []) {
  const apptType = String(visit?.appointment_type || '').trim().toLowerCase()
  const tokens = []
  const pushTokens = (raw) => {
    String(raw || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .forEach((t) => tokens.push(t))
  }
  pushTokens(visit?.scan_type)
  pushTokens(visit?.visit_type)
  linkedScans.forEach((s) => pushTokens(s?.scan_type))

  const hasConsultToken =
    apptType === 'doctor consultation' ||
    apptType === 'both' ||
    tokens.some((t) => t.includes('consult'))
  const hasEchoToken =
    linkedScans.length > 0 ||
    tokens.some((t) => !t.includes('consult') && t !== 'follow-up visit' && t !== 'follow up')

  if (apptType === 'both' || (hasConsultToken && hasEchoToken)) {
    return 'combined'
  }
  if (hasConsultToken) {
    return 'consultation_only'
  }
  return 'echo_only'
}

export function computeAnalyticsDataset({
  patients = [],
  visits = [],
  scans = [],
  clinicalReports = [],
  preset = '30d',
  customFrom = '',
  customTo = '',
  scanType = 'All',
  granularity = 'day',
  registeredOnly = true,
  now = Date.now(),
} = {}) {
  const bounds = getDateRangeBounds(preset, customFrom, customTo, now)

  const filteredPatientsAll = registeredOnly
    ? patients.filter(isRegisteredPatient)
    : [...patients]
  const patientMap = new Map()
  filteredPatientsAll.forEach((p) => {
    if (p && p.id !== undefined && p.id !== null) patientMap.set(String(p.id), p)
  })

  // Deduplicate visits and find superseded source_visit_id entries
  const uniqueVisitsMap = new Map()
  visits.forEach((v) => {
    if (v && v.id !== undefined && v.id !== null && !uniqueVisitsMap.has(String(v.id))) {
      uniqueVisitsMap.set(String(v.id), v)
    }
  })
  const uniqueVisits = Array.from(uniqueVisitsMap.values())
  const supersededVisitIds = new Set(
    uniqueVisits
      .filter((v) => !isExcludedVisitForScans(v) && v.source_visit_id !== null && v.source_visit_id !== undefined)
      .map((v) => String(v.source_visit_id))
  )

  const activeVisitsAll = uniqueVisits.filter((v) => {
    if (supersededVisitIds.has(String(v.id))) return false
    if (registeredOnly && !patientMap.has(String(v.patient_id))) return false
    if (scanType && scanType !== 'All') {
      const vt = String(v.scan_type || v.visit_type || '').trim()
      if (vt && vt !== scanType) return false
    }
    return true
  })

  // Deduplicate scans and exclude superseded visits
  const uniqueScansMap = new Map()
  scans.forEach((s) => {
    if (s && s.id !== undefined && s.id !== null && !uniqueScansMap.has(String(s.id))) {
      uniqueScansMap.set(String(s.id), s)
    }
  })
  const activeScansAll = Array.from(uniqueScansMap.values()).filter((s) => {
    if (s.visit_id !== null && s.visit_id !== undefined && String(s.visit_id).trim() !== '') {
      const vidKey = String(s.visit_id)
      if (supersededVisitIds.has(vidKey)) return false
      const linkedVisit = uniqueVisitsMap.get(vidKey)
      if (linkedVisit && isExcludedVisitForScans(linkedVisit)) return false
    }
    if (registeredOnly && !patientMap.has(String(s.patient_id))) return false
    if (scanType && scanType !== 'All' && String(s.scan_type || '').trim() !== scanType) return false
    return true
  })

  // Index clinical reports
  const reportByScanId = new Map()
  const reportByPatientType = new Map()
  clinicalReports.forEach((r) => {
    if (r?.scan_id !== undefined && r?.scan_id !== null && String(r.scan_id).trim() !== '') {
      reportByScanId.set(String(r.scan_id), r)
    }
    reportByPatientType.set(reportKey(r.patient_id, r.scan_type), r)
  })

  // Current period filters
  const periodPatients = filteredPatientsAll.filter((p) =>
    isWithinBounds(getRecordDate(p, ['registration_date', 'created_at']), bounds.start, bounds.end)
  )
  const periodVisits = activeVisitsAll.filter((v) =>
    isWithinBounds(getRecordDate(v, ['visit_date', 'created_at']), bounds.start, bounds.end)
  )
  const periodScans = activeScansAll.filter((s) =>
    isWithinBounds(getRecordDate(s, ['scan_date', 'created_at']), bounds.start, bounds.end)
  )

  // Previous period filters (only when bounded)
  const hasComparison = Boolean(bounds.prevStart && bounds.prevEnd)
  const prevPatients = hasComparison
    ? filteredPatientsAll.filter((p) =>
      isWithinBounds(getRecordDate(p, ['registration_date', 'created_at']), bounds.prevStart, bounds.prevEnd)
    )
    : null
  const prevVisits = hasComparison
    ? activeVisitsAll.filter((v) =>
      isWithinBounds(getRecordDate(v, ['visit_date', 'created_at']), bounds.prevStart, bounds.prevEnd)
    )
    : null
  const prevScans = hasComparison
    ? activeScansAll.filter((s) =>
      isWithinBounds(getRecordDate(s, ['scan_date', 'created_at']), bounds.prevStart, bounds.prevEnd)
    )
    : null

  // Report status breakdown for period scans
  const reportStages = {
    Dispatched: 0,
    Finalized: 0,
    Completed: 0,
    'In Progress': 0,
    'Pending Report': 0,
    'Scan Incomplete': 0,
  }
  let abnormalCount = 0
  let turnaroundHoursSum = 0
  let turnaroundCount = 0

  periodScans.forEach((scan) => {
    const linkedReport =
      (scan.id !== undefined && scan.id !== null ? reportByScanId.get(String(scan.id)) : null) ||
      reportByPatientType.get(reportKey(scan.patient_id, scan.scan_type)) ||
      null
    const stage = classifyReportStage(scan, linkedReport, uniqueVisitsMap)
    reportStages[stage] = (reportStages[stage] || 0) + 1
    if (Boolean(scan.abnormal)) abnormalCount += 1

    const startDt = getRecordDate(scan, ['scan_date', 'created_at'])
    const endDt = getRecordDate(scan, ['completed_at'])
    if (startDt && endDt && endDt.getTime() >= startDt.getTime()) {
      turnaroundHoursSum += (endDt.getTime() - startDt.getTime()) / (1000 * 60 * 60)
      turnaroundCount += 1
    }
  })

  const totalReportDone = reportStages.Completed + reportStages.Finalized + reportStages.Dispatched
  const totalReportActionable = totalReportDone + reportStages['In Progress'] + reportStages['Pending Report']
  const reportCompletionRate = totalReportActionable > 0
    ? Number(((totalReportDone / totalReportActionable) * 100).toFixed(1))
    : null

  // Appointment status breakdown
  const apptCounts = new Map()
  periodVisits.forEach((v) => {
    const status = normalizeAppointmentStatus(v)
    apptCounts.set(status, (apptCounts.get(status) || 0) + 1)
  })
  const completedVisits = apptCounts.get('Completed') || 0
  const appointmentCompletionRate = periodVisits.length > 0
    ? Number(((completedVisits / periodVisits.length) * 100).toFixed(1))
    : null

  // Scan type distribution
  const scanTypeCounts = new Map([
    ['Adult Echo', 0],
    ['Pediatric Echo', 0],
    ['Fetal Echo', 0],
  ])
  periodScans.forEach((s) => {
    const t = String(s.scan_type || 'Other').trim() || 'Other'
    scanTypeCounts.set(t, (scanTypeCounts.get(t) || 0) + 1)
  })
  const scanTypeDistribution = Array.from(scanTypeCounts.entries())
    .filter(([name, count]) => count > 0 || ['Adult Echo', 'Pediatric Echo', 'Fetal Echo'].includes(name))
    .map(([name, value]) => ({
      name,
      value,
      percent: periodScans.length > 0 ? Number(((value / periodScans.length) * 100).toFixed(1)) : 0,
    }))

  // Workflow stage distribution (8 canonical stages)
  const workflowCounts = new Map(SCAN_STATUS_OPTIONS.map((opt) => [opt.value, 0]))
  periodScans.forEach((s) => {
    const norm = getNormalizedScanStatus(s, uniqueVisitsMap)
    workflowCounts.set(norm, (workflowCounts.get(norm) || 0) + 1)
  })
  const workflowDistribution = SCAN_STATUS_OPTIONS.map((opt) => ({
    name: opt.value,
    count: workflowCounts.get(opt.value) || 0,
  }))

  // Report status array for charting (restrained EchoAI green & neutral scale)
  const reportStatusBreakdown = [
    { name: 'Dispatched', count: reportStages.Dispatched, color: '#0f5449' },
    { name: 'Finalized', count: reportStages.Finalized, color: '#147a57' },
    { name: 'Completed', count: reportStages.Completed, color: '#2d8a68' },
    { name: 'In Progress', count: reportStages['In Progress'], color: '#52a384' },
    { name: 'Pending Report', count: reportStages['Pending Report'], color: '#94a3b8' },
    { name: 'Scan Incomplete', count: reportStages['Scan Incomplete'], color: '#cbd5e1' },
  ]

  // Appointment status array for charting
  const appointmentStatusDistribution = Array.from(apptCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)

  // Clinical flags distribution (restrained EchoAI green & neutral scale)
  const flagDefs = [
    ['abnormal', 'Abnormal', '#147a57'],
    ['normal', 'Normal', '#52a384'],
    ['normalVariant', 'Normal Variant', '#7bb59e'],
    ['ambiguity', 'Ambiguity', '#94a3b8'],
    ['growthAbnormality', 'Growth Abnormality', '#cbd5e1'],
  ]
  const clinicalFlags = flagDefs.map(([key, label, color]) => ({
    key,
    name: label,
    count: periodScans.filter((s) => Boolean(s[key])).length,
    color,
  }))

  // Patient demographics
  const genderCounts = new Map([['Male', 0], ['Female', 0], ['Other / Unspecified', 0]])
  const ageBandOrder = ['< 1 yr', '1–12 yrs', '13–17 yrs', '18–39 yrs', '40–59 yrs', '60+ yrs', 'Unspecified']
  const ageCounts = new Map(ageBandOrder.map((b) => [b, 0]))
  const locationCounts = new Map()
  let convertedCount = 0

  periodPatients.forEach((p) => {
    const g = normalizeGender(p.gender)
    genderCounts.set(g, (genderCounts.get(g) || 0) + 1)
    const band = getAgeBand(p)
    ageCounts.set(band, (ageCounts.get(band) || 0) + 1)
    const loc = String(p.district_city || p.city || p.state || '').trim()
    if (loc) locationCounts.set(loc, (locationCounts.get(loc) || 0) + 1)
    if (Boolean(p.converted_from_pending)) convertedCount += 1
  })

  const genderDistribution = Array.from(genderCounts.entries()).map(([name, count]) => ({
    name,
    count,
    percent: periodPatients.length > 0 ? Number(((count / periodPatients.length) * 100).toFixed(1)) : 0,
  }))
  const ageDistribution = ageBandOrder.map((band) => ({
    name: band,
    count: ageCounts.get(band) || 0,
  }))
  const topLocations = Array.from(locationCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)

  // Referral doctors
  const referralCounts = new Map()
  periodScans.forEach((s) => {
    const ref = String(s.referralDoctor || '').trim()
    if (ref) referralCounts.set(ref, (referralCounts.get(ref) || 0) + 1)
  })
  if (referralCounts.size === 0) {
    periodVisits.forEach((v) => {
      const ref = String(v.referral_doctor || '').trim()
      if (ref) referralCounts.set(ref, (referralCounts.get(ref) || 0) + 1)
    })
  }
  const topReferrals = Array.from(referralCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)

  // Time-series trends
  const bucketMap = new Map()
  const ensureBucket = (dt) => {
    const b = bucketKeyAndLabel(dt, granularity)
    if (!b) return null
    if (!bucketMap.has(b.key)) {
      bucketMap.set(b.key, {
        bucket: b.key,
        label: b.label,
        patients: 0,
        visits: 0,
        scans: 0,
        adultEcho: 0,
        pediatricEcho: 0,
        fetalEcho: 0,
      })
    }
    return bucketMap.get(b.key)
  }

  periodPatients.forEach((p) => {
    const entry = ensureBucket(getRecordDate(p, ['registration_date', 'created_at']))
    if (entry) entry.patients += 1
  })
  periodVisits.forEach((v) => {
    const entry = ensureBucket(getRecordDate(v, ['visit_date', 'created_at']))
    if (entry) entry.visits += 1
  })
  periodScans.forEach((s) => {
    const entry = ensureBucket(getRecordDate(s, ['scan_date', 'created_at']))
    if (entry) {
      entry.scans += 1
      if (s.scan_type === 'Adult Echo') entry.adultEcho += 1
      else if (s.scan_type === 'Pediatric Echo') entry.pediatricEcho += 1
      else if (s.scan_type === 'Fetal Echo') entry.fetalEcho += 1
    }
  })

  const trends = Array.from(bucketMap.values()).sort((a, b) => a.bucket.localeCompare(b.bucket))

  // Index scans by visit_id for accurate consultation classification
  const scansByVisitId = new Map()
  Array.from(uniqueScansMap.values()).forEach((s) => {
    if (s.visit_id !== null && s.visit_id !== undefined && String(s.visit_id).trim() !== '') {
      const key = String(s.visit_id)
      if (!scansByVisitId.has(key)) scansByVisitId.set(key, [])
      scansByVisitId.get(key).push(s)
    }
  })

  // Consultation metrics (mutually exclusive subset of activeVisitsAll so counts never double-count)
  const isConsultationVisit = (v) => {
    const cat = classifyVisitCategory(v, scansByVisitId.get(String(v.id)) || [])
    return cat === 'consultation_only' || cat === 'combined'
  }

  const consultVisitsAll = activeVisitsAll.filter(isConsultationVisit)
  const periodConsultVisits = periodVisits.filter(isConsultationVisit)
  const prevConsultVisits = hasComparison
    ? prevVisits.filter(isConsultationVisit)
    : null

  let consultationOnlyCount = 0
  let combinedCount = 0
  let consultCompletedCount = 0
  let consultPendingCount = 0
  let consultCancelledCount = 0
  let consultNoShowCount = 0
  let consultDraftCount = 0
  let todaysConsultations = 0
  let upcomingConsultations = 0

  const consultStatusCounts = new Map()
  const consultTypeCounts = new Map()
  const doctorWorkloadCounts = new Map()
  const consultBucketMap = new Map()

  const nowDateObj = new Date(now)
  const { year: todayY, month: todayM, day: todayD } = getISTDateParts(nowDateObj)
  const todayKey = `${todayY}-${String(todayM).padStart(2, '0')}-${String(todayD).padStart(2, '0')}`

  const consultRows = periodConsultVisits.map((v) => {
    const linked = scansByVisitId.get(String(v.id)) || []
    const category = classifyVisitCategory(v, linked)
    if (category === 'combined') combinedCount += 1
    else consultationOnlyCount += 1

    const status = normalizeAppointmentStatus(v)
    consultStatusCounts.set(status, (consultStatusCounts.get(status) || 0) + 1)
    if (status === 'Completed') consultCompletedCount += 1
    else if (status === 'Cancelled') consultCancelledCount += 1
    else if (status === 'No Show') consultNoShowCount += 1
    else if (status === 'Draft') consultDraftCount += 1
    else consultPendingCount += 1

    const rawConsultType = String(v.consultation_type || '').trim()
    const typeLabel = category === 'combined'
      ? 'Combined (Consult + Echo)'
      : rawConsultType && rawConsultType.toLowerCase() !== 'echo scan'
        ? rawConsultType
        : 'Doctor Consultation'
    consultTypeCounts.set(typeLabel, (consultTypeCounts.get(typeLabel) || 0) + 1)

    const doctorName = String(v.consultant_doctor || '').trim() || 'Unassigned'
    doctorWorkloadCounts.set(doctorName, (doctorWorkloadCounts.get(doctorName) || 0) + 1)

    const vDate = getRecordDate(v, ['visit_date', 'created_at'])
    if (vDate) {
      const b = bucketKeyAndLabel(vDate, granularity)
      if (b) {
        if (!consultBucketMap.has(b.key)) {
          consultBucketMap.set(b.key, {
            bucket: b.key,
            label: b.label,
            consultationOnly: 0,
            combined: 0,
            total: 0,
          })
        }
        const entry = consultBucketMap.get(b.key)
        if (category === 'combined') entry.combined += 1
        else entry.consultationOnly += 1
        entry.total += 1
      }

      const { year: vy, month: vm, day: vd } = getISTDateParts(vDate)
      const vKey = `${vy}-${String(vm).padStart(2, '0')}-${String(vd).padStart(2, '0')}`
      if (vKey === todayKey && status !== 'Cancelled' && status !== 'No Show' && status !== 'Draft') {
        todaysConsultations += 1
      }
      if (vDate.getTime() > nowDateObj.getTime() && status === 'Scheduled / Not Started') {
        upcomingConsultations += 1
      }
    }

    const p = patientMap.get(String(v.patient_id))
    const patientName = p
      ? [p.salutation, p.first_name, p.last_name].filter(Boolean).join(' ').trim()
      : v.patient_name || `Patient #${v.patient_id}`

    return {
      id: v.id,
      visitDate: v.visit_date || v.created_at || '',
      patientId: v.patient_id,
      patientName,
      patientCode: p?.patient_id || '—',
      category,
      categoryLabel: category === 'combined' ? 'Combined (Both)' : 'Consultation Only',
      consultationType: typeLabel,
      consultantDoctor: doctorName,
      status,
      hasEchoScan: linked.length > 0 || category === 'combined',
      scanTypes: linked.map((s) => s.scan_type).filter(Boolean).join(', ') || (category === 'combined' ? String(v.scan_type || '') : '—'),
    }
  }).sort((a, b) => new Date(b.visitDate || 0).getTime() - new Date(a.visitDate || 0).getTime())

  const echoOnlyCount = periodVisits.length - consultationOnlyCount - combinedCount

  // Deduplicated persisted clinical_reports records within filters
  const uniqueReportsMap = new Map()
  clinicalReports.forEach((r) => {
    if (r && r.id !== undefined && r.id !== null && !uniqueReportsMap.has(String(r.id))) {
      uniqueReportsMap.set(String(r.id), r)
    }
  })
  const periodClinicalReportRecords = Array.from(uniqueReportsMap.values()).filter((r) => {
    if (registeredOnly && !patientMap.has(String(r.patient_id))) return false
    if (scanType && scanType !== 'All' && String(r.scan_type || '').trim() !== scanType) return false
    if (r.scan_id !== null && r.scan_id !== undefined && String(r.scan_id).trim() !== '') {
      const linkedScan = uniqueScansMap.get(String(r.scan_id))
      if (linkedScan && linkedScan.visit_id !== null && linkedScan.visit_id !== undefined) {
        if (supersededVisitIds.has(String(linkedScan.visit_id))) return false
      }
    }
    return isWithinBounds(getRecordDate(r, ['updated_at', 'created_at']), bounds.start, bounds.end)
  })

  // Build detailed report analytics rows, trends, scan-type breakdown, and diagnoses
  const reportBucketMap = new Map()
  const reportByScanTypeMap = new Map([
    ['Adult Echo', { name: 'Adult Echo', finalized: 0, completed: 0, inProgress: 0, pending: 0, total: 0 }],
    ['Pediatric Echo', { name: 'Pediatric Echo', finalized: 0, completed: 0, inProgress: 0, pending: 0, total: 0 }],
    ['Fetal Echo', { name: 'Fetal Echo', finalized: 0, completed: 0, inProgress: 0, pending: 0, total: 0 }],
  ])
  const diagnosisCounts = new Map()
  const reportRows = []
  let normalStudiesCount = 0

  periodScans.forEach((scan) => {
    if (Boolean(scan.normal) && !Boolean(scan.abnormal)) normalStudiesCount += 1
    const linkedReport =
      (scan.id !== undefined && scan.id !== null ? reportByScanId.get(String(scan.id)) : null) ||
      reportByPatientType.get(reportKey(scan.patient_id, scan.scan_type)) ||
      null
    const stage = classifyReportStage(scan, linkedReport, uniqueVisitsMap)
    const stName = String(scan.scan_type || 'Other').trim() || 'Other'
    if (!reportByScanTypeMap.has(stName)) {
      reportByScanTypeMap.set(stName, { name: stName, finalized: 0, completed: 0, inProgress: 0, pending: 0, total: 0 })
    }
    const stEntry = reportByScanTypeMap.get(stName)
    if (stage === 'Finalized' || stage === 'Dispatched') {
      stEntry.finalized += 1
      stEntry.total += 1
    } else if (stage === 'Completed') {
      stEntry.completed += 1
      stEntry.total += 1
    } else if (stage === 'In Progress') {
      stEntry.inProgress += 1
      stEntry.total += 1
    } else if (stage === 'Pending Report') {
      stEntry.pending += 1
      stEntry.total += 1
    }

    const rDate = getRecordDate(linkedReport, ['updated_at', 'created_at']) || getRecordDate(scan, ['completed_at', 'scan_date', 'created_at'])
    if (rDate && stage !== 'Scan Incomplete') {
      const b = bucketKeyAndLabel(rDate, granularity)
      if (b) {
        if (!reportBucketMap.has(b.key)) {
          reportBucketMap.set(b.key, {
            bucket: b.key,
            label: b.label,
            finalized: 0,
            completed: 0,
            inProgress: 0,
            pending: 0,
            total: 0,
          })
        }
        const entry = reportBucketMap.get(b.key)
        if (stage === 'Finalized' || stage === 'Dispatched') entry.finalized += 1
        else if (stage === 'Completed') entry.completed += 1
        else if (stage === 'In Progress') entry.inProgress += 1
        else if (stage === 'Pending Report') entry.pending += 1
        entry.total += 1
      }
    }

    const diagText = String(scan.diagnosis || linkedReport?.conclusion || scan.conclusion || '').trim()
    if (diagText && !diagText.startsWith('{')) {
      diagnosisCounts.set(diagText, (diagnosisCounts.get(diagText) || 0) + 1)
    }

    // Include row if a persisted clinical_report exists OR scan entered report/completed stage
    if (linkedReport || stage !== 'Scan Incomplete') {
      const p = patientMap.get(String(scan.patient_id))
      const patientName = p
        ? [p.salutation, p.first_name, p.last_name].filter(Boolean).join(' ').trim()
        : `Patient #${scan.patient_id}`
      const attribution = [
        scan.signedByLeft,
        scan.signedByRight,
        scan.reviewedBy,
        scan.primaryConsultant,
      ]
        .map((x) => String(x || '').trim())
        .find(Boolean) || ''

      reportRows.push({
        id: linkedReport ? `cr-${linkedReport.id}` : `scan-${scan.id}`,
        patientCode: p?.patient_id || scan.patient_display_id || '—',
        patientName,
        scanType: stName,
        reportStatus: stage,
        source: linkedReport ? 'Clinical Report' : 'Scan Workflow',
        reportDate: linkedReport?.updated_at || linkedReport?.created_at || scan.completed_at || scan.scan_date || scan.created_at || '',
        doctor: attribution,
        diagnosis: diagText && !diagText.startsWith('{') ? diagText : '',
      })
    }
  })

  reportRows.sort((a, b) => new Date(b.reportDate || 0).getTime() - new Date(a.reportDate || 0).getTime())

  const clinicalReportsAnalytics = {
    totalPersistedReports: periodClinicalReportRecords.length,
    totalActionableStudies: totalReportActionable,
    completedCount: reportStages.Completed,
    finalizedCount: reportStages.Finalized,
    dispatchedCount: reportStages.Dispatched,
    inProgressCount: reportStages['In Progress'],
    pendingCount: reportStages['Pending Report'],
    normalVsAbnormal: [
      { name: 'Normal', count: normalStudiesCount, color: '#52a384' },
      { name: 'Abnormal', count: abnormalCount, color: '#147a57' },
    ],
    reportTrends: Array.from(reportBucketMap.values()).sort((a, b) => a.bucket.localeCompare(b.bucket)),
    reportByScanType: Array.from(reportByScanTypeMap.values()),
    topDiagnoses: Array.from(diagnosisCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    rows: reportRows,
  }

  const consultations = {
    summary: {
      totalConsultations: periodConsultVisits.length,
      consultationOnly: consultationOnlyCount,
      combinedCount,
      echoOnlyCount,
      completedCount: consultCompletedCount,
      pendingCount: consultPendingCount,
      cancelledCount: consultCancelledCount,
      noShowCount: consultNoShowCount,
      draftCount: consultDraftCount,
      todaysConsultations,
      upcomingConsultations,
      allTimeCount: consultVisitsAll.length,
      delta: hasComparison
        ? computePeriodDelta(periodConsultVisits.length, prevConsultVisits.length)
        : null,
    },
    trends: Array.from(consultBucketMap.values()).sort((a, b) => a.bucket.localeCompare(b.bucket)),
    statusDistribution: Array.from(consultStatusCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    typeDistribution: Array.from(consultTypeCounts.entries())
      .map(([name, count]) => ({
        name,
        count,
        percent: periodConsultVisits.length > 0
          ? Number(((count / periodConsultVisits.length) * 100).toFixed(1))
          : 0,
      }))
      .sort((a, b) => b.count - a.count),
    doctorWorkload: Array.from(doctorWorkloadCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    rows: consultRows,
  }

  return {
    bounds,
    hasComparison,
    summary: {
      newPatients: periodPatients.length,
      totalScans: periodScans.length,
      totalVisits: periodVisits.length,
      appointmentCompletionRate,
      reportCompletionRate,
      reportCompletedTotal: totalReportDone,
      reportPendingCount: reportStages['Pending Report'],
      reportInProgressCount: reportStages['In Progress'],
      reportFinalizedCount: reportStages.Finalized,
      reportDispatchedCount: reportStages.Dispatched,
      abnormalCount,
      abnormalRate: periodScans.length > 0
        ? Number(((abnormalCount / periodScans.length) * 100).toFixed(1))
        : null,
      convertedFromPending: convertedCount,
      avgScanToCompletionHours: turnaroundCount > 0
        ? Number((turnaroundHoursSum / turnaroundCount).toFixed(1))
        : null,
      deltas: {
        patients: hasComparison ? computePeriodDelta(periodPatients.length, prevPatients.length) : null,
        scans: hasComparison ? computePeriodDelta(periodScans.length, prevScans.length) : null,
        visits: hasComparison ? computePeriodDelta(periodVisits.length, prevVisits.length) : null,
      },
    },
    scanTypeDistribution,
    workflowDistribution,
    reportStatusBreakdown,
    appointmentStatusDistribution,
    clinicalFlags,
    genderDistribution,
    ageDistribution,
    topLocations,
    topReferrals,
    trends,
    consultations,
    clinicalReportsAnalytics,
    hasAnyData: periodPatients.length > 0 || periodVisits.length > 0 || periodScans.length > 0,
  }
}
