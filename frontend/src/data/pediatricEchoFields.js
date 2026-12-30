// Pediatric Echo report entry - field list from "EchoAI_Pediatric Echo_MOM_22nd Dec.xlsx".
// Entry tabs, validation, Default Normal / Clear and the preview all read from here.

export const PEDIATRIC_TYPE = 'Pediatric Echo'

export const PED_TABS = {
  patient: 'Patient Information',
  anatomy: 'Anatomy',
  twoD: '2D Measurements',
  doppler: 'Pulsed Doppler',
  mMode: 'M Mode',
  images: 'Images',
  impression: 'Final Impression',
  preview: 'Preview',
}
export const pediatricTabs = Object.values(PED_TABS)

// ---- Anatomy ----

// `normal` is the value Default Normal applies. Fields without `comment` have no comment row in the MOM.
const finding = (key, label, options, normal, comment = true) => ({
  key, label, type: 'select', options, normal, comment, addable: true,
})
const NORMAL_ABNORMAL = ['Normal', 'Abnormal']
const SITUS = ['Solitus', 'Inversus', 'Ambiguous']
const ATRIUM = ['Normal', 'Abnormal', 'Dilated', 'Small']
const AV_VALVE = ['Normal', 'Abnormal', 'Dilated', 'Small', 'Hypoplastic', 'Atretic']
const PULMONARY_ARTERY = ['Normal', 'Abnormal', 'Dilated', 'Small', 'Hypoplastic']
// AR, AS, PR and PS: the MOM says "add similar to TR/TS" (grading pending clinical validation).
const lesion = (key, abbr, comment = false) =>
  finding(key, abbr, ['Absent', 'Present', `Mild ${abbr}`, `Moderate ${abbr}`, `Severe ${abbr}`], 'Absent', comment)

// Each inner array is one card: a structure together with its related lesions.
const section = (title, cards) => ({ title, cards, fields: cards.flat() })

export const pediatricAnatomySections = [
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
export const pediatricAnatomyFields = pediatricAnatomySections.flatMap((s) => s.fields)

// ---- Measurements ----
// `unit` is the only place a unit is defined: inputs, preview and print all read it. Saved reports store plain
// numbers, and pedSchemaVersion says which units they are in, so changing a unit here needs a new schema
// version and a conversion in migratePediatricData.
// calc: 'only'   -> read-only, stored under `key`
// calc: 'assist' -> manual entry under `key`; the derived value is kept apart under `${key}Calc`

// The MOM lists these without a unit; the usual clinical one is shown until a doctor confirms it.
const UNCONFIRMED_UNIT = { note: 'Unit is not stated in the workbook; to be confirmed by the doctor' }
const m = (key, label, unit, extra = {}) => ({ key, label, unit, ...extra })
// Dimensions are entered in mm, as in Echo_Zscore_Calculator.xlsx (Pediatric sheet).
const mm = (key, label, extra) => m(key, label, 'mm', { z: true, ...extra })

export const pediatric2DSections = [
  {
    title: 'Annular Measurements',
    fields: [
      mm('tvAnnulus', 'TV Annulus'),
      mm('mvAnnulus4ch', 'MV Annulus – 4CH'),
      mm('mvAnnulusLat', 'MV Annulus – Lateral'),
      mm('avAnnulus', 'AoV Annulus'),
      mm('pvAnnulus', 'PV Annulus'),
    ],
  },
  {
    title: 'Pulmonary Artery Measurements',
    fields: [mm('mpa', 'MPA'), mm('rpa', 'RPA'), mm('lpa', 'LPA')],
  },
  {
    title: 'Aortic Measurements',
    fields: [
      mm('aoSinus', 'Ao Sinus'),
      mm('stj', 'Ao STJ'),
      mm('ascendingAo', 'AAO'),
      mm('descendingAo', 'DAO'),
      mm('archProximal', 'Arch – Proximal'),
      mm('archDistal', 'Arch – Distal'),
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

export const pediatricDopplerSites = [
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

const tdi = (prefix, title) => ({
  title,
  fields: [m(`${prefix}EPrime`, "E'", 'm/s'), m(`${prefix}APrime`, "A'", 'm/s'), m(`${prefix}S`, 'S', 'm/s')],
})
export const pediatricTdiSites = [tdi('pdRvWall', 'RV Wall'), tdi('pdLvWall', 'LV Wall'), tdi('pdSeptal', 'Septal')]

export const LV_MASS_FORMULA =
  'ASE-corrected cube formula: 0.8 × 1.04 × [(IVSd + LVIDd + LVPWd)³ − LVIDd³] + 0.6 g, dimensions converted from mm to cm'

// TAPSE and MAPSE measure RV and LV longitudinal motion, so they sit with their ventricle.
export const pediatricMModeSections = [
  { title: 'Right Ventricle', fields: [mm('rvidD', 'RVID d'), mm('tapse', 'TAPSE')] },
  { title: 'Interventricular Septum', fields: [mm('ivsD', 'IVS d'), mm('ivsS', 'IVS s')] },
  {
    title: 'Left Ventricle',
    fields: [mm('lvidD', 'LVID d'), mm('lvidS', 'LVID s'), mm('lvpwD', 'LVPW d'), mm('lvpwS', 'LVPW s'), mm('mapse', 'MAPSE')],
  },
  { title: 'Left Atrium and Aorta', fields: [mm('mmLa', 'LA'), mm('mmAo', 'AO')] },
  {
    title: 'Derived Calculations',
    fields: [
      m('laAoRatio', 'LA/AO', '', { z: true, calc: 'only', formula: 'LA ÷ AO' }),
      // Not in the MOM: shown while entering, as before, but left out of the report.
      m('lvFsCalc', 'LV Fractional Shortening', '%', { calc: 'only', screenOnly: true, formula: '(LVID d − LVID s) ÷ LVID d × 100' }),
      m('lvMassD', 'LV Mass d', 'g', { z: true, calc: 'assist', formula: LV_MASS_FORMULA }),
    ],
  },
]

export const pediatric2DFields = pediatric2DSections.flatMap((s) => s.fields)
export const pediatricDopplerFields = [...pediatricDopplerSites, ...pediatricTdiSites].flatMap((s) => s.fields)
export const pediatricMModeFields = pediatricMModeSections.flatMap((s) => s.fields)

const manualKeys = (fields) => fields.filter((f) => f.calc !== 'only').map((f) => f.key)
export const pediatricBodyKeys = ['height', 'weight']
export const pediatric2DKeys = manualKeys(pediatric2DFields)
export const pediatricDopplerKeys = manualKeys(pediatricDopplerFields)
export const pediatricMModeKeys = manualKeys(pediatricMModeFields)

// ---- Images ----
// The MOM asks for "the corresponding view" without a list; these are the standard windows and users can add more.
export const pediatricImageViews = [
  'Subcostal', 'Apical 4-chamber', 'Apical 5-chamber', 'Apical 2-chamber', 'Apical 3-chamber',
  'Parasternal long axis', 'Parasternal short axis', 'Suprasternal', 'High parasternal', 'Right parasternal',
  'M-mode', 'Doppler',
]

// ---- Values saved by earlier pediatric forms that have no field in this one ----
// Kept and shown read-only so nothing recorded silently disappears from an old report.
const retired = (tab, unit, entries) =>
  Object.entries(entries).map(([key, label]) => ({ tab, key, label, unit, commentKey: `${key}Comment`, zKey: `${key}ZScore` }))
// One earlier form labelled these cm/s and another m/s under the same key, so the unit cannot be recovered.
const UNKNOWN_UNIT = '(unit not recorded)'

export const pediatricRetiredFields = [
  ...retired(PED_TABS.anatomy, '', {
    atria: 'Atria (LA/RA)', interatrialSeptum: 'Interatrial septum', foramenOvale: 'Foramen ovale', cardiacAxis: 'Cardiac axis',
    rvContractility: 'RV contractility', lvContractility: 'LV contractility', wallMotion: 'Regional wall motion',
    diastolicFunction: 'Diastolic function', greatArteryRelationship: 'Great artery relationship', aorticSide: 'Aortic side',
    aorticArchSide: 'Aortic arch side', rightSubclavianArtery: 'Right subclavian artery', ductusArteriosus: 'Ductus arteriosus',
    ductusArteriosusSide: 'Ductus arteriosus side', pleuralEffusion: 'Pleural effusion',
  }),
  ...retired(PED_TABS.twoD, 'mm', {
    aorticAnnulus: 'Aortic annulus', aorticSinus: 'Aortic sinus', mvAnnulus: 'MV Annulus (view not specified)', la: 'LA dimension', ra: 'RA dimension', arch: 'Aortic arch', isthmus: 'Aortic isthmus',
    raWidth: 'RA width', raLength: 'RA length', laWidth: 'LA width', laLength: 'LA length', rvWidth: 'RV width', rvLength: 'RV length',
    lvWidth: 'LV width', lvLength: 'LV length', ductalArch3vt: 'Ductal arch (3VT)', aorticArch3vt: 'Aortic arch (3VT)',
    aorticArchSag: 'Aortic arch (sagittal)', aorticArchIsthmusSag: 'Aortic arch isthmus (sagittal)',
  }),
  ...retired(PED_TABS.doppler, 'm/s', {
    pdTvPeakVel: 'TV Peak Velocity', pdMvPeakVel: 'MV Peak Velocity', pdAoVE: 'AoV E', pdAoVA: 'AoV A', pdPulVE: 'Pul V E', pdPulVA: 'Pul V A',
  }),
  ...retired(PED_TABS.doppler, UNKNOWN_UNIT, {
    mvE: 'MV E', mvA: 'MV A', tvE: 'TV E', tvA: 'TV A', avVmax: 'AoV Vmax', pvVmax: 'PV Vmax', trVmax: 'TR Vmax',
  }),
  ...retired(PED_TABS.doppler, 'cm/s', { ductusVmax: 'Ductus arteriosus Vmax' }),
  ...retired(PED_TABS.doppler, 'mmHg', { avPeak: 'AoV peak gradient', pvPeak: 'PV peak gradient', rvsp: 'RVSP' }),
  ...retired(PED_TABS.doppler, 'ms', {
    lvEt: 'LV ET', lvIvt: 'LV IVRT', lvIct: 'LV IVCT', rvEt: 'RV ET', rvIvt: 'RV IVRT', rvIct: 'RV IVCT',
  }),
  ...retired(PED_TABS.doppler, '', { lvMpi: 'LV MPI', rvMpi: 'RV MPI', dopplerComments: 'Doppler comments' }),
  ...retired(PED_TABS.doppler, '%', { rvFac: 'RV FAC' }),
  ...retired(PED_TABS.doppler, 'bpm', { fhr: 'Heart rate' }),
  ...retired(PED_TABS.mMode, 'mm', { rvId: 'RV internal dimension', rvidS: 'RVID s', tapSe: 'TAPSE (Doppler tab)' }),
  ...retired(PED_TABS.mMode, '%', {
    lvEf: 'LV EF', lvFs: 'LV FS', rvEf: 'RV EF', rvFs: 'RV FS', ejectionFraction: 'Ejection fraction', fractionalShortening: 'Fractional shortening',
  }),
  ...retired(PED_TABS.impression, '', { headerComments: 'Header comments', finalAdditionalComments: 'Additional comments' }),
]
