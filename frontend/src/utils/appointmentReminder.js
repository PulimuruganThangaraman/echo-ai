import { formatISTTime, parseTimestamp } from './dateTime.js'

function isFrontDeskRole(role) {
  if (!role) return false
  const r = String(role).toLowerCase()
  return r.includes('front') || r.includes('desk') || r.includes('reception') || r.includes('intake')
}

export const REMINDER_WINDOW_MS = 5 * 60 * 1000 // 5 minutes before scheduled time
export const REMINDER_GRACE_AFTER_MS = 60 * 1000 // Keep "Starting now" visible for 60s after start

const EXCLUDED_STATUSES = new Set([
  'cancelled',
  'canceled',
  'completed',
  'no show',
  'no-show',
  'draft',
])

function normalizePersonName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\bdr\.?\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function getReminderUserKey(user) {
  const idPart = String(user?.email || user?.name || 'user').trim().toLowerCase()
  const rolePart = isFrontDeskRole(user?.role) ? 'front_desk' : 'doctor'
  return `${idPart}:${rolePart}`
}

export function getReminderDismissKey(visit) {
  return `${visit?.id ?? ''}:${visit?.visit_date ?? ''}`
}

export function isVisitEligibleForUser(visit, user) {
  if (!visit || !visit.id || visit.is_draft) return false

  const status = String(visit.appointment_status || '').trim().toLowerCase()
  if (EXCLUDED_STATUSES.has(status)) return false

  const isFrontDesk = isFrontDeskRole(user?.role)
  if (isFrontDesk) return true

  // Doctor / Clinician: respect explicit consultant_doctor assignment when present
  const assigned = normalizePersonName(visit.consultant_doctor)
  if (!assigned) return true

  const userNorm = normalizePersonName(user?.name)
  if (!userNorm) return true
  return assigned.includes(userNorm) || userNorm.includes(assigned)
}

export function formatCountdown(remainingMs) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '00:00'
  const totalSeconds = Math.min(300, Math.ceil(remainingMs / 1000))
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function formatPatientDisplayName(patient, visit) {
  if (patient) {
    const full = [patient.salutation, patient.first_name, patient.middle_name, patient.last_name]
      .filter(Boolean)
      .join(' ')
      .trim()
    if (full) return full
    if (patient.patient_id) return patient.patient_id
  }
  return visit?.patient_name || `Patient #${visit?.patient_id ?? ''}`.trim()
}

export function getActiveAppointmentReminders({
  visits = [],
  patientsMap = new Map(),
  user,
  dismissedKeys = new Set(),
  nowMs = Date.now(),
}) {
  const isFrontDesk = isFrontDeskRole(user?.role)
  const headline = isFrontDesk
    ? 'Next appointment yet to start'
    : 'Your next appointment is approaching'

  const active = []
  for (const visit of visits) {
    if (!isVisitEligibleForUser(visit, user)) continue

    const dismissKey = getReminderDismissKey(visit)
    if (dismissedKeys.has(dismissKey)) continue

    const { date, dateOnly } = parseTimestamp(visit.visit_date)
    if (!date || dateOnly) continue

    const scheduledMs = date.getTime()
    const remainingMs = scheduledMs - nowMs
    if (remainingMs > REMINDER_WINDOW_MS || remainingMs < -REMINDER_GRACE_AFTER_MS) {
      continue
    }

    const patient = patientsMap.get(String(visit.patient_id))
    const scanType = visit.scan_type || visit.visit_type || visit.appointment_type || 'Appointment'

    active.push({
      visit,
      patientName: formatPatientDisplayName(patient, visit),
      scanType,
      scheduledTimeText: formatISTTime(visit.visit_date),
      scheduledMs,
      remainingMs,
      countdownText: formatCountdown(remainingMs),
      isArrived: remainingMs <= 0,
      dismissKey,
      headline,
    })
  }

  active.sort((a, b) => a.scheduledMs - b.scheduledMs || Number(a.visit.id) - Number(b.visit.id))
  return active
}
