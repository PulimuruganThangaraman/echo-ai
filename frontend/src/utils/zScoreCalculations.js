/**
 * Fetal Echocardiography Z-Score Calculations
 * Source: Krishnan et al. (2016), Table 4A
 *   "Predictive modeling equations for Z-score calculations: equations to generate Z scores using EGA"
 *
 * All measured cardiac dimensions are converted from millimeters (mm) to centimeters (cm = mm / 10)
 * before applying the equation's transformation (ln, sqrt, or linear).
 *
 * Exact Gestational Age (EGA) includes both completed weeks and additional days:
 *   EGA = gaWeeks + (gaDays / 7)
 *
 * Z-score = (Transformed(Measured in cm) - Predicted(EGA)) / RootMSE
 */

export const TABLE_4A_EQUATIONS = {
  avAnnulus: {
    code: 'AoVA',
    name: 'Aortic Valve Annulus',
    transform: 'ln',
    rootMse: 0.1082,
    coefficients: [-5.4177, 0.3589, -9.75e-3, 9.75e-5],
  },
  pvAnnulus: {
    code: 'PVA',
    name: 'Pulmonary Valve Annulus',
    transform: 'ln',
    rootMse: 0.1222,
    coefficients: [-5.1029, 0.3475, -9.33e-3, 9.25e-5],
  },
  tvAnnulus: {
    code: 'TVA',
    name: 'Tricuspid Valve Annulus',
    transform: 'ln',
    rootMse: 0.1399,
    coefficients: [-4.7678, 0.3596, -9.42e-3, 8.92e-5],
  },
  mvAnnulus: {
    code: 'MVA',
    name: 'Mitral Valve Annulus',
    transform: 'ln',
    rootMse: 0.1303,
    coefficients: [-5.0632, 0.3932, -1.08e-2, 1.05e-4],
  },
  mpa: {
    code: 'MPA',
    name: 'Main Pulmonary Artery',
    transform: 'ln',
    rootMse: 0.1248,
    coefficients: [-5.7996, 0.4392, -0.0131, 1.43e-4],
  },
  ascendingAorta: {
    code: 'Asc Ao',
    name: 'Ascending Aorta',
    transform: 'ln',
    rootMse: 0.1417,
    coefficients: [-4.8807, 0.34, -9.94e-3, 1.11e-4],
  },
  descendingAorta: {
    code: 'Dsc Ao',
    name: 'Descending Aorta',
    transform: 'ln',
    rootMse: 0.1397,
    coefficients: [-4.1357, 0.2572, -6.73e-3, 6.89e-5],
  },
  aorticArchIsthmusSag: {
    code: 'AoI',
    name: 'Aortic Isthmus',
    transform: 'linear',
    rootMse: 0.0339,
    coefficients: [-0.0556, 0.0141, 0, 0],
  },
  pda: {
    code: 'PDA',
    name: 'Patent Ductus Arteriosus',
    transform: 'linear',
    rootMse: 0.0605,
    coefficients: [-0.6004, 0.0884, -2.73e-3, 3.51e-5],
  },
  lpa: {
    code: 'LPA',
    name: 'Left Pulmonary Artery',
    transform: 'linear',
    rootMse: 0.0335,
    coefficients: [-0.0366, 0.0134, 0, 0],
  },
  rpa: {
    code: 'RPA',
    name: 'Right Pulmonary Artery',
    transform: 'sqrt',
    rootMse: 0.0383,
    coefficients: [0.2409, 0.0123, 0, 0],
  },
  lvLength: {
    code: 'LVL',
    name: 'Left Ventricular Length',
    transform: 'sqrt',
    rootMse: 0.0847,
    coefficients: [-0.2551, 0.0898, -8.62e-4, 0],
  },
  rvLength: {
    code: 'RVL',
    name: 'Right Ventricular Length',
    transform: 'sqrt',
    rootMse: 0.0888,
    coefficients: [-0.2694, 0.0856, -7.8e-4, 0],
  },
}

/**
 * Calculate Exact Gestational Age (EGA) in decimal weeks from weeks and days.
 * EGA = weeks + (days / 7)
 *
 * @param {string|number} gaWeeks - Gestational weeks (must be > 0)
 * @param {string|number} [gaDays=0] - Additional gestational days (>= 0)
 * @returns {number|null} Decimal EGA in weeks, or null if invalid/missing
 */
export function calculateEGA(gaWeeks, gaDays = 0) {
  const hasWeeks = gaWeeks !== undefined && gaWeeks !== null && String(gaWeeks).trim() !== ''
  if (!hasWeeks) return null

  const weeks = Number(gaWeeks)
  const hasDays = gaDays !== undefined && gaDays !== null && String(gaDays).trim() !== ''
  const days = hasDays ? Number(gaDays) : 0

  if (!Number.isFinite(weeks) || !Number.isFinite(days) || weeks <= 0 || days < 0) {
    return null
  }

  const ega = weeks + days / 7
  return Number.isFinite(ega) && ega > 0 ? ega : null
}

/**
 * Check whether a Cardiac Biometry parameter has a published Table 4A equation.
 *
 * @param {string} paramKey
 * @returns {boolean}
 */
export function hasTable4AEquation(paramKey) {
  return Boolean(paramKey && TABLE_4A_EQUATIONS[paramKey])
}

/**
 * Calculate Z-score for any structure in Krishnan et al. (2016) Table 4A.
 *
 * @param {string} paramKey - Parameter key in TABLE_4A_EQUATIONS (e.g. 'avAnnulus', 'pvAnnulus')
 * @param {string|number} measuredMm - Measured value in millimeters (must be > 0)
 * @param {string|number} gaWeeks - Gestational age in completed weeks
 * @param {string|number} [gaDays=0] - Additional gestational days
 * @returns {string} Z-score formatted to 2 decimal places, or '' if invalid/missing
 */
export function calculateTable4AZScore(paramKey, measuredMm, gaWeeks, gaDays = 0) {
  const equation = TABLE_4A_EQUATIONS[paramKey]
  if (!equation) return ''

  const hasMeasurement =
    measuredMm !== undefined && measuredMm !== null && String(measuredMm).trim() !== ''
  if (!hasMeasurement) return ''

  const mm = Number(measuredMm)
  if (!Number.isFinite(mm) || mm <= 0) return ''

  const ega = calculateEGA(gaWeeks, gaDays)
  if (ega === null) return ''

  const cm = mm / 10
  if (cm <= 0) return ''

  let transformedMeasured
  if (equation.transform === 'ln') {
    transformedMeasured = Math.log(cm)
  } else if (equation.transform === 'sqrt') {
    transformedMeasured = Math.sqrt(cm)
  } else {
    transformedMeasured = cm
  }

  const [c0, c1, c2, c3] = equation.coefficients
  const predicted = c0 + c1 * ega + c2 * ega * ega + c3 * ega * ega * ega

  const zScore = (transformedMeasured - predicted) / equation.rootMse
  if (!Number.isFinite(zScore)) return ''
  return zScore.toFixed(2)
}

/**
 * Calculate Aortic Valve Annulus (AoVA) Z-score using Krishnan et al. (2016), Table 4A.
 *
 * @param {string|number} avAnnulusMm - Measured AoVA in mm (must be > 0)
 * @param {string|number} gaWeeks - Gestational age in completed weeks (must be > 0)
 * @param {string|number} [gaDays=0] - Additional gestational days
 * @returns {string} Z-score formatted to 2 decimal places (or '' if invalid/missing)
 */
export function calculateAoVAZScore(avAnnulusMm, gaWeeks, gaDays = 0) {
  return calculateTable4AZScore('avAnnulus', avAnnulusMm, gaWeeks, gaDays)
}
