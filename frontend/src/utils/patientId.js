export const PENDING_PATIENT_ID = '#'

const LEGACY_PLACEHOLDER_IDS = new Set(['', '#', 'AUTO', 'PENDING', '01', '001'])

export function isPendingPatientId(rawId) {
  const normalized = String(rawId ?? '').trim().toUpperCase()
  return LEGACY_PLACEHOLDER_IDS.has(normalized)
}

/**
 * Single source of truth for a patient's registration state and display ID.
 * - Pending / unregistered / legacy placeholder IDs ('01', '001', 'AUTO', '#', '') -> '#'
 * - Registered patients -> their actual unique Patient ID
 */
export function getPatientRegistrationState(patient, visit = null) {
  if (patient?.registration_status === 'pending') {
    return { isRegistered: false, isPending: true, displayId: PENDING_PATIENT_ID }
  }

  const raw =
    patient?.patient_id ??
    visit?.patient_display_id ??
    visit?.patientDisplayId ??
    ''
  const trimmed = String(raw || '').trim()

  if (isPendingPatientId(trimmed)) {
    return { isRegistered: false, isPending: true, displayId: PENDING_PATIENT_ID }
  }

  return { isRegistered: true, isPending: false, displayId: trimmed }
}

export function resolvePatientDisplayId(patient, visit = null) {
  return getPatientRegistrationState(patient, visit).displayId
}
