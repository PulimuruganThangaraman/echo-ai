import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateFetalZScore,
  calculateFetalFLZScore,
  hasFetalFLZScoreEquation,
  calculateEGA,
} from '../src/utils/zScoreCalculations.js'
import {
  haycockBsaNum,
  duboisBsaNum,
  interpretZScore,
} from '../src/utils/echoMath.js'
import { calculatePediatric, calculatePediatricZScore, reportRows } from '../src/utils/pediatricEcho.js'
import { pediatric2DFields, pediatricMModeFields } from '../src/data/pediatricEchoFields.js'
import { calculateAdult, calculateAdultZScore } from '../src/utils/adultEcho.js'

test('Fetal GA-based Z-scores match Excel formulas (24w 0d and 24w 3d)', () => {
  // EGA = 24 + 3/7
  const ega = calculateEGA(24, 3)
  assert.ok(Math.abs(ega - (24 + 3 / 7)) < 1e-12)

  // At GA = 24w 0d, expected AoVA = exp(-5.4177 + 0.3589*24 - 0.00975*24^2 + 0.0000975*24^3)*10 -> Z = 0.00
  const expectedAoVa = Math.exp(-5.4177 + 0.3589 * 24 - 0.00975 * 24 ** 2 + 0.0000975 * 24 ** 3) * 10
  assert.equal(calculateFetalZScore('avAnnulus', expectedAoVa, 24, 0), '0.00')
  assert.equal(interpretZScore(calculateFetalZScore('avAnnulus', 2.5, 24, 0)), 'Below normal')
  assert.equal(interpretZScore(calculateFetalZScore('avAnnulus', 4.5, 24, 0)), 'Above normal')

  // RPA (sqrt cm), AoI (linear cm), RA width (Tan 1992 cm), RV width (Lee 2010 mm), Ductal arch 3VT (Vigneswaran 2018 mm)
  assert.equal(calculateFetalZScore('rpa', Math.pow(0.2409 + 0.0123 * 24, 2) * 10, 24, 0), '0.00')
  assert.equal(calculateFetalZScore('aorticArchIsthmusSag', (-0.0556 + 0.0141 * 24) * 10, 24, 0), '0.00')
  assert.equal(calculateFetalZScore('raWidth', (-1.4025 + 0.141 * 24 - 0.001671 * 24 ** 2) * 10, 24, 0), '0.00')
  assert.equal(calculateFetalZScore('rvWidth', -4.35 + 0.541 * 24, 24, 0), '0.00')
  assert.equal(calculateFetalZScore('ductalArch3vt', 2.25683 + 0.15999 * 4 - 0.00485 * 16, 24, 0), '0.00')
  assert.equal(calculateFetalZScore('aorticArch3vt', 2.57163 + 0.18126 * 4 - 0.00513 * 16, 24, 0), '0.00')

  // Missing / zero / negative return ''
  assert.equal(calculateFetalZScore('avAnnulus', '', 24, 0), '')
  assert.equal(calculateFetalZScore('avAnnulus', 0, 24, 0), '')
  assert.equal(calculateFetalZScore('avAnnulus', -3, 24, 0), '')
  assert.equal(calculateFetalZScore('avAnnulus', 3.4, '', 0), '')
})

test('Fetal FL-based Z-scores match Excel formulas and keep GA/FL separate', () => {
  // FL = 43 mm (4.3 cm)
  // Schneider 2005 AoVA: exp(-2.274 + 0.8972 * ln(4.3)) * 10 = 3.805 mm -> Z = 0.00
  const expectedAoVaFlMm = Math.exp(-2.274 + 0.8972 * Math.log(4.3)) * 10
  assert.equal(calculateFetalFLZScore('avAnnulus', expectedAoVaFlMm, 43), '0.00')

  // Krishnan 2016 FL Table 4C: AoI = (0.0834 + 0.0366*4.3 + 0.0019*4.3^2)*10 = 2.7591 mm -> Z = 0.00
  const expectedAoIFlMm = (0.0834 + 0.0366 * 4.3 + 0.0019 * 4.3 * 4.3) * 10
  assert.equal(calculateFetalFLZScore('aorticArchIsthmusSag', expectedAoIFlMm, 43), '0.00')

  // Krishnan 2016 FL Table 4C: LVL = (0.5182 + 0.2223*4.3 - 0.0051*4.3^2)^2 * 10
  const expectedLvlFlMm = Math.pow(0.5182 + 0.2223 * 4.3 - 0.0051 * 4.3 * 4.3, 2) * 10
  assert.equal(calculateFetalFLZScore('lvLength', expectedLvlFlMm, 43), '0.00')

  // Pasquini 2007 FL: Ductal arch 3VT = exp(-3.009 + 1.09 * ln(43)) mm -> Z = 0.00
  const expectedDa3vtMm = Math.exp(-3.009 + 1.09 * Math.log(43))
  assert.equal(calculateFetalFLZScore('ductalArch3vt', expectedDa3vtMm, 43), '0.00')

  // Tan 1992 atrial measurements have NO FL reference
  for (const k of ['raWidth', 'laWidth', 'raLength', 'laLength']) {
    assert.equal(hasFetalFLZScoreEquation(k), false)
    assert.equal(calculateFetalFLZScore(k, 10, 43), '')
  }

  // Invalid/missing FL
  assert.equal(calculateFetalFLZScore('avAnnulus', 3.8, ''), '')
  assert.equal(calculateFetalFLZScore('avAnnulus', 3.8, 0), '')
})

test('Pediatric Echo Z-scores match Excel (Haycock 2D, Du Bois M-mode, TAPSE/MAPSE age tables)', () => {
  // Excel example patient: 8 years 0 months (96 months), height 128 cm, weight 25 kg
  const haycock = haycockBsaNum(128, 25)
  const dubois = duboisBsaNum(128, 25)
  assert.equal(haycock.toFixed(2), '0.94')
  assert.equal(dubois.toFixed(2), '0.95')

  const base = { height: '128', weight: '25', ageYears: '8', ageExtraMonths: '0' }

  // 2D Lopez 2017, entered in mm as in the sheet: expected MV annulus 4ch = 2.23 * sqrt(haycock) * 10
  assert.equal(calculatePediatricZScore('mvAnnulus4ch', { ...base, mvAnnulus4ch: (2.23 * Math.sqrt(haycock) * 10).toFixed(4) }), '0.00')
  assert.equal(calculatePediatricZScore('mvAnnulusLat', { ...base, mvAnnulusLat: (2.31 * Math.sqrt(haycock) * 10).toFixed(4) }), '0.00')
  assert.equal(calculatePediatricZScore('aoSinus', { ...base, aoSinus: (2.06 * Math.sqrt(haycock) * 10).toFixed(4) }), '0.00')
  // Descending Ao (Pettersen 2008, Du Bois BSA)
  const expectedDaoCm = Math.exp(-0.922 + 2.1 * dubois - 1.411 * dubois ** 2 + 0.371 * dubois ** 3)
  assert.equal(calculatePediatricZScore('descendingAo', { ...base, descendingAo: (expectedDaoCm * 10).toFixed(4) }), '0.00')
  // LV mass d (Lopez 2017, Haycock BSA)
  const expectedLvMass = 53.02 * Math.pow(haycock, 1.25)
  assert.equal(calculatePediatricZScore('lvMassD', { ...base, lvMassD: expectedLvMass.toFixed(4) }), '0.00')

  // M-mode Pettersen 2008 (Du Bois BSA): all dimensions in mm
  const expectedRvidMm = Math.exp(-0.317 + 1.85 * dubois - 1.274 * dubois ** 2 + 0.335 * dubois ** 3) * 10
  assert.equal(calculatePediatricZScore('rvidD', { ...base, rvidD: expectedRvidMm.toFixed(4) }), '0.00')
  const expectedLvidCm = Math.exp(0.105 + 2.859 * dubois - 2.119 * dubois ** 2 + 0.552 * dubois ** 3)
  assert.equal(calculatePediatricZScore('lvidD', { ...base, lvidD: (expectedLvidCm * 10).toFixed(4) }), '0.00')

  // AO & LA/AO have no reference
  assert.equal(calculatePediatricZScore('mmAo', { ...base, mmAo: '20' }), '')
  assert.equal(calculatePediatricZScore('laAoRatio', { ...base, laAoRatio: '1.2' }), '')

  // TAPSE (Koestenberger 2009) at 96 months: mean 19.7 mm, -2SD 16.7, +2SD 22.8
  assert.equal(calculatePediatricZScore('tapse', { ...base, tapse: '19.7' }), '0.00')
  assert.equal(interpretZScore(calculatePediatricZScore('tapse', { ...base, tapse: '15' })), 'Below normal')

  // MAPSE (Koestenberger 2012) at 96 months: -2SD 10.5, +2SD 15.3 -> mean 12.9 mm
  assert.equal(calculatePediatricZScore('mapse', { ...base, mapse: '12.9' }), '0.00')
  // MAPSE 12-23 months has no data in source -> ''
  assert.equal(calculatePediatricZScore('mapse', { ageYears: '1', ageExtraMonths: '6', mapse: '10' }), '')
  // >= 228 months (19 years) -> out of pediatric range -> ''
  assert.equal(calculatePediatricZScore('tapse', { ageYears: '19', tapse: '24' }), '')

  // Verify calculatePediatric + reportRows persistence
  const calc = calculatePediatric({ ...base, mvAnnulus4ch: '21.6', tapse: '19.7' })
  assert.ok(calc.mvAnnulus4chZScoreCalc !== '')
  assert.equal(calc.tapseZScoreCalc, '0.00')
  const [row] = reportRows([pediatric2DFields.find((f) => f.key === 'mvAnnulus4ch')], { ...base, mvAnnulus4ch: '21.6', ...calc })
  assert.equal(row.zCalculated, true)
  assert.equal(row.z, calc.mvAnnulus4chZScoreCalc)
  const [tapseRow] = reportRows([pediatricMModeFields.find((f) => f.key === 'tapse')], { ...base, tapse: '19.7', ...calc })
  assert.equal(tapseRow.z, '0.00')
})

test('Adult Echo Z-scores match Excel (sex, age, Du Bois BSA, age-group lookups, no-ref)', () => {
  // Excel example patient: 45 years, Male, height 170 cm, weight 70 kg -> Du Bois BSA ~ 1.81
  const male45 = { ageYears: '45', sex: 'Male', height: '170', weight: '70' }
  const female45 = { ageYears: '45', sex: 'Female', height: '170', weight: '70' }
  const dubois = duboisBsaNum(170, 70)

  // Sex-specific: MV annulus 4ch (3.32/0.40 M, 3.06/0.33 F), MV annulus long axis (3.44/0.52 M, 3.11/0.40 F), LVIDd (5.02/0.41 M, 4.50/0.36 F)
  assert.equal(calculateAdultZScore('mvAnnulus4ch', { ...male45, mvAnnulus4ch: '3.32' }), '0.00')
  assert.equal(calculateAdultZScore('mvAnnulus4ch', { ...female45, mvAnnulus4ch: '3.06' }), '0.00')
  assert.equal(calculateAdultZScore('mvAnnulusLat', { ...male45, mvAnnulusLat: '3.44' }), '0.00')
  assert.equal(calculateAdultZScore('mvAnnulusLat', { ...female45, mvAnnulusLat: '3.11' }), '0.00')
  assert.equal(calculateAdultZScore('lvidD', { ...male45, lvidD: '5.02' }), '0.00')
  assert.equal(calculateAdultZScore('rvidD', { ...male45, rvidD: '33.7' }), '0.00') // mm -> cm

  // Constant: MPA (2.10 ± 0.30), TAPSE (2.40 ± 0.35)
  assert.equal(calculateAdultZScore('mpa', { mpa: '2.10' }), '0.00')
  assert.equal(calculateAdultZScore('tapse', { tapse: '1.60' }), '-2.29')
  assert.equal(interpretZScore(calculateAdultZScore('tapse', { tapse: '1.60' })), 'Below normal')

  // Devereux 2012 Ao sinus (age >= 15, sex, Du Bois BSA)
  const expectedAoSinus = 2.423 + 0.009 * 45 + 0.461 * dubois - 0.267 * 1
  assert.equal(calculateAdultZScore('aoSinus', { ...male45, aoSinus: expectedAoSinus.toFixed(4) }), '0.00')
  assert.equal(calculateAdultZScore('aoSinus', { ageYears: '14', sex: 'Male', height: '170', weight: '70', aoSinus: '3.0' }), '')

  // Son 2013 STJ & AAO (age 20-69, Du Bois BSA)
  const expectedStj40s = -0.09 + 1.56 * dubois
  assert.equal(calculateAdultZScore('stj', { ...male45, stj: expectedStj40s.toFixed(4) }), '0.00')
  assert.equal(calculateAdultZScore('stj', { ageYears: '19', height: '170', weight: '70', stj: '2.7' }), '')
  assert.equal(calculateAdultZScore('ascendingAo', { ageYears: '70', height: '170', weight: '70', ascendingAo: '2.7' }), '')

  // Zhang 2023 MAPSE (age group 40-49: Male 1.530 ± 0.250, Female 1.590 ± 0.290; 70+: 1.490 ± 0.260 M)
  assert.equal(calculateAdultZScore('mapse', { ...male45, mapse: '1.53' }), '0.00')
  assert.equal(calculateAdultZScore('mapse', { ...female45, mapse: '1.59' }), '0.00')
  assert.equal(calculateAdultZScore('mapse', { ageYears: '72', sex: 'Male', mapse: '1.49' }), '0.00')

  // No-reference parameters must return ''
  for (const noRefKey of ['pvAnnulus', 'rpa', 'lpa', 'descendingAo', 'archProximal', 'archDistal', 'ivsS', 'lvpwS', 'mmAo', 'laAoRatio', 'lvMassD']) {
    assert.equal(calculateAdultZScore(noRefKey, { ...male45, [noRefKey]: '2.0' }), '')
  }

  // calculateAdult returns *ZScoreCalc without touching manual *ZScore
  const adultCalc = calculateAdult({ ...male45, mvAnnulus4ch: '3.32', tapse: '2.40' })
  assert.equal(adultCalc.mvAnnulus4chZScoreCalc, '0.00')
  assert.equal(adultCalc.tapseZScoreCalc, '0.00')
})
