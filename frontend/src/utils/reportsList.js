/**
 * Pure helpers for building combined Echo + Consultation report rows
 * on the Reports page without duplicating converted visits or requiring
 * fake scan records for consultation-only appointments.
 */

export const SCAN_COMPLETED_AND_LATER_STATUSES = new Set([
  'Scan completed',
  'Report in progress',
  'Waiting for Doctor Sign',
  'Report completed',
  'Report finalized',
  'Report dispatch',
])

export function isConsultationAppointment(visit) {
  if (!visit) return false
  const apptType = String(visit.appointment_type || '').trim().toLowerCase()
  const scanType = String(visit.scan_type || '').trim().toLowerCase()
  const visitType = String(visit.visit_type || '').trim().toLowerCase()

  if (apptType === 'both' || apptType.includes('consultation')) return true
  if (scanType.includes('consultation')) return true
  if (visitType.includes('consultation')) return true
  return false
}

export function normalizeReportStatus(rawStatus) {
  const norm = String(rawStatus || '').trim().toLowerCase()
  if (norm === 'report dispatch' || norm === 'report dispatched') return 'Report dispatch'
  if (norm === 'report finalized') return 'Report finalized'
  if (norm === 'report completed' || norm === 'completed') return 'Report completed'
  if (
    norm === 'pending sign-off' ||
    norm === 'pending signoff' ||
    norm === 'waiting for doctor sign' ||
    norm === 'waiting for signature' ||
    norm === 'pending'
  ) {
    return 'Waiting for Doctor Sign'
  }
  if (norm === 'report in progress') return 'Report in progress'
  if (norm === 'in progress' || norm === 'in-progress') return 'Report in progress'
  if (norm === 'scan completed') return 'Scan completed'
  if (norm === 'scan pending') return 'Scan pending'
  if (norm === 'scan in progress') return 'Scan In Progress'
  if (norm === 'scan not started' || norm === 'not started' || norm === 'scheduled') return 'Scan not started'
  return 'Draft'
}

export function normalizeConsultationStatus(rawStatus) {
  const str = String(rawStatus || '').trim()
  const norm = str.toLowerCase()
  if (norm === 'report dispatch' || norm === 'report dispatched') return 'Report dispatch'
  if (norm === 'report finalized') return 'Report finalized'
  if (norm === 'report completed') return 'Report completed'
  if (norm === 'consultation completed') return 'Consultation Completed'
  if (norm === 'completed') return 'Completed'
  if (norm === 'consultation in progress' || norm === 'in progress' || norm === 'in-progress') return 'In Progress'
  if (!norm || norm === 'not started' || norm === 'scheduled' || norm === 'scan not started') return 'Not Started'
  return str
}

export function isReportPrintableStatus(status) {
  return (
    status === 'Report completed' ||
    status === 'Report finalized' ||
    status === 'Report dispatch' ||
    status === 'Consultation Completed' ||
    status === 'Completed'
  )
}

export function isConsultationReportCompleted(status) {
  return (
    status === 'Report completed' ||
    status === 'Report finalized' ||
    status === 'Report dispatch' ||
    status === 'Consultation Completed' ||
    status === 'Completed'
  )
}

export function getReportPrintEligibility({
  isConsultation = false,
  status = '',
  isFinalized = false,
  hasSavedContent = true,
} = {}) {
  const norm = String(status || '').trim().toLowerCase()
  const finalized = Boolean(
    isFinalized === true ||
    isFinalized === 1 ||
    norm === 'report finalized' ||
    norm === 'report finalised' ||
    norm === 'report dispatch' ||
    norm === 'report dispatched'
  )

  if (isConsultation) {
    if (!hasSavedContent) {
      return {
        canPrint: false,
        label: 'Open',
        reason: 'Incomplete consultation details — record and finalize the consultation report before printing.',
        state: 'incomplete',
      }
    }
    if (finalized) {
      return {
        canPrint: true,
        label: 'Print',
        reason: 'Open finalized consultation report preview to print.',
        state: 'finalized',
      }
    }
    if (norm === 'consultation completed' || norm === 'completed' || norm === 'report completed') {
      return {
        canPrint: false,
        label: 'Pending Finalization',
        reason: 'Consultation completed, but the consultation report is not finalized yet.',
        state: 'pending_finalization',
      }
    }
    return {
      canPrint: false,
      label: 'Print',
      reason: `Printing is disabled while status is "${status || 'Not Started'}". Finalize the consultation report to enable printing.`,
      state: 'in_progress',
    }
  }

  // Echo report (Adult / Pediatric / Fetal Echo)
  if (finalized) {
    return {
      canPrint: true,
      label: 'Print',
      reason: 'Open finalized Echo report preview to print.',
      state: 'finalized',
    }
  }
  if (norm === 'report completed' || norm === 'completed') {
    return {
      canPrint: false,
      label: 'Pending Finalization',
      reason: 'Report completed, but not finalized yet. Finalize the report to enable printing.',
      state: 'pending_finalization',
    }
  }
  return {
    canPrint: false,
    label: 'Print',
    reason: `Printing is disabled while status is "${status || 'Draft'}". Complete and finalize the report to enable printing.`,
    state: 'in_progress',
  }
}

export function parseConsultationFindings(report) {
  if (!report) return {}
  let parsed = {}
  if (typeof report.findings === 'string' && report.findings.trim().startsWith('{')) {
    try {
      parsed = JSON.parse(report.findings) || {}
    } catch {
      parsed = {}
    }
  } else if (report.findings && typeof report.findings === 'object') {
    parsed = { ...report.findings }
  }
  if (report.data && typeof report.data === 'object') {
    parsed = { ...parsed, ...report.data }
  }
  return parsed
}

export function extractConsultationDetails(report) {
  const parsed = parseConsultationFindings(report)
  const clean = (v) => String(v || '').trim()
  const details = {
    chiefComplaints: clean(parsed.chiefComplaints),
    historyOfPresentIllness: clean(parsed.historyOfPresentIllness),
    clinicalFindings: clean(parsed.clinicalFindings),
    diagnosis: clean(parsed.diagnosis || report?.diagnosis || report?.conclusion),
    prescription: clean(parsed.prescription),
    adviceAndFollowUp: clean(parsed.adviceAndFollowUp),
    doctorNotes: clean(parsed.doctorNotes),
    consultantDoctor: clean(parsed.consultantDoctor),
  }
  const hasSavedContent = Boolean(
    details.chiefComplaints ||
    details.historyOfPresentIllness ||
    details.clinicalFindings ||
    details.diagnosis ||
    details.prescription ||
    details.adviceAndFollowUp ||
    details.doctorNotes
  )

  const summaryParts = []
  if (details.diagnosis) summaryParts.push(`Diagnosis: ${details.diagnosis}`)
  if (details.chiefComplaints) summaryParts.push(`Complaints: ${details.chiefComplaints}`)
  if (details.clinicalFindings) summaryParts.push(`Findings: ${details.clinicalFindings}`)
  if (details.adviceAndFollowUp) summaryParts.push(`Follow-up: ${details.adviceAndFollowUp}`)
  if (details.prescription) summaryParts.push(`Rx: ${details.prescription}`)
  if (details.doctorNotes) summaryParts.push(details.doctorNotes)

  return {
    details,
    hasSavedContent,
    summary: summaryParts.join(' · '),
    visitId: report?.visit_id ?? parsed.visitId ?? null,
    isFinalized: Boolean(
      report?.is_finalized === 1 ||
      report?.is_finalized === true ||
      parsed.isFinalized === true ||
      parsed.finalized === true
    ),
  }
}

export function getActiveNonDraftVisits(visits = []) {
  const list = Array.isArray(visits) ? visits : []
  const supersededIds = new Set(
    list
      .map((v) => v?.source_visit_id)
      .filter((id) => id !== null && id !== undefined && id !== '')
      .map(String)
  )

  return list.filter((v) => {
    if (!v || v.id === null || v.id === undefined) return false
    if (supersededIds.has(String(v.id))) return false
    if (v.is_draft === 1 || v.is_draft === true) return false
    const status = String(v.appointment_status || '').trim().toLowerCase()
    if (status === 'cancelled' || status === 'canceled' || status === 'draft') return false
    return true
  })
}

export function extractConsultantDoctor(visit) {
  const direct = String(visit?.consultant_doctor || '').trim()
  if (direct) return direct
  const notes = String(visit?.notes || '')
  const match = notes.match(/Consultant:\s*([^|]+)/i)
  return match ? match[1].trim() : ''
}

/**
 * Build deduplicated Consultation entries from active visits and any
 * existing consultation clinical_reports.
 *
 * - Never creates fake scans, clinical reports, or fabricated findings.
 * - Includes consultation-only and combined ("Both") visits even before completion.
 * - Matches reports by exact visit_id (including findings.visitId fallback).
 * - Deduplicates converted visits via `source_visit_id`.
 */
export function buildConsultationReportRows({ visits = [], clinicalReports = [] } = {}) {
  const activeVisits = getActiveNonDraftVisits(visits)
  const consultReports = (Array.isArray(clinicalReports) ? clinicalReports : [])
    .filter((cr) => String(cr?.scan_type || '').toLowerCase().includes('consultation'))
    .map((cr) => ({ cr, extracted: extractConsultationDetails(cr) }))
  const matchedReportIds = new Set()

  const findMatchingReport = (visit) => {
    const visitIdStr = String(visit.id)
    const exact = consultReports.find(
      ({ cr, extracted }) =>
        String(cr.patient_id) === String(visit.patient_id) &&
        extracted.visitId !== null &&
        extracted.visitId !== undefined &&
        extracted.visitId !== '' &&
        String(extracted.visitId) === visitIdStr
    )
    if (exact) return exact
    return (
      consultReports.find(
        ({ cr, extracted }) =>
          !matchedReportIds.has(String(cr.id)) &&
          String(cr.patient_id) === String(visit.patient_id) &&
          (extracted.visitId === null || extracted.visitId === undefined || extracted.visitId === '')
      ) || null
    )
  }

  const visitRows = activeVisits
    .filter((visit) => isConsultationAppointment(visit))
    .map((visit) => {
      const matched = findMatchingReport(visit)
      const matchedReport = matched?.cr || null
      const extracted = matched?.extracted || extractConsultationDetails(null)
      if (matchedReport?.id !== undefined && matchedReport?.id !== null) {
        matchedReportIds.add(String(matchedReport.id))
      }

      const rawStatus = matchedReport?.status || (extracted.isFinalized ? 'Report finalized' : visit.appointment_status)
      const displayStatus = normalizeConsultationStatus(rawStatus)
      const consultantDoctor = extracted.details.consultantDoctor || extractConsultantDoctor(visit)
      const isFinalized = Boolean(extracted.isFinalized || displayStatus === 'Report finalized')
      const hasSavedContent = extracted.hasSavedContent
      const printEligibility = getReportPrintEligibility({
        isConsultation: true,
        status: displayStatus,
        isFinalized,
        hasSavedContent,
      })
      const isPrintable = printEligibility.canPrint

      return {
        id: `consult-visit-${visit.id}`,
        report_id: matchedReport?.id || null,
        patient_id: visit.patient_id,
        visit_id: visit.id,
        scan_type: 'Consultation',
        appointment_type: visit.appointment_type || 'Doctor Consultation',
        consultant_doctor: consultantDoctor,
        status: displayStatus,
        diagnosis: extracted.details.diagnosis,
        impression: extracted.summary,
        consultationDetails: extracted.details,
        hasSavedContent,
        isPrintable,
        findings: matchedReport?.findings || null,
        is_finalized: isFinalized,
        print_options_confirmed: isPrintable,
        created_at: visit.visit_date || matchedReport?.updated_at || matchedReport?.created_at || visit.created_at,
        visit_date: visit.visit_date || null,
        isConsultationReport: true,
        hasClinicalReport: Boolean(matchedReport),
      }
    })

  // Keep any standalone finalized/completed consultation clinical_reports not matched to an active visit
  const orphanReportRows = consultReports
    .filter(({ cr }) => !matchedReportIds.has(String(cr.id)))
    .filter(({ cr, extracted }) => {
      const statusNorm = normalizeReportStatus(cr.status || (extracted.isFinalized ? 'Report finalized' : 'Draft'))
      return statusNorm === 'Report finalized' || statusNorm === 'Report completed' || statusNorm === 'Report dispatch'
    })
    .map(({ cr, extracted }) => {
      const displayStatus = normalizeConsultationStatus(cr.status || (extracted.isFinalized ? 'Report finalized' : 'Report completed'))
      const printEligibility = getReportPrintEligibility({
        isConsultation: true,
        status: displayStatus,
        isFinalized: extracted.isFinalized,
        hasSavedContent: extracted.hasSavedContent,
      })
      const isPrintable = printEligibility.canPrint
      return {
        id: `consult-report-${cr.id}`,
        report_id: cr.id,
        patient_id: cr.patient_id,
        visit_id: extracted.visitId || '',
        scan_type: 'Consultation',
        appointment_type: 'Doctor Consultation',
        consultant_doctor: extracted.details.consultantDoctor,
        status: displayStatus,
        diagnosis: extracted.details.diagnosis,
        impression: extracted.summary,
        consultationDetails: extracted.details,
        hasSavedContent: extracted.hasSavedContent,
        isPrintable,
        findings: cr.findings,
        is_finalized: extracted.isFinalized,
        print_options_confirmed: isPrintable,
        created_at: cr.updated_at || cr.created_at,
        visit_date: null,
        isConsultationReport: true,
        hasClinicalReport: true,
      }
    })

  return [...visitRows, ...orphanReportRows]
}

/**
 * Unify Echo and Consultation entries that share the exact same
 * (patient_id, visit_id) pair into a single presentation row WITHOUT
 * modifying, merging, or deleting any underlying records.
 *
 * - Different visits for the same patient ALWAYS stay separate rows.
 * - Rows missing a visit_id ALWAYS stay separate rows.
 * - Echo-only and Consultation-only visits keep their single-row shape.
 * - Echo and Consultation finalization states remain strictly independent.
 */
export function groupReportsByPatientVisit({
  echoRows = [],
  consultationRows = [],
  getEchoStatus = (scan) => normalizeReportStatus(scan?.status || 'Draft'),
  getEchoFinalized = (scan) => Boolean(scan?.is_finalized === 1 || scan?.is_finalized === true),
} = {}) {
  const result = []
  const echoByPatientVisit = new Map()
  const matchedEchoIndices = new Set()

  echoRows.forEach((scan, idx) => {
    const hasVisit = scan?.visit_id !== null && scan?.visit_id !== undefined && String(scan.visit_id).trim() !== ''
    if (!hasVisit) return
    const key = `${String(scan.patient_id)}::${String(scan.visit_id)}`
    if (!echoByPatientVisit.has(key)) {
      echoByPatientVisit.set(key, [])
    }
    echoByPatientVisit.get(key).push({ scan, idx })
  })

  const matchedConsultIndices = new Set()

  consultationRows.forEach((consult, cIdx) => {
    const hasVisit = consult?.visit_id !== null && consult?.visit_id !== undefined && String(consult.visit_id).trim() !== ''
    if (!hasVisit) return
    const key = `${String(consult.patient_id)}::${String(consult.visit_id)}`
    const matchingEchoes = echoByPatientVisit.get(key)
    if (!matchingEchoes || matchingEchoes.length === 0) return

    const { scan, idx: eIdx } = matchingEchoes[0]
    matchedEchoIndices.add(eIdx)
    matchedConsultIndices.add(cIdx)

    const echoStatus = getEchoStatus(scan)
    const echoFinalized = getEchoFinalized(scan)
    const consultStatus = consult.status || 'Not Started'
    const consultFinalized = Boolean(consult.is_finalized)
    const studyLabel = scan.scan_type || 'Adult Echo'

    const echoDisplayStatus = echoFinalized ? 'Finalized' : echoStatus
    const consultDisplayStatus = consultFinalized ? 'Finalized' : consultStatus

    const echoPrintEligibility = getReportPrintEligibility({
      isConsultation: false,
      status: echoStatus,
      isFinalized: echoFinalized,
      hasSavedContent: true,
    })
    const consultPrintEligibility = getReportPrintEligibility({
      isConsultation: true,
      status: consultStatus,
      isFinalized: consultFinalized,
      hasSavedContent: Boolean(consult.hasSavedContent),
    })

    result.push({
      id: `combined-${scan.patient_id}-${scan.visit_id}`,
      patient_id: scan.patient_id,
      visit_id: scan.visit_id,
      scan_type: `${studyLabel} / Consultation`,
      echo_scan_type: studyLabel,
      consultant_doctor: consult.consultant_doctor || '',
      created_at: scan.created_at || consult.created_at,
      visit_date: consult.visit_date || scan.visit_date || null,
      diagnosis: scan.diagnosis || scan.impression || '',
      impression: consult.impression || '',
      isCombinedRow: true,
      isConsultationReport: false,
      echoRecord: scan,
      consultationRecord: consult,
      echoStatus,
      echoDisplayStatus,
      echoFinalized,
      echoPrintEligibility,
      consultationStatus: consultStatus,
      consultationDisplayStatus: consultDisplayStatus,
      consultationFinalized: consultFinalized,
      consultPrintEligibility,
      status: `Scan: ${echoDisplayStatus} | Consultation: ${consultDisplayStatus}`,
      is_finalized: echoFinalized && consultFinalized,
      allFinalized: echoFinalized && consultFinalized,
    })
  })

  echoRows.forEach((scan, idx) => {
    if (!matchedEchoIndices.has(idx)) {
      result.push(scan)
    }
  })

  consultationRows.forEach((consult, idx) => {
    if (!matchedConsultIndices.has(idx)) {
      result.push(consult)
    }
  })

  return result
}
