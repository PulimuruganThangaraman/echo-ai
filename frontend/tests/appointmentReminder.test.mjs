import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatCountdown,
  getActiveAppointmentReminders,
  getReminderDismissKey,
  getReminderUserKey,
} from '../src/utils/appointmentReminder.js'

const frontDeskUser = {
  name: 'Priya Sharma',
  role: 'Front desk assistant',
  email: 'frontdesk@echoai.com',
}

const doctorUser = {
  name: 'Dr Shanthi',
  role: 'Founder',
  email: 'dr.shanthi@echoai.com',
}

const patientsMap = new Map([
  ['1', { id: 1, salutation: 'Mrs.', first_name: 'Mamitha', last_name: 'Baiju' }],
  ['2', { id: 2, salutation: 'Mrs.', first_name: 'Kokila', last_name: 'M' }],
])

test('1. Appointment at 12:30 PM IST triggers reminder at 12:25 PM IST and not at 12:24 PM IST', () => {
  const visits = [
    { id: 10, patient_id: 1, visit_date: '2026-12-28T12:30', scan_type: 'Adult Echo', appointment_status: 'Scheduled' },
  ]

  const at1224 = new Date('2026-12-28T12:24:00+05:30').getTime()
  const resBefore = getActiveAppointmentReminders({ visits, patientsMap, user: frontDeskUser, nowMs: at1224 })
  assert.equal(resBefore.length, 0)

  const at1225 = new Date('2026-12-28T12:25:00+05:30').getTime()
  const resAtTrigger = getActiveAppointmentReminders({ visits, patientsMap, user: frontDeskUser, nowMs: at1225 })
  assert.equal(resAtTrigger.length, 1)
  assert.equal(resAtTrigger[0].countdownText, '05:00')
  assert.equal(resAtTrigger[0].patientName, 'Mrs. Mamitha Baiju')
  assert.equal(resAtTrigger[0].scanType, 'Adult Echo')
})

test('2. Countdown decreases every second and auto-dismisses when reaching 00:00', () => {
  assert.equal(formatCountdown(300_000), '05:00')
  assert.equal(formatCountdown(299_000), '04:59')
  assert.equal(formatCountdown(298_000), '04:58')
  assert.equal(formatCountdown(1_000), '00:01')
  assert.equal(formatCountdown(0), '00:00')

  const visits = [
    { id: 10, patient_id: 1, visit_date: '2026-12-28T12:30', scan_type: 'Adult Echo', appointment_status: 'Scheduled' },
  ]
  const at122959 = new Date('2026-12-28T12:29:59+05:30').getTime()
  const oneSecLeft = getActiveAppointmentReminders({ visits, patientsMap, user: doctorUser, nowMs: at122959 })
  assert.equal(oneSecLeft.length, 1)
  assert.equal(oneSecLeft[0].countdownText, '00:01')

  const at1230 = new Date('2026-12-28T12:30:00+05:30').getTime()
  const expired = getActiveAppointmentReminders({ visits, patientsMap, user: doctorUser, nowMs: at1230 })
  assert.equal(expired.length, 0)
})

test('3. Front Desk and Doctor see their respective messages', () => {
  const visits = [
    { id: 10, patient_id: 1, visit_date: '2026-12-28T12:30', scan_type: 'Adult Echo', appointment_status: 'Scheduled' },
  ]
  const nowMs = new Date('2026-12-28T12:26:00+05:30').getTime()

  const fd = getActiveAppointmentReminders({ visits, patientsMap, user: frontDeskUser, nowMs })
  const doc = getActiveAppointmentReminders({ visits, patientsMap, user: doctorUser, nowMs })

  assert.equal(fd[0].headline, 'Next appointment yet to start')
  assert.equal(doc[0].headline, 'Your next appointment is approaching')
})

test('4. Dismissing applies only to that user and does not affect other users or new appointments', () => {
  const visit1 = { id: 10, patient_id: 1, visit_date: '2026-12-28T12:30', scan_type: 'Adult Echo', appointment_status: 'Scheduled' }
  const visit2 = { id: 11, patient_id: 2, visit_date: '2026-12-28T12:31', scan_type: 'Pediatric Echo', appointment_status: 'Scheduled' }
  const nowMs = new Date('2026-12-28T12:27:00+05:30').getTime()

  assert.notEqual(getReminderUserKey(frontDeskUser), getReminderUserKey(doctorUser))

  const fdDismissed = new Set([getReminderDismissKey(visit1)])
  const fdRes = getActiveAppointmentReminders({
    visits: [visit1, visit2],
    patientsMap,
    user: frontDeskUser,
    dismissedKeys: fdDismissed,
    nowMs,
  })
  assert.equal(fdRes.length, 1)
  assert.equal(fdRes[0].visit.id, 11)

  const docRes = getActiveAppointmentReminders({
    visits: [visit1],
    patientsMap,
    user: doctorUser,
    dismissedKeys: new Set(),
    nowMs,
  })
  assert.equal(docRes.length, 1)
  assert.equal(docRes[0].visit.id, 10)
})

test('5. Recalculating from wall-clock time after simulated refresh preserves remaining time', () => {
  const visits = [
    { id: 10, patient_id: 1, visit_date: '2026-12-28T12:30', scan_type: 'Adult Echo', appointment_status: 'Scheduled' },
  ]
  const at1227 = new Date('2026-12-28T12:27:00+05:30').getTime()
  const afterRefresh = getActiveAppointmentReminders({ visits, patientsMap, user: frontDeskUser, nowMs: at1227 })
  assert.equal(afterRefresh[0].countdownText, '03:00')
})

test('6. Cancelled, completed, draft, and deleted (absent) appointments do not trigger reminders', () => {
  const visits = [
    { id: 1, patient_id: 1, visit_date: '2026-12-28T12:30', scan_type: 'Adult Echo', appointment_status: 'Cancelled' },
    { id: 2, patient_id: 1, visit_date: '2026-12-28T12:30', scan_type: 'Adult Echo', appointment_status: 'Completed' },
    { id: 3, patient_id: 1, visit_date: '2026-12-28T12:30', scan_type: 'Adult Echo', appointment_status: 'Draft', is_draft: 1 },
  ]
  const nowMs = new Date('2026-12-28T12:27:00+05:30').getTime()
  const res = getActiveAppointmentReminders({ visits, patientsMap, user: frontDeskUser, nowMs })
  assert.equal(res.length, 0)
})

test('7. Multiple upcoming appointments are ordered by earliest scheduled time and respect doctor assignment', () => {
  const visits = [
    { id: 20, patient_id: 2, visit_date: '2026-12-28T12:33', scan_type: 'Pediatric Echo', appointment_status: 'Scheduled', consultant_doctor: 'Dr. Shanthi' },
    { id: 21, patient_id: 1, visit_date: '2026-12-28T12:30', scan_type: 'Adult Echo', appointment_status: 'Scheduled', consultant_doctor: 'Dr. Arjun Nair' },
  ]
  const nowMs = new Date('2026-12-28T12:28:30+05:30').getTime()

  const fdRes = getActiveAppointmentReminders({ visits, patientsMap, user: frontDeskUser, nowMs })
  assert.equal(fdRes.length, 2)
  assert.equal(fdRes[0].visit.id, 21)

  const shanthiRes = getActiveAppointmentReminders({ visits, patientsMap, user: doctorUser, nowMs })
  assert.equal(shanthiRes.length, 1)
  assert.equal(shanthiRes[0].visit.id, 20)
})
