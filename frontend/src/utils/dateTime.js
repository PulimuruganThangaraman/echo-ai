import { buildTimeSlots, resolveAppointmentHoursConfig } from './appointmentHours.js'

export const IST_TIMEZONE = 'Asia/Kolkata'

const istDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
})

const istTimeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: IST_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
})

const istYmdFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const istHmFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/**
 * Parse a timestamp string into a Date object without losing or double-shifting timezone.
 * - Explicit timezone (`Z` or `±HH:MM`): parsed directly as an exact instant.
 * - SQLite `YYYY-MM-DD HH:MM:SS` (naive UTC): treated as UTC (`Z`).
 * - HTML datetime-local `YYYY-MM-DDTHH:MM` (naive clinic IST): treated as `Asia/Kolkata`.
 * - Date-only `YYYY-MM-DD`: flagged as `dateOnly` so no artificial `05:30 AM` is shown.
 */
export function parseTimestamp(raw) {
  if (!raw) return { date: null, dateOnly: false }
  if (raw instanceof Date) {
    return isNaN(raw.getTime()) ? { date: null, dateOnly: false } : { date: raw, dateOnly: false }
  }

  const str = String(raw).trim()
  if (!str) return { date: null, dateOnly: false }

  // Date-only: YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split('-').map(Number)
    return { date: new Date(Date.UTC(y, m - 1, d, 0, 0, 0)), dateOnly: true }
  }

  // Explicit timezone offset or Z
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(str)) {
    const d = new Date(str)
    return isNaN(d.getTime()) ? { date: null, dateOnly: false } : { date: d, dateOnly: false }
  }

  // SQLite CURRENT_TIMESTAMP format: "YYYY-MM-DD HH:MM:SS" (UTC)
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(str)) {
    const d = new Date(str.replace(' ', 'T') + 'Z')
    return isNaN(d.getTime()) ? { date: null, dateOnly: false } : { date: d, dateOnly: false }
  }

  // Naive ISO datetime without timezone (e.g. from datetime-local in clinic IST)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(str)) {
    const normalized = str.length === 16 ? `${str}:00` : str
    const d = new Date(`${normalized}+05:30`)
    return isNaN(d.getTime()) ? { date: null, dateOnly: false } : { date: d, dateOnly: false }
  }

  const fallback = new Date(str)
  return isNaN(fallback.getTime()) ? { date: null, dateOnly: false } : { date: fallback, dateOnly: false }
}

export function formatISTDate(raw) {
  if (!raw) return '—'
  const { date, dateOnly } = parseTimestamp(raw)
  if (!date) return String(raw)
  if (dateOnly) {
    // Format date-only in UTC so calendar date stays exact
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date)
  }
  return istDateFormatter.format(date)
}

export function formatISTTime(raw) {
  if (!raw) return '—'
  const { date, dateOnly } = parseTimestamp(raw)
  if (!date || dateOnly) return '—'
  return istTimeFormatter.format(date)
}

export function formatISTDateTime(raw) {
  if (!raw) return '—'
  const { date, dateOnly } = parseTimestamp(raw)
  if (!date) return String(raw)
  if (dateOnly) {
    return formatISTDate(raw)
  }
  return `${istDateFormatter.format(date)}, ${istTimeFormatter.format(date)}`
}

export function getISTTodayDateStr() {
  return istYmdFormatter.format(new Date())
}

export function getISTCurrentTimeStr() {
  return istHmFormatter.format(new Date())
}

export function getISTDateParts(raw) {
  if (!raw) {
    return {
      text: '—',
      time: '—',
      full: '—',
      isToday: false,
      isUpcoming: false,
      isPast: false,
      rawDate: null,
    }
  }

  const { date, dateOnly } = parseTimestamp(raw)
  if (!date) {
    return {
      text: String(raw),
      time: '—',
      full: String(raw),
      isToday: false,
      isUpcoming: false,
      isPast: false,
      rawDate: null,
    }
  }

  const todayYmd = istYmdFormatter.format(new Date())
  const itemYmd = dateOnly
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
    : istYmdFormatter.format(date)

  const isToday = itemYmd === todayYmd
  const isUpcoming = itemYmd > todayYmd
  const isPast = itemYmd < todayYmd

  const text = formatISTDate(raw)
  const time = dateOnly ? '—' : istTimeFormatter.format(date)
  const full = dateOnly ? text : `${text}, ${time}`

  return {
    text,
    time,
    full,
    isToday,
    isUpcoming,
    isPast,
    rawDate: date,
  }
}

/**
 * Resolve the best registration timestamp for a patient/visit record.
 * Prefers full timestamps over date-only strings so historical records display their actual time.
 */
export function resolveRegistrationTimestamp(patient, visit) {
  if (patient?.registration_timestamp) return patient.registration_timestamp
  const regDate = patient?.registration_date
  if (regDate && String(regDate).trim().length > 10) return regDate
  if (patient?.created_at) return patient.created_at
  if (visit?.created_at) return visit.created_at
  if (regDate) return regDate
  return visit?.visit_date || null
}

/**
 * Return 15-minute HH:MM slots that are already in the past for today's IST date,
 * based on the active appointment working-hour configuration.
 */
export function getDisabledPastTimeSlots(dateStr) {
  if (!dateStr || dateStr !== getISTTodayDateStr()) return []
  const nowTimeStr = getISTCurrentTimeStr()
  const config = resolveAppointmentHoursConfig()
  return buildTimeSlots(config)
    .filter((slot) => slot.value <= nowTimeStr)
    .map((slot) => slot.value)
}
