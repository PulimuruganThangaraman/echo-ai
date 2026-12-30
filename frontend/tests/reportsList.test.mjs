import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildConsultationReportRows,
  getActiveNonDraftVisits,
  getReportPrintEligibility,
  groupReportsByPatientVisit,
  isConsultationAppointment,
  isConsultationReportCompleted,
} from '../src/utils/reportsList.js'

const LIVE_VISITS_FIXTURE = [
  { id: 1, patient_id: 1, visit_date: '2026-12-31T08:30', visit_type: 'Adult Echo, Doctor Consultation', scan_type: 'Adult Echo, Doctor Consultation', appointment_type: 'Both', appointment_status: 'Not Started', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: null },
  { id: 2, patient_id: 1, visit_date: '2026-12-31T08:30', visit_type: 'Adult Echo, Doctor Consultation', scan_type: 'Adult Echo, Doctor Consultation', appointment_type: 'Both', appointment_status: 'Not Started', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: 1 },
  { id: 3, patient_id: 2, visit_date: '2026-12-31T09:00', visit_type: 'Adult Echo', scan_type: 'Adult Echo', appointment_type: 'Echo Scan', appointment_status: 'Not Started', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: null },
  { id: 4, patient_id: 2, visit_date: '2026-12-31T09:00', visit_type: 'Adult Echo', scan_type: 'Adult Echo', appointment_type: 'Echo Scan', appointment_status: 'Not Started', consultant_doctor: '', is_draft: 0, source_visit_id: 3 },
  { id: 5, patient_id: 3, visit_date: '2026-12-31T10:00', visit_type: 'Doctor Consultation', scan_type: 'Doctor Consultation', appointment_type: 'Doctor Consultation', appointment_status: 'Not Started', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: null },
  { id: 6, patient_id: 3, visit_date: '2026-12-31T10:00', visit_type: 'Doctor Consultation', scan_type: 'Doctor Consultation', appointment_type: 'Doctor Consultation', appointment_status: 'Not Started', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: 5 },
  { id: 7, patient_id: 4, visit_date: '2026-12-30T22:15', visit_type: 'Adult Echo, Doctor Consultation', scan_type: 'Adult Echo, Doctor Consultation', appointment_type: 'Both', appointment_status: 'Not Started', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: null },
  { id: 8, patient_id: 4, visit_date: '2026-12-30T22:30', visit_type: 'Adult Echo, Doctor Consultation', scan_type: 'Adult Echo, Doctor Consultation', appointment_type: 'Both', appointment_status: 'Completed', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: 7 },
  { id: 11, patient_id: 6, visit_date: '2026-12-30T22:45', visit_type: 'Adult Echo', scan_type: 'Adult Echo', appointment_type: 'Echo Scan', appointment_status: 'Consultation Completed', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: null },
  { id: 12, patient_id: 6, visit_date: '2026-12-30T22:45', visit_type: 'Doctor Consultation', scan_type: 'Doctor Consultation', appointment_type: 'Doctor Consultation', appointment_status: 'Consultation Completed', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: 11 },
  { id: 13, patient_id: 7, visit_date: '2026-12-30T23:15', visit_type: 'Doctor Consultation', scan_type: 'Doctor Consultation', appointment_type: 'Doctor Consultation', appointment_status: 'Consultation Completed', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: null },
  { id: 14, patient_id: 7, visit_date: '2026-12-30T23:15', visit_type: 'Doctor Consultation', scan_type: 'Doctor Consultation', appointment_type: 'Doctor Consultation', appointment_status: 'Consultation Completed', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: 13 },
  { id: 15, patient_id: 8, visit_date: '2026-12-30T23:00', visit_type: 'Doctor Consultation', scan_type: 'Doctor Consultation', appointment_type: 'Doctor Consultation', appointment_status: 'Consultation Completed', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: null },
  { id: 16, patient_id: 8, visit_date: '2026-12-30T23:00', visit_type: 'Doctor Consultation', scan_type: 'Doctor Consultation', appointment_type: 'Doctor Consultation', appointment_status: 'Consultation Completed', consultant_doctor: 'Dr. Shanthi', is_draft: 0, source_visit_id: 15 },
]

test('deduplicates converted visits using source_visit_id and ignores cancelled/draft visits', () => {
  const active = getActiveNonDraftVisits([
    ...LIVE_VISITS_FIXTURE,
    { id: 99, patient_id: 9, scan_type: 'Doctor Consultation', appointment_type: 'Doctor Consultation', appointment_status: 'Cancelled', is_draft: 0 },
    { id: 100, patient_id: 10, scan_type: 'Doctor Consultation', appointment_type: 'Doctor Consultation', appointment_status: 'Draft', is_draft: 1 },
  ])
  assert.deepEqual(
    active.map((v) => v.id),
    [2, 4, 6, 8, 12, 14, 16]
  )
})

test('echo-only visits are excluded from consultation rows while consultation-only and combined visits are included', () => {
  assert.equal(isConsultationAppointment(LIVE_VISITS_FIXTURE[3]), false) // visit 4: Adult Echo only
  assert.equal(isConsultationAppointment(LIVE_VISITS_FIXTURE[5]), true)  // visit 6: Doctor Consultation only
  assert.equal(isConsultationAppointment(LIVE_VISITS_FIXTURE[1]), true)  // visit 2: Both

  const rows = buildConsultationReportRows({
    visits: LIVE_VISITS_FIXTURE,
    clinicalReports: [
      { id: 1, patient_id: 4, scan_id: 3, scan_type: 'Adult Echo', status: 'Completed' },
    ],
  })

  assert.equal(rows.length, 6)
  assert.deepEqual(
    rows.map((r) => r.visit_id),
    [2, 6, 8, 12, 14, 16]
  )
  assert.equal(rows.every((r) => r.scan_type === 'Consultation'), true)
  assert.equal(rows.every((r) => r.isConsultationReport === true), true)
  assert.equal(rows.every((r) => r.hasClinicalReport === false), true)
  assert.equal(rows.find((r) => r.visit_id === 2)?.status, 'Not Started')
  assert.equal(rows.find((r) => r.visit_id === 6)?.status, 'Not Started')
  assert.equal(rows.find((r) => r.visit_id === 8)?.status, 'Completed')
  assert.equal(rows.find((r) => r.visit_id === 12)?.status, 'Consultation Completed')
  assert.equal(isConsultationReportCompleted(rows.find((r) => r.visit_id === 12)?.status), true)
  assert.equal(isConsultationReportCompleted(rows.find((r) => r.visit_id === 6)?.status), false)
})

test('merges an existing consultation clinical report into its matching visit without duplicating rows', () => {
  const rows = buildConsultationReportRows({
    visits: [
      {
        id: 6,
        patient_id: 3,
        visit_date: '2026-12-31T10:00',
        scan_type: 'Doctor Consultation',
        appointment_type: 'Doctor Consultation',
        appointment_status: 'Not Started',
        consultant_doctor: 'Dr. Shanthi',
      },
    ],
    clinicalReports: [
      {
        id: 42,
        patient_id: 3,
        visit_id: 6,
        scan_type: 'Doctor Consultation',
        status: 'Report finalized',
        diagnosis: 'Follow-up advised',
        is_finalized: 1,
      },
    ],
  })

  assert.equal(rows.length, 1)
  assert.equal(rows[0].report_id, 42)
  assert.equal(rows[0].status, 'Report finalized')
  assert.equal(rows[0].diagnosis, 'Follow-up advised')
  assert.equal(rows[0].is_finalized, true)
  assert.equal(rows[0].hasClinicalReport, true)
  assert.equal(rows[0].hasSavedContent, true)
  assert.equal(rows[0].isPrintable, true)
})

test('extracts saved consultation findings JSON and matches via findings.visitId when scan_id is null', () => {
  const visits = [
    {
      id: 18,
      patient_id: 9,
      visit_date: '2026-12-30T23:30',
      appointment_type: 'Both',
      scan_type: 'Adult Echo, Doctor Consultation',
      appointment_status: 'Consultation Completed',
      consultant_doctor: 'Dr. Shanthi',
      source_visit_id: 17,
    },
  ]

  // Before consultation details are saved: not printable, no fabricated summary
  const emptyRows = buildConsultationReportRows({ visits, clinicalReports: [] })
  assert.equal(emptyRows.length, 1)
  assert.equal(emptyRows[0].hasSavedContent, false)
  assert.equal(emptyRows[0].isPrintable, false)
  assert.equal(emptyRows[0].impression, '')

  // After consultation details are saved inside clinical_reports.findings JSON
  const savedRows = buildConsultationReportRows({
    visits,
    clinicalReports: [
      {
        id: 99,
        patient_id: 9,
        scan_id: null,
        visit_id: null,
        scan_type: 'Doctor Consultation',
        status: 'Report finalized',
        findings: JSON.stringify({
          visitId: 18,
          chiefComplaints: 'Palpitations for 2 weeks',
          clinicalFindings: 'Normal S1 S2, no murmur',
          diagnosis: 'Benign sinus tachycardia',
          prescription: 'Hydration & rest',
          adviceAndFollowUp: 'Review in 4 weeks',
          isFinalized: true,
        }),
      },
    ],
  })

  assert.equal(savedRows.length, 1)
  assert.equal(savedRows[0].report_id, 99)
  assert.equal(savedRows[0].hasSavedContent, true)
  assert.equal(savedRows[0].isPrintable, true)
  assert.equal(savedRows[0].diagnosis, 'Benign sinus tachycardia')
  assert.match(savedRows[0].impression, /Diagnosis: Benign sinus tachycardia/)
  assert.match(savedRows[0].impression, /Complaints: Palpitations for 2 weeks/)
  assert.match(savedRows[0].impression, /Follow-up: Review in 4 weeks/)
})

test('getReportPrintEligibility enforces strict finalization-based printing for Echo and Consultation reports', () => {
  // Echo: finalized -> printable
  assert.deepEqual(
    getReportPrintEligibility({ isConsultation: false, status: 'Report finalized', isFinalized: true }).canPrint,
    true
  )
  // Echo: completed but NOT finalized -> disabled, label Pending Finalization
  const echoCompleted = getReportPrintEligibility({ isConsultation: false, status: 'Report completed', isFinalized: false })
  assert.equal(echoCompleted.canPrint, false)
  assert.equal(echoCompleted.label, 'Pending Finalization')

  // Echo: in progress -> disabled
  const echoInProgress = getReportPrintEligibility({ isConsultation: false, status: 'Report in progress', isFinalized: false })
  assert.equal(echoInProgress.canPrint, false)

  // Consultation: finalized with saved details -> printable
  assert.equal(
    getReportPrintEligibility({ isConsultation: true, status: 'Report finalized', isFinalized: true, hasSavedContent: true }).canPrint,
    true
  )
  // Consultation: completed with saved details but NOT finalized -> disabled, Pending Finalization
  const consultCompleted = getReportPrintEligibility({
    isConsultation: true,
    status: 'Consultation Completed',
    isFinalized: false,
    hasSavedContent: true,
  })
  assert.equal(consultCompleted.canPrint, false)
  assert.equal(consultCompleted.label, 'Pending Finalization')

  // Consultation: incomplete details -> never printable even if status says Completed or Finalized
  const consultIncomplete = getReportPrintEligibility({
    isConsultation: true,
    status: 'Consultation Completed',
    isFinalized: false,
    hasSavedContent: false,
  })
  assert.equal(consultIncomplete.canPrint, false)
  assert.equal(consultIncomplete.state, 'incomplete')
})

test('groupReportsByPatientVisit combines same (patient_id, visit_id) for TM000010 and keeps different visits separate', () => {
  const echoRows = [
    { id: 7, patient_id: 10, visit_id: 20, scan_type: 'Adult Echo', status: 'In Progress', is_finalized: 0 },
    { id: 2, patient_id: 2, visit_id: 4, scan_type: 'Adult Echo', status: 'Scan completed', is_finalized: 0 },
    // Same patient (10), DIFFERENT visit (25) — must NOT merge with visit 20
    { id: 9, patient_id: 10, visit_id: 25, scan_type: 'Adult Echo', status: 'Report finalized', is_finalized: 1 },
  ]
  const consultationRows = [
    {
      id: 'consult-visit-20',
      patient_id: 10,
      visit_id: 20,
      scan_type: 'Consultation',
      consultant_doctor: 'Dr. Shanthi',
      status: 'Consultation Completed',
      hasSavedContent: false,
      is_finalized: false,
      isConsultationReport: true,
    },
    {
      id: 'consult-visit-6',
      patient_id: 3,
      visit_id: 6,
      scan_type: 'Consultation',
      status: 'Not Started',
      hasSavedContent: false,
      is_finalized: false,
      isConsultationReport: true,
    },
  ]

  const grouped = groupReportsByPatientVisit({
    echoRows,
    consultationRows,
    getEchoStatus: (s) => s.status,
    getEchoFinalized: (s) => Boolean(s.is_finalized),
  })

  // 1 combined (patient 10, visit 20) + 1 echo (patient 2, visit 4) + 1 echo (patient 10, visit 25) + 1 consult (patient 3, visit 6)
  assert.equal(grouped.length, 4)

  const combined = grouped.find((r) => r.isCombinedRow)
  assert.ok(combined)
  assert.equal(combined.patient_id, 10)
  assert.equal(combined.visit_id, 20)
  assert.equal(combined.scan_type, 'Adult Echo / Consultation')
  assert.equal(combined.echoFinalized, false)
  assert.equal(combined.consultationFinalized, false)
  assert.equal(combined.allFinalized, false)
  assert.equal(combined.echoPrintEligibility.canPrint, false)
  assert.equal(combined.consultPrintEligibility.canPrint, false)

  // Separate visit for patient 10 stays unmerged
  const otherVisit = grouped.find((r) => r.patient_id === 10 && r.visit_id === 25)
  assert.ok(otherVisit)
  assert.equal(Boolean(otherVisit.isCombinedRow), false)

  // Single Echo-only and Consultation-only rows stay intact
  assert.equal(Boolean(grouped.find((r) => r.patient_id === 2 && r.visit_id === 4)?.isCombinedRow), false)
  assert.equal(Boolean(grouped.find((r) => r.patient_id === 3 && r.visit_id === 6)?.isCombinedRow), false)
})
