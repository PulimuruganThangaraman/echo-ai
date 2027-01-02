function parseCalendarDate(dateInput) {
  if (!dateInput) return null
  if (dateInput instanceof Date) {
    return isNaN(dateInput.getTime())
      ? null
      : new Date(dateInput.getFullYear(), dateInput.getMonth(), dateInput.getDate())
  }
  const str = String(dateInput).trim()
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(str)
  if (isoMatch) {
    const year = Number(isoMatch[1])
    const month = Number(isoMatch[2]) - 1
    const day = Number(isoMatch[3])
    const d = new Date(year, month, day)
    return isNaN(d.getTime()) ? null : d
  }
  const parsed = new Date(str)
  if (isNaN(parsed.getTime())) return null
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate())
}

/**
 * Suggests an Echo scan type from patient age and unit:
 * - Unborn / negative age: Fetal Echo
 * - 0 up to and including 18 years: Pediatric Echo
 * - Above 18 years: Adult Echo
 */
export function suggestScanTypeFromAge(age, unit = 'Years') {
  if (age === '' || age === null || age === undefined) {
    return null
  }
  const numericAge = Number(age)
  if (!Number.isFinite(numericAge)) {
    return null
  }
  if (numericAge < 0) {
    return 'Fetal Echo'
  }

  const normalizedUnit = String(unit || 'Years').trim().toLowerCase()
  let ageInYears = numericAge

  if (normalizedUnit === 'months' || normalizedUnit === 'month' || normalizedUnit === 'm') {
    ageInYears = numericAge / 12
  } else if (normalizedUnit === 'days' || normalizedUnit === 'day' || normalizedUnit === 'd') {
    ageInYears = numericAge / 365
  }

  return ageInYears <= 18 ? 'Pediatric Echo' : 'Adult Echo'
}

/**
 * Suggests an Echo scan type from patient DOB / pregnancy stage / age:
 * - Unborn baby (future DOB or isFetal): Fetal Echo
 * - After birth up to 18 years (inclusive, including exact 18th birthday): Pediatric Echo
 * - Above 18 years: Adult Echo
 */
export function suggestScanTypeFromPatient({
  dob = '',
  age = '',
  unit = 'Years',
  isFetal = false,
  referenceDate = null,
} = {}) {
  if (isFetal) {
    return 'Fetal Echo'
  }

  const birth = parseCalendarDate(dob)
  if (birth) {
    const ref = parseCalendarDate(referenceDate) || parseCalendarDate(new Date())
    if (birth.getTime() > ref.getTime()) {
      return 'Fetal Echo'
    }

    let years = ref.getFullYear() - birth.getFullYear()
    let months = ref.getMonth() - birth.getMonth()
    let days = ref.getDate() - birth.getDate()

    if (days < 0) {
      months -= 1
      const prevMonthLastDay = new Date(ref.getFullYear(), ref.getMonth(), 0).getDate()
      days += prevMonthLastDay
    }
    if (months < 0) {
      years -= 1
      months += 12
    }

    if (years < 18) return 'Pediatric Echo'
    if (years === 18 && months === 0 && days === 0) return 'Pediatric Echo'
    return 'Adult Echo'
  }

  return suggestScanTypeFromAge(age, unit)
}

function getExactAgeInYears({ dob = '', age = '', unit = 'Years', referenceDate = null } = {}) {
  const birth = parseCalendarDate(dob)
  if (birth) {
    const ref = parseCalendarDate(referenceDate) || parseCalendarDate(new Date())
    if (birth.getTime() > ref.getTime()) return -1
    let years = ref.getFullYear() - birth.getFullYear()
    let months = ref.getMonth() - birth.getMonth()
    let days = ref.getDate() - birth.getDate()
    if (days < 0) {
      months -= 1
      days += new Date(ref.getFullYear(), ref.getMonth(), 0).getDate()
    }
    if (months < 0) {
      years -= 1
      months += 12
    }
    return years + months / 12 + days / 365
  }
  if (age === '' || age === null || age === undefined) return null
  const num = Number(age)
  if (!Number.isFinite(num)) return null
  const u = String(unit || 'Years').trim().toLowerCase()
  if (u === 'months' || u === 'month' || u === 'm') return num / 12
  if (u === 'days' || u === 'day' || u === 'd') return num / 365
  return num
}

/**
 * Returns clinically eligible scan/appointment types based on gender and age/DOB:
 * - Fetal Echo: Female only (never Male)
 * - Pediatric Echo: Newborn to < 18 years (Male & Female)
 * - Adult Echo: >= 18 years (Male & Female)
 * - Doctor Consultation: Always eligible
 */
export function getEligibleScanTypes({
  gender = '',
  dob = '',
  age = '',
  unit = 'Years',
  includeConsultation = true,
} = {}) {
  const g = String(gender || '').trim().toLowerCase()
  const isMale = g === 'male' || g === 'm'
  const ageYears = getExactAgeInYears({ dob, age, unit })

  const eligible = []
  if (ageYears === null) {
    eligible.push('Adult Echo', 'Pediatric Echo')
  } else if (ageYears < 18) {
    eligible.push('Pediatric Echo')
  } else {
    eligible.push('Adult Echo')
  }

  if (!isMale) {
    eligible.push('Fetal Echo')
  }

  if (includeConsultation) {
    eligible.push('Doctor Consultation')
  }

  return eligible
}
