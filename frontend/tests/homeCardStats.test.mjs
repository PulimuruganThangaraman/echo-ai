import test from 'node:test'
import assert from 'node:assert/strict'
import { computeHomeCardStats, isExcludedVisitForScans } from '../src/utils/homeCardStats.js'

const makeVisitMap = (visits) => new Map(visits.map((v) => [String(v.id), v]))
const makeSuperseded = (visits) =>
  new Set(
    visits
      .filter((v) => !isExcludedVisitForScans(v) && v.source_visit_id !== null && v.source_visit_id !== undefined)
      .map((v) => String(v.source_visit_id))
  )

test('Scheduled Appointments includes Scan not started, Scan In Progress, and Scan pending until Scan completed', () => {
  const patientMap = new Map([['1', { id: 1, salutation: 'Mrs.', first_name: 'Shreya' }]])
  const visits = [
    { id: 1, patient_id: 1, visit_date: '2026-12-28T14:30', appointment_status: 'Not Started', is_draft: 0, source_visit_id: null },
    { id: 2, patient_id: 1, visit_date: '2026-12-28T14:30', appointment_status: 'Not Started', is_draft: 0, source_visit_id: 1 },
  ]
  const visitMap = makeVisitMap(visits)
  const supersededVisitIds = makeSuperseded(visits)

  const expected = [
    ['Scan not started', 1, 0, 0, 0],
    ['Scan In Progress', 1, 0, 0, 0],
    ['Scan pending', 1, 0, 0, 0],
    ['Scan completed', 0, 0, 1, 1],
    ['Report in progress', 0, 0, 1, 1],
    ['Report completed', 0, 0, 1, 1],
    ['Report finalized', 0, 0, 0, 0],
    ['Report dispatch', 0, 0, 0, 0],
    ['Scan not started', 1, 0, 0, 0],
  ]

  for (const [status, expScheduled, expPending, expWaiting, expToComplete] of expected) {
    const scans = [{ id: 1, patient_id: 1, visit_id: 2, scan_type: 'Adult Echo', status }]
    const stats = computeHomeCardStats({
      uniqueScans: scans,
      uniqueVisits: visits,
      visitMap,
      reports: [],
      patientMap,
      supersededVisitIds,
    })
    assert.equal(stats.scheduledCount, expScheduled, `scheduledCount mismatch for ${status}`)
    assert.equal(stats.pendingLeft, expPending, `pendingLeft mismatch for ${status}`)
    assert.equal(stats.waitingSignOffCount, expWaiting, `waitingSignOffCount mismatch for ${status}`)
    assert.equal(stats.reportsToCompleteCount, expToComplete, `reportsToCompleteCount mismatch for ${status}`)
  }
})

test('completed converted visit still supersedes source appointment and handles multiple records', () => {
  const visits = [
    // Completed converted visit (visit 2 supersedes visit 1 even when Completed)
    { id: 1, patient_id: 1, visit_date: '2026-12-28T10:00', appointment_status: 'Not Started', is_draft: 0, source_visit_id: null },
    { id: 2, patient_id: 1, visit_date: '2026-12-28T10:00', appointment_status: 'Completed', is_draft: 0, source_visit_id: 1 },
    // Draft & cancelled appointments (excluded)
    { id: 3, patient_id: 1, visit_date: '2026-12-28T11:00', appointment_status: 'Draft', is_draft: 1, source_visit_id: null },
    { id: 4, patient_id: 1, visit_date: '2026-12-28T12:00', appointment_status: 'Cancelled', is_draft: 0, source_visit_id: null },
    // Active visit with Scan In Progress -> counts as 1 Scheduled Appointment
    { id: 5, patient_id: 2, visit_date: '2026-12-28T13:00', appointment_status: 'Scheduled', is_draft: 0, source_visit_id: null },
    // Active visit with 2 scan types: 1 Scan pending, 1 Scan completed -> counts as 1 Scheduled Appointment until all complete
    { id: 6, patient_id: 3, visit_date: '2026-12-28T15:00', appointment_status: 'Scheduled', is_draft: 0, source_visit_id: null },
  ]
  const scans = [
    { id: 1, patient_id: 1, visit_id: 2, scan_type: 'Adult Echo', status: 'Scan completed' },
    { id: 2, patient_id: 1, visit_id: 3, scan_type: 'Adult Echo', status: 'Scan not started' },
    { id: 3, patient_id: 1, visit_id: 4, scan_type: 'Adult Echo', status: 'Scan not started' },
    { id: 4, patient_id: 2, visit_id: 5, scan_type: 'Adult Echo', status: 'Scan In Progress' },
    { id: 5, patient_id: 3, visit_id: 6, scan_type: 'Adult Echo', status: 'Scan pending' },
    { id: 6, patient_id: 3, visit_id: 6, scan_type: 'Pediatric Echo', status: 'Scan completed' },
  ]
  const stats = computeHomeCardStats({
    uniqueScans: scans,
    uniqueVisits: visits,
    visitMap: makeVisitMap(visits),
    reports: [],
    patientMap: new Map(),
    supersededVisitIds: makeSuperseded(visits),
  })
  assert.equal(stats.scheduledCount, 2)
  assert.equal(stats.pendingLeft, 0)
  assert.equal(stats.doneCount, 2)
  assert.equal(stats.waitingSignOffCount, 2)
  assert.equal(stats.reportsToCompleteCount, 2)
})
