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

// Percent. Both diameters in the same unit; systole must be the smaller one.
export const fractionalShortening = (diastole, systole) => {
  const d = positive(diastole), s = positive(systole)
  return d && s && s < d ? (((d - s) / d) * 100).toFixed(1) : ''
}
