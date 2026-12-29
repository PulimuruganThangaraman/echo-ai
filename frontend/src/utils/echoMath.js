// Calculations shared by the Pediatric and Adult reports. Every function returns '' (or null) instead of a
// number when an input is missing, zero, negative or not a number.

export const isBlank = (value) => value === undefined || value === null || String(value).trim() === ''

// A usable measurement is a finite number above zero; anything else means "do not calculate".
export const positive = (value) => {
  if (isBlank(value)) return null
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

export const ratio = (a, b, digits) => {
  const x = positive(a), y = positive(b)
  return x && y ? (x / y).toFixed(digits) : ''
}

// Simplified Bernoulli: 4v², v in m/s, result in mmHg.
export const bernoulli = (velocity) => {
  const v = positive(velocity)
  return v ? (4 * v * v).toFixed(1) : ''
}

// Mosteller: height in cm, weight in kg, result in m².
export const mostellerBsa = (height, weight) => {
  const h = positive(height), w = positive(weight)
  return h && w ? Math.sqrt((h * w) / 3600).toFixed(2) : ''
}

// Haycock: 0.024265 × weight(kg)^0.5378 × height(cm)^0.3964 (Lopez 2017)
export const haycockBsaNum = (height, weight) => {
  const h = positive(height), w = positive(weight)
  return h && w ? 0.024265 * Math.pow(w, 0.5378) * Math.pow(h, 0.3964) : null
}

// Du Bois: 0.007184 × weight(kg)^0.425 × height(cm)^0.725 (Pettersen 2008, Devereux 2012, Son 2013)
export const duboisBsaNum = (height, weight) => {
  const h = positive(height), w = positive(weight)
  return h && w ? 0.007184 * Math.pow(w, 0.425) * Math.pow(h, 0.725) : null
}

// Resolve patient age in completed months (for pediatric TAPSE/MAPSE lookup tables).
export const resolveAgeMonths = (data = {}, patient = null) => {
  if (!isBlank(data.ageMonths)) {
    const m = Number(data.ageMonths)
    return Number.isFinite(m) && m >= 0 ? m : null
  }
  if (!isBlank(data.ageYears)) {
    const y = Number(data.ageYears)
    const extra = isBlank(data.ageExtraMonths) ? 0 : Number(data.ageExtraMonths)
    if (Number.isFinite(y) && y >= 0 && Number.isFinite(extra) && extra >= 0) {
      return y * 12 + extra
    }
  }
  const dobRaw = patient?.dob || data.dob
  if (!isBlank(dobRaw)) {
    const dob = new Date(dobRaw)
    if (!Number.isNaN(dob.getTime())) {
      const now = new Date()
      let months = (now.getFullYear() - dob.getFullYear()) * 12 + (now.getMonth() - dob.getMonth())
      if (now.getDate() < dob.getDate()) months -= 1
      if (months >= 0) return months
    }
  }
  const rawAge = patient?.age ?? data.age
  if (!isBlank(rawAge)) {
    const ageNum = Number(rawAge)
    if (Number.isFinite(ageNum) && ageNum >= 0) {
      const unit = String(patient?.age_unit || data.age_unit || 'years').toLowerCase()
      if (unit.startsWith('day')) return ageNum / 30.4375
      if (unit.startsWith('week')) return (ageNum * 7) / 30.4375
      if (unit.startsWith('month')) return ageNum
      return ageNum * 12
    }
  }
  return null
}

// Resolve patient age in years (for adult Devereux 2012, Son 2013, Zhang 2023).
export const resolveAgeYears = (data = {}, patient = null) => {
  if (!isBlank(data.ageYears)) {
    const y = Number(data.ageYears)
    return Number.isFinite(y) && y >= 0 ? y : null
  }
  const dobRaw = patient?.dob || data.dob
  if (!isBlank(dobRaw)) {
    const dob = new Date(dobRaw)
    if (!Number.isNaN(dob.getTime())) {
      const now = new Date()
      let years = now.getFullYear() - dob.getFullYear()
      const mDiff = now.getMonth() - dob.getMonth()
      if (mDiff < 0 || (mDiff === 0 && now.getDate() < dob.getDate())) years -= 1
      if (years >= 0) return years
    }
  }
  const rawAge = patient?.age ?? data.age
  if (!isBlank(rawAge)) {
    const ageNum = Number(rawAge)
    if (Number.isFinite(ageNum) && ageNum >= 0) {
      const unit = String(patient?.age_unit || data.age_unit || 'years').toLowerCase()
      if (unit.startsWith('month')) return ageNum / 12
      if (unit.startsWith('week')) return (ageNum * 7) / 365.25
      if (unit.startsWith('day')) return ageNum / 365.25
      return ageNum
    }
  }
  return null
}

// Resolve patient sex as 'Male' or 'Female' (or '' if unknown).
export const resolveSex = (data = {}, patient = null) => {
  const raw = String(patient?.gender ?? data.sex ?? data.gender ?? '').trim().toLowerCase()
  if (raw === 'male' || raw === 'm') return 'Male'
  if (raw === 'female' || raw === 'f') return 'Female'
  return ''
}

// Standard Z-score interpretation per workbook: [-2, +2] Normal, < -2 Below normal, > +2 Above normal.
export const interpretZScore = (z) => {
  if (isBlank(z)) return ''
  const n = Number(z)
  if (!Number.isFinite(n)) return ''
  if (n < -2) return 'Below normal'
  if (n > 2) return 'Above normal'
  return 'Normal'
}

// Percent. Both diameters in the same unit; systole must be the smaller one.
export const fractionalShortening = (diastole, systole) => {
  const d = positive(diastole), s = positive(systole)
  return d && s && s < d ? (((d - s) / d) * 100).toFixed(1) : ''
}
