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
  const formatted = zScore.toFixed(2)
  return formatted === '-0.00' ? '0.00' : formatted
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

/**
 * Additional Fetal Echocardiography Z-Score Equations from reference workbook:
 * - Tan et al. (1992): Right/Left Atrial Width and Length (cm, fixed SEE)
 * - Lee et al. (2010): Right/Left Ventricular Width (mm, GA-dependent SD)
 * - Vigneswaran et al. (2018): Ductal Arch 3VT & Aortic Arch 3VT (mm, E-dependent SD)
 * - Krishnan et al. (2016): Aortic Arch-Sag (cm, linear AoI equation, fixed Root MSE)
 */
export const ADDITIONAL_FETAL_ZSCORE_EQUATIONS = {
  raWidth: {
    code: 'RAW',
    name: 'Right Atrial Width',
    source: 'Tan 1992',
    inputUnit: 'mm',
    equationUnit: 'cm',
    see: 0.203,
    coefficients: [-1.4025, 0.141, -1.671e-3],
  },
  laWidth: {
    code: 'LAW',
    name: 'Left Atrial Width',
    source: 'Tan 1992',
    inputUnit: 'mm',
    equationUnit: 'cm',
    see: 0.181,
    coefficients: [-1.246, 0.1305, -1.563e-3],
  },
  raLength: {
    code: 'RAL',
    name: 'Right Atrial Length',
    source: 'Tan 1992',
    inputUnit: 'mm',
    equationUnit: 'cm',
    see: 0.199,
    coefficients: [-0.4873, 0.06797, -2.02e-4],
  },
  laLength: {
    code: 'LAL',
    name: 'Left Atrial Length',
    source: 'Tan 1992',
    inputUnit: 'mm',
    equationUnit: 'cm',
    see: 0.196,
    coefficients: [-0.6508, 0.0873, -6.74e-4],
  },
  rvWidth: {
    code: 'RVW',
    name: 'Right Ventricular Width',
    source: 'Lee 2010',
    inputUnit: 'mm',
    equationUnit: 'mm',
    coefficients: [-4.35, 0.541],
    sdCoefficients: [0.132, 0.0394],
  },
  lvWidth: {
    code: 'LVW',
    name: 'Left Ventricular Width',
    source: 'Lee 2010',
    inputUnit: 'mm',
    equationUnit: 'mm',
    coefficients: [-3.81, 0.513],
    sdCoefficients: [0.059, 0.0394],
  },
  ductalArch3vt: {
    code: 'Ductal Arch 3VT',
    name: 'Ductal Arch 3VT',
    source: 'Vigneswaran 2018',
    inputUnit: 'mm',
    equationUnit: 'mm',
    centeredAtGa: 20,
    coefficients: [2.25683, 0.15999, -4.85e-3],
    sdScale: 1.253314,
    sdCoefficients: [0.08028, 0.08233],
  },
  aorticArch3vt: {
    code: 'Aortic Arch 3VT',
    name: 'Aortic Arch 3VT',
    source: 'Vigneswaran 2018',
    inputUnit: 'mm',
    equationUnit: 'mm',
    centeredAtGa: 20,
    coefficients: [2.57163, 0.18126, -5.13e-3],
    sdScale: 1.253314,
    sdCoefficients: [0.07811, 0.06885],
  },
  aorticArchSag: {
    code: 'Aortic Arch-Sag',
    name: 'Aortic Arch-Sag',
    source: 'Krishnan 2016',
    inputUnit: 'mm',
    equationUnit: 'cm',
    see: 0.0339,
    coefficients: [-0.0556, 0.0141, 0],
  },
}

export function hasFetalZScoreEquation(paramKey) {
  return Boolean(
    paramKey && (TABLE_4A_EQUATIONS[paramKey] || ADDITIONAL_FETAL_ZSCORE_EQUATIONS[paramKey]),
  )
}

export function calculateAdditionalFetalZScore(paramKey, measuredMm, gaWeeks, gaDays = 0) {
  const eq = ADDITIONAL_FETAL_ZSCORE_EQUATIONS[paramKey]
  if (!eq) return ''

  const hasMeasurement =
    measuredMm !== undefined && measuredMm !== null && String(measuredMm).trim() !== ''
  if (!hasMeasurement) return ''

  const mm = Number(measuredMm)
  if (!Number.isFinite(mm) || mm <= 0) return ''

  const ega = calculateEGA(gaWeeks, gaDays)
  if (ega === null) return ''

  const observed = eq.equationUnit === 'cm' ? mm / 10 : mm

  let predicted
  let sd
  if (eq.source === 'Lee 2010') {
    const [b0, b1] = eq.coefficients
    const [s0, s1] = eq.sdCoefficients
    predicted = b0 + b1 * ega
    sd = s0 + s1 * ega
  } else if (eq.source === 'Vigneswaran 2018') {
    const d = ega - (eq.centeredAtGa || 20)
    const [c0, c1, c2] = eq.coefficients
    const [s0, s1] = eq.sdCoefficients
    predicted = c0 + c1 * d + c2 * d * d
    sd = eq.sdScale * (s0 + s1 * predicted)
  } else {
    // Tan 1992 & Krishnan 2016 linear cm
    const [c0, c1, c2 = 0] = eq.coefficients
    predicted = c0 + c1 * ega + c2 * ega * ega
    sd = eq.see
  }

  if (!Number.isFinite(predicted) || !Number.isFinite(sd) || sd <= 0) return ''
  const zScore = (observed - predicted) / sd
  if (!Number.isFinite(zScore)) return ''
  const formatted = zScore.toFixed(2)
  return formatted === '-0.00' ? '0.00' : formatted
}

export function calculateFetalZScore(paramKey, measuredMm, gaWeeks, gaDays = 0) {
  if (TABLE_4A_EQUATIONS[paramKey]) {
    return calculateTable4AZScore(paramKey, measuredMm, gaWeeks, gaDays)
  }
  return calculateAdditionalFetalZScore(paramKey, measuredMm, gaWeeks, gaDays)
}

/**
 * Fetal Femur Length (FL)-based Z-Score Equations from Echo_Zscore_Calculator.xlsx:
 * - Schneider et al. (2005): ln(d/10) = c + m * ln(FL/10), Z = (ln(d/10) - predicted) / RMSE
 * - Krishnan et al. (2016) Table 4C: AoI (linear cm), LVL & RVL (sqrt cm) vs FL in cm
 * - Pasquini et al. (2007): ln(d_mm) = c + m * ln(FL_mm), Z = (ln(d_mm) - predicted) / RMSE
 * - Tan et al. (1992) atrial width/length: no FL reference
 */
export const FETAL_FL_EQUATIONS = {
  avAnnulus: { source: 'Schneider 2005', model: 'ln_cm', c: -2.274, m: 0.8972, rmse: 0.1103 },
  pvAnnulus: { source: 'Schneider 2005', model: 'ln_cm', c: -2.148, m: 0.9437, rmse: 0.111 },
  tvAnnulus: { source: 'Schneider 2005', model: 'ln_cm', c: -1.735, m: 0.9937, rmse: 0.1386 },
  mvAnnulus: { source: 'Schneider 2005', model: 'ln_cm', c: -1.55, m: 0.8473, rmse: 0.1202 },
  mpa: { source: 'Schneider 2005', model: 'ln_cm', c: -2.072, m: 0.9465, rmse: 0.1645 },
  ascendingAorta: { source: 'Schneider 2005', model: 'ln_cm', c: -2.141, m: 0.8968, rmse: 0.1225 },
  descendingAorta: { source: 'Schneider 2005', model: 'ln_cm', c: -2.368, m: 0.9415, rmse: 0.1224 },
  aorticArchIsthmusSag: { source: 'Krishnan 2016', model: 'linear_cm', coefficients: [0.0834, 0.0366, 0.0019], rmse: 0.035 },
  pda: { source: 'Schneider 2005', model: 'ln_cm', c: -2.251, m: 0.737, rmse: 0.183 },
  lpa: { source: 'Schneider 2005', model: 'ln_cm', c: -2.785, m: 0.9219, rmse: 0.1935 },
  rpa: { source: 'Schneider 2005', model: 'ln_cm', c: -2.623, m: 0.8685, rmse: 0.178 },
  aorticArchSag: { source: 'Krishnan 2016', model: 'linear_cm', coefficients: [0.0834, 0.0366, 0.0019], rmse: 0.035 },
  ductalArch3vt: { source: 'Pasquini 2007', model: 'ln_mm', c: -3.009, m: 1.09, rmse: 0.179 },
  aorticArch3vt: { source: 'Pasquini 2007', model: 'ln_mm', c: -2.56, m: 0.967, rmse: 0.163 },
  rvWidth: { source: 'Schneider 2005', model: 'ln_cm', c: -1.485, m: 0.9625, rmse: 0.1435 },
  lvWidth: { source: 'Schneider 2005', model: 'ln_cm', c: -1.516, m: 0.9554, rmse: 0.1403 },
  lvLength: { source: 'Krishnan 2016', model: 'sqrt_cm', coefficients: [0.5182, 0.2223, -0.0051], rmse: 0.0915 },
  rvLength: { source: 'Krishnan 2016', model: 'sqrt_cm', coefficients: [0.4817, 0.209, -0.0037], rmse: 0.095 },
}

export function hasFetalFLZScoreEquation(paramKey) {
  return Boolean(paramKey && FETAL_FL_EQUATIONS[paramKey])
}

export function calculateFetalFLZScore(paramKey, measuredMm, femurLengthMm) {
  const eq = FETAL_FL_EQUATIONS[paramKey]
  if (!eq) return ''

  const hasMeasurement =
    measuredMm !== undefined && measuredMm !== null && String(measuredMm).trim() !== ''
  const hasFl =
    femurLengthMm !== undefined && femurLengthMm !== null && String(femurLengthMm).trim() !== ''
  if (!hasMeasurement || !hasFl) return ''

  const mm = Number(measuredMm)
  const flMm = Number(femurLengthMm)
  if (!Number.isFinite(mm) || mm <= 0 || !Number.isFinite(flMm) || flMm <= 0) return ''
  if (!Number.isFinite(eq.rmse) || eq.rmse <= 0) return ''

  let observed
  let predicted
  if (eq.model === 'ln_cm') {
    observed = Math.log(mm / 10)
    predicted = eq.c + eq.m * Math.log(flMm / 10)
  } else if (eq.model === 'ln_mm') {
    observed = Math.log(mm)
    predicted = eq.c + eq.m * Math.log(flMm)
  } else if (eq.model === 'sqrt_cm') {
    const flCm = flMm / 10
    const [b0, b1, b2] = eq.coefficients
    observed = Math.sqrt(mm / 10)
    predicted = b0 + b1 * flCm + b2 * flCm * flCm
  } else {
    // linear_cm
    const flCm = flMm / 10
    const [b0, b1, b2] = eq.coefficients
    observed = mm / 10
    predicted = b0 + b1 * flCm + b2 * flCm * flCm
  }

  const zScore = (observed - predicted) / eq.rmse
  if (!Number.isFinite(zScore)) return ''
  const formatted = zScore.toFixed(2)
  return formatted === '-0.00' ? '0.00' : formatted
}
