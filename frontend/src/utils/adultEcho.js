// Adult Echo report logic. Pure functions only (no React), covered by tests/adultEcho.test.mjs.
import {
  ADULT_DISCLAIMER,
  ADULT_TABS,
  ADULT_TYPE,
  adultBiometryFields,
  adultDopplerSites,
  adultFindingFields,
  adultMModeFields,
  adultRetiredFields,
} from '../data/adultEchoFields.js'
import {
  bernoulli,
  duboisBsaNum,
  fractionalShortening,
  isBlank,
  mostellerBsa,
  positive,
  ratio,
  resolveAgeYears,
  resolveSex,
} from './echoMath.js'
import { clearPediatricData, customMeasurementEntries, hasContentBeyond, selectStudy, toRetiredEntries } from './pediatricEcho.js'

const gradientFields = adultDopplerSites.flatMap((s) => s.fields).filter((f) => f.calc === 'assist')

// ---- Adult Z-scores (Echo_Zscore_Calculator.xlsx) ----
const sexRef = (source, maleMean, maleSd, femaleMean, femaleSd, isMm = false) => ({
  source,
  zScore: ({ value, sex }) => {
    if (!sex) return NaN
    const valueCm = isMm ? value / 10 : value
    const mean = sex === 'Male' ? maleMean : femaleMean
    const sd = sex === 'Male' ? maleSd : femaleSd
    if (!Number.isFinite(sd) || sd <= 0) return NaN
    return (valueCm - mean) / sd
  },
})

const constantRef = (source, mean, sd) => ({
  source,
  zScore: ({ value }) => {
    if (!Number.isFinite(sd) || sd <= 0) return NaN
    return (value - mean) / sd
  },
})

const son2013Ref = (groups) => ({
  source: 'Age group, BSA (Du Bois) · Son 2013 (age 20–69)',
  zScore: ({ value, ageYears, bsaDuBois }) => {
    if (ageYears === null || ageYears < 20 || ageYears > 69 || !bsaDuBois || bsaDuBois <= 0) return NaN
    const grp = groups.find(([maxAge]) => ageYears < maxAge) || groups[groups.length - 1]
    const [, b0, b1, sd] = grp
    if (!Number.isFinite(sd) || sd <= 0) return NaN
    return (value - (b0 + b1 * bsaDuBois)) / sd
  },
})

// Zhang 2023 (Adult lateral MAPSE): [fromAgeYears, maleMean, maleSd, femaleMean, femaleSd]
export const ADULT_MAPSE_TABLE = [
  [18, 1.52, 0.27, 1.6, 0.27],
  [30, 1.57, 0.25, 1.61, 0.28],
  [40, 1.53, 0.25, 1.59, 0.29],
  [50, 1.49, 0.27, 1.54, 0.28],
  [60, 1.53, 0.28, 1.52, 0.28],
  [70, 1.49, 0.26, 1.49, 0.24],
]

export const ADULT_Z_REFERENCES = {
  mvAnnulus4ch: sexRef('Sex · Dwivedi 2014 (adults 60+)', 3.32, 0.4, 3.06, 0.33),
  mvAnnulusLat: sexRef('Sex · Dwivedi 2014 (adults 60+)', 3.44, 0.52, 3.11, 0.4),
  tvAnnulus: sexRef('Sex · Dwivedi 2014 (adults 60+)', 3.15, 0.43, 3.01, 0.47),
  avAnnulus: sexRef('Sex · ASE/EACVI 2015', 2.6, 0.3, 2.3, 0.2),
  mpa: constantRef('Weber 2014 (no age/sex/BSA effect)', 2.1, 0.3),
  aoSinus: {
    source: 'Age, sex, BSA (Du Bois) · Devereux 2012',
    zScore: ({ value, ageYears, sex, bsaDuBois }) => {
      if (ageYears === null || ageYears < 15 || !sex || !bsaDuBois || bsaDuBois <= 0) return NaN
      const sexCode = sex === 'Male' ? 1 : 2
      const predicted = 2.423 + 0.009 * ageYears + 0.461 * bsaDuBois - 0.267 * sexCode
      return (value - predicted) / 0.261
    },
  },
  stj: son2013Ref([
    [30, 0.4, 1.15, 0.32],
    [40, 1.3, 0.68, 0.25],
    [50, -0.09, 1.56, 0.35],
    [60, 1.75, 0.59, 0.24],
    [70, 2.25, 0.35, 0.27],
  ]),
  ascendingAo: son2013Ref([
    [30, 1.25, 0.61, 0.27],
    [40, 1.01, 0.86, 0.3],
    [50, 0.86, 1.0, 0.3],
    [60, 1.68, 0.73, 0.39],
    [70, 2.74, 0.17, 0.29],
  ]),
  // M-mode (rvidD is in mm, all others in cm)
  rvidD: sexRef('Sex · NORRE 2014 (RV outflow, long axis – nearest match)', 3.37, 0.44, 3.06, 0.45, true),
  ivsD: sexRef('Sex · NORRE 2014', 0.92, 0.16, 0.82, 0.15),
  lvidD: sexRef('Sex · ASE/EACVI 2015', 5.02, 0.41, 4.5, 0.36),
  lvidS: sexRef('Sex · ASE/EACVI 2015', 3.24, 0.37, 2.82, 0.33),
  lvpwD: sexRef('Sex · NORRE 2014', 0.93, 0.15, 0.85, 0.15),
  mmLa: sexRef('Sex · NORRE 2014', 3.51, 0.41, 3.24, 0.41),
  tapse: constantRef('ASE/EACVI 2015 (same for men and women)', 2.4, 0.35),
  mapse: {
    source: 'Age group and sex · Zhang 2023',
    zScore: ({ value, ageYears, sex }) => {
      if (ageYears === null || ageYears < 18 || !sex) return NaN
      let matched = null
      for (const row of ADULT_MAPSE_TABLE) {
        if (ageYears >= row[0]) matched = row
        else break
      }
      if (!matched) return NaN
      const [, mMean, mSd, fMean, fSd] = matched
      const mean = sex === 'Male' ? mMean : fMean
      const sd = sex === 'Male' ? mSd : fSd
      if (!Number.isFinite(sd) || sd <= 0) return NaN
      return (value - mean) / sd
    },
  },
}

export function calculateAdultZScore(key, data, references = ADULT_Z_REFERENCES, patient = null) {
  const reference = references[key]
  const value = positive(data[key])
  if (!reference || !value) return ''

  const height = positive(data.height)
  const weight = positive(data.weight)
  const bsaDuBois = height && weight ? duboisBsaNum(height, weight) : null
  const ageYears = resolveAgeYears(data, patient)
  const sex = resolveSex(data, patient)

  const z = reference.zScore({ value, height, weight, bsaDuBois, ageYears, sex })
  if (!Number.isFinite(z)) return ''
  const formatted = z.toFixed(2)
  return formatted === '-0.00' ? '0.00' : formatted
}

const adultZScoreFields = [...adultBiometryFields, ...adultMModeFields].filter((f) => f.z)

// Always returns every derived key, '' when it cannot be calculated, so stale results never survive a merge.
// Never returns a manually entered key.
export function calculateAdult(data = {}, references = ADULT_Z_REFERENCES, patient = null) {
  const height = positive(data.height), weight = positive(data.weight)
  const ivs = positive(data.ivsD), lvid = positive(data.lvidD), pw = positive(data.lvpwD)
  const next = {
    bsa: mostellerBsa(height, weight),
    bmi: height && weight ? (weight / (height / 100) ** 2).toFixed(1) : '',
    pdTvEaRatio: ratio(data.pdTvE, data.pdTvA, 2),
    pdTvEePrimeRatio: ratio(data.pdTvE, data.pdRvWallEPrime, 1),
    pdMvEePrimeRatio: ratio(data.pdMvE, data.pdLvWallEPrime, 1),
    laAoRatio: ratio(data.mmLa, data.mmAo, 2),
    lvFsCalc: fractionalShortening(data.lvidD, data.lvidS),
    lvMassDCalc: ivs && lvid && pw ? (0.8 * 1.04 * ((ivs + lvid + pw) ** 3 - lvid ** 3) + 0.6).toFixed(1) : '',
    ...Object.fromEntries(
      gradientFields.map(({ key }) => [`${key}Calc`, bernoulli(data[key.replace(/PeakGrad$/, 'PeakVel')])]),
    ),
  }
  adultZScoreFields.forEach(({ key }) => {
    next[`${key}ZScoreCalc`] = calculateAdultZScore(key, { ...data, ...next }, references, patient)
  })
  return next
}

// Preserves historical Adult dimensions (already in cm) while mapping earlier anatomy keys into the 8-tab layout.
export function migrateAdultData(saved = {}) {
  const next = { ...saved }
  const move = (from, to) => {
    if (!isBlank(next[from]) && isBlank(next[to])) {
      next[to] = next[from]
      delete next[from]
    } else if (isBlank(next[from])) {
      delete next[from]
    }
  }

  if (!isBlank(next.situs)) {
    if (isBlank(next.cardiacSitus)) next.cardiacSitus = next.situs
  }
  move('situs', 'abdominalSitus')
  move('situsComment', 'abdominalSitusComment')
  move('avJunction', 'avConnection')
  move('avJunctionComment', 'avConnectionComment')
  move('pericardium', 'pericardialEffusion')

  if (next.atria === 'Normal' && isBlank(next.atriaComment)) {
    if (isBlank(next.leftAtrium)) next.leftAtrium = 'Normal'
    if (isBlank(next.rightAtrium)) next.rightAtrium = 'Normal'
    delete next.atria
    delete next.atriaComment
  }

  // Earlier 8-Dec Adult form used `ascendingAorta` for free text (`Aorta`); numeric values were earlier dimensions.
  if (!isBlank(next.ascendingAorta) && !Number.isFinite(Number(next.ascendingAorta))) {
    const text = next.ascendingAorta, comment = next.ascendingAortaComment
    delete next.ascendingAorta
    delete next.ascendingAortaComment
    const option = ['Normal', 'Abnormal'].find((o) => o.toLowerCase() === String(text ?? '').trim().toLowerCase())
    if (option && isBlank(next.aorta)) next.aorta = option
    const extraComment = [option ? '' : text, comment].filter((t) => !isBlank(t)).join('\n')
    if (extraComment && isBlank(next.aortaComment)) next.aortaComment = extraComment
  }

  if (!isBlank(next.pulmonaryValve) && !['Normal', 'Abnormal'].includes(next.pulmonaryValve)) {
    const text = next.pulmonaryValve, comment = next.pulmonaryValveComment
    const option = ['Normal', 'Abnormal'].find((o) => o.toLowerCase() === String(text ?? '').trim().toLowerCase())
    if (option) {
      next.pulmonaryValve = option
    } else {
      next.pulmonaryValve = ''
      next.pulmonaryValveComment = [text, comment].filter((t) => !isBlank(t)).join('\n')
    }
  }

  return next
}

export const adultRetiredEntries = (data, tab) => [
  ...toRetiredEntries(adultRetiredFields.filter((f) => f.tab === tab), data),
  ...(tab === ADULT_TABS.twoD ? customMeasurementEntries(data) : []),
]

// Fills only blank dropdowns: nothing already entered is replaced and no impression is written.
export function applyAdultNormals(data) {
  const applied = Object.fromEntries(
    adultFindingFields.filter((f) => f.normal && isBlank(data[f.key])).map((f) => [f.key, f.normal]),
  )
  return { data: { ...data, ...applied }, applied }
}

// Report identity, workflow and selected images are kept, as in Pediatric.
export const clearAdultData = (data) => ({ ...clearPediatricData(data), disclaimer: ADULT_DISCLAIMER })

export const adultHasContentBeyond = (data, applied = {}) =>
  hasContentBeyond(data, { ...applied, disclaimer: ADULT_DISCLAIMER }, calculateAdult(data))

// Adult reports saved without a scan or visit still open; one known to belong to another visit never does.
export const selectAdultStudy = (options) => selectStudy({ ...options, scanType: ADULT_TYPE, openUnlinked: true })
