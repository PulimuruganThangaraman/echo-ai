/**
 * Suggests an Echo scan type ('Pediatric Echo' or 'Adult Echo') from a patient's age and unit.
 * Fetal Echo is a separate clinical workflow and is never inferred from patient age.
 *
 * @param {string|number} age
 * @param {string} [unit='Years'] - 'Years' | 'Months' | 'Days'
 * @returns {'Pediatric Echo' | 'Adult Echo' | null}
 */
export function suggestScanTypeFromAge(age, unit = 'Years') {
  if (age === '' || age === null || age === undefined) {
    return null
  }
  const numericAge = Number(age)
  if (!Number.isFinite(numericAge) || numericAge < 0) {
    return null
  }

  const normalizedUnit = String(unit || 'Years').trim().toLowerCase()
  let ageInYears = numericAge

  if (normalizedUnit === 'months' || normalizedUnit === 'month' || normalizedUnit === 'm') {
    ageInYears = numericAge / 12
  } else if (normalizedUnit === 'days' || normalizedUnit === 'day' || normalizedUnit === 'd') {
    ageInYears = numericAge / 365
  }

  return ageInYears < 18 ? 'Pediatric Echo' : 'Adult Echo'
}
