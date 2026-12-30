// Run with: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import * as F from '../src/data/adultEchoFields.js'
import * as PF from '../src/data/pediatricEchoFields.js'
import * as A from '../src/utils/adultEcho.js'
import * as P from '../src/utils/pediatricEcho.js'

const measured = [...F.adultBiometryFields, ...F.adultDopplerFields, ...F.adultMModeFields]
const manual = [...F.adultBodyKeys, ...F.adultBiometryKeys, ...F.adultDopplerKeys, ...F.adultMModeKeys]
const merged = (d) => ({ ...d, ...A.calculateAdult(d) })

test('Adult tab structure, sections, and field labels match Pediatric Echo', () => {
  assert.deepEqual(F.adultTabs, PF.pediatricTabs)
  assert.deepEqual(F.adultTabs, ['Patient Information', 'Anatomy', '2D Measurements', 'Pulsed Doppler', 'M Mode', 'Images', 'Final Impression', 'Preview'])
  assert.deepEqual(F.adultBodyFields.map((f) => [f.key, f.label, f.unit]), PF.pediatricBodyKeys.map((k) => [k, k === 'height' ? 'Height' : 'Weight', k === 'height' ? 'cm' : 'kg']).concat([['bsa', 'BSA', 'm²'], ['bmi', 'BMI', 'kg/m²']]))
  assert.deepEqual(F.adultAnatomySections.map((s) => s.title), PF.pediatricAnatomySections.map((s) => s.title))
  assert.deepEqual(F.adultAnatomySections.map((s) => s.fields.map((f) => f.label)), PF.pediatricAnatomySections.map((s) => s.fields.map((f) => f.label)))
  assert.deepEqual(F.adultBiometrySections.map((s) => s.title), PF.pediatric2DSections.map((s) => s.title))
  // Same labels; units follow Echo_Zscore_Calculator.xlsx: Adult sheet in cm, Pediatric sheet in mm.
  assert.deepEqual(F.adultBiometryFields.map((f) => f.label), PF.pediatric2DFields.map((f) => f.label))
  assert.ok(F.adultBiometryFields.every((f) => f.unit === 'cm') && PF.pediatric2DFields.every((f) => f.unit === 'mm'))
  assert.deepEqual(F.adultDopplerSites.map((s) => s.fields.map((f) => `${f.label} ${f.unit}`)), PF.pediatricDopplerSites.map((s) => s.fields.map((f) => `${f.label} ${f.unit}`)))
  assert.deepEqual(F.adultTdiSites.map((s) => s.fields.map((f) => `${f.label} ${f.unit}`)), PF.pediatricTdiSites.map((s) => s.fields.map((f) => `${f.label} ${f.unit}`)))
  assert.deepEqual(F.adultMModeSections.map((s) => s.title), PF.pediatricMModeSections.map((s) => s.title))
  assert.deepEqual(F.adultMModeFields.map((f) => f.label), PF.pediatricMModeFields.map((f) => f.label))
})

test('units: every 2D dimension is cm and RVID d is mm', () => {
  F.adultBiometryFields.forEach((f) => assert.equal(f.unit, 'cm', f.key))
  const rvid = F.adultMModeFields.find((f) => f.key === 'rvidD')
  assert.equal(rvid.unit, 'mm')
  F.adultMModeFields.filter((f) => !['rvidD', 'laAoRatio', 'lvFsCalc', 'lvMassD'].includes(f.key)).forEach((f) => assert.equal(f.unit, 'cm', f.key))
})

test('keys are unique, normals are real options, retired keys are not current ones', () => {
  const keys = [...F.adultBodyFields, ...F.adultFindingFields, ...measured].map((f) => f.key)
  assert.equal(new Set(keys).size, keys.length)
  F.adultFindingFields.filter((f) => f.type === 'select').forEach((f) => assert.ok(f.options.includes(f.normal), f.key))
  F.adultRetiredFields.forEach((f) => assert.ok(!keys.includes(f.key), f.key))
})

test('calculations', () => {
  const c = A.calculateAdult({
    height: '170', weight: '75',
    pdTvE: '0.6', pdTvA: '0.4', pdRvWallEPrime: '0.12',
    pdMvE: '0.9', pdLvWallEPrime: '0.15',
    mmLa: '3.6', mmAo: '3',
    ivsD: '1', lvidD: '5', lvidS: '3.3', lvpwD: '1',
    pdTrJetPeakVel: '2.5', pdAoVPeakVel: '4', pdPulVPeakVel: '0.9',
  }, {})
  const nonZ = Object.fromEntries(Object.entries(c).filter(([k]) => !k.endsWith('ZScoreCalc')))
  assert.deepEqual(nonZ, {
    bsa: '1.88',
    bmi: '26.0',
    pdTvEaRatio: '1.50',
    pdTvEePrimeRatio: '5.0',
    pdMvEePrimeRatio: '6.0',
    laAoRatio: '1.20',
    lvFsCalc: '34.0',
    lvMassDCalc: '182.0',
    pdTrJetPeakGradCalc: '25.0',
    pdAoVPeakGradCalc: '64.0',
    pdPulVPeakGradCalc: '3.2',
  })
})

test('missing, zero and invalid inputs give blanks', () => {
  for (const v of ['', '0', 'abc', null, undefined, '-3', 'Infinity']) {
    const c = A.calculateAdult(Object.fromEntries(manual.map((k) => [k, v])))
    assert.ok(Object.values(c).every((x) => x === ''), `input ${v}`)
  }
  assert.equal(A.calculateAdult({ mmLa: '3', mmAo: '0' }).laAoRatio, '')
  assert.equal(A.calculateAdult({ lvidD: '8', lvidS: '43' }).lvFsCalc, '')
})

test('each gradient uses only its own peak velocity', () => {
  for (const site of ['pdTrJet', 'pdAoV', 'pdPulV']) {
    const c = A.calculateAdult({ [`${site}PeakVel`]: '2', [`${site}E`]: '9', [`${site}A`]: '9' })
    assert.deepEqual(Object.entries(c).filter(([, v]) => v), [[`${site}PeakGradCalc`, '16.0']])
  }
})

test('results follow their inputs and never touch a manual field', () => {
  let d = merged({ mmLa: '3', mmAo: '3', pdAoVPeakVel: '2' })
  d = merged({ ...d, mmLa: '4.5', pdAoVPeakVel: '3' })
  assert.deepEqual([d.laAoRatio, d.pdAoVPeakGradCalc], ['1.50', '36.0'])
  d = merged({ ...d, mmLa: '', pdAoVPeakVel: '' })
  assert.deepEqual([d.laAoRatio, d.pdAoVPeakGradCalc], ['', ''])
  Object.keys(A.calculateAdult({})).forEach((k) => assert.ok(!manual.includes(k) && !k.endsWith('ZScore'), k))
})

test('manual gradient and LV Mass win over calculated; manual Z-scores survive', () => {
  const gradField = F.adultDopplerFields.find((f) => f.key === 'pdAoVPeakGrad')
  assert.deepEqual(P.reportedValue(gradField, merged({ pdAoVPeakVel: '3', pdAoVPeakGrad: '40' })), { value: '40', calculated: false })
  assert.deepEqual(P.reportedValue(gradField, merged({ pdAoVPeakVel: '3' })), { value: '36.0', calculated: true })
  const massField = F.adultMModeFields.find((f) => f.key === 'lvMassD')
  assert.deepEqual(P.reportedValue(massField, merged({ ivsD: '1', lvidD: '5', lvpwD: '1', lvMassD: '200' })), { value: '200', calculated: false })
  assert.deepEqual(P.reportedValue(massField, merged({ ivsD: '1', lvidD: '5', lvpwD: '1' })), { value: '182.0', calculated: true })

  const z = Object.fromEntries([...F.adultBiometryFields, ...F.adultMModeFields].filter((f) => f.z).map((f, i) => [`${f.key}ZScore`, `-1.${i}`]))
  const after = merged(z)
  Object.entries(z).forEach(([k, v]) => assert.equal(after[k], v, k))
})

test('report rows carry their unit; LV FS stays on screen only', () => {
  const rows = P.reportRows(F.adultMModeFields, merged({ lvidD: '5', lvidS: '3', mmLa: '3.6', mmAo: '3' }))
  assert.deepEqual(rows.map((r) => `${r.label} ${r.val} ${r.unit} ${r.calculated}`), ['LVID d 5 cm false', 'LVID s 3 cm false', 'LA 3.6 cm false', 'AO 3 cm false', 'LA/AO 1.20  true'])
})

test('save and reopen changes nothing', () => {
  const d = merged(Object.fromEntries(manual.map((k, i) => [k, String((i % 7) + 1.25)])))
  let again = d
  for (let i = 0; i < 3; i++) again = merged(JSON.parse(JSON.stringify(again)))
  assert.deepEqual(again, d)
})

test('old reports: earlier dimensions stay cm, anatomy keys migrate cleanly, retired fields stay visible', () => {
  const old = {
    tvAnnulus: '3.1', mvAnnulus: '2.8', lvedd: '5.1', tapSe: '21', avMeanGrad: '12', mvE: '0.8',
    lvMass: '160', interatrialSeptum: 'Normal', rwt: '0.4', situs: 'Solitus', avJunction: 'Normal',
    atria: 'Normal', ascendingAorta: 'Dilated root', headerComments: 'H',
    customMeasurements: [{ name: 'X', value: '2', unit: 'mm' }],
  }
  const migrated = A.migrateAdultData(old)
  assert.equal(migrated.tvAnnulus, '3.1')
  assert.equal(migrated.abdominalSitus, 'Solitus')
  assert.equal(migrated.cardiacSitus, 'Solitus')
  assert.equal(migrated.avConnection, 'Normal')
  assert.equal(migrated.leftAtrium, 'Normal')
  assert.equal(migrated.rightAtrium, 'Normal')
  assert.equal(migrated.aortaComment, 'Dilated root')

  const shown = (tab) => Object.fromEntries(A.adultRetiredEntries(migrated, tab).map((e) => [e.key, `${e.label}: ${e.val}`]))
  assert.deepEqual(shown('2D Measurements'), { mvAnnulus: 'MV Annulus (view not specified): 2.8 cm', lvedd: 'LVEDD: 5.1 cm', tapSe: 'TAPSE: 21 mm', customMeasurements: 'Custom measurements: X: 2 mm' })
  assert.deepEqual(shown('Pulsed Doppler'), { avMeanGrad: 'AoV mean gradient: 12 mmHg', mvE: 'MV E: 0.8 (unit not recorded)' })
  assert.deepEqual(shown('M Mode'), { lvMass: 'LV mass: 160 g', rwt: 'Relative wall thickness: 0.4' })
  assert.deepEqual(shown('Anatomy'), { interatrialSeptum: 'Interatrial septum: Normal' })
  assert.deepEqual(shown('Final Impression'), { headerComments: 'Header comments: H' })
})

test('Default Normal fills blank dropdowns only and writes no impression', () => {
  const { data, applied } = A.applyAdultNormals({ mitralValve: 'Abnormal', mitralValveComment: 'MVP', mpa: '2.4' })
  assert.deepEqual([data.mitralValve, data.mitralValveComment, data.mpa], ['Abnormal', 'MVP', '2.4'])
  assert.deepEqual([data.abdominalSitus, data.cardiacSitus, data.interventricularSeptum, data.pda, data.vaConnection], ['Solitus', 'Solitus', 'Intact', 'Absent', 'Concordant'])
  assert.ok(!('mitralValve' in applied) && !('impression' in data))
})

test('Clear removes report content and results, keeps identity and images', () => {
  const c = A.clearAdultData(merged({ reportTitle: 'T', indication: 'I', visitId: '9', selectedImageIds: ['1'], height: '170', weight: '70', mpa: '2', mpaZScore: '1', abdominalSitus: 'Solitus', abdominalSitusComment: 'c', comments: 'x', headerComments: 'h', impression: 'y' }))
  assert.deepEqual([c.reportTitle, c.indication, c.visitId, c.selectedImageIds, c.impression, c.disclaimer], ['T', 'I', '9', ['1'], '', F.ADULT_DISCLAIMER])
  for (const k of ['height', 'bsa', 'bmi', 'mpa', 'mpaZScore', 'abdominalSitus', 'abdominalSitusComment', 'comments', 'headerComments']) assert.ok(!(k in c), k)
  const filled = A.applyAdultNormals({ disclaimer: F.ADULT_DISCLAIMER })
  assert.equal(A.adultHasContentBeyond(merged(filled.data), filled.applied), false)
  assert.equal(A.adultHasContentBeyond({ ...filled.data, mpa: '1' }, filled.applied), true)
})

test("a report never opens on another visit; one with no visit recorded still opens", () => {
  const t = F.ADULT_TYPE
  const scans = [{ id: 10, visit_id: 1, scan_type: t }, { id: 11, visit_id: 2, scan_type: t }]
  const pick = (o) => { const r = A.selectAdultStudy({ scans, visitCount: 2, ...o }); return [r.report?.id ?? null, r.scanId] }
  const linked = [{ id: 5, scan_id: 10, scan_type: t, findings: '{}' }]
  assert.deepEqual(pick({ reports: linked, visitId: '1' }), [5, '10'])
  assert.deepEqual(pick({ reports: linked, visitId: '2' }), [null, '11'])
  assert.deepEqual(pick({ reports: linked, visitId: '2', urlScanId: '10' }), [null, '11'])
  assert.deepEqual(pick({ reports: [{ id: 7, scan_id: null, scan_type: t, findings: '{}' }], visitId: '2' }), [7, '11'])
  assert.deepEqual(pick({ reports: [{ id: 8, scan_id: 10, scan_type: 'Pediatric Echo' }], visitId: '1' }), [null, '10'])
})
