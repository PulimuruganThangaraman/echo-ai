// Pediatric Echo report logic: calculations, old-report migration, Default Normal / Clear, study matching.
// Pure functions only (no React), covered by tests/pediatricEcho.test.mjs.
import {
  PEDIATRIC_TYPE,
  PED_TABS,
  pediatric2DFields,
  pediatricAnatomyFields,
  pediatricMModeFields,
  pediatricRetiredFields,
} from '../data/pediatricEchoFields.js'
import {
  bernoulli,
  duboisBsaNum,
  fractionalShortening,
  haycockBsaNum,
  isBlank,
  mostellerBsa,
  positive,
  ratio,
  resolveAgeMonths,
} from './echoMath.js'

export const PED_SCHEMA_VERSION = 3

export { isBlank }

// ---- Z-scores (Echo_Zscore_Calculator.xlsx: Lopez 2017, Pettersen 2008, Koestenberger 2009 & 2012) ----
// Every dimension is entered in mm, as in the sheet; the published equations use cm, so values are divided by 10.
const mmToCm = (value) => value / 10

const lopezRef = (k, sdK) => ({
  source: 'BSA (Haycock) · Lopez 2017, Pediatric Heart Network',
  zScore: ({ value, bsaHaycock }) => {
    if (!bsaHaycock || bsaHaycock <= 0) return NaN
    const rootBsa = Math.sqrt(bsaHaycock)
    const sd = sdK * rootBsa
    if (!Number.isFinite(sd) || sd <= 0) return NaN
    return (mmToCm(value) - k * rootBsa) / sd
  },
})

const pettersenRef = (b0, b1, b2, b3, mse) => ({
  source: 'BSA (Du Bois) · Pettersen 2008',
  zScore: ({ value, bsaDuBois }) => {
    if (!bsaDuBois || bsaDuBois <= 0) return NaN
    const valueCm = mmToCm(value)
    if (!valueCm || valueCm <= 0) return NaN
    const predicted = b0 + b1 * bsaDuBois + b2 * bsaDuBois ** 2 + b3 * bsaDuBois ** 3
    const sd = Math.sqrt(mse)
    if (!Number.isFinite(sd) || sd <= 0) return NaN
    return (Math.log(valueCm) - predicted) / sd
  },
})

// Koestenberger 2009 (TAPSE): [fromMonths, meanCm, minus2SdCm, plus2SdCm]
export const PEDIATRIC_TAPSE_TABLE = [
  [0, 0.91, 0.68, 1.15],
  [1, 1.14, 0.85, 1.42],
  [4, 1.31, 1.01, 1.65],
  [7, 1.44, 1.13, 1.77],
  [12, 1.55, 1.25, 1.88],
  [24, 1.65, 1.36, 1.94],
  [36, 1.74, 1.48, 2.02],
  [48, 1.82, 1.56, 2.07],
  [60, 1.87, 1.6, 2.13],
  [72, 1.9, 1.62, 2.18],
  [84, 1.94, 1.64, 2.25],
  [96, 1.97, 1.67, 2.28],
  [108, 2.01, 1.73, 2.3],
  [120, 2.05, 1.79, 2.31],
  [132, 2.1, 1.83, 2.36],
  [144, 2.14, 1.84, 2.43],
  [156, 2.2, 1.85, 2.54],
  [168, 2.26, 1.87, 2.65],
  [180, 2.33, 1.93, 2.75],
  [192, 2.39, 1.98, 2.78],
  [204, 2.45, 2.04, 2.88],
  [216, 2.47, 2.05, 2.91],
]

// Koestenberger 2012 (MAPSE): [fromMonths, minus2SdCm, plus2SdCm] (12-23 months has no data in source)
export const PEDIATRIC_MAPSE_TABLE = [
  [0, 0.38, 0.76],
  [1, 0.47, 0.86],
  [2, 0.5, 0.96],
  [3, 0.56, 0.97],
  [6, 0.63, 1.06],
  [9, 0.7, 1.13],
  [12, null, null],
  [24, 0.87, 1.28],
  [36, 0.92, 1.31],
  [48, 0.93, 1.36],
  [60, 0.92, 1.48],
  [72, 1.03, 1.54],
  [84, 1.08, 1.49],
  [96, 1.05, 1.53],
  [108, 1.04, 1.73],
  [120, 1.11, 1.64],
  [132, 1.2, 1.55],
  [144, 1.16, 1.66],
  [156, 1.2, 1.71],
  [168, 1.21, 1.69],
  [180, 1.32, 1.84],
  [192, 1.34, 1.93],
  [204, 1.3, 1.93],
  [216, 1.31, 1.95],
]

function lookupAgeRow(table, ageMonths) {
  if (ageMonths === null || ageMonths === undefined || !Number.isFinite(ageMonths) || ageMonths < 0 || ageMonths >= 228) {
    return null
  }
  let matched = null
  for (const row of table) {
    if (ageMonths >= row[0]) matched = row
    else break
  }
  return matched
}

export const PEDIATRIC_Z_REFERENCES = {
  // 2D measurements (Lopez 2017, Haycock BSA; DAO uses Pettersen 2008, Du Bois BSA)
  mvAnnulus4ch: lopezRef(2.23, 0.22),
  mvAnnulusLat: lopezRef(2.31, 0.24),
  tvAnnulus: lopezRef(2.36, 0.29),
  avAnnulus: lopezRef(1.48, 0.14),
  pvAnnulus: lopezRef(2.01, 0.28),
  mpa: lopezRef(1.82, 0.24),
  rpa: lopezRef(1.07, 0.18),
  lpa: lopezRef(1.1, 0.18),
  aoSinus: lopezRef(2.06, 0.18),
  stj: lopezRef(1.69, 0.16),
  ascendingAo: lopezRef(1.79, 0.18),
  descendingAo: pettersenRef(-0.922, 2.1, -1.411, 0.371, 0.018),
  archProximal: lopezRef(1.53, 0.23),
  archDistal: lopezRef(1.36, 0.19),
  // M-mode (Pettersen 2008, Du Bois BSA)
  rvidD: pettersenRef(-0.317, 1.85, -1.274, 0.335, 0.058),
  ivsD: pettersenRef(-1.242, 1.272, -0.762, 0.208, 0.046),
  ivsS: pettersenRef(-1.048, 1.751, -1.177, 0.318, 0.034),
  lvidD: pettersenRef(0.105, 2.859, -2.119, 0.552, 0.01),
  lvidS: pettersenRef(-0.371, 2.833, -2.081, 0.538, 0.016),
  lvpwD: pettersenRef(-1.586, 1.849, -1.188, 0.313, 0.037),
  lvpwS: pettersenRef(-0.947, 1.907, -1.259, 0.33, 0.023),
  mmLa: pettersenRef(-0.208, 2.164, -1.597, 0.429, 0.02),
  // Age-based lookup tables
  tapse: {
    source: 'Age · Koestenberger 2009',
    requiresAgeOnly: true,
    zScore: ({ value, ageMonths }) => {
      const row = lookupAgeRow(PEDIATRIC_TAPSE_TABLE, ageMonths)
      if (!row) return NaN
      const [, mean, lower, upper] = row
      const sd = (upper - lower) / 4
      if (!Number.isFinite(sd) || sd <= 0) return NaN
      return (mmToCm(value) - mean) / sd
    },
  },
  mapse: {
    source: 'Age · Koestenberger 2012',
    requiresAgeOnly: true,
    zScore: ({ value, ageMonths }) => {
      const row = lookupAgeRow(PEDIATRIC_MAPSE_TABLE, ageMonths)
      if (!row || row[1] === null || row[2] === null) return NaN
      const [, lower, upper] = row
      const mean = (lower + upper) / 2
      const sd = (upper - lower) / 4
      if (!Number.isFinite(sd) || sd <= 0) return NaN
      return (mmToCm(value) - mean) / sd
    },
  },
  lvMassD: {
    source: 'BSA (Haycock) · Lopez 2017 (PHN)',
    zScore: ({ value, bsaHaycock }) => {
      if (!bsaHaycock || bsaHaycock <= 0) return NaN
      const denom = 9.06 * Math.pow(bsaHaycock, 1.25)
      if (!Number.isFinite(denom) || denom <= 0) return NaN
      return (value - 53.02 * Math.pow(bsaHaycock, 1.25)) / denom
    },
  },
}

export function calculatePediatricZScore(key, data, references = PEDIATRIC_Z_REFERENCES, patient = null) {
  const reference = references[key]
  const value = positive(data[key]) ?? (key === 'lvMassD' ? positive(data.lvMassDCalc) : null)
  if (!reference || !value) return ''

  const height = positive(data.height)
  const weight = positive(data.weight)
  const ageMonths = resolveAgeMonths(data, patient)

  if (!reference.requiresAgeOnly && (!height || !weight)) return ''
  if (reference.requiresAgeOnly && ageMonths === null) return ''

  const bsaMosteller = height && weight ? Math.sqrt((height * weight) / 3600) : null
  const bsaHaycock = height && weight ? haycockBsaNum(height, weight) : null
  const bsaDuBois = height && weight ? duboisBsaNum(height, weight) : null

  const z = reference.zScore({
    value,
    height,
    weight,
    bsa: bsaMosteller,
    bsaHaycock,
    bsaDuBois,
    ageMonths,
  })
  if (!Number.isFinite(z)) return ''
  const formatted = z.toFixed(2)
  return formatted === '-0.00' ? '0.00' : formatted
}

const zScoreFields = [...pediatric2DFields, ...pediatricMModeFields].filter((f) => f.z)

// Always returns every derived key, '' when it cannot be calculated, so stale results never survive a merge.
export function calculatePediatric(data = {}, references = PEDIATRIC_Z_REFERENCES, patient = null) {
  const height = positive(data.height), weight = positive(data.weight)
  // LV mass formula uses cm; the dimensions are entered in mm.
  const toCm = (v) => (positive(v) ? positive(v) / 10 : null)
  const ivs = toCm(data.ivsD), lvid = toCm(data.lvidD), pw = toCm(data.lvpwD)
  const next = {
    bsa: mostellerBsa(height, weight),
    bmi: height && weight ? (weight / (height / 100) ** 2).toFixed(1) : '',
    pdTvEaRatio: ratio(data.pdTvE, data.pdTvA, 2),
    // All four velocities are in m/s.
    pdTvEePrimeRatio: ratio(data.pdTvE, data.pdRvWallEPrime, 1),
    pdMvEePrimeRatio: ratio(data.pdMvE, data.pdLvWallEPrime, 1),
    pdTrJetPeakGradCalc: bernoulli(data.pdTrJetPeakVel),
    pdAoVPeakGradCalc: bernoulli(data.pdAoVPeakVel),
    pdPulVPeakGradCalc: bernoulli(data.pdPulVPeakVel),
    laAoRatio: ratio(data.mmLa, data.mmAo, 2),
    lvMassDCalc: ivs && lvid && pw ? (0.8 * 1.04 * ((ivs + lvid + pw) ** 3 - lvid ** 3) + 0.6).toFixed(1) : '',
    lvFsCalc: fractionalShortening(data.lvidD, data.lvidS),
  }
  zScoreFields.forEach(({ key }) => {
    next[`${key}ZScoreCalc`] = calculatePediatricZScore(key, { ...data, ...next }, references, patient)
  })
  return next
}

// Priority rule for gradients, LV mass and Z-scores: a manual entry wins; otherwise the derived value, flagged so it is never presented as measured.
export function reportedValue(field, data) {
  if (field.calc === 'only') return { value: data[field.key] ?? '', calculated: !isBlank(data[field.key]) }
  if (!isBlank(data[field.key])) return { value: data[field.key], calculated: false }
  const derived = field.calc === 'assist' ? data[`${field.key}Calc`] : ''
  return { value: derived ?? '', calculated: !isBlank(derived) }
}

export function reportRows(fields, data) {
  return fields
    .filter((field) => !field.screenOnly)
    .map((field) => {
      const { value, calculated } = reportedValue(field, data)
      const manualZ = data[`${field.key}ZScore`]
      return {
        label: field.label,
        unit: field.unit,
        val: value,
        calculated,
        basis: field.basis,
        zCalculated: Boolean(field.z) && isBlank(manualZ) && !isBlank(data[`${field.key}ZScoreCalc`]),
        z: field.z ? (isBlank(manualZ) ? data[`${field.key}ZScoreCalc`] ?? '' : manualZ) : '',
      }
    })
    .filter((row) => !isBlank(row.val) || !isBlank(row.z))
}

const customRows = (data) =>
  (Array.isArray(data.customMeasurements) ? data.customMeasurements : []).filter((r) => !isBlank(r?.name) || !isBlank(r?.value))

export function customMeasurementEntries(data) {
  const custom = customRows(data)
  return custom.length ? [{
    key: 'customMeasurements',
    keys: ['customMeasurements'],
    label: 'Custom measurements',
    val: custom.map((r) => [`${r.name || 'Unnamed'}:`, r.value, r.unit, r.comment && `(${r.comment})`].filter(Boolean).join(' ')).join('; '),
  }] : []
}

export const toRetiredEntries = (fields, data) => fields
  .filter((f) => [f.key, f.commentKey, f.zKey].some((k) => k && !isBlank(data[k])))
  .map((f) => ({
    key: f.key,
    keys: [f.key, f.commentKey, f.zKey].filter(Boolean),
    label: f.label,
    val: isBlank(data[f.key]) ? '' : `${data[f.key]}${f.unit ? ` ${f.unit}` : ''}`,
    comment: f.commentKey ? data[f.commentKey] : '',
    z: f.zKey ? data[f.zKey] : '',
  }))

export const retiredEntries = (data, tab) => [
  ...toRetiredEntries(pediatricRetiredFields.filter((f) => f.tab === tab), data),
  ...(tab === PED_TABS.twoD ? customMeasurementEntries(data) : []),
]

// ---- Saved reports in older units ----
// Version 2 stored every dimension except RVID d in cm; version 3 stores them in mm, as the Z-score sheet does.
// Reports from before the 22 Dec MOM (no pedSchemaVersion) were already in mm, so they keep their numbers.
const CM_TO_MM_KEYS = [
  'tvAnnulus', 'mvAnnulus4ch', 'mvAnnulusLat', 'avAnnulus', 'pvAnnulus', 'mpa', 'rpa', 'lpa', 'aoSinus', 'stj',
  'ascendingAo', 'descendingAo', 'archProximal', 'archDistal',
  'ivsD', 'ivsS', 'lvidD', 'lvidS', 'lvpwD', 'lvpwS', 'mmLa', 'mmAo', 'tapse', 'mapse',
]
const scaled = (value, factor) => {
  const n = Number(value)
  return isBlank(value) || !Number.isFinite(n) ? value : String(Number((n * factor).toFixed(5)))
}

export function migratePediatricData(saved = {}) {
  const version = Number(saved.pedSchemaVersion) || 0
  if (version >= PED_SCHEMA_VERSION) return saved
  const next = { ...saved, pedSchemaVersion: PED_SCHEMA_VERSION }
  if (version === 2) {
    CM_TO_MM_KEYS.forEach((key) => {
      if (key in next) next[key] = scaled(next[key], 10)
    })
    return next
  }

  const move = (from, to) => {
    if (!isBlank(next[from]) && isBlank(next[to])) {
      next[to] = next[from]
      delete next[from]
    } else if (isBlank(next[from])) {
      delete next[from]
    }
  }
  // Same measurement under an earlier name, also in mm.
  move('aorticAnnulus', 'avAnnulus')
  move('aorticSinus', 'aoSinus')
  move('rvId', 'rvidD')
  // Two earlier forms used `ascendingAorta` for a dimension in mm; the 8 Dec one used it for text.
  if (!isBlank(next.ascendingAorta) && Number.isFinite(Number(next.ascendingAorta))) move('ascendingAorta', 'ascendingAo')

  // TR jet E was recorded in m/s; it is now cm/s.
  if ('pdTrJetE' in next) next.pdTrJetE = scaled(next.pdTrJetE, 100)

  // One "Abdominal/Cardiac Situs" answer covered both.
  if (!isBlank(next.situs)) {
    if (isBlank(next.cardiacSitus)) next.cardiacSitus = next.situs
  }
  move('situs', 'abdominalSitus')
  move('situsComment', 'abdominalSitusComment')
  move('avJunction', 'avConnection')
  move('avJunctionComment', 'avConnectionComment')
  move('pericardium', 'pericardialEffusion')

  // "Atria: Normal" covers both atria. "Abnormal" does not say which one, so it stays as recorded.
  if (next.atria === 'Normal' && isBlank(next.atriaComment)) {
    if (isBlank(next.leftAtrium)) next.leftAtrium = 'Normal'
    if (isBlank(next.rightAtrium)) next.rightAtrium = 'Normal'
    delete next.atria
    delete next.atriaComment
  }

  // Aorta and pulmonary valve were free text; they are now Normal / Abnormal plus a comment.
  const splitFreeText = (from, to) => {
    const text = next[from], comment = next[`${from}Comment`]
    delete next[from]
    delete next[`${from}Comment`]
    if (isBlank(text) && isBlank(comment)) return
    const option = ['Normal', 'Abnormal'].find((o) => o.toLowerCase() === String(text ?? '').trim().toLowerCase())
    if (option) next[to] = option
    next[`${to}Comment`] = [option ? '' : text, comment].filter((t) => !isBlank(t)).join('\n')
  }
  splitFreeText('ascendingAorta', 'aorta')
  splitFreeText('pulmonaryValve', 'pulmonaryValve')
  return next
}

// ---- Default Normal / Clear ----

const isNormalFinding = (field, value) => value === field.normal || value === 'Normal'

// Fills only blank dropdowns: a finding, comment or measurement already entered is never replaced. The normal
// impression is added only when no recorded finding contradicts it.
export function applyPediatricNormals(data, normalImpression) {
  const applied = {}
  pediatricAnatomyFields.forEach((field) => {
    if (isBlank(data[field.key])) applied[field.key] = field.normal
  })
  const allNormal =
    pediatricAnatomyFields.every((f) => isBlank(data[f.key]) || isNormalFinding(f, data[f.key])) &&
    !data.abnormal && !data.ambiguity && isBlank(data.atria)
  if (allNormal && isBlank(data.impression)) applied.impression = normalImpression
  return { data: { ...data, ...applied }, applied }
}

// Report identity, workflow and print settings survive Clear; everything else is report content.
const KEEP_ON_CLEAR = new Set([
  'pedSchemaVersion', 'visitId', 'patientName', 'patientDisplayId', 'reportTitle', 'indication',
  'primaryConsultant', 'secondConsultant', 'signedByLeft', 'signedByRight', 'auditDone', 'auditedBy', 'typedBy',
  'reportDone', 'reportCompleted', 'doctorSignedOff', 'investigationStatus', 'isFinalized', 'finalized',
  'imageColumns', 'imageWidth', 'imageHeight', 'imageRows', 'selectedImageIds', 'clips',
])

export function clearPediatricData(data) {
  return {
    ...Object.fromEntries(Object.entries(data).filter(([key]) => KEEP_ON_CLEAR.has(key))),
    reportType: 'Normal',
    abnormal: false,
    ambiguity: false,
    impression: '',
    disclaimer: '',
    icdComments: [],
    icdCode: '',
    imageMeta: {},
  }
}

// True when Clear would remove something other than what Default Normal just filled in.
export function hasContentBeyond(data, applied = {}, derived = calculatePediatric(data)) {
  return Object.entries(data).some(([key, value]) => {
    if (KEEP_ON_CLEAR.has(key) || key in derived || key === 'reportType' || key === 'rhythm') return false
    if (applied[key] === value || value === false || isBlank(value)) return false
    if (key === 'customMeasurements') return customRows(data).length > 0
    return typeof value === 'object' ? Object.keys(value).length > 0 : true
  })
}

// ---- Which study does this page belong to? ----

const same = (a, b) => !isBlank(a) && !isBlank(b) && String(a) === String(b)
const newest = (rows) => rows.reduce((best, row) => (!best || Number(row.id) > Number(best.id) ? row : best), null)

function visitInReport(report) {
  if (!isBlank(report.visit_id)) return report.visit_id
  try {
    return JSON.parse(report.findings)?.visitId ?? ''
  } catch {
    return ''
  }
}

// Picks the report and scan for this visit. Never returns another visit's report: saving would overwrite it.
// `scans` is null when the scan list could not be loaded. `openUnlinked` also opens a report whose visit is unknown.
export const selectPediatricStudy = (options) => selectStudy({ ...options, scanType: PEDIATRIC_TYPE })

export function selectStudy({
  reports = [], scans = null, urlScanId = '', visitId = '', visitCount = 0, scanType, openUnlinked = false,
}) {
  const own = reports.filter((r) => r.scan_type === scanType)
  const typeScans = (scans || []).filter((s) => s.scan_type === scanType)
  // Older reports do not store their visit; the linked scan knows it.
  const recordedVisit = (r) => visitInReport(r) || (typeScans.find((s) => same(s.id, r.scan_id))?.visit_id ?? '')
  const urlScan = typeScans.find((s) => same(s.id, urlScanId))
  // The URL keeps its scanId when another visit is picked on the page, so check that it still fits.
  const urlScanFits = !isBlank(urlScanId) && (urlScan
    ? isBlank(visitId) || isBlank(urlScan.visit_id) || same(urlScan.visit_id, visitId)
    : scans === null)

  const forVisit = own.filter((r) => same(recordedVisit(r), visitId))
  const unlinked = own.filter((r) => isBlank(r.scan_id))
  // Old reports with neither scan nor visit are only unambiguous when the patient has a single visit.
  const unlinkedNoVisit = openUnlinked || visitCount <= 1 ? unlinked.filter((r) => isBlank(recordedVisit(r))) : []

  if (urlScanFits) {
    const report =
      newest(own.filter((r) => same(r.scan_id, urlScanId))) ||
      newest(forVisit.filter((r) => isBlank(r.scan_id))) ||
      newest(unlinkedNoVisit)
    return { report, scanId: String(urlScanId) }
  }
  const report = isBlank(visitId) ? newest(own) : newest(forVisit) || newest(unlinkedNoVisit)
  const scan = isBlank(report?.scan_id) ? newest(typeScans.filter((s) => same(s.visit_id, visitId))) : null
  return { report, scanId: String(report?.scan_id || scan?.id || '') }
}
