// Adult Echo report logic. Pure functions only (no React), covered by tests/adultEcho.test.mjs.
import {
  ADULT_DISCLAIMER, ADULT_TABS, ADULT_TYPE, adultDopplerSites, adultFindingFields, adultRetiredFields,
} from '../data/adultEchoFields.js'
import { bernoulli, fractionalShortening, isBlank, mostellerBsa, positive, ratio } from './echoMath.js'
import { clearPediatricData, customMeasurementEntries, hasContentBeyond, selectStudy, toRetiredEntries } from './pediatricEcho.js'

const gradientFields = adultDopplerSites.flatMap((s) => s.fields).filter((f) => f.calc === 'assist')

// Always returns every derived key, '' when it cannot be calculated, so stale results never survive a merge.
// Never returns a manually entered key.
export function calculateAdult(data = {}) {
  const height = positive(data.height), weight = positive(data.weight)
  const ivs = positive(data.ivsD), lvid = positive(data.lvidD), pw = positive(data.lvpwD)
  return {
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
