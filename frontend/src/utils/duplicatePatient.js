function normalizePhone(raw) {
  if (!raw) return ''
  let str = String(raw).trim()
  if (str.startsWith('+91')) str = str.slice(3).trim()
  const digits = str.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  return digits.slice(-10)
}

function normalizeText(raw) {
  return String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function normalizeGender(raw) {
  const g = normalizeText(raw)
  if (g === 'm' || g === 'male') return 'male'
  if (g === 'f' || g === 'female') return 'female'
  return g
}

function normalizePatientId(raw) {
  const id = String(raw || '').trim().toUpperCase()
  if (!id || id === '#' || id === 'AUTO' || id === 'PENDING') return ''
  return id
}

/**
 * Returns existing registered patients that match EVERY mandatory detail of the candidate entry.
 * If any mandatory field (Patient ID when provided, name, gender, DOB, mobile number, or address)
 * is different, the person is treated as a new patient and NOT flagged as a duplicate.
 */
export function findDuplicatePatients(patients = [], candidate = {}, excludePatientId = null) {
  const targetPid = normalizePatientId(candidate.patient_id)
  const targetFirst = normalizeText(candidate.first_name)
  const targetLast = normalizeText(candidate.last_name)
  const targetGender = normalizeGender(candidate.gender)
  const targetDob = String(candidate.dob || '').trim().slice(0, 10)
  const targetPhone = normalizePhone(candidate.mobile || candidate.phone1)
  const targetStreet = normalizeText(candidate.street || candidate.address)
  const targetCity = normalizeText(candidate.city || candidate.district_city)
  const targetState = normalizeText(candidate.state)
  const targetPincode = String(candidate.pincode || candidate.zip_code || '').replace(/\D/g, '')

  // Require core identifying fields to be present before flagging an exact duplicate
  if (
    !targetFirst ||
    !targetLast ||
    !targetGender ||
    !targetDob ||
    !targetPhone ||
    !targetStreet ||
    !targetCity ||
    !targetState ||
    !targetPincode
  ) {
    return []
  }

  const excludeStr = excludePatientId !== null && excludePatientId !== undefined ? String(excludePatientId) : ''

  return (Array.isArray(patients) ? patients : []).filter((p) => {
    if (!p) return false
    if (excludeStr && String(p.id) === excludeStr) return false
    const status = String(p.registration_status || '').trim().toLowerCase()
    const pPid = normalizePatientId(p.patient_id)
    if (status === 'pending' || !pPid) return false

    // If candidate carries a Patient ID and it differs from existing Patient ID, treat as a new patient
    if (targetPid && targetPid !== pPid) return false

    const pFirst = normalizeText(p.first_name)
    const pLast = normalizeText(p.last_name)
    const pGender = normalizeGender(p.gender)
    const pDob = String(p.dob || '').trim().slice(0, 10)
    const pPhone = normalizePhone(p.mobile || p.phone1)
    const pStreet = normalizeText(p.street || p.address)
    const pCity = normalizeText(p.city || p.district_city)
    const pState = normalizeText(p.state)
    const pPincode = String(p.pincode || p.zip_code || '').replace(/\D/g, '')

    return (
      targetFirst === pFirst &&
      targetLast === pLast &&
      targetGender === pGender &&
      targetDob === pDob &&
      targetPhone === pPhone &&
      targetStreet === pStreet &&
      targetCity === pCity &&
      targetState === pState &&
      targetPincode === pPincode
    )
  })
}
