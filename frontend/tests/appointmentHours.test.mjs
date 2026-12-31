import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ENABLE_24H_APPOINTMENTS_OVERRIDE,
  FULL_DAY_TESTING_HOURS,
  NORMAL_WORKING_HOURS,
  buildTimeSlotGroups,
  buildTimeSlots,
  filterAvailableTimeSlots,
  resolveAppointmentHoursConfig,
} from '../src/utils/appointmentHours.js'

test('temporary 24-hour override is enabled and covers 00:00 to 23:45 in 15-min intervals', () => {
  assert.equal(ENABLE_24H_APPOINTMENTS_OVERRIDE, true)
  const config = resolveAppointmentHoursConfig()
  assert.deepEqual(config, FULL_DAY_TESTING_HOURS)

  const slots = buildTimeSlots(config)
  assert.equal(slots.length, 96)
  assert.equal(slots[0].value, '00:00')
  assert.equal(slots[0].label, '00:00')
  assert.equal(slots[slots.length - 1].value, '23:45')
  assert.equal(slots[slots.length - 1].label, '23:45')
})

test('restoring normal mode returns exact original 08:00 AM – 08:00 PM range (49 slots)', () => {
  const config = resolveAppointmentHoursConfig({ enable24hOverride: false })
  assert.deepEqual(config, NORMAL_WORKING_HOURS)

  const slots = buildTimeSlots(config)
  assert.equal(slots.length, 49)
  assert.equal(slots[0].value, '08:00')
  assert.equal(slots[0].label, '08:00')
  assert.equal(slots[slots.length - 1].value, '20:00')
  assert.equal(slots[slots.length - 1].label, '20:00')

  const groups = buildTimeSlotGroups({ enable24hOverride: false })
  assert.equal(groups.length, 2)
  assert.equal(groups[0].key, 'AM')
  assert.equal(groups[0].slots.length, 16)
  assert.equal(groups[1].key, 'PM')
  assert.equal(groups[1].slots.length, 33)
})

test('24-hour mode groups all 96 slots cleanly into Night / Morning / Afternoon / Evening', () => {
  const groups = buildTimeSlotGroups({ enable24hOverride: true })
  assert.deepEqual(
    groups.map((g) => g.key),
    ['NIGHT', 'MORNING', 'AFTERNOON', 'EVENING']
  )
  assert.equal(groups[0].slots.length, 24)
  assert.equal(groups[0].rangeLabel, '00:00 – 05:45')
  assert.equal(groups[0].slots[0].value, '00:00')
  assert.equal(groups[0].slots[23].value, '05:45')
  assert.equal(groups[1].slots.length, 24)
  assert.equal(groups[1].rangeLabel, '06:00 – 11:45')
  assert.equal(groups[2].slots.length, 24)
  assert.equal(groups[2].rangeLabel, '12:00 – 17:45')
  assert.equal(groups[3].slots.length, 24)
  assert.equal(groups[3].rangeLabel, '18:00 – 23:45')
  assert.equal(groups[3].slots[0].value, '18:00')
  assert.equal(groups[3].slots[23].value, '23:45')
})

test('early morning, afternoon, evening, late-night (22:30), and final slot (23:45) are all selectable on future dates', () => {
  const { all } = filterAvailableTimeSlots({
    selectedDate: '2026-12-31',
    bookedSlots: [],
    hidePastSlots: true,
    todayStr: '2026-12-30',
    currentMinutes: 22 * 60 + 8,
    enable24hOverride: true,
  })
  const values = new Set(all.map((s) => s.value))
  assert.equal(all.length, 96)
  assert.equal(values.has('00:00'), true)
  assert.equal(values.has('05:30'), true)
  assert.equal(values.has('14:15'), true)
  assert.equal(values.has('19:45'), true)
  assert.equal(values.has('22:30'), true)
  assert.equal(values.has('23:45'), true)
})

test('booked slots are excluded from available slots while preserving current edit value', () => {
  const { all } = filterAvailableTimeSlots({
    selectedDate: '2026-12-31',
    bookedSlots: ['02:00', '14:30', '22:30', '23:45'],
    hidePastSlots: true,
    currentValue: '14:30',
    todayStr: '2026-12-30',
    currentMinutes: 10 * 60,
    enable24hOverride: true,
  })
  const values = new Set(all.map((s) => s.value))
  assert.equal(all.length, 93)
  assert.equal(values.has('02:00'), false)
  assert.equal(values.has('14:30'), true) // kept for current edit
  assert.equal(values.has('22:30'), false)
  assert.equal(values.has('23:45'), false)
})

test('past slots are excluded on current date but late-night and final slots remain selectable', () => {
  const { all } = filterAvailableTimeSlots({
    selectedDate: '2026-12-30',
    bookedSlots: ['22:45'],
    hidePastSlots: true,
    todayStr: '2026-12-30',
    currentMinutes: 22 * 60 + 8, // 10:08 PM
    enable24hOverride: true,
  })
  assert.deepEqual(
    all.map((s) => s.value),
    ['22:15', '22:30', '23:00', '23:15', '23:30', '23:45']
  )
})

test('switching from today to tomorrow immediately restores full-day availability', () => {
  const todayResult = filterAvailableTimeSlots({
    selectedDate: '2026-12-30',
    bookedSlots: [],
    hidePastSlots: true,
    todayStr: '2026-12-30',
    currentMinutes: 23 * 60 + 50, // 11:50 PM
    enable24hOverride: true,
  })
  assert.equal(todayResult.all.length, 0)

  const tomorrowResult = filterAvailableTimeSlots({
    selectedDate: '2026-12-31',
    bookedSlots: [],
    hidePastSlots: true,
    todayStr: '2026-12-30',
    currentMinutes: 23 * 60 + 50,
    enable24hOverride: true,
  })
  assert.equal(tomorrowResult.all.length, 96)
})
