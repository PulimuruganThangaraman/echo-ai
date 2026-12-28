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
import { bernoulli, fractionalShortening, isBlank, mostellerBsa, positive, ratio } from './echoMath.js'

export const PED_SCHEMA_VERSION = 2

export { isBlank }

// ---- Z-scores ----
// No validated pediatric reference ships with the app: the existing ones are fetal and use gestational age, so
// they must not be applied here. To enable automatic Z-scores, register a verified equation per field key:
//   tvAnnulus: { source: 'citation', zScore: ({ value, height, weight, bsa }) => number }
// `value` is in the field's own unit and `bsa` is Mosteller. If the reference used another BSA formula (many use
// Haycock), derive BSA inside zScore from height and weight.
export const PEDIATRIC_Z_REFERENCES = {}

export function calculatePediatricZScore(key, data, references = PEDIATRIC_Z_REFERENCES) {
  const reference = references[key]
  const value = positive(data[key]), height = positive(data.height), weight = positive(data.weight)
  if (!reference || !value || !height || !weight) return ''
  const z = reference.zScore({ value, height, weight, bsa: Math.sqrt((height * weight) / 3600) })
  return Number.isFinite(z) ? z.toFixed(2) : ''
}

const zScoreFields = [...pediatric2DFields, ...pediatricMModeFields].filter((f) => f.z)

// Always returns every derived key, '' when it cannot be calculated, so stale results never survive a merge.
export function calculatePediatric(data = {}, references = PEDIATRIC_Z_REFERENCES) {
  const height = positive(data.height), weight = positive(data.weight)
  const ivs = positive(data.ivsD), lvid = positive(data.lvidD), pw = positive(data.lvpwD)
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
    next[`${key}ZScoreCalc`] = calculatePediatricZScore(key, { ...data, ...next }, references)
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

// ---- Reports saved before the 22 Dec MOM (no pedSchemaVersion) ----
// Three earlier forms fed this screen: the original pediatric tabs, the fetal layout, and the 8 Dec MOM layout.
// Every one of them labelled these dimensions mm, so the conversion to cm is safe. RVID d stays in mm.
const MM_TO_CM_KEYS = [
  'tvAnnulus', 'avAnnulus', 'pvAnnulus', 'mpa', 'rpa', 'lpa', 'aoSinus', 'stj', 'ascendingAo', 'archProximal', 'archDistal',
  'ivsD', 'ivsS', 'lvidD', 'lvidS', 'lvpwD', 'lvpwS', 'mmLa', 'mmAo', 'tapse', 'mapse',
]
const scaled = (value, factor) => {
  const n = Number(value)
  return isBlank(value) || !Number.isFinite(n) ? value : String(Number((n * factor).toFixed(5)))
}

export function migratePediatricData(saved = {}) {
  if (Number(saved.pedSchemaVersion) >= PED_SCHEMA_VERSION) return saved
  const next = { ...saved, pedSchemaVersion: PED_SCHEMA_VERSION }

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

  MM_TO_CM_KEYS.forEach((key) => {
    if (key in next) next[key] = scaled(next[key], 0.1)
  })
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
