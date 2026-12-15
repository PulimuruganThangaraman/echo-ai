/**
 * Calculate Aortic Valve Annulus (AoVA) Z-score using Krishnan et al. (2016), Table 4A:
 *   Predicted ln(AoVA) = -5.4177 + (0.3589 * EGA) - (0.00975 * EGA^2) + (0.0000975 * EGA^3)
 *   Z-score = (ln(Measured AoVA in cm) - Predicted ln(AoVA)) / 0.1082
 *
 * @param {string|number} avAnnulusMm - Measured AoVA in mm (must be > 0)
 * @param {string|number} gaWeeks - Gestational age in completed weeks (must be > 0)
 * @returns {string} Z-score formatted to 2 decimal places (or '' if invalid/missing)
 */
export function calculateAoVAZScore(avAnnulusMm, gaWeeks) {
  const hasMeasurement = avAnnulusMm !== undefined && avAnnulusMm !== null && String(avAnnulusMm).trim() !== ''
  const hasGa = gaWeeks !== undefined && gaWeeks !== null && String(gaWeeks).trim() !== ''
  if (!hasMeasurement || !hasGa) return ''

  const mm = Number(avAnnulusMm)
  const ega = Number(gaWeeks)
  if (!Number.isFinite(mm) || !Number.isFinite(ega) || mm <= 0 || ega <= 0) {
    return ''
  }

  const cm = mm / 10
  if (cm <= 0) return ''

  const predictedLn =
    -5.4177 +
    0.3589 * ega -
    0.00975 * ega * ega +
    0.0000975 * ega * ega * ega

  const zScore = (Math.log(cm) - predictedLn) / 0.1082
  if (!Number.isFinite(zScore)) return ''
  return zScore.toFixed(2)
}
