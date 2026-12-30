// Run with: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import * as F from '../src/data/pediatricEchoFields.js'
import * as P from '../src/utils/pediatricEcho.js'

test('tabs are the eight in the MOM, in order', () => {
  assert.deepEqual(F.pediatricTabs, ['Patient Information', 'Anatomy', '2D Measurements', 'Pulsed Doppler', 'M Mode', 'Images', 'Final Impression', 'Preview'])
})

test('no field key is used twice and every normal is a real option', () => {
  const keys = [...F.pediatricAnatomyFields, ...F.pediatric2DFields, ...F.pediatricDopplerFields, ...F.pediatricMModeFields].map((f) => f.key)
  assert.equal(new Set(keys).size, keys.length)
  F.pediatricAnatomyFields.forEach((f) => assert.ok(f.options.includes(f.normal), f.key))
  F.pediatricRetiredFields.forEach((f) => assert.ok(!keys.includes(f.key), f.key))
})

test('calculations', () => {
  const c = P.calculatePediatric({
    height: '100', weight: '16', pdTvE: '0.6', pdTvA: '0.4', pdRvWallEPrime: '0.12', pdMvE: '0.9', pdLvWallEPrime: '0.15',
    pdTrJetPeakVel: '2.5', pdAoVPeakVel: '3', pdPulVPeakVel: '1', mmLa: '24', mmAo: '20',
    ivsD: '6', lvidD: '35', lvidS: '21', lvpwD: '6',
  })
  assert.equal(c.bsa, '0.67')
  assert.equal(c.bmi, '16.0')
  assert.equal(c.pdTvEaRatio, '1.50')
  assert.equal(c.pdTvEePrimeRatio, '5.0')
  assert.equal(c.pdMvEePrimeRatio, '6.0')
  assert.equal(c.pdTrJetPeakGradCalc, '25.0')
  assert.equal(c.pdAoVPeakGradCalc, '36.0')
  assert.equal(c.pdPulVPeakGradCalc, '4.0')
  assert.equal(c.laAoRatio, '1.20')
  assert.equal(c.lvFsCalc, '40.0')
  assert.equal(c.lvMassDCalc, (0.832 * (4.7 ** 3 - 3.5 ** 3) + 0.6).toFixed(1))
})

test('missing, zero and invalid inputs give blanks, never NaN or Infinity', () => {
  for (const v of ['', '0', 'abc', null, undefined, '-3', 'Infinity']) {
    const keys = [...F.pediatricBodyKeys, ...F.pediatric2DKeys, ...F.pediatricDopplerKeys, ...F.pediatricMModeKeys]
    const c = P.calculatePediatric(Object.fromEntries(keys.map((k) => [k, v])))
    assert.ok(Object.values(c).every((x) => x === ''), `input ${v}`)
  }
  assert.equal(P.calculatePediatric({ pdTvE: '1', pdTvA: '0' }).pdTvEaRatio, '')
})

test('clearing an input removes the stale saved result', () => {
  const saved = { height: '', weight: '16', bsa: '0.67' }
  assert.equal({ ...saved, ...P.calculatePediatric(saved) }.bsa, '')
})

test('a manual gradient is reported as manual; the derived one is flagged', () => {
  const field = F.pediatricDopplerFields.find((f) => f.key === 'pdAoVPeakGrad')
  assert.deepEqual(P.reportedValue(field, { pdAoVPeakGrad: '40', pdAoVPeakGradCalc: '36.0' }), { value: '40', calculated: false })
  assert.deepEqual(P.reportedValue(field, { pdAoVPeakGradCalc: '36.0' }), { value: '36.0', calculated: true })
})

test('Z-scores stay blank without a reference and work once one is registered', () => {
  const data = { height: '100', weight: '36', mpa: '2' }
  assert.equal(P.calculatePediatric(data, {}).mpaZScoreCalc, '')
  const refs = { mpa: { source: 'test only', zScore: ({ value, bsa }) => value / bsa - 1 } }
  assert.equal(P.calculatePediatric(data, refs).mpaZScoreCalc, '1.00')
  assert.equal(P.calculatePediatric({ mpa: '2' }, refs).mpaZScoreCalc, '')
})

test('old reports: units converted once, values kept', () => {
  const old = {
    tvAnnulus: '21.5', rvidD: '12', tapse: '18', pdTrJetE: '2.5', situs: 'Solitus', situsComment: 'c', avJunction: 'Concordant',
    atria: 'Abnormal', atriaComment: 'RA dilated', ascendingAorta: 'Mildly dilated', pulmonaryValve: 'normal', mvAnnulus: '20',
  }
  const n = P.migratePediatricData(old)
  assert.equal(n.tvAnnulus, '21.5')
  assert.equal(n.rvidD, '12')
  assert.equal(n.tapse, '18')
  assert.equal(n.pdTrJetE, '250')
  assert.equal(n.abdominalSitus, 'Solitus')
  assert.equal(n.cardiacSitus, 'Solitus')
  assert.equal(n.abdominalSitusComment, 'c')
  assert.equal(n.avConnection, 'Concordant')
  assert.equal(n.aorta, undefined)
  assert.equal(n.aortaComment, 'Mildly dilated')
  assert.equal(n.pulmonaryValve, 'Normal')
  assert.equal(P.retiredEntries(n, 'Anatomy')[0].comment, 'RA dilated')
  assert.equal(P.retiredEntries(n, '2D Measurements')[0].val, '20 mm')
  assert.deepEqual(P.migratePediatricData(n), n)
  const both = P.migratePediatricData({ atria: 'Normal' })
  assert.deepEqual([both.leftAtrium, both.rightAtrium, both.atria], ['Normal', 'Normal', undefined])
})

test('Default Normal fills blanks only and never contradicts a finding', () => {
  const fresh = P.applyPediatricNormals({}, 'ALL NORMAL')
  assert.equal(fresh.data.interventricularSeptum, 'Intact')
  assert.equal(fresh.data.pda, 'Absent')
  assert.equal(fresh.data.impression, 'ALL NORMAL')
  assert.ok(!('mpa' in fresh.applied))
  const mine = P.applyPediatricNormals({ interventricularSeptum: 'VSD Present', interventricularSeptumComment: '3 mm', mpa: '1.2' }, 'ALL NORMAL')
  assert.equal(mine.data.interventricularSeptum, 'VSD Present')
  assert.equal(mine.data.interventricularSeptumComment, '3 mm')
  assert.equal(mine.data.mpa, '1.2')
  assert.equal(mine.data.impression, undefined)
})

test('Clear removes all report content but keeps identity', () => {
  const data = { reportTitle: 'T', indication: 'I', primaryConsultant: 'D', height: '100', bsa: '1', mpa: '1', mpaZScore: '2', aorta: 'Normal', comments: 'x', impression: 'y', disclaimer: 'z', footerComments: 'f', auditorComments: 'a', icdComments: [{ code: 'Q21' }], firstLine: 'l', selectedImageIds: ['1'], imageMeta: { 1: { view: 'Subcostal' } } }
  const c = P.clearPediatricData(data)
  assert.deepEqual([c.reportTitle, c.indication, c.primaryConsultant, c.selectedImageIds], ['T', 'I', 'D', ['1']])
  for (const k of ['height', 'bsa', 'mpa', 'mpaZScore', 'aorta', 'comments', 'footerComments', 'auditorComments', 'firstLine']) assert.ok(!(k in c), k)
  assert.deepEqual([c.impression, c.disclaimer, c.icdComments, c.imageMeta], ['', '', [], {}])
  const { data: filled, applied } = P.applyPediatricNormals({}, 'N')
  assert.equal(P.hasContentBeyond(filled, applied), false)
  assert.equal(P.hasContentBeyond({ ...filled, mpa: '1' }, applied), true)
})

test('study matching never crosses visits', () => {
  const t = 'Pediatric Echo'
  const scans = [{ id: 10, visit_id: 1, scan_type: t }, { id: 11, visit_id: 2, scan_type: t }]
  const reports = [{ id: 5, scan_id: 10, visit_id: 1, scan_type: t }]
  const pick = (o) => { const r = P.selectPediatricStudy({ reports, scans, visitCount: 2, ...o }); return [r.report?.id ?? null, r.scanId] }
  assert.deepEqual(pick({ urlScanId: '10', visitId: '1' }), [5, '10'])
  assert.deepEqual(pick({ urlScanId: '11', visitId: '2' }), [null, '11'])
  // Another visit picked on the page while the URL still names the first scan
  assert.deepEqual(pick({ urlScanId: '10', visitId: '2' }), [null, '11'])
  assert.deepEqual(pick({ visitId: '1' }), [5, '10'])
  const loose = [{ id: 7, scan_id: null, scan_type: t, findings: '{}' }]
  assert.deepEqual(pick({ reports: loose, visitId: '2', visitCount: 1 }), [7, '11'])
  assert.deepEqual(pick({ reports: loose, visitId: '2' }), [null, '11'])
})

test('unit of every stored measurement: changing one needs a new schema version and a migration', () => {
  assert.equal(P.PED_SCHEMA_VERSION, 3)
  const byUnit = {}
  ;[...F.pediatric2DFields, ...F.pediatricDopplerFields, ...F.pediatricMModeFields].forEach((f) => (byUnit[f.unit] ??= []).push(f.key))
  assert.deepEqual(Object.fromEntries(Object.entries(byUnit).map(([u, keys]) => [u, keys.sort().join(' ')])), {
    cm: 'pdAoVLvotVti pdPulVRvotVti',
    mm: 'aoSinus archDistal archProximal ascendingAo avAnnulus descendingAo ivsD ivsS lpa lvidD lvidS lvpwD lvpwS mapse mmAo mmLa mpa mvAnnulus4ch mvAnnulusLat pvAnnulus rpa rvidD stj tapse tvAnnulus',
    'cm/s': 'pdTrJetE',
    'm/s': 'pdAoVPeakVel pdLvWallAPrime pdLvWallEPrime pdLvWallS pdMvA pdMvE pdPulVPeakVel pdRvWallAPrime pdRvWallEPrime pdRvWallS pdSeptalAPrime pdSeptalEPrime pdSeptalS pdTrJetA pdTrJetPeakVel pdTvA pdTvE',
    mmHg: 'pdAoVMeanGrad pdAoVPeakGrad pdMvMeanGrad pdMvPeakGrad pdPulVMeanGrad pdPulVPeakGrad pdTrJetMeanGrad pdTrJetPeakGrad pdTvMeanGrad pdTvPeakGrad',
    ms: 'pdAoVArDecelTime pdAoVArPht pdAoVEjectionTime pdMvDecelTime pdPulVPaAccelTime',
    '%': 'lvFsCalc',
    g: 'lvMassD',
    '': 'laAoRatio pdMvEePrimeRatio pdTvEaRatio pdTvEePrimeRatio',
  })
})

test('M Mode groups', () => {
  assert.deepEqual(F.pediatricMModeSections.map((s) => [s.title, s.fields.map((f) => f.key).join(' ')]), [
    ['Right Ventricle', 'rvidD tapse'],
    ['Interventricular Septum', 'ivsD ivsS'],
    ['Left Ventricle', 'lvidD lvidS lvpwD lvpwS mapse'],
    ['Left Atrium and Aorta', 'mmLa mmAo'],
    ['Derived Calculations', 'laAoRatio lvFsCalc lvMassD'],
  ])
})

test('LV mass: published example (LVID 47, IVS 9, PW 9 mm = 142.7 g), end-diastolic inputs only', () => {
  const d = { lvidD: '47', ivsD: '9', lvpwD: '9' }
  assert.equal(P.calculatePediatric(d).lvMassDCalc, '142.7')
  assert.equal(P.calculatePediatric({ ...d, lvidS: '30', ivsS: '12', lvpwS: '14' }).lvMassDCalc, '142.7')
  for (const k of Object.keys(d)) assert.equal(P.calculatePediatric({ ...d, [k]: '' }).lvMassDCalc, '', k)
})

test('LV FS needs systole smaller than diastole', () => {
  assert.equal(P.calculatePediatric({ lvidD: '3', lvidS: '3.2' }).lvFsCalc, '')
  assert.equal(P.calculatePediatric({ lvidD: '3', lvidS: '3' }).lvFsCalc, '')
})

test("tissue Doppler: each E/E' uses its own wall and nothing else", () => {
  const e = { pdTvE: '0.6', pdMvE: '0.9' }
  const ratios = (extra) => { const c = P.calculatePediatric({ ...e, ...extra }); return [c.pdTvEePrimeRatio, c.pdMvEePrimeRatio] }
  assert.deepEqual(ratios({ pdRvWallEPrime: '0.1' }), ['6.0', ''])
  assert.deepEqual(ratios({ pdLvWallEPrime: '0.1' }), ['', '9.0'])
  for (const k of ['pdSeptalEPrime', 'pdSeptalAPrime', 'pdSeptalS', 'pdRvWallAPrime', 'pdRvWallS', 'pdLvWallAPrime', 'pdLvWallS']) {
    assert.ok(F.pediatricDopplerKeys.includes(k), k)
    assert.deepEqual(ratios({ [k]: '0.1' }), ['', ''], k)
  }
})

test('results follow their inputs', () => {
  let d = { pdTvE: '0.6', pdTvA: '0.4', pdAoVPeakVel: '2' }
  const apply = (patch) => { d = { ...d, ...patch }; d = { ...d, ...P.calculatePediatric(d) } }
  apply({})
  assert.deepEqual([d.pdTvEaRatio, d.pdAoVPeakGradCalc], ['1.50', '16.0'])
  apply({ pdTvA: '0.6', pdAoVPeakVel: '2.25' })
  assert.deepEqual([d.pdTvEaRatio, d.pdAoVPeakGradCalc], ['1.00', '20.3'])
  apply({ pdTvA: '', pdAoVPeakVel: '' })
  assert.deepEqual([d.pdTvEaRatio, d.pdAoVPeakGradCalc], ['', ''])
})

test('calculation never writes to a manual field', () => {
  const manual = new Set([...F.pediatricBodyKeys, ...F.pediatric2DKeys, ...F.pediatricDopplerKeys, ...F.pediatricMModeKeys])
  Object.keys(P.calculatePediatric({})).forEach((k) => assert.ok(!manual.has(k), k))
})

test('manual Z-score survives and wins; an automatic one is flagged', () => {
  const field = F.pediatric2DFields.find((f) => f.key === 'mpa')
  const row = (d) => { const [r] = P.reportRows([field], d); return [r.z, r.zCalculated] }
  const data = { mpa: '1.4', mpaZScore: '-1.2' }
  assert.deepEqual(row({ ...data, ...P.calculatePediatric(data) }), ['-1.2', false])
  assert.deepEqual(row({ ...data, mpaZScoreCalc: '0.50' }), ['-1.2', false])
  assert.deepEqual(row({ mpa: '1.4', mpaZScoreCalc: '0.50' }), ['0.50', true])
})

test('save and reopen changes nothing, however many times', () => {
  const all = [...F.pediatricBodyKeys, ...F.pediatric2DKeys, ...F.pediatricDopplerKeys, ...F.pediatricMModeKeys]
  const typed = Object.fromEntries(all.map((k, i) => [k, String((i % 7) + 1.25)]))
  let d = { ...typed, pedSchemaVersion: P.PED_SCHEMA_VERSION }
  d = { ...d, ...P.calculatePediatric(d) }
  let again = d
  for (let i = 0; i < 3; i++) {
    again = P.migratePediatricData(JSON.parse(JSON.stringify(again)))
    again = { ...again, ...P.calculatePediatric(again) }
  }
  assert.deepEqual(again, d)
})

test('earlier forms: same measurement moves over, ambiguous velocities are never converted', () => {
  const n = P.migratePediatricData({
    ascendingAorta: '18', aorticAnnulus: '12', aorticSinus: '16', rvId: '11', mvE: '90', trVmax: '2.4', pericardium: 'Absent',
    lvFs: '35', lvidD: '35', lvidS: '21', la: '20',
  })
  assert.deepEqual([n.ascendingAo, n.avAnnulus, n.aoSinus, n.rvidD, n.pericardialEffusion], ['18', '12', '16', '11', 'Absent'])
  assert.equal(n.aortaComment, undefined)
  const shown = (tab) => Object.fromEntries(P.retiredEntries(n, tab).map((e) => [e.key, e.val]))
  assert.deepEqual(shown('Pulsed Doppler'), { mvE: '90 (unit not recorded)', trVmax: '2.4 (unit not recorded)' })
  assert.deepEqual(shown('2D Measurements'), { la: '20 mm' })
  assert.deepEqual(shown('M Mode'), { lvFs: '35 %' })
  assert.equal(P.calculatePediatric(n).lvFsCalc, '40.0')
  assert.deepEqual(P.migratePediatricData(n), n)
  // Both names filled: neither is overwritten, the older one stays visible.
  const both = P.migratePediatricData({ aorticAnnulus: '12', avAnnulus: '13' })
  assert.equal(both.avAnnulus, '13')
  assert.equal(P.retiredEntries(both, '2D Measurements')[0].val, '12 mm')
  // Text that is not a number is left as typed.
  assert.equal(P.migratePediatricData({ mpa: 'approx 14' }).mpa, 'approx 14')
})

test('report rows: unit, calculated flag and basis; screen-only values stay out', () => {
  const d = { pdMvE: '0.9', pdLvWallEPrime: '0.15', lvidD: '35', lvidS: '21' }
  const full = { ...d, ...P.calculatePediatric(d) }
  const ee = P.reportRows(F.pediatricDopplerFields, full).find((r) => r.val === '6.0')
  assert.deepEqual([ee.calculated, ee.basis], [true, "LV wall E'"])
  assert.deepEqual(P.reportRows(F.pediatricMModeFields, full).map((r) => `${r.label} ${r.val} ${r.unit}`), ['LVID d 35 mm', 'LVID s 21 mm'])
})

test('version 2 reports (cm) are converted to mm once; RVID d was already mm', () => {
  const v2 = { pedSchemaVersion: 2, tvAnnulus: '2.15', descendingAo: '1.1', lvidD: '3.5', tapse: '1.8', rvidD: '12', mpa: 'approx 1.4', lvMassD: '70' }
  const n = P.migratePediatricData(v2)
  assert.deepEqual([n.tvAnnulus, n.descendingAo, n.lvidD, n.tapse, n.rvidD, n.mpa, n.lvMassD], ['21.5', '11', '35', '18', '12', 'approx 1.4', '70'])
  assert.equal(n.pedSchemaVersion, 3)
  assert.deepEqual(P.migratePediatricData(n), n)
})

test('Z-scores match Echo_Zscore_Calculator.xlsx (8 y, 128 cm, 25 kg, values in mm)', () => {
  const base = { height: '128', weight: '25', ageYears: '8' }
  const z = (key, value) => P.calculatePediatricZScore(key, { ...base, [key]: value })
  const hay = 0.024265 * 25 ** 0.5378 * 128 ** 0.3964
  const dub = 0.007184 * 25 ** 0.425 * 128 ** 0.725
  assert.equal(z('tvAnnulus', '25'), ((2.5 - 2.36 * hay ** 0.5) / (0.29 * hay ** 0.5)).toFixed(2))
  const ln = 0.105 + 2.859 * dub - 2.119 * dub ** 2 + 0.552 * dub ** 3
  assert.equal(z('lvidD', '38'), ((Math.log(3.8) - ln) / Math.sqrt(0.01)).toFixed(2))
  assert.equal(z('tapse', '19'), ((1.9 - 1.97) / ((2.28 - 1.67) / 4)).toFixed(2))
})
