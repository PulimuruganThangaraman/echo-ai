import test from 'node:test'
import assert from 'node:assert/strict'
import { computeHomeCardStats, isExcludedVisitForScans } from '../src/utils/homeCardStats.js'
import {
  COMBINED_WORKFLOW_STATUS_OPTIONS,
  getScanToConsultRemainingMs,
  resolveCombinedOverallStatus,
} from '../src/utils/scanStatus.js'

const TODAY_NOW = new Date('2026-12-28T12:00:00+05:30').getTime()
const makeVisitMap = (visits) => new Map(visits.map((v) => [String(v.id), v]))
const makeSuperseded = (visits) =>
  new Set(
    visits
      .filter((v) => !isExcludedVisitForScans(v) && v.source_visit_id !== null && v.source_visit_id !== undefined)
      .map((v) => String(v.source_visit_id))
  )

test('Scheduled Appointments counts Scan not started and excludes Scan In Progress, Scan pending, and completed stages', () => {
  const patientMap = new Map([['1', { id: 1, salutation: 'Mrs.', first_name: 'Shreya' }]])
  const visits = [
    { id: 1, patient_id: 1, visit_date: '2026-12-28T14:30', appointment_status: 'Not Started', is_draft: 0, source_visit_id: null },
    { id: 2, patient_id: 1, visit_date: '2026-12-28T14:30', appointment_status: 'Not Started', is_draft: 0, source_visit_id: 1 },
  ]
  const visitMap = makeVisitMap(visits)
  const supersededVisitIds = makeSuperseded(visits)

  const expected = [
    ['Scan not started', 1, 0, 0, 0],
    ['Scan In Progress', 0, 1, 0, 0],
    ['Scan pending', 0, 1, 0, 0],
    ['Scan completed', 0, 0, 1, 1],
    ['Report in progress', 0, 0, 1, 1],
    ['Report completed', 0, 0, 0, 0],
    ['Report finalized', 0, 0, 0, 0],
    ['Report dispatch', 0, 0, 0, 0],
  ]

  for (const [status, expScheduled, expPending, expWaiting, expToComplete] of expected) {
    const scans = [{ id: 1, patient_id: 1, visit_id: 2, scan_type: 'Adult Echo', scan_date: '2026-12-28T14:30', status }]
    const stats = computeHomeCardStats({
      uniqueScans: scans,
      uniqueVisits: visits,
      visitMap,
      reports: [],
      patientMap,
      supersededVisitIds,
      now: TODAY_NOW,
    })
    assert.equal(stats.scheduledCount, expScheduled, `scheduledCount mismatch for ${status}`)
    assert.equal(stats.pendingLeft, expPending, `pendingLeft mismatch for ${status}`)
    assert.equal(stats.waitingSignOffCount, expWaiting, `waitingSignOffCount mismatch for ${status}`)
    assert.equal(stats.reportsToCompleteCount, expToComplete, `reportsToCompleteCount mismatch for ${status}`)
  }
})

test('Scheduled Appointments decreases 6 -> 5 -> 4 as records transition to Scan In Progress', () => {
  const buildData = (inProgressCount) => {
    const visits = []
    const scans = []
    for (let i = 1; i <= 6; i++) {
      visits.push({
        id: i,
        patient_id: i,
        visit_date: `2026-12-28T${String(9 + i).padStart(2, '0')}:00`,
        appointment_status: 'Scheduled',
        is_draft: 0,
        source_visit_id: null,
      })
      scans.push({
        id: i,
        patient_id: i,
        visit_id: i,
        scan_type: 'Adult Echo',
        scan_date: `2026-12-28T${String(9 + i).padStart(2, '0')}:00`,
        status: i <= inProgressCount ? 'Scan In Progress' : 'Scan not started',
      })
    }
    return { visits, scans }
  }

  for (const [inProgressCount, expectedScheduled, expectedPending] of [
    [0, 6, 0],
    [1, 5, 1],
    [2, 4, 2],
  ]) {
    const { visits, scans } = buildData(inProgressCount)
    const stats = computeHomeCardStats({
      uniqueScans: scans,
      uniqueVisits: visits,
      visitMap: makeVisitMap(visits),
      reports: [],
      patientMap: new Map(),
      supersededVisitIds: makeSuperseded(visits),
      now: TODAY_NOW,
    })
    assert.equal(stats.scheduledCount, expectedScheduled)
    assert.equal(stats.pendingLeft, expectedPending)
  }
})

test('Combined (Both) appointment shows both services without double-counting scheduledCount', () => {
  const visits = [
    {
      id: 18,
      patient_id: 9,
      visit_date: '2026-12-30T23:30',
      appointment_type: 'Both',
      scan_type: 'Adult Echo, Doctor Consultation',
      appointment_status: 'Not Started',
      is_draft: 0,
      source_visit_id: 17,
    },
  ]
  const scans = [
    { id: 6, patient_id: 9, visit_id: 18, scan_type: 'Adult Echo', status: 'Scan not started' },
  ]
  const consultationRows = [
    { id: 'consult-visit-18', isConsultation: true, patient_id: 9, visit_id: 18, scan_type: 'Doctor Consultation', status: 'Not Started' },
  ]
  const stats = computeHomeCardStats({
    uniqueScans: scans,
    consultationRows,
    uniqueVisits: visits,
    visitMap: makeVisitMap(visits),
    reports: [],
    patientMap: new Map([['9', { id: 9, salutation: 'Mrs.', first_name: 'Keerthi' }]]),
    supersededVisitIds: new Set(['17']),
    now: new Date('2026-12-30T22:58:00+05:30').getTime(),
  })
  // Both rows belong to visit 18, so scheduled appointments must stay 1 (not 2)
  assert.equal(stats.scheduledCount, 1)
  assert.equal(stats.pendingLeft, 0)
})

test('7-step combined workflow preserves exact step order and maps independent backend statuses', () => {
  assert.deepEqual(
    COMBINED_WORKFLOW_STATUS_OPTIONS.map((o) => o.label),
    [
      'Scan Not Started',
      'Scan In Progress',
      'Scan Pending',
      'Scan Completed',
      'Consultation Not Started',
      'Consultation In Progress',
      'Consultation Completed',
    ]
  )

  assert.equal(resolveCombinedOverallStatus('Scan not started', 'Not Started'), 'Scan not started')
  assert.equal(resolveCombinedOverallStatus('Scan In Progress', 'Not Started'), 'Scan In Progress')
  assert.equal(resolveCombinedOverallStatus('Scan pending', 'Not Started'), 'Scan pending')
  assert.equal(resolveCombinedOverallStatus('Scan completed', 'Not Started'), 'Scan completed')
  assert.equal(resolveCombinedOverallStatus('Scan completed', 'Consultation In Progress'), 'Consultation In Progress')
  assert.equal(resolveCombinedOverallStatus('Scan completed', 'Consultation Completed'), 'Consultation Completed')
})

test('Scan Completed automatically transitions to Consultation Not Started exactly 5s after completed_at', () => {
  const completedAt = '2026-12-31T08:00:00.000Z'
  const baseMs = Date.parse(completedAt)

  // At 0s and 4.9s: still Scan completed
  assert.equal(resolveCombinedOverallStatus('Scan completed', 'Not Started', completedAt, baseMs), 'Scan completed')
  assert.equal(resolveCombinedOverallStatus('Scan completed', 'Not Started', completedAt, baseMs + 4999), 'Scan completed')
  assert.equal(getScanToConsultRemainingMs('Scan completed', 'Not Started', completedAt, baseMs + 3000), 2000)

  // At 5.0s and after refresh (e.g. 20s later): Consultation Not Started
  assert.equal(resolveCombinedOverallStatus('Scan completed', 'Not Started', completedAt, baseMs + 5000), 'Consultation Not Started')
  assert.equal(resolveCombinedOverallStatus('Scan completed', 'Not Started', completedAt, baseMs + 20000), 'Consultation Not Started')
  assert.equal(getScanToConsultRemainingMs('Scan completed', 'Not Started', completedAt, baseMs + 5000), 0)

  // Never overrides active or completed consultation
  assert.equal(resolveCombinedOverallStatus('Scan completed', 'Consultation In Progress', completedAt, baseMs + 20000), 'Consultation In Progress')
  assert.equal(resolveCombinedOverallStatus('Scan completed', 'Consultation Completed', completedAt, baseMs + 20000), 'Consultation Completed')
  assert.equal(getScanToConsultRemainingMs('Scan completed', 'Consultation Not Started', completedAt, baseMs + 20000), null)
})
