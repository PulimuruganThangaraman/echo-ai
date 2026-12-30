import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyVisitCategory,
  computeAnalyticsDataset,
  computePeriodDelta,
  getDateRangeBounds,
} from '../src/utils/analyticsStats.js'

const NOW = new Date('2026-12-30T15:00:00+05:30').getTime()

test('computePeriodDelta avoids NaN and Infinity when previous is zero', () => {
  const result = computePeriodDelta(5, 0)
  assert.deepEqual(result, { delta: 5, percent: null, direction: 'up' })

  const down = computePeriodDelta(2, 4)
  assert.deepEqual(down, { delta: -2, percent: -50, direction: 'down' })

  const flat = computePeriodDelta(0, 0)
  assert.deepEqual(flat, { delta: 0, percent: null, direction: 'flat' })
})

test('computeAnalyticsDataset excludes superseded visits and computes distributions accurately', () => {
  const patients = [
    { id: 1, patient_id: 'TM000001', gender: 'Female', age: 32, age_unit: 'Years', district_city: 'Chennai', registration_status: 'registered', registration_date: '2026-12-20', converted_from_pending: 1 },
    { id: 2, patient_id: 'TM000002', gender: 'Male', age: 6, age_unit: 'Months', district_city: 'Madurai', registration_status: 'registered', registration_date: '2026-12-28' },
    { id: 3, patient_id: 'PENDING', gender: 'Male', registration_status: 'pending', registration_date: '2026-12-29' },
  ]
  const visits = [
    { id: 10, patient_id: 1, visit_date: '2026-12-20T10:00', appointment_status: 'Not Started', is_draft: 0, source_visit_id: null },
    { id: 11, patient_id: 1, visit_date: '2026-12-20T10:00', appointment_status: 'Completed', is_draft: 0, source_visit_id: 10, referral_doctor: 'Dr Rao' },
    { id: 12, patient_id: 2, visit_date: '2026-12-28T11:30', appointment_status: 'Cancelled', is_draft: 0, source_visit_id: null },
  ]
  const scans = [
    { id: 100, patient_id: 1, visit_id: 10, scan_type: 'Adult Echo', scan_date: '2026-12-20T10:00', status: 'Scan not started', abnormal: 0, normal: 1 },
    { id: 101, patient_id: 1, visit_id: 11, scan_type: 'Adult Echo', scan_date: '2026-12-20T10:00', completed_at: '2026-12-20T12:00:00Z', status: 'Report finalized', abnormal: 1, normal: 0, referralDoctor: 'Dr Rao' },
    { id: 102, patient_id: 2, visit_id: 12, scan_type: 'Pediatric Echo', scan_date: '2026-12-28T11:30', status: 'Scan not started', abnormal: 0, normal: 1 },
  ]

  const dataset = computeAnalyticsDataset({
    patients,
    visits,
    scans,
    clinicalReports: [],
    preset: '30d',
    granularity: 'day',
    registeredOnly: true,
    now: NOW,
  })

  // Unregistered patient #3 excluded; superseded visit #10 & scan #100 excluded; cancelled visit #12 scan #102 excluded
  assert.equal(dataset.summary.newPatients, 2)
  assert.equal(dataset.summary.convertedFromPending, 1)
  assert.equal(dataset.summary.totalVisits, 2)
  assert.equal(dataset.summary.appointmentCompletionRate, 50)
  assert.equal(dataset.summary.totalScans, 1)
  assert.equal(dataset.summary.reportFinalizedCount, 1)
  assert.equal(dataset.summary.reportCompletionRate, 100)
  assert.equal(dataset.summary.abnormalRate, 100)
  assert.equal(dataset.topReferrals[0].name, 'Dr Rao')
  assert.equal(dataset.trends.length, 2)
})

test('computeAnalyticsDataset handles empty datasets cleanly', () => {
  const dataset = computeAnalyticsDataset({
    patients: [],
    visits: [],
    scans: [],
    clinicalReports: [],
    preset: '30d',
    now: NOW,
  })
  assert.equal(dataset.hasAnyData, false)
  assert.equal(dataset.summary.newPatients, 0)
  assert.equal(dataset.summary.totalScans, 0)
  assert.equal(dataset.summary.reportCompletionRate, null)
  assert.equal(dataset.summary.abnormalRate, null)
  assert.equal(dataset.trends.length, 0)
})

test('getDateRangeBounds returns null bounds for all-time preset', () => {
  const bounds = getDateRangeBounds('all', '', '', NOW)
  assert.equal(bounds.start, null)
  assert.equal(bounds.end, null)
  assert.equal(bounds.prevStart, null)
  assert.equal(bounds.prevEnd, null)
})

test('invalid custom date range returns zero results and invalidRange flag', () => {
  const bounds = getDateRangeBounds('custom', '2026-12-30', '2026-12-01', NOW)
  assert.equal(bounds.invalidRange, true)
  assert.equal(bounds.prevStart, null)

  const dataset = computeAnalyticsDataset({
    patients: [{ id: 1, patient_id: 'TM000001', registration_status: 'registered', registration_date: '2026-12-15' }],
    visits: [{ id: 1, patient_id: 1, visit_date: '2026-12-15T10:00', appointment_status: 'Completed', is_draft: 0 }],
    scans: [{ id: 1, patient_id: 1, visit_id: 1, scan_type: 'Adult Echo', scan_date: '2026-12-15T10:00', status: 'Scan completed' }],
    preset: 'custom',
    customFrom: '2026-12-30',
    customTo: '2026-12-01',
    now: NOW,
  })
  assert.equal(dataset.hasAnyData, false)
  assert.equal(dataset.summary.newPatients, 0)
  assert.equal(dataset.summary.totalVisits, 0)
  assert.equal(dataset.summary.totalScans, 0)
  assert.equal(dataset.consultations.summary.totalConsultations, 0)
})

test('classifyVisitCategory and consultation analytics preserve visit de-duplication invariant', () => {
  const patients = [
    { id: 1, patient_id: 'TM000001', first_name: 'Asha', registration_status: 'registered', registration_date: '2026-12-20' },
  ]
  const visits = [
    // Superseded consultation visit (should be excluded)
    { id: 1, patient_id: 1, visit_date: '2026-12-20T09:00', appointment_type: 'Doctor Consultation', consultation_type: 'Doctor Consultation', scan_type: 'Doctor Consultation', consultant_doctor: 'Dr. Shanthi', appointment_status: 'Not Started', is_draft: 0, source_visit_id: null },
    // Active consultation-only visit replacing #1
    { id: 2, patient_id: 1, visit_date: '2026-12-20T09:00', appointment_type: 'Doctor Consultation', consultation_type: 'Follow-up Visit', scan_type: 'Doctor Consultation', consultant_doctor: 'Dr. Shanthi', appointment_status: 'Completed', is_draft: 0, source_visit_id: 1 },
    // Combined (Consultation + Echo Scan) visit
    { id: 3, patient_id: 1, visit_date: '2026-12-25T11:00', appointment_type: 'Both', consultation_type: 'Doctor Consultation', scan_type: 'Adult Echo, Doctor Consultation', consultant_doctor: 'Dr. Arjun', appointment_status: 'Not Started', is_draft: 0, source_visit_id: null },
    // Echo-scan-only visit
    { id: 4, patient_id: 1, visit_date: '2026-12-28T15:00', appointment_type: 'Echo Scan', consultation_type: 'Echo Scan', scan_type: 'Pediatric Echo', consultant_doctor: 'Dr. Shanthi', appointment_status: 'Not Started', is_draft: 0, source_visit_id: null },
    // Cancelled consultation-only visit
    { id: 5, patient_id: 1, visit_date: '2026-12-29T16:00', appointment_type: 'Doctor Consultation', consultation_type: 'Doctor Consultation', scan_type: 'Doctor Consultation', consultant_doctor: 'Dr. Arjun', appointment_status: 'Cancelled', is_draft: 0, source_visit_id: null },
  ]
  const scans = [
    { id: 10, patient_id: 1, visit_id: 3, scan_type: 'Adult Echo', scan_date: '2026-12-25T11:00', status: 'Scan not started' },
    { id: 11, patient_id: 1, visit_id: 4, scan_type: 'Pediatric Echo', scan_date: '2026-12-28T15:00', status: 'Scan not started' },
  ]

  assert.equal(classifyVisitCategory(visits[1], []), 'consultation_only')
  assert.equal(classifyVisitCategory(visits[2], [scans[0]]), 'combined')
  assert.equal(classifyVisitCategory(visits[3], [scans[1]]), 'echo_only')

  const dataset = computeAnalyticsDataset({
    patients,
    visits,
    scans,
    clinicalReports: [],
    preset: '30d',
    granularity: 'day',
    now: NOW,
  })

  const c = dataset.consultations.summary
  // Active visits = 4 (#2, #3, #4, #5)
  assert.equal(dataset.summary.totalVisits, 4)
  assert.equal(c.consultationOnly, 2) // #2 and #5
  assert.equal(c.combinedCount, 1) // #3
  assert.equal(c.echoOnlyCount, 1) // #4
  assert.equal(c.totalConsultations, 3)
  // De-duplication invariant: no double-counting
  assert.equal(c.consultationOnly + c.combinedCount + c.echoOnlyCount, dataset.summary.totalVisits)
  assert.equal(c.completedCount, 1)
  assert.equal(c.pendingCount, 1)
  assert.equal(c.cancelledCount, 1)
  assert.equal(dataset.consultations.doctorWorkload.length, 2)
  assert.equal(dataset.consultations.rows.length, 3)
})

test('clinicalReportsAnalytics separates persisted reports from scan workflow and deduplicates', () => {
  const patients = [
    { id: 1, patient_id: 'TM000001', first_name: 'Meera', registration_status: 'registered', registration_date: '2026-12-20' },
  ]
  const visits = [
    { id: 1, patient_id: 1, visit_date: '2026-12-20T10:00', appointment_type: 'Echo Scan', scan_type: 'Adult Echo', appointment_status: 'Completed', is_draft: 0 },
    { id: 2, patient_id: 1, visit_date: '2026-12-25T10:00', appointment_type: 'Echo Scan', scan_type: 'Fetal Echo', appointment_status: 'Not Started', is_draft: 0 },
  ]
  const scans = [
    { id: 10, patient_id: 1, visit_id: 1, scan_type: 'Adult Echo', scan_date: '2026-12-20T10:00', status: 'Report finalized', abnormal: 1, normal: 0, diagnosis: 'Mild MR', primaryConsultant: 'Dr. Shanthi' },
    { id: 11, patient_id: 1, visit_id: 2, scan_type: 'Fetal Echo', scan_date: '2026-12-25T10:00', status: 'Scan not started', abnormal: 0, normal: 1 },
  ]
  const clinicalReports = [
    { id: 50, patient_id: 1, scan_id: 10, scan_type: 'Adult Echo', status: 'finalized', conclusion: 'Mild MR', created_at: '2026-12-20T12:00:00Z', updated_at: '2026-12-20T12:00:00Z' },
    // Duplicate ID should be deduplicated
    { id: 50, patient_id: 1, scan_id: 10, scan_type: 'Adult Echo', status: 'finalized', conclusion: 'Mild MR', created_at: '2026-12-20T12:00:00Z', updated_at: '2026-12-20T12:00:00Z' },
  ]

  const dataset = computeAnalyticsDataset({
    patients,
    visits,
    scans,
    clinicalReports,
    preset: '30d',
    granularity: 'day',
    now: NOW,
  })

  const cr = dataset.clinicalReportsAnalytics
  assert.equal(cr.totalPersistedReports, 1)
  assert.equal(cr.finalizedCount, 1)
  assert.equal(cr.totalActionableStudies, 1)
  assert.equal(cr.topDiagnoses[0].name, 'Mild MR')
  assert.equal(cr.rows.length, 1)
  assert.equal(cr.rows[0].source, 'Clinical Report')
  assert.equal(cr.rows[0].doctor, 'Dr. Shanthi')
  assert.equal(cr.reportByScanType.find((s) => s.name === 'Adult Echo').finalized, 1)
})
