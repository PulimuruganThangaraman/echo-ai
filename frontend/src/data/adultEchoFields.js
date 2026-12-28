// Adult Echo report definition: tabs, sections, fields and units.
// UI structure matches Pediatric Echo (8 tabs, identical headings/grouping/layout), while retaining Adult
// clinical formulas, disclaimer and backward compatibility with earlier Adult reports.
import { adult2D, adultDoppler, aortic, echoSections, mMode, pisa } from './clinicalFields.js'

export const ADULT_TYPE = 'Adult Echo'

export const ADULT_TABS = {
  patient: 'Patient Information',
  anatomy: 'Anatomy',
  twoD: '2D Measurements',
  doppler: 'Pulsed Doppler',
  mMode: 'M Mode',
  images: 'Images',
  impression: 'Final Impression',
  preview: 'Preview',
}
export const adultTabs = Object.values(ADULT_TABS)

// Wording already used by the separate Adult Echo page; the fetal text does not apply to an adult.
export const ADULT_DISCLAIMER =
  'Limitation of Adult Echocardiography is to be understood as intention of Adult Echo is to assess cardiac structure and function. Technical quality and patient acoustics may limit visualization.'

// ---- Patient Information ----
export const adultBodyFields = [
  { key: 'height', label: 'Height', unit: 'cm' },
  { key: 'weight', label: 'Weight', unit: 'kg' },
  { key: 'bsa', label: 'BSA', unit: 'm²', calc: 'only', formula: 'Mosteller: √(height cm × weight kg ÷ 3600)' },
  { key: 'bmi', label: 'BMI', unit: 'kg/m²', calc: 'only', formula: 'Weight kg ÷ (height m)²' },
]

// ---- Anatomy ----
// `normal` is the value Default Normal applies.
const finding = (key, label, options, normal, comment = true) => ({
  key, label, type: 'select', options, normal, comment, addable: true,
})
const NORMAL_ABNORMAL = ['Normal', 'Abnormal']
const SITUS = ['Solitus', 'Inversus', 'Ambiguous']
const ATRIUM = ['Normal', 'Abnormal', 'Dilated', 'Small']
const AV_VALVE = ['Normal', 'Abnormal', 'Dilated', 'Small', 'Hypoplastic', 'Atretic']
const PULMONARY_ARTERY = ['Normal', 'Abnormal', 'Dilated', 'Small', 'Hypoplastic']
const lesion = (key, abbr, comment = false) =>
  finding(key, abbr, ['Absent', 'Present', `Mild ${abbr}`, `Moderate ${abbr}`, `Severe ${abbr}`], 'Absent', comment)

// Each inner array is one card: a structure together with its related lesions.
const section = (title, cards) => ({ title, cards, fields: cards.flat() })

export const adultAnatomySections = [
  section('Situs and Connections', [
    [finding('abdominalSitus', 'Abdominal Situs', SITUS, 'Solitus')],
    [finding('cardiacSitus', 'Cardiac Situs', SITUS, 'Solitus')],
    [finding('cardiacPosition', 'Cardiac Position', ['Levocardia', 'Dextrocardia', 'Mesocardia'], 'Levocardia')],
    [finding('systemicVenous', 'Systemic Veins', NORMAL_ABNORMAL, 'Normal')],
    [finding('pulmonaryVenous', 'Pulmonary Veins', NORMAL_ABNORMAL, 'Normal')],
  ]),
  section('Atria and Septum', [
    [finding('leftAtrium', 'Left Atrium', ATRIUM, 'Normal')],
    [finding('rightAtrium', 'Right Atrium', ATRIUM, 'Normal')],
    [finding('atrialSeptum', 'Atrial Septum (Prim/Sec/Sinus)', ['Intact', 'Defective', 'PFO Present'], 'Intact')],
    [finding('avConnection', 'Atrio-ventricular Connection', ['Normal', 'Discordant', 'Concordant', 'Single'], 'Normal')],
  ]),
  section('Valves', [
    [finding('tricuspidValve', 'Tricuspid Valve', AV_VALVE, 'Normal'), lesion('tricuspidRegurgitation', 'TR'), lesion('tricuspidStenosis', 'TS')],
    [finding('mitralValve', 'Mitral Valve', AV_VALVE, 'Normal'), lesion('mitralRegurgitation', 'MR', true), lesion('mitralStenosis', 'MS')],
    [finding('aorticValve', 'Aortic Valve', ['Tricuspid, Normal', 'Abnormal'], 'Tricuspid, Normal'), lesion('aorticRegurgitation', 'AR'), lesion('aorticStenosis', 'AS')],
    [finding('pulmonaryValve', 'Pulmonary Valve', NORMAL_ABNORMAL, 'Normal'), lesion('pulmonaryRegurgitation', 'PR'), lesion('pulmonaryStenosis', 'PS')],
  ]),
  section('Ventricles and Septum', [
    [finding('rightVentricle', 'RV Size & Contractility', NORMAL_ABNORMAL, 'Normal')],
    [finding('leftVentricle', 'LV Size & Contractility', NORMAL_ABNORMAL, 'Normal')],
    [finding('interventricularSeptum', 'Ventricular Septum', ['Intact', 'VSD Present'], 'Intact')],
    [finding('vaConnection', 'Ventriculo-arterial Connection', ['Concordant', 'Discordant', 'DORV', 'Single'], 'Concordant')],
  ]),
  section('Arteries and Great Vessels', [
    [finding('aorta', 'Aorta', NORMAL_ABNORMAL, 'Normal')],
    [finding('coronaries', 'Coronaries', NORMAL_ABNORMAL, 'Normal')],
    [finding('mainPulmonaryArtery', 'Pulmonary Artery (Main)', PULMONARY_ARTERY, 'Normal')],
    [finding('branchPulmonaryArteries', 'Pulmonary Artery (Branches)', PULMONARY_ARTERY, 'Normal')],
    [finding('aorticArch', 'Aortic Arch', ['Normal, Left Sided', 'Right Sided', 'CoA', 'Hypoplastic'], 'Normal, Left Sided')],
    [finding('pda', 'PDA', ['Absent', 'Present'], 'Absent')],
  ]),
  section('Pericardium', [
    [finding('pericardialEffusion', 'Pericardial Effusion', ['Absent', 'Present'], 'Absent', false)],
  ]),
]
export const adultFindingSections = adultAnatomySections
export const adultFindingFields = adultAnatomySections.flatMap((s) => s.fields)

// ---- Measurements ----
// `unit` is the only place a unit is defined: inputs, preview and print all read it.
// calc: 'only'   -> read-only, stored under `key`
// calc: 'assist' -> manual entry under `key`; the derived value is kept apart under `${key}Calc`
const UNCONFIRMED_UNIT = { note: 'Unit is not stated in the workbook; to be confirmed by the doctor' }
const m = (key, label, unit, extra = {}) => ({ key, label, unit, ...extra })
const cm = (key, label, extra) => m(key, label, 'cm', { z: true, ...extra })

export const adultBiometrySections = [
  {
    title: 'Annular Measurements',
    fields: [
      cm('tvAnnulus', 'TV Annulus'),
      cm('mvAnnulus4ch', 'MV Annulus – 4CH'),
      cm('mvAnnulusLat', 'MV Annulus – Lateral'),
      cm('avAnnulus', 'AoV Annulus'),
      cm('pvAnnulus', 'PV Annulus'),
    ],
  },
  {
    title: 'Pulmonary Artery Measurements',
    fields: [cm('mpa', 'MPA'), cm('rpa', 'RPA'), cm('lpa', 'LPA')],
  },
  {
    title: 'Aortic Measurements',
    fields: [
      cm('aoSinus', 'Ao Sinus'),
      cm('stj', 'Ao STJ'),
      cm('ascendingAo', 'AAO'),
      cm('descendingAo', 'DAO'),
      cm('archProximal', 'Arch – Proximal'),
      cm('archDistal', 'Arch – Distal'),
    ],
  },
]

const BERNOULLI = '4 × (peak velocity in m/s)², simplified Bernoulli'
const peakVel = (p) => m(`${p}PeakVel`, 'Peak Velocity', 'm/s')
const peakGrad = (p, assist = true) =>
  m(`${p}PeakGrad`, 'Peak Gradient', 'mmHg', assist ? { calc: 'assist', formula: BERNOULLI } : {})
const meanGrad = (p) => m(`${p}MeanGrad`, 'Mean Gradient', 'mmHg')
const eWave = (p, unit = 'm/s') => m(`${p}E`, 'E Velocity', unit)
const aWave = (p) => m(`${p}A`, 'A Velocity', 'm/s')

export const adultDopplerSites = [
  {
    title: 'Tricuspid Valve', abbr: 'TV',
    fields: [
      eWave('pdTv'), aWave('pdTv'),
      m('pdTvEaRatio', 'E/A Ratio', '', { calc: 'only', formula: 'TV E ÷ TV A' }),
      m('pdTvEePrimeRatio', "E/E' Ratio", '', { calc: 'only', formula: "TV E ÷ RV wall E' (Tissue Doppler)", basis: "RV wall E'" }),
      peakGrad('pdTv', false), meanGrad('pdTv'),
    ],
  },
  {
    title: 'TR Jet', abbr: '',
    fields: [eWave('pdTrJet', 'cm/s'), aWave('pdTrJet'), peakVel('pdTrJet'), peakGrad('pdTrJet'), meanGrad('pdTrJet')],
  },
  {
    title: 'Mitral Valve', abbr: 'MV',
    fields: [
      eWave('pdMv'), aWave('pdMv'),
      m('pdMvEePrimeRatio', "E/E' Ratio", '', { calc: 'only', formula: "MV E ÷ LV wall E' (Tissue Doppler)", basis: "LV wall E'" }),
      peakGrad('pdMv', false), meanGrad('pdMv'),
      m('pdMvDecelTime', 'Deceleration Time', 'ms'),
    ],
  },
  {
    title: 'Aortic Valve', abbr: 'AoV',
    fields: [
      peakVel('pdAoV'), peakGrad('pdAoV'), meanGrad('pdAoV'),
      m('pdAoVArPht', 'AR Pressure Half Time', 'ms'),
      m('pdAoVArDecelTime', 'AR Deceleration Time', 'ms'),
      m('pdAoVEjectionTime', 'Ejection Time', 'ms', UNCONFIRMED_UNIT),
      m('pdAoVLvotVti', 'LVOT VTI', 'cm', UNCONFIRMED_UNIT),
    ],
  },
  {
    title: 'Pulmonary Valve', abbr: 'Pul V',
    fields: [
      peakVel('pdPulV'), peakGrad('pdPulV'), meanGrad('pdPulV'),
      m('pdPulVRvotVti', 'RVOT VTI', 'cm', UNCONFIRMED_UNIT),
      m('pdPulVPaAccelTime', 'PA Acceleration Time', 'ms'),
    ],
  },
]

const tdiSite = (prefix, title) => ({
  title,
  fields: [m(`${prefix}EPrime`, "E'", 'm/s'), m(`${prefix}APrime`, "A'", 'm/s'), m(`${prefix}S`, 'S', 'm/s')],
})
export const adultTdiSites = [tdiSite('pdRvWall', 'RV Wall'), tdiSite('pdLvWall', 'LV Wall'), tdiSite('pdSeptal', 'Septal')]

export const ADULT_LV_MASS_FORMULA =
  'ASE-corrected cube formula: 0.8 × 1.04 × [(IVSd + LVIDd + LVPWd)³ − LVIDd³] + 0.6 g, all in cm'

export const adultMModeSections = [
  { title: 'Right Ventricle', fields: [m('rvidD', 'RVID d', 'mm', { z: true }), cm('tapse', 'TAPSE')] },
  { title: 'Interventricular Septum', fields: [cm('ivsD', 'IVS d'), cm('ivsS', 'IVS s')] },
  {
    title: 'Left Ventricle',
    fields: [cm('lvidD', 'LVID d'), cm('lvidS', 'LVID s'), cm('lvpwD', 'LVPW d'), cm('lvpwS', 'LVPW s'), cm('mapse', 'MAPSE')],
  },
  { title: 'Left Atrium and Aorta', fields: [cm('mmLa', 'LA'), cm('mmAo', 'AO')] },
  {
    title: 'Derived Calculations',
    fields: [
      m('laAoRatio', 'LA/AO', '', { z: true, calc: 'only', formula: 'LA ÷ AO' }),
      m('lvFsCalc', 'LV Fractional Shortening', '%', { calc: 'only', screenOnly: true, formula: '(LVID d − LVID s) ÷ LVID d × 100' }),
      m('lvMassD', 'LV Mass d', 'g', { calc: 'assist', formula: ADULT_LV_MASS_FORMULA }),
    ],
  },
]

export const adultBiometryFields = adultBiometrySections.flatMap((s) => s.fields)
export const adultDopplerFields = [...adultDopplerSites, ...adultTdiSites].flatMap((s) => s.fields)
export const adultMModeFields = adultMModeSections.flatMap((s) => s.fields)
const manualKeys = (fields) => fields.filter((f) => f.calc !== 'only').map((f) => f.key)
export const adultBodyKeys = manualKeys(adultBodyFields)
export const adultBiometryKeys = manualKeys(adultBiometryFields)
export const adultDopplerKeys = manualKeys(adultDopplerFields)
export const adultMModeKeys = manualKeys(adultMModeFields)

// ---- Values saved by earlier Adult forms that have no field in this one ----
// Shown read-only with the unit that form displayed, so nothing recorded disappears from an old report.
const currentKeys = new Set(
  [...adultBodyFields, ...adultFindingFields, ...adultBiometryFields, ...adultDopplerFields, ...adultMModeFields].map((f) => f.key),
)
// On 18 Dec 2026 the fetal layout (cm/s) was briefly used for adults with these same keys (m/s before), so their
// unit cannot be recovered from the report.
const UNKNOWN_UNIT_KEYS = new Set(['mvE', 'mvA', 'tvE', 'tvA', 'avVmax', 'pvVmax', 'trVmax'])
const retired = (tab, fields) =>
  fields
    .flatMap((f) => (f.sideKey ? [f, { key: f.sideKey, label: f.sideLabel }] : [f]))
    .filter((f) => !currentKeys.has(f.key))
    .map((f) => {
      const [, name, unit] = f.label.match(/^(.*) \(([^()]+)\)$/) || [null, f.label, '']
      return {
        tab,
        key: f.key,
        label: name,
        unit: UNKNOWN_UNIT_KEYS.has(f.key) ? '(unit not recorded)' : unit,
        commentKey: `${f.key}Comment`,
        zKey: `${f.key}ZScore`,
      }
    })

export const adultRetiredFields = [
  ...retired(ADULT_TABS.anatomy, echoSections.flatMap((s) => s.fields)),
  { tab: ADULT_TABS.anatomy, key: 'atria', label: 'Atria (LA/RA)', unit: '', commentKey: 'atriaComment' },
  ...retired(ADULT_TABS.twoD, [...adult2D, ...aortic]),
  { tab: ADULT_TABS.twoD, key: 'mvAnnulus', label: 'MV Annulus (view not specified)', unit: 'cm', commentKey: 'mvAnnulusComment', zKey: 'mvAnnulusZScore' },
  ...retired(ADULT_TABS.doppler, [...adultDoppler, ...pisa]),
  ...retired(ADULT_TABS.mMode, mMode),
  { tab: ADULT_TABS.impression, key: 'headerComments', label: 'Header comments', unit: '' },
  { tab: ADULT_TABS.impression, key: 'finalAdditionalComments', label: 'Additional comments', unit: '' },
]
