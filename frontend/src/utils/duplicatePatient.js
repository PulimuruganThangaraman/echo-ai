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

/**
 * Returns existing registered patients that likely duplicate the candidate entry.
 */
export function findDuplicatePatients(patients = [], candidate = {}, excludePatientId = null) {
  const targetFirst = normalizeText(candidate.first_name)
  const targetLast = normalizeText(candidate.last_name)
  const targetDob = String(candidate.dob || '').trim().slice(0, 10)
  const targetPhone = normalizePhone(candidate.mobile || candidate.phone1)

  if (!targetFirst && !targetPhone) return []

  const excludeStr = excludePatientId !== null && excludePatientId !== undefined ? String(excludePatientId) : ''

  return (Array.isArray(patients) ? patients : []).filter((p) => {
    if (!p) return false
    if (excludeStr && String(p.id) === excludeStr) return false
    const status = String(p.registration_status || '').trim().toLowerCase()
    const pid = String(p.patient_id || '').trim().toUpperCase()
    if (status === 'pending' || !pid || pid === '#') return false

    const pFirst = normalizeText(p.first_name)
    const pLast = normalizeText(p.last_name)
    const pDob = String(p.dob || '').trim().slice(0, 10)
    const pPhone = normalizePhone(p.mobile || p.phone1)

    const samePhone = Boolean(targetPhone && pPhone && targetPhone === pPhone)
    const sameFirst = Boolean(targetFirst && pFirst && targetFirst === pFirst)
    const sameLast = Boolean(targetLast && pLast && targetLast === pLast)
    const sameDob = Boolean(targetDob && pDob && targetDob === pDob)

    if (samePhone && sameFirst) return true
    if (sameFirst && sameLast && sameDob) return true
    if (samePhone && sameDob) return true
    return false
  })
}
