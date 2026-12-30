/**
 * Centralized appointment working-hour configuration.
 *
 * Production default: 08:00 AM – 08:00 PM (15-minute intervals).
 * Temporary testing override: 12:00 AM – 11:59 PM (15-minute intervals, final slot 11:45 PM).
 *
 * TO RESTORE NORMAL WORKING HOURS (08:00 AM – 08:00 PM):
 *   Set `ENABLE_24H_APPOINTMENTS_OVERRIDE = false` below
 *   (or set `VITE_ENABLE_24H_APPOINTMENTS=false` in `echo-ai/frontend/.env`).
 */

export const NORMAL_WORKING_HOURS = {
  startHour: 8,
  startMinute: 0,
  endHour: 20,
  endMinute: 0,
  intervalMinutes: 15,
}

export const FULL_DAY_TESTING_HOURS = {
  startHour: 0,
  startMinute: 0,
  endHour: 23,
  endMinute: 59,
  intervalMinutes: 15,
}

// Temporary development/testing override — revert to `false` after testing.
export const ENABLE_24H_APPOINTMENTS_OVERRIDE = true

function readEnvFlag() {
  try {
    const raw = import.meta?.env?.VITE_ENABLE_24H_APPOINTMENTS
    if (raw === undefined || raw === null || raw === '') return undefined
    const normalized = String(raw).trim().toLowerCase()
    if (normalized === 'true' || normalized === '1') return true
    if (normalized === 'false' || normalized === '0') return false
  } catch {
    // Ignore when running outside Vite (e.g. direct Node test runner).
  }
  return undefined
}

export function isFullDayTestingEnabled(explicitOverride) {
  if (typeof explicitOverride === 'boolean') return explicitOverride
  const envFlag = readEnvFlag()
  if (typeof envFlag === 'boolean') return envFlag
  return ENABLE_24H_APPOINTMENTS_OVERRIDE
}

export function resolveAppointmentHoursConfig({ enable24hOverride } = {}) {
  return isFullDayTestingEnabled(enable24hOverride)
    ? FULL_DAY_TESTING_HOURS
    : NORMAL_WORKING_HOURS
}

export function formatSlotLabel(hour, minute) {
  const period = hour >= 12 ? 'PM' : 'AM'
  const hour12 = hour % 12 === 0 ? 12 : hour % 12
  return `${String(hour12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${period}`
}

export function buildTimeSlots({
  startHour = 8,
  startMinute = 0,
  endHour = 20,
  endMinute = 0,
  intervalMinutes = 15,
} = {}) {
  const startTotal = startHour * 60 + startMinute
  const endTotal = endHour * 60 + endMinute
  const step = Math.max(1, Number(intervalMinutes) || 15)
  const slots = []

  for (let total = startTotal; total <= endTotal; total += step) {
    const h = Math.floor(total / 60)
    const m = total % 60
    const value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    slots.push({
      value,
      label: formatSlotLabel(h, m),
      minutes: total,
      hour: h,
      minute: m,
    })
  }
  return slots
}

export function buildTimeSlotGroups({ enable24hOverride } = {}) {
  const fullDay = isFullDayTestingEnabled(enable24hOverride)
  const config = fullDay ? FULL_DAY_TESTING_HOURS : NORMAL_WORKING_HOURS
  const allSlots = buildTimeSlots(config)

  if (!fullDay) {
    return [
      {
        key: 'AM',
        label: 'Morning',
        rangeLabel: '08:00 – 11:45 AM',
        emptyLabel: 'morning',
        slots: allSlots.filter((s) => s.hour < 12),
      },
      {
        key: 'PM',
        label: 'Afternoon / Evening',
        rangeLabel: '12:00 – 08:00 PM',
        emptyLabel: 'afternoon',
        slots: allSlots.filter((s) => s.hour >= 12),
      },
    ]
  }

  return [
    {
      key: 'NIGHT',
      label: 'Night',
      rangeLabel: '12:00 – 05:45 AM',
      emptyLabel: 'early morning',
      slots: allSlots.filter((s) => s.hour >= 0 && s.hour < 6),
    },
    {
      key: 'MORNING',
      label: 'Morning',
      rangeLabel: '06:00 – 11:45 AM',
      emptyLabel: 'morning',
      slots: allSlots.filter((s) => s.hour >= 6 && s.hour < 12),
    },
    {
      key: 'AFTERNOON',
      label: 'Afternoon',
      rangeLabel: '12:00 – 05:45 PM',
      emptyLabel: 'afternoon',
      slots: allSlots.filter((s) => s.hour >= 12 && s.hour < 18),
    },
    {
      key: 'EVENING',
      label: 'Evening',
      rangeLabel: '06:00 – 11:45 PM',
      emptyLabel: 'evening / late-night',
      slots: allSlots.filter((s) => s.hour >= 18),
    },
  ]
}

/**
 * Pure helper to filter available (selectable) time slots.
 * Keeps booked and past-slot checks consistent across picker, booking modal, and tests.
 */
export function filterAvailableTimeSlots({
  selectedDate = '',
  bookedSlots = [],
  hidePastSlots = false,
  currentValue = '',
  todayStr = '',
  currentMinutes = null,
  enable24hOverride,
} = {}) {
  const config = resolveAppointmentHoursConfig({ enable24hOverride })
  const allConfigSlots = buildTimeSlots(config)
  const bookedSet = new Set(
    (bookedSlots || [])
      .map((s) => String(s || '').trim().slice(0, 5))
      .filter(Boolean)
  )
  const normalizedCurrent = String(currentValue || '').trim().slice(0, 5)
  const isToday = Boolean(selectedDate) && Boolean(todayStr) && String(selectedDate).slice(0, 10) === todayStr

  const isSlotPast = (slot) =>
    hidePastSlots && isToday && currentMinutes !== null && slot.minutes <= currentMinutes

  const isSlotBooked = (slot) =>
    bookedSet.has(slot.value) && slot.value !== normalizedCurrent

  const available = allConfigSlots.filter((slot) => !isSlotPast(slot) && !isSlotBooked(slot))
  const am = available.filter((slot) => slot.hour < 12)
  const pm = available.filter((slot) => slot.hour >= 12)

  return { am, pm, all: available }
}
