import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Printer, Edit, Eye, CheckCircle2, ArrowLeft, ChevronDown } from 'lucide-react'
import { formatPatientAgeYearsAndMonths } from '../data/locationData'
import { adultEchoSections } from '../data/clinicalFields'

const MOM_BIOMETRY_BASE_ROWS = [
  { key: 'tvAnnulus', label: 'TV Annulus' },
  { key: 'avAnnulus', label: 'AoV Annulus' },
  { key: 'pvAnnulus', label: 'PV Annulus' },
  { key: 'mpa', label: 'MPA' },
  { key: 'rpa', label: 'RPA' },
  { key: 'lpa', label: 'LPA' },
  { key: 'aoSinus', label: 'Ao Sinus' },
  { key: 'stj', label: 'STJ' },
  { key: 'ascendingAo', label: 'AAO' },
  { key: 'archProximal', label: 'Arch - Proximal' },
  { key: 'archDistal', label: 'Arch - Distal' },
]

const MOM_MMODE_ROWS = [
  { key: 'rvidD', label: 'RVID d' },
  { key: 'ivsD', label: 'IVS d' },
  { key: 'ivsS', label: 'IVS s' },
  { key: 'lvidD', label: 'LVID d' },
  { key: 'lvidS', label: 'LVID s' },
  { key: 'lvpwD', label: 'LVPW d' },
  { key: 'lvpwS', label: 'LVPW s' },
  { key: 'mmLa', label: 'LA' },
  { key: 'mmAo', label: 'AO' },
  { key: 'laAoRatio', label: 'LA/AO' },
  { key: 'tapse', label: 'TAPSE' },
  { key: 'mapse', label: 'MAPSE' },
]

const MOM_DOPPLER_SITES = [
  { prefix: 'pdTv', label: 'TV' },
  { prefix: 'pdTrJet', label: 'TR jet' },
  { prefix: 'pdMv', label: 'MV' },
  { prefix: 'pdAoV', label: 'Ao V' },
  { prefix: 'pdPulV', label: 'Pul. V' },
]

const MOM_DOPPLER_COLUMNS = [
  { suffix: 'E', label: 'E (m/s)' },
  { suffix: 'A', label: 'A (m/s)' },
  { suffix: 'PeakVel', label: 'Peak velocity (m/s)' },
  { suffix: 'PeakGrad', label: 'Peak gradient (mmHg)' },
  { suffix: 'MeanGrad', label: 'Mean gradient (mmHg)' },
]

const MOM_TDI_SITES = [
  { prefix: 'pdRvWall', label: 'RV Wall' },
  { prefix: 'pdLvWall', label: 'LV Wall' },
  { prefix: 'pdSeptal', label: 'Septal' },
]

const MOM_TDI_COLUMNS = [
  { suffix: 'EPrime', label: "E' (m/s)" },
  { suffix: 'APrime', label: "A' (m/s)" },
  { suffix: 'S', label: 'S (m/s)' },
]

// Value empty check helper: distinguishes actual values (0, '0', false, 'No') from missing values
function isEmptyValue(val) {
  if (val === undefined || val === null) return true
  if (typeof val === 'number') return false
  if (typeof val === 'boolean') return false
  const s = String(val).trim()
  return s === '' || s === '-' || s === '—'
}

export default function FetalEchoTemplateReport({
  data = {},
  setData,
  patient = null,
  patientId = '',
  patients = [],
  visit = null,
  visitId = '',
  doctors = [],
  onNavigateTab = null,
  onPrevious = null,
  footerTopRow = null,
  report = null,
  images = [],
  scanType = 'Fetal Echo',
}) {
  const normalizedScanType = String(scanType || 'Fetal Echo').trim().toLowerCase()
  const isFetal = normalizedScanType.includes('fetal')
  const isPediatric = normalizedScanType.includes('pediatric')
  const isAdult = !isFetal && !isPediatric
  const isMom = isAdult || isPediatric
  const momUnit = isPediatric ? 'mm' : 'cm'
  const reportHeading = `${String(scanType || 'Fetal Echo').replace(/\s*Echo$/i, '')} Echocardiography Report`
  const [zoom, setZoom] = useState(100)
  const [printOptionsOpen, setPrintOptionsOpen] = useState(false)
  const printOptionsRef = useRef(null)
  const [printSections, setPrintSections] = useState({
    gestation: true,
    structural: true,
    biometry: true,
    doppler: true,
    mMode: true,
    images: true,
    finalImpression: true,
  })

  useEffect(() => {
    if (!printOptionsOpen) return
    const handleClickOutside = (event) => {
      if (printOptionsRef.current && !printOptionsRef.current.contains(event.target)) {
        setPrintOptionsOpen(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setPrintOptionsOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [printOptionsOpen])

  const printSectionItems = isMom
    ? [
        { key: 'gestation', label: 'Patient Information' },
        { key: 'structural', label: 'Situs & Valves' },
        { key: 'biometry', label: isPediatric ? 'Pediatric Biometry' : 'Adult Biometry' },
        { key: 'doppler', label: 'Pulsed Doppler' },
        { key: 'mMode', label: 'M Mode' },
        { key: 'images', label: 'Images' },
        { key: 'finalImpression', label: 'Final Impression' },
      ]
    : [
        { key: 'gestation', label: 'Gestation Details' },
        { key: 'structural', label: 'Structural Details' },
        { key: 'biometry', label: 'Cardiac Biometry' },
        { key: 'doppler', label: 'Pulsed Doppler' },
        { key: 'mMode', label: 'M Mode' },
        { key: 'images', label: 'Images' },
        { key: 'finalImpression', label: 'Final Impression' },
      ]

  const togglePrintSection = (key) => {
    setPrintSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const renderSectionEditIcon = (tab, label) => {
    if (!onNavigateTab) return null
    return (
      <button
        type="button"
        onClick={() => onNavigateTab(tab)}
        title={`Edit ${label}`}
        aria-label={`Edit ${label}`}
        className="print:hidden inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-teal-700 transition cursor-pointer"
      >
        <Edit className="h-3.5 w-3.5" />
      </button>
    )
  }

  // Merge sources: support both ClinicalWorkspace 'data' and FetalEchoReport 'report'
  const p = patient || (patients && patients.find((item) => String(item.id) === String(patientId))) || data.patient || {}
  const v = visit || data.visit || {}
  const d = report || data || {}
  const reportImages = useMemo(() => {
    const allImages = Array.isArray(images) && images.length > 0 ? images : Array.isArray(d.images) ? d.images : []
    if (!Array.isArray(d.selectedImageIds)) return allImages
    const selectedSet = new Set(d.selectedImageIds.map(String))
    return allImages.filter((img) =>
      selectedSet.has(String(img?.id || img?.url || img?.data_url || img?.name || ''))
    )
  }, [images, d.images, d.selectedImageIds])

  // Helper resolvers
  const resolve = (...keys) => {
    for (const key of keys) {
      if (!key) continue
      if (typeof key === 'string' && key.includes('.')) {
        const parts = key.split('.')
        let cur = d
        for (const p of parts) {
          cur = cur?.[p]
        }
        if (cur !== undefined && cur !== null && String(cur).trim() !== '') return cur
      } else if (d[key] !== undefined && d[key] !== null && String(d[key]).trim() !== '') {
        return d[key]
      }
    }
    return ''
  }

  // Value formatting helper: empty renders null (no placeholders)
  const fmtValue = (val) => {
    if (isEmptyValue(val)) return null
    return <span className="text-slate-900 font-medium">{String(val).trim()}</span>
  }

  // Z-score formatting helper
  const fmtZ = (val) => {
    if (isEmptyValue(val)) return null
    return <span className="font-semibold text-slate-800">{String(val).trim()}</span>
  }

  // Info / Admin metadata formatting helper
  const fmtInfo = (val) => {
    if (isEmptyValue(val)) return null
    return <span className="text-slate-900">{String(val).trim()}</span>
  }

  // Patient & Visit demographics (raw values; empty fields omitted in Preview & PDF)
  const rawSalutation = p.salutation || ''
  const rawName = `${p.first_name || ''} ${p.last_name || ''}`.trim()
  const patientNameVal = (rawSalutation ? `${rawSalutation} ${rawName}` : rawName) || d.patientName || d.patient_name
  const patientName = isEmptyValue(patientNameVal) ? '' : String(patientNameVal).trim()

  const patientIdVal = p.patient_id || d.patientDisplayId || d.patient_id || patientId
  const resolvedPatientId = isEmptyValue(patientIdVal) ? '' : String(patientIdVal).trim()

  const rawDate = v.visit_date || d.visitDate || d.visit_date || d.created_at
  const computedAge = formatPatientAgeYearsAndMonths(
    { dob: p.dob || d.dob, age: p.age ?? d.age, age_unit: p.age_unit || d.age_unit },
    rawDate
  )
  const age = isEmptyValue(computedAge) ? '' : computedAge
  const gender = isEmptyValue(p.gender || d.gender) ? '' : String(p.gender || d.gender).trim()
  const ageSex = (age && gender) ? `${age} / ${gender}` : (age || gender || '')

  const visitNoVal = v.visit_no || v.id || visitId || d.visitNo || d.visit_no
  const visitNo = isEmptyValue(visitNoVal) ? '' : String(visitNoVal).trim()

  let visitDate = ''
  if (!isEmptyValue(rawDate)) {
    try {
      const parsed = new Date(rawDate)
      if (!isNaN(parsed.getTime())) {
        visitDate = parsed.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
      } else {
        visitDate = String(rawDate).split('T')[0]
      }
    } catch (e) {
      visitDate = String(rawDate)
    }
  }

  // Ref. By typed on the report (Adult Patient Information tab) wins over the visit/patient default.
  const refByVal = d.referredBy || v.referral_doctor || p.referred_by || p.family_doctor || d.referral_doctor
  const referredBy = isEmptyValue(refByVal) ? '' : String(refByVal).trim()

  // Pregnancy / LMP details
  const lmpDateVal = resolve('lmp', 'lmp.lmp_date')
  const lmpDate = isEmptyValue(lmpDateVal) ? '' : String(lmpDateVal).trim()

  const eddVal = resolve('edd', 'lmp.edd')
  const edd = isEmptyValue(eddVal) ? '' : String(eddVal).trim()

  const gaWeeks = resolve('gaWeeks', 'ga_weeks')
  const gaDays = resolve('gaDays', 'ga_days')
  let ga = ''
  if (!isEmptyValue(gaWeeks)) {
    ga = `${gaWeeks} Weeks${!isEmptyValue(gaDays) ? ` ${gaDays} Days` : ''}`
  } else if (!isEmptyValue(resolve('ga'))) {
    ga = String(resolve('ga')).trim()
  }

  const fetusVal = resolve('fetuses', 'no_of_fetuses', 'lmp.no_of_fetuses')
  const fetusInfo = isEmptyValue(fetusVal) ? '' : String(fetusVal).trim()

  const fhrVal = resolve('fhr', 'echo_details.general.fhr', 'heartRate', 'fetalHeartRate')
  const fhrDisplay = isEmptyValue(fhrVal) ? '' : `${String(fhrVal).trim()} bpm`
  const rhythmVal = resolve('rhythm', 'echo_details.general.rhythm')
  const rhythmCommentsVal = resolve('rhythmComments', 'rhythm_comments', 'echo_details.general.rhythm_comments')

  const indicationVal = resolve('indication', 'report.indication') || v.notes
  const indication = isEmptyValue(indicationVal) ? '' : String(indicationVal).trim()

  const headerCommentsVal = resolve('headerComments', 'header_comments', 'report.header_comments')
  const headerComments = isEmptyValue(headerCommentsVal) ? '' : String(headerCommentsVal).trim()

  // Section 1: Echo Details Subsections
  const echoPosition = [
    { label: 'Cardiac Position', val: resolve('cardiacPosition', 'echo_details.general.cardiac_views', 'cardiac_views'), comment: resolve('cardiacPositionComment', 'echo_details.general.cardiac_position_comment') },
    { label: 'Situs', val: resolve('situs', 'abdominalSitus', 'echo_details.general.situs'), comment: resolve('situsComment', 'echo_details.general.situs_comment') },
    { label: 'Systemic Venous Connection', val: resolve('systemicVenous', 'echo_details.others.systemic_veins', 'echo_details.others.systemic_venous_return'), comment: resolve('systemicVenousComment') },
    { label: 'Pulmonary Venous Connection', val: resolve('pulmonaryVenous', 'echo_details.others.pulmonary_veins', 'echo_details.others.pulmonary_venous_return'), comment: resolve('pulmonaryVenousComment') },
    { label: 'Atrio-ventricular Connection', val: resolve('avConnection', 'echo_details.four_chamber.atrioventricular_junction', 'echo_details.four_chamber.av_junction'), comment: resolve('avConnectionComment') },
    { label: 'Ventriculo-arterial Connection', val: resolve('vaConnection', 'echo_details.outflow_tract.va_valve_regurgitation', 'echo_details.outflow_tract.outflow_tracts'), comment: resolve('vaConnectionComment') },
    { label: 'Cardiac Axis', val: resolve('cardiacAxis', 'echo_details.general.cardiac_axis'), comment: resolve('cardiacAxisComment') },
  ]

  const echoAtriaSepta = [
    { label: 'Atria', val: resolve('atria', 'echo_details.four_chamber.atria'), comment: resolve('atriaComment') },
    { label: 'Interatrial Septum', val: resolve('interatrialSeptum', 'echo_details.four_chamber.interatrial_septum'), comment: resolve('interatrialSeptumComment') },
    { label: 'Foramen Ovale', val: resolve('foramenOvale', 'echo_details.four_chamber.foramen_ovale'), comment: resolve('foramenOvaleComment') },
    { label: 'Interventricular Septum', val: resolve('interventricularSeptum', 'echo_details.four_chamber.interventricular_septum'), comment: resolve('interventricularSeptumComment') },
  ]

  const echoValves = [
    { label: 'Tricuspid Valve', val: resolve('tricuspidValve', 'echo_details.four_chamber.tricuspid_valve'), comment: resolve('tricuspidValveComment') },
    { label: 'TR', val: resolve('tricuspidRegurgitation', 'tr'), comment: resolve('tricuspidRegurgitationComment', 'trComment') },
    { label: 'Mitral Valve', val: resolve('mitralValve', 'echo_details.four_chamber.mitral_valve'), comment: resolve('mitralValveComment') },
    { label: 'MR', val: resolve('mitralRegurgitation', 'mr'), comment: resolve('mitralRegurgitationComment', 'mrComment') },
    { label: 'Aortic Valve', val: resolve('aorticValve', 'echo_details.outflow_tract.aortic_valve'), comment: resolve('aorticValveComment') },
    { label: 'AR', val: resolve('aorticRegurgitation', 'ar'), comment: resolve('aorticRegurgitationComment', 'arComment') },
    { label: 'AS', val: resolve('aorticStenosis', 'as'), comment: resolve('aorticStenosisComment', 'asComment') },
    { label: 'Pulmonary Valve', val: resolve('pulmonaryValve', 'echo_details.outflow_tract.pulmonary_valve'), comment: resolve('pulmonaryValveComment') },
    { label: 'PR', val: resolve('pulmonaryRegurgitation', 'pr'), comment: resolve('pulmonaryRegurgitationComment', 'prComment') },
    { label: 'PS', val: resolve('pulmonaryStenosis', 'ps'), comment: resolve('pulmonaryStenosisComment', 'psComment') },
  ]

  const echoVentricles = [
    { label: 'Right Ventricle', val: resolve('rightVentricle', 'echo_details.four_chamber.right_ventricle'), comment: resolve('rightVentricleComment') },
    { label: 'RV Contractility', val: resolve('rvContractility'), comment: resolve('rvContractilityComment') },
    { label: 'Left Ventricle', val: resolve('leftVentricle', 'echo_details.four_chamber.left_ventricle'), comment: resolve('leftVentricleComment') },
    { label: 'LV Contractility', val: resolve('lvContractility'), comment: resolve('lvContractilityComment') },
    { label: 'Regional Wall Motion', val: resolve('wallMotion', 'regionalWallMotion'), comment: resolve('wallMotionComment', 'regionalWallMotionComment') },
    { label: 'Diastolic Function', val: resolve('diastolicFunction'), comment: resolve('diastolicFunctionComment') },
  ]

  const echoGreatArteries = [
    { label: 'Great Artery Relationship', val: resolve('greatArteryRelationship', 'greatArteries'), comment: resolve('greatArteryRelationshipComment', 'greatArteriesComment') },
    { label: 'Ascending Aorta', val: resolve('ascendingAorta'), comment: resolve('ascendingAortaComment') },
    { label: 'Main Pulmonary Artery', val: resolve('mainPulmonaryArtery', 'echo_details.outflow_tract.main_pulmonary_artery'), comment: resolve('mainPulmonaryArteryComment') },
    { label: 'Branch Pulmonary Arteries', val: resolve('branchPulmonaryArteries', 'echo_details.outflow_tract.branch_pulmonary_artery', 'echo_details.outflow_tract.branch_pas'), comment: resolve('branchPulmonaryArteriesComment') },
    { label: 'Coronaries', val: resolve('coronaries'), comment: resolve('coronariesComment') },
  ]

  const echoArches = [
    { label: 'Aortic Arch', val: resolve('aorticArch', 'echo_details.outflow_tract.aortic_arch'), comment: resolve('aorticArchComment') },
    { label: 'Aortic Side', val: resolve('aorticSide'), comment: '' },
    { label: 'Aortic Arch Side', val: resolve('aorticArchSide'), comment: resolve('aorticArchSideComment') },
    { label: 'Right Subclavian Artery', val: resolve('rightSubclavianArtery'), comment: resolve('rightSubclavianArteryComment') },
    { label: 'Ductus Arteriosus', val: resolve('ductusArteriosus', 'echo_details.outflow_tract.ductus_arteriosus'), comment: resolve('ductusArteriosusComment') },
    { label: 'Ductus Arteriosus Side', val: resolve('ductusArteriosusSide'), comment: '' },
  ]

  const echoPericardium = [
    { label: 'Pericardium / Effusion', val: resolve('pericardium', 'echo_details.general.pericardial_effusion'), comment: resolve('pericardiumComment') },
    { label: 'Pleural Effusion', val: resolve('pleuralEffusion'), comment: resolve('pleuralEffusionComment') },
  ]

  // Optional/Extended fields if recorded
  const echoExtended = [
    { label: 'Abdominal Situs', val: resolve('abdominalSitus', 'echo_details.general.abdominal_situs'), comment: resolve('abdominalSitusComment') },
    { label: 'Stomach Position', val: resolve('stomach', 'stomachPosition', 'echo_details.general.stomach'), comment: resolve('stomachComment') },
    { label: 'Heart Size', val: resolve('heartSize', 'echo_details.general.heart_size'), comment: resolve('heartSizeComment') },
    { label: 'Apex', val: resolve('apex', 'echo_details.general.apex'), comment: resolve('apexComment') },
    { label: 'AV Conduction', val: resolve('avConduction', 'echo_details.general.av_conduction'), comment: resolve('avConductionComment') },
    { label: 'Side of Aortic Arch', val: resolve('sideOfArch', 'sideOfAorticArch', 'echo_details.outflow_tract.side_of_arch'), comment: resolve('sideOfArchComment') },
    { label: '3VV', val: resolve('threeVesselView', 'threeVessel', '3vv', 'echo_details.outflow_tract.three_vessel_view'), comment: resolve('threeVesselComment') },
    { label: '3VT View', val: resolve('threeVTView', 'threeVT', '3vtView', 'echo_details.outflow_tract.three_vt_view'), comment: resolve('threeVTComment') },
    { label: 'Other Lesions', val: resolve('otherLesions', 'echo_details.others.other_lesions'), comment: resolve('otherLesionsComment') },
  ].filter(item => item.val || item.comment)

  const additionalComments = resolve('comments', 'additionalComments', 'echo_details.general.additional_comments')

  // Section 2: Cardiac Biometry
  // 2.1 General Biometry List (Excel sequence: BPD, HC, AC, FL, EFW; then Heart Area, Thorax Area, Cardiothoracic Ratio, CC, TC) - without Z-score
  const generalBiometryList = [
    { label: 'BPD (mm)', val: resolve('bpd') },
    { label: 'Head Circumference (mm)', val: resolve('hc') },
    { label: 'Abdominal Circumference (mm)', val: resolve('ac') },
    { label: 'Femur Length (mm)', val: resolve('fl') },
    { label: 'Estimated Fetal Weight (g)', val: resolve('efw') },
    { label: 'Heart Area (cm²)', val: resolve('heartArea') },
    { label: 'Thorax Area (cm²)', val: resolve('thoraxArea') },
    { label: 'Cardiothoracic Ratio', val: resolve('ctRatio', 'biometry.b_mode.cc_tc') },
    { label: 'Cardiac Circumference (cm)', val: resolve('cardiacCircumference', 'biometry.b_mode.cardiac_circumference') },
    { label: 'Thoracic Circumference (cm)', val: resolve('thoracicCircumference', 'biometry.b_mode.thoracic_circumference') },
  ]

  // 2.2 Cardiac Structures & Z-Score Analysis (with Rt/Lt ratios)
  const cardiacStructuresList = [
    {
      group: 'Atrioventricular Junction',
      right: { label: 'Tricuspid Valve Annulus (mm)', val: resolve('tvAnnulus', 'biometry.b_mode.tricuspid_valve'), z: resolve('tvAnnulusZScore') },
      left: { label: 'Mitral Valve Annulus (mm)', val: resolve('mvAnnulus', 'biometry.b_mode.mitral_valve'), z: resolve('mvAnnulusZScore') },
      ratio: { label: 'TV / MV Ratio', val: resolve('tvMvRatio') },
    },
    {
      group: 'Semilunar Valves',
      right: { label: 'Pulmonary Valve Annulus (mm)', val: resolve('pvAnnulus', 'biometry.b_mode.pulmonary_valve'), z: resolve('pvAnnulusZScore') },
      left: { label: 'Aortic Valve Annulus (mm)', val: resolve('avAnnulus', 'biometry.b_mode.aortic_valve'), z: resolve('avAnnulusZScore') },
      ratio: { label: 'PV / AV Ratio', val: resolve('pvAvRatio') },
    },
    {
      group: 'Atrial Dimensions (Width)',
      right: { label: 'Right Atrial Width (mm)', val: resolve('raWidth', 'biometry.b_mode.right_atrial_width'), z: resolve('raWidthZScore') },
      left: { label: 'Left Atrial Width (mm)', val: resolve('laWidth', 'biometry.b_mode.left_atrial_width'), z: resolve('laWidthZScore') },
      ratio: { label: 'RA / LA Width Ratio', val: resolve('raLaRatio') },
    },
    {
      group: 'Atrial Dimensions (Length)',
      right: { label: 'Right Atrial Length (mm)', val: resolve('raLength', 'biometry.b_mode.right_atrial_length'), z: resolve('raLengthZScore') },
      left: { label: 'Left Atrial Length (mm)', val: resolve('laLength', 'biometry.b_mode.left_atrial_length'), z: resolve('laLengthZScore') },
      ratio: { label: 'RA / LA Length Ratio', val: resolve('raLaLengthRatio') },
    },
    {
      group: 'Ventricular Dimensions (Width)',
      right: { label: 'Right Ventricular Width (mm)', val: resolve('rvWidth', 'biometry.b_mode.right_ventricular_width'), z: resolve('rvWidthZScore') },
      left: { label: 'Left Ventricular Width (mm)', val: resolve('lvWidth', 'biometry.b_mode.left_ventricular_width'), z: resolve('lvWidthZScore') },
      ratio: { label: 'RV / LV Width Ratio', val: resolve('rvLvRatio') },
    },
    {
      group: 'Ventricular Dimensions (Length)',
      right: { label: 'Right Ventricular Length (mm)', val: resolve('rvLength'), z: resolve('rvLengthZScore') },
      left: { label: 'Left Ventricular Length (mm)', val: resolve('lvLength'), z: resolve('lvLengthZScore') },
      ratio: { label: 'RV / LV Length Ratio', val: resolve('rvLvLengthRatio') },
    },
    {
      group: 'Great Arteries',
      right: { label: 'Main Pulmonary Artery (mm)', val: resolve('mpa'), z: resolve('mpaZScore') },
      left: { label: 'Ascending Aorta (mm)', val: resolve('ascendingAorta'), z: resolve('ascendingAortaZScore') },
      ratio: { label: 'MPA / Ao Ratio', val: resolve('mpaAoRatio') },
    },
    {
      group: '3-Vessel Trachea (3VT)',
      right: { label: 'Ductal Arch-3VT (mm)', val: resolve('ductalArch3vt', 'ductalArch'), z: resolve('ductalArch3vtZScore', 'ductalArchZScore') },
      left: { label: 'Aortic Arch-3VT (mm)', val: resolve('aorticArch3vt', 'aorticArch'), z: resolve('aorticArch3vtZScore', 'aorticArchZScore') },
      ratio: { label: 'DA / AA Ratio', val: resolve('daAaRatio') },
    },
    {
      group: 'Sagittal Arches',
      right: null,
      leftList: [
        { label: 'Aortic Arch-sag (mm)', val: resolve('aorticArchSag'), z: resolve('aorticArchSagZScore') },
        { label: 'Aortic Arch Isthmus-sag (mm)', val: resolve('aorticArchIsthmusSag', 'aorticIsthmus'), z: resolve('aorticArchIsthmusSagZScore', 'aorticIsthmusZScore') },
      ],
    },
  ]

  // Section 3: Pulsed Doppler Measurements
  const dopplerList = [
    { label: 'Mitral E (cm/s)', val: resolve('mvE', 'doppler.valves.mitral_e_wave') },
    { label: 'Mitral A (cm/s)', val: resolve('mvA', 'doppler.valves.mitral_a_wave') },
    { label: 'Mitral E/A Ratio', val: resolve('mvEaRatio') },
    { label: 'Tricuspid E (cm/s)', val: resolve('tvE', 'doppler.valves.tricuspid_e_wave') },
    { label: 'Tricuspid A (cm/s)', val: resolve('tvA', 'doppler.valves.tricuspid_a_wave') },
    { label: 'Tricuspid E/A Ratio', val: resolve('tvEaRatio') },
    { label: 'Aortic Valve Vmax (cm/s)', val: resolve('avVmax', 'doppler.valves.aortic_valve_psv') },
    { label: 'Pulmonary Valve Vmax (cm/s)', val: resolve('pvVmax', 'doppler.valves.pulmonary_valve_psv') },
    { label: 'Ductus Arteriosus Vmax (cm/s)', val: resolve('ductusVmax', 'doppler.valves.ductus_arteriosus_pi', 'doppler.valves.ductus_arteriosus_peak_velocity') },
    { label: 'TR Vmax (cm/s)', val: resolve('trVmax') },
    { label: 'Umbilical Artery PI', val: resolve('umbilicalPi') },
    { label: 'Umbilical Artery RI', val: resolve('umbilicalRi') },
    { label: 'Middle Cerebral Artery PI', val: resolve('mcaPi') },
    { label: 'Middle Cerebral Artery RI', val: resolve('mcaRi') },
    { label: 'Ductus Venosus PI', val: resolve('dvPi', 'doppler.venous.dv_pi') },
  ]

  const dopplerComments = resolve('dopplerComments', 'doppler_comments')

  // Section 4: M-Mode Measurements (9 fields)
  const fmtFs = (val) => {
    if (isEmptyValue(val)) return ''
    const n = Number(val)
    return isNaN(n) ? val : n.toFixed(2)
  }
  const mModeList = [
    { label: 'LVID-d (mm)', val: resolve('lvidD') },
    { label: 'LVID-s (mm)', val: resolve('lvidS') },
    { label: 'LV EF (%)', val: resolve('lvEf') },
    { label: 'LV FS (%)', val: fmtFs(resolve('lvFs')) },
    { label: 'RVID-d (mm)', val: resolve('rvidD') },
    { label: 'RVID-s (mm)', val: resolve('rvidS') },
    { label: 'RV EF (%)', val: resolve('rvEf') },
    { label: 'RV FS (%)', val: fmtFs(resolve('rvFs')) },
    { label: 'TAPSE (mm)', val: resolve('tapse') },
  ]

  // Completion status (used strictly to gate Print button) & primary/secondary consultants for signature
  const primaryConsultant = resolve('primaryConsultant', 'primary_consultant') || 'DR C.SHANTHI'
  const secondConsultantVal = resolve('secondConsultant', 'second_consultant')
  const secondConsultant = isEmptyValue(secondConsultantVal) ? '' : String(secondConsultantVal).trim()
  const matchedSecondDoctor = useMemo(() => {
    if (!secondConsultant || !Array.isArray(doctors)) return null
    const target = secondConsultant.toLowerCase()
    return doctors.find((doc) => {
      const name = (doc.doctor_type === 'hospital' ? doc.institution_name : `${doc.first_name || ''} ${doc.last_name || ''}`.trim()) || doc.name || ''
      return name.trim().toLowerCase() === target
    }) || null
  }, [secondConsultant, doctors])
  const reportDone = resolve('reportDone', 'report_done') || (d.reportCompleted ? 'Completed' : 'In progress')
  const rawDisclaimer = resolve('disclaimer', 'disclaimerComments')
  const disclaimer = isFetal
    ? (rawDisclaimer ||
      'Fetal Echocardiography has inherent technical limitations related to fetal lie, gestational age and acoustic windows. Subtle defects (certain holes/ valve lesions), lesions which evolve in-utero (like heart muscle diseases, arrhythmias) cannot be completely ruled out prenatally. This study evaluates fetal heart and does not exclude chromosomal or extracardiac abnormalities.')
    : rawDisclaimer

  const isReportCompleted =
    d.reportCompleted !== undefined
      ? Boolean(d.reportCompleted)
      : reportDone === 'Completed' || String(d.investigationStatus || '').toLowerCase() === 'completed'

  const countryStr = String(p.country || d.country || '').trim().toLowerCase()
  const addressStr = String(p.address || d.address || '').trim().toLowerCase()
  const isIndia = countryStr === '' || countryStr.includes('india') || addressStr.includes('india')
  const indiaDeclaration = 'This examination was performed strictly for medical indication in accordance with the PC-PNDT Act 1994. Fetal sex was neither determined nor disclosed during the study.'
  const doctorRegistration = 'PCPNDT registration number PNA / 10047 / 2024.'

  // Adult / Pediatric (MOM) dynamic datasets
  const heightVal = resolve('height')
  const weightVal = resolve('weight')
  const bsaVal = resolve('bsa')
  const hasMomBodyInfo = isMom && (!isEmptyValue(heightVal) || !isEmptyValue(weightVal) || !isEmptyValue(bsaVal))

  const momStructuralSubsections = useMemo(() => {
    if (!isMom) return []
    return adultEchoSections.map((sec) => ({
      title: sec.title,
      tab: sec.title,
      items: sec.fields.map((f) => ({
        label: f.label,
        val: resolve(f.key),
        comment: resolve(`${f.key}Comment`),
      })),
    }))
  }, [isMom, d])

  const momBiometryList = useMemo(() => {
    if (!isMom) return []
    const rows = isPediatric ? [{ key: 'mvAnnulus', label: 'MV Annulus' }, ...MOM_BIOMETRY_BASE_ROWS] : MOM_BIOMETRY_BASE_ROWS
    return rows
      .map((row) => ({
        label: row.label,
        val: resolve(row.key),
        z: resolve(`${row.key}ZScore`),
      }))
      .filter((row) => !isEmptyValue(row.val) || !isEmptyValue(row.z))
  }, [isMom, isPediatric, d])

  const momDopplerRows = useMemo(() => {
    if (!isMom) return []
    return MOM_DOPPLER_SITES.map((site) => ({
      label: site.label,
      values: MOM_DOPPLER_COLUMNS.map((col) => resolve(`${site.prefix}${col.suffix}`)),
    })).filter((row) => row.values.some((val) => !isEmptyValue(val)))
  }, [isMom, d])

  const momTdiRows = useMemo(() => {
    if (!isMom) return []
    return MOM_TDI_SITES.map((site) => ({
      label: site.label,
      values: MOM_TDI_COLUMNS.map((col) => resolve(`${site.prefix}${col.suffix}`)),
    })).filter((row) => row.values.some((val) => !isEmptyValue(val)))
  }, [isMom, d])

  const momMModeList = useMemo(() => {
    if (!isMom) return []
    return MOM_MMODE_ROWS.map((row) => ({
      label: row.label,
      val: resolve(row.key),
      z: resolve(`${row.key}ZScore`),
    })).filter((row) => !isEmptyValue(row.val) || !isEmptyValue(row.z))
  }, [isMom, d])

  const impressionText = resolve('impression')
  const icdEntries = Array.isArray(d.icdComments) ? d.icdComments.filter((item) => item && (item.code || item.description || item.label)) : []
  const footerComments = resolve('footerComments', 'footer_comments')
  const finalAdditionalComments = resolve('finalAdditionalComments')
  const hasFinalImpressionContent =
    !isEmptyValue(impressionText) ||
    icdEntries.length > 0 ||
    !isEmptyValue(footerComments) ||
    !isEmptyValue(finalAdditionalComments)

  const isAllGeneralBiometryEmpty = generalBiometryList.every((item) => isEmptyValue(item.val))
  const isAllCardiacStructuresEmpty = cardiacStructuresList.every((item) => {
    const rightHas = !isEmptyValue(item.right?.val)
    const leftHas = !isEmptyValue(item.left?.val)
    const rightListHas = Array.isArray(item.rightList) && item.rightList.some((sub) => !isEmptyValue(sub.val))
    const leftListHas = Array.isArray(item.leftList) && item.leftList.some((sub) => !isEmptyValue(sub.val))
    return !rightHas && !leftHas && !rightListHas && !leftListHas
  })
  const isAllCardiometryEmpty = isMom
    ? momBiometryList.length === 0
    : isAllGeneralBiometryEmpty && isAllCardiacStructuresEmpty

  const isAllDopplerEmpty = isMom
    ? momDopplerRows.length === 0 &&
      momTdiRows.length === 0 &&
      isEmptyValue(dopplerComments)
    : dopplerList.every((item) => isEmptyValue(item.val)) &&
      isEmptyValue(fhrDisplay) &&
      isEmptyValue(rhythmVal) &&
      isEmptyValue(rhythmCommentsVal) &&
      isEmptyValue(dopplerComments)

  const isAllMModeEmpty = isMom
    ? momMModeList.length === 0
    : mModeList.every((item) => isEmptyValue(item.val))

  const isAllStructuralEmpty = isMom
    ? momStructuralSubsections.every((sec) => sec.items.every((i) => isEmptyValue(i.val) && isEmptyValue(i.comment))) &&
      isEmptyValue(additionalComments)
    : [
        ...echoPosition, ...echoAtriaSepta, ...echoValves, ...echoVentricles,
        ...echoGreatArteries, ...echoArches, ...echoPericardium, ...echoExtended
      ].every((item) => isEmptyValue(item.val) && isEmptyValue(item.comment)) && isEmptyValue(additionalComments)

  // Dynamic Generated Date & Time
  const generatedDateTime = useMemo(() => {
    const srcDate = d.created_at || d.visitDate || v.visit_date
    if (srcDate) {
      try {
        const parsed = new Date(srcDate)
        if (!isNaN(parsed.getTime())) {
          return parsed.toLocaleString('en-GB', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          })
        }
      } catch (e) {}
    }
    return new Date().toLocaleString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
  }, [d.created_at, d.visitDate, v.visit_date])

  return (
    <div className="w-full bg-white print:py-0 print:bg-white text-slate-800 font-sans">
      {/* Main Full-Width Report Sheet */}
      <div
        className="w-full bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-10 print:p-0 print:border-none print:shadow-none print:rounded-none mx-auto"
        style={{
          boxSizing: 'border-box',
        }}
      >
        {/* REPORT TITLE */}
        <div className="border-b-2 border-slate-900 pb-3 mb-6 text-center">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 uppercase">
            {reportHeading}
          </h1>
        </div>

        {/* PATIENT & PREGNANCY / ANTHROPOMETRY INFORMATION BOX */}
        {(() => {
          const hasLeftCol = Boolean(patientName || resolvedPatientId || ageSex || visitNo || visitDate || referredBy)
          const hasFetalRightCol = isFetal && Boolean(lmpDate || edd || ga || fetusInfo)
          const hasRightCol = hasFetalRightCol || hasMomBodyInfo
          if (!hasLeftCol && !hasRightCol) return null
          return (
            <div className="mb-8 rounded-lg border border-slate-300 bg-slate-50/60 p-4 sm:p-5 avoid-break">
              <div className={`grid grid-cols-1 ${hasLeftCol && hasRightCol ? 'md:grid-cols-2 print:grid-cols-2 print:items-start gap-x-8 print:gap-x-6' : ''} gap-y-2.5 text-xs sm:text-sm print:text-xs`}>
                {/* Left Column: Patient & Visit */}
                {hasLeftCol && (
                  <div className={`space-y-1.5 ${hasRightCol ? 'border-b md:border-b-0 md:border-r print:border-b-0 print:border-r border-slate-200 pb-3 md:pb-0 md:pr-6 print:pb-0 print:pr-5' : ''}`}>
                    <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-1">
                      Patient &amp; Visit Identification
                    </div>
                    {patientName && (
                      <div className="grid grid-cols-[120px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">Patient Name:</span>
                        <span className="font-bold text-slate-900 uppercase">{patientName}</span>
                      </div>
                    )}
                    {resolvedPatientId && (
                      <div className="grid grid-cols-[120px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">Patient ID:</span>
                        <span className="font-medium text-slate-900">{resolvedPatientId}</span>
                      </div>
                    )}
                    {ageSex && (
                      <div className="grid grid-cols-[120px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">Age / Gender:</span>
                        <span className="text-slate-900">{ageSex}</span>
                      </div>
                    )}
                    {visitNo && (
                      <div className="grid grid-cols-[120px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">Visit Number:</span>
                        <span className="text-slate-900">{visitNo}</span>
                      </div>
                    )}
                    {visitDate && (
                      <div className="grid grid-cols-[120px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">Visit Date:</span>
                        <span className="font-medium text-slate-900">{visitDate}</span>
                      </div>
                    )}
                    {referredBy && (
                      <div className="grid grid-cols-[120px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">Referring Doctor:</span>
                        <span className="font-medium text-slate-900">{referredBy}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Right Column: Fetal Gestational Info OR Adult/Pediatric Anthropometry */}
                {hasFetalRightCol && (
                  <div className={`space-y-1.5 ${!printSections.gestation ? 'print:hidden' : ''}`}>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider">
                        Pregnancy &amp; Gestational Information
                      </div>
                      {renderSectionEditIcon('Gestation Details', 'Gestation Details')}
                    </div>
                    {lmpDate && (
                      <div className="grid grid-cols-[130px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">LMP Date:</span>
                        <span className="font-medium text-slate-900">{lmpDate}</span>
                      </div>
                    )}
                    {edd && (
                      <div className="grid grid-cols-[130px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">EDD:</span>
                        <span className="font-medium text-slate-900">{edd}</span>
                      </div>
                    )}
                    {ga && (
                      <div className="grid grid-cols-[130px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">Gestational Age:</span>
                        <span className="font-bold text-slate-900">{ga}</span>
                      </div>
                    )}
                    {fetusInfo && (
                      <div className="grid grid-cols-[130px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">Fetus Information:</span>
                        <span className="text-slate-900">{fetusInfo}</span>
                      </div>
                    )}
                  </div>
                )}

                {hasMomBodyInfo && (
                  <div className={`space-y-1.5 ${!printSections.gestation ? 'print:hidden' : ''}`}>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider">
                        Patient Information
                      </div>
                      {renderSectionEditIcon('Patient Information', 'Patient Information')}
                    </div>
                    {!isEmptyValue(heightVal) && (
                      <div className="grid grid-cols-[120px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">Height:</span>
                        <span className="font-medium text-slate-900">{String(heightVal).trim()} cm</span>
                      </div>
                    )}
                    {!isEmptyValue(weightVal) && (
                      <div className="grid grid-cols-[120px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">Weight:</span>
                        <span className="font-medium text-slate-900">{String(weightVal).trim()} kg</span>
                      </div>
                    )}
                    {!isEmptyValue(bsaVal) && (
                      <div className="grid grid-cols-[120px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">BSA:</span>
                        <span className="font-medium text-slate-900">{String(bsaVal).trim()} m²</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        })()}

        {/* INDICATION & HEADER COMMENTS - SIDE BY SIDE */}
        {(indication || headerComments) && (
          <div
            className={`mb-8 grid grid-cols-1 ${
              indication && headerComments ? 'md:grid-cols-2 print:grid-cols-2' : ''
            } gap-4 items-stretch`}
          >
            {indication && (
              <div className="rounded-lg border border-slate-300 bg-slate-50/60 p-4 sm:p-5 avoid-break flex flex-col">
                <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-1.5">
                  Indication
                </div>
                <div className="text-xs sm:text-sm print:text-xs font-medium text-slate-900 leading-relaxed whitespace-pre-line break-words">
                  {indication}
                </div>
              </div>
            )}

            {headerComments && (
              <div className={`rounded-lg border border-slate-300 bg-slate-50/60 p-4 sm:p-5 avoid-break flex flex-col ${!printSections.finalImpression ? 'print:hidden' : ''}`}>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider">
                    Header Comments
                  </div>
                  {renderSectionEditIcon('Final Impression', 'Final Impression')}
                </div>
                <div className="text-xs sm:text-sm print:text-xs text-slate-900 whitespace-pre-line break-words leading-relaxed">
                  {headerComments}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* 1. STRUCTURAL DETAILS / SITUS, VALVES & VENTRICULAR FUNCTION              */}
        {/* ========================================================================= */}
        {isMom ? (
          <>
            {!isAllStructuralEmpty && (
              <section className={`mb-10 ${!printSections.structural ? 'print:hidden' : ''}`}>
                <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                  <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                    Situs, Valves &amp; Ventricular Function
                  </h2>
                  {renderSectionEditIcon('Situs & Cardiac Connections', 'Situs & Cardiac Connections')}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-4 items-start">
                  {momStructuralSubsections.map((sec) => (
                    <EchoSubsection key={sec.title} title={sec.title} items={sec.items} />
                  ))}
                </div>

                {!isEmptyValue(additionalComments) && (
                  <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4 avoid-break">
                    <h3 className="text-xs sm:text-sm font-bold text-slate-800 uppercase tracking-wide mb-2 border-b border-slate-100 pb-1.5">
                      Additional Comments
                    </h3>
                    <div className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">{additionalComments}</div>
                  </div>
                )}
              </section>
            )}

            {/* 2. ADULT / PEDIATRIC BIOMETRY */}
            {!isAllCardiometryEmpty && (
              <section className={`mb-10 avoid-break ${!printSections.biometry ? 'print:hidden' : ''}`}>
                <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                  <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                    {isPediatric ? 'Pediatric Biometry' : 'Adult Biometry'}
                  </h2>
                  {renderSectionEditIcon(
                    isPediatric ? 'Pediatric Biometry' : 'Adult Biometry',
                    isPediatric ? 'Pediatric Biometry' : 'Adult Biometry'
                  )}
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="print:hidden">
                      <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-800 font-bold uppercase text-[11px]">
                        <th className="py-2 px-3 w-12 text-center">#</th>
                        <th className="py-2 px-4">Parameter</th>
                        <th className="py-2 px-4 w-44">Dimension ({momUnit})</th>
                        <th className="py-2 px-4 w-32 text-center">Z Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {momBiometryList.map((item, idx) => (
                        <tr key={item.label} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}>
                          <td className="py-2 px-3 text-center text-slate-400 text-[11px]">{idx + 1}</td>
                          <td className="py-2 px-4 font-medium text-slate-900">{item.label}</td>
                          <td className="py-2 px-4">{fmtValue(item.val)}</td>
                          <td className="py-2 px-4 text-center">{fmtZ(item.z)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        ) : (() => {
          const structuralDefs = [
            { title: 'Position, Situs and Connections', items: echoPosition },
            { title: 'Atria and Septa', items: echoAtriaSepta },
            { title: 'Valves', items: echoValves },
            { title: 'Ventricles and Function', items: echoVentricles },
            { title: 'Great Arteries & Outflow Tracts', items: echoGreatArteries },
            { title: 'Aortic & Ductal Arches', items: echoArches },
            { title: 'Pericardium & Effusions', items: echoPericardium },
            ...(echoExtended.length > 0 ? [{ title: 'Additional Targeted Fetal Echo Views', items: echoExtended }] : []),
          ]
          const visibleSubsections = structuralDefs
            .map((sec) => {
              const populated = sec.items.filter((i) => !isEmptyValue(i.val) || !isEmptyValue(i.comment))
              const commentCount = populated.filter((i) => !isEmptyValue(i.comment)).length
              return { ...sec, populated, weight: populated.length + commentCount * 0.75 + 2 }
            })
            .filter((sec) => sec.populated.length > 0)

          const leftCol = []
          const rightCol = []
          let leftHeight = 0
          let rightHeight = 0

          visibleSubsections.forEach((sec) => {
            const node = <EchoSubsection key={sec.title} title={sec.title} items={sec.items} />
            if (leftHeight <= rightHeight) {
              leftCol.push(node)
              leftHeight += sec.weight
            } else {
              rightCol.push(node)
              rightHeight += sec.weight
            }
          })

          if (!isEmptyValue(additionalComments)) {
            const addNode = (
              <div key="1.8" className="rounded-lg border border-slate-200 bg-white p-4 avoid-break">
                <h3 className="text-xs sm:text-sm font-bold text-slate-800 uppercase tracking-wide mb-2 border-b border-slate-100 pb-1.5">
                  Additional Comments
                </h3>
                <div className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">{additionalComments}</div>
              </div>
            )
            if (leftHeight <= rightHeight) {
              leftCol.push(addNode)
              leftHeight += 3
            } else {
              rightCol.push(addNode)
              rightHeight += 3
            }
          }

          const placeBiometryInShorterCol =
            !isAllStructuralEmpty &&
            !isAllGeneralBiometryEmpty &&
            Math.abs(leftHeight - rightHeight) >= 3

          const generalBiometryCard = !isAllGeneralBiometryEmpty ? (
            <div key="2.1-inline" className={`avoid-break ${!printSections.biometry ? 'print:hidden' : ''}`}>
              <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-1.5 mb-3">
                <h2 className="text-base sm:text-lg font-bold text-slate-950 uppercase tracking-wide">
                  Cardiac Biometry
                </h2>
                {renderSectionEditIcon('Cardiac Biometry', 'Cardiac Biometry')}
              </div>
              <h3 className="text-xs sm:text-sm font-bold text-teal-900 uppercase tracking-wide mb-2">
                General Fetal Biometry
              </h3>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="print:hidden">
                    <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-800 font-bold uppercase text-[11px]">
                      <th className="py-2 px-3 w-10 text-center">#</th>
                      <th className="py-2 px-3">Measurement</th>
                      <th className="py-2 px-3 w-36 text-right">Measured Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {generalBiometryList
                      .filter((item) => !isEmptyValue(item.val))
                      .map((item, idx) => (
                        <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}>
                          <td className="py-2 px-3 text-center text-slate-400 text-[11px]">{idx + 1}</td>
                          <td className="py-2 px-3 font-medium text-slate-900">{item.label}</td>
                          <td className="py-2 px-3 text-right">{fmtValue(item.val)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null

          if (placeBiometryInShorterCol && generalBiometryCard) {
            if (leftHeight <= rightHeight) {
              leftCol.push(generalBiometryCard)
            } else {
              rightCol.push(generalBiometryCard)
            }
          }

          return (
            <>
              {!isAllStructuralEmpty && (
                <section className={`mb-10 ${!printSections.structural ? 'print:hidden' : ''}`}>
                  <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                      Structural Details
                    </h2>
                    {renderSectionEditIcon('Structural Details', 'Structural Details')}
                  </div>

                  {/* Desktop & Print: Balanced 2-column masonry preserving strict clinical order */}
                  <div className="hidden md:grid print:grid grid-cols-2 gap-4 items-start">
                    <div className="space-y-4">{leftCol}</div>
                    <div className="space-y-4">{rightCol}</div>
                  </div>

                  {/* Mobile: Strict linear sequence */}
                  <div className="space-y-4 md:hidden print:hidden">
                    {visibleSubsections.map((sec) => (
                      <EchoSubsection key={sec.title} title={sec.title} items={sec.items} />
                    ))}
                    {!isEmptyValue(additionalComments) && (
                      <div className="rounded-lg border border-slate-200 bg-white p-4 avoid-break">
                        <h3 className="text-xs sm:text-sm font-bold text-slate-800 uppercase tracking-wide mb-2 border-b border-slate-100 pb-1.5">
                          Additional Comments
                        </h3>
                        <div className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">{additionalComments}</div>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* ========================================================================= */}
              {/* 2. CARDIAC BIOMETRY                                                       */}
              {/* ========================================================================= */}
              {!isAllCardiometryEmpty && (!placeBiometryInShorterCol || !isAllCardiacStructuresEmpty) && (
                <section className={`mb-10 avoid-break ${!printSections.biometry ? 'print:hidden' : ''}`}>
                  {!placeBiometryInShorterCol && (
                    <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                      <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                        Cardiac Biometry
                      </h2>
                      {renderSectionEditIcon('Cardiac Biometry', 'Cardiac Biometry')}
                    </div>
                  )}

                  {/* 2.1 General Fetal Biometry (rendered here when not placed in shorter Section 1 column, or on mobile) */}
                  {!isAllGeneralBiometryEmpty && (
                    <div className={`mb-6 ${placeBiometryInShorterCol ? 'md:hidden print:hidden' : ''}`}>
                      <h3 className="text-xs sm:text-sm font-bold text-teal-900 uppercase tracking-wide mb-2">
                        General Fetal Biometry
                      </h3>
                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead className="print:hidden">
                            <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-800 font-bold uppercase text-[11px]">
                              <th className="py-2 px-3 w-12 text-center">#</th>
                              <th className="py-2 px-4">Measurement</th>
                              <th className="py-2 px-4 w-44">Measured Value</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-700">
                            {generalBiometryList
                              .filter((item) => !isEmptyValue(item.val))
                              .map((item, idx) => (
                                <tr
                                  key={idx}
                                  className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}
                                >
                                  <td className="py-2 px-3 text-center text-slate-400 text-[11px]">{idx + 1}</td>
                                  <td className="py-2 px-4 font-medium text-slate-900">{item.label}</td>
                                  <td className="py-2 px-4">{fmtValue(item.val)}</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

            {/* 2.2 Cardiac Structures & Z-Score Analysis */}
            {!isAllCardiacStructuresEmpty && (
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-teal-900 uppercase tracking-wide mb-2">
                  Cardiac Structures &amp; Z-Score Analysis
                </h3>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="print:hidden">
                      <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-800 font-bold uppercase text-[11px]">
                        <th className="py-2 px-3">Anatomic Group</th>
                        <th className="py-2 px-3 w-40">Right Structure</th>
                        <th className="py-2 px-3 w-24 text-center">RT Z-Score*</th>
                        <th className="py-2 px-3 w-44">Left Structure</th>
                        <th className="py-2 px-3 w-24 text-center">LT Z-Score*</th>
                        <th className="py-2 px-3 w-28 text-center">Rt / Lt Ratio</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {cardiacStructuresList
                        .filter((item) => {
                          const rightHas = !isEmptyValue(item.right?.val)
                          const leftHas = !isEmptyValue(item.left?.val)
                          const rightListHas = Array.isArray(item.rightList) && item.rightList.some((sub) => !isEmptyValue(sub.val))
                          const leftListHas = Array.isArray(item.leftList) && item.leftList.some((sub) => !isEmptyValue(sub.val))
                          return rightHas || leftHas || rightListHas || leftListHas
                        })
                        .map((item, idx) => (
                          <tr
                            key={idx}
                            className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}
                          >
                            <td className="py-2 px-3 font-semibold text-slate-900">{item.group}</td>
                            <td className="py-2 px-3">
                              {Array.isArray(item.rightList) ? (
                                <div className="space-y-1.5">
                                  {item.rightList
                                    .filter((sub) => !isEmptyValue(sub.val))
                                    .map((sub) => (
                                      <div key={sub.label}>
                                        <span className="block text-[10px] text-slate-500">{sub.label}</span>
                                        {fmtValue(sub.val)}
                                      </div>
                                    ))}
                                </div>
                              ) : !isEmptyValue(item.right?.val) ? (
                                <>
                                  <span className="block text-[10px] text-slate-500">{item.right?.label}</span>
                                  {fmtValue(item.right?.val)}
                                </>
                              ) : (
                                item.leftList ? <span className="text-slate-300">—</span> : null
                              )}
                            </td>
                            <td className="py-2 px-3 text-center">
                              {Array.isArray(item.rightList) ? (
                                <div className="space-y-1.5">
                                  {item.rightList
                                    .filter((sub) => !isEmptyValue(sub.val))
                                    .map((sub) => (
                                      <div key={sub.label}>
                                        <span className="block text-[10px] text-transparent select-none" aria-hidden="true">{sub.label}</span>
                                        {fmtZ(sub.z)}
                                      </div>
                                    ))}
                                </div>
                              ) : item.leftList && isEmptyValue(item.right?.val) ? (
                                <span className="text-slate-300">—</span>
                              ) : (
                                fmtZ(item.right?.z)
                              )}
                            </td>
                            <td className="py-2 px-3">
                              {Array.isArray(item.leftList) ? (
                                <div className="space-y-1.5">
                                  {item.leftList
                                    .filter((sub) => !isEmptyValue(sub.val))
                                    .map((sub) => (
                                      <div key={sub.label}>
                                        <span className="block text-[10px] text-slate-500">{sub.label}</span>
                                        {fmtValue(sub.val)}
                                      </div>
                                    ))}
                                </div>
                              ) : !isEmptyValue(item.left?.val) ? (
                                <>
                                  <span className="block text-[10px] text-slate-500">{item.left?.label}</span>
                                  {fmtValue(item.left?.val)}
                                </>
                              ) : (
                                item.rightList ? <span className="text-slate-300">—</span> : null
                              )}
                            </td>
                            <td className="py-2 px-3 text-center">
                              {Array.isArray(item.leftList) ? (
                                <div className="space-y-1.5">
                                  {item.leftList
                                    .filter((sub) => !isEmptyValue(sub.val))
                                    .map((sub) => (
                                      <div key={sub.label}>
                                        <span className="block text-[10px] text-transparent select-none" aria-hidden="true">{sub.label}</span>
                                        {fmtZ(sub.z)}
                                      </div>
                                    ))}
                                </div>
                              ) : item.rightList && isEmptyValue(item.left?.val) ? (
                                <span className="text-slate-300">—</span>
                              ) : (
                                fmtZ(item.left?.z)
                              )}
                            </td>
                            <td className="py-2 px-3 text-center">
                              {item.ratio && !isEmptyValue(item.ratio?.val) ? (
                                <span className="font-semibold text-teal-800">{fmtValue(item.ratio?.val)}</span>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}
            </>
          )
        })()}

        {/* ========================================================================= */}
        {/* 3. PULSED DOPPLER (LEFT) & FINAL IMPRESSION (RIGHT)                       */}
        {/* ========================================================================= */}
        {(!isAllDopplerEmpty || hasFinalImpressionContent) && (
          <div className={(!isAllDopplerEmpty && hasFinalImpressionContent) ? 'mb-10 grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-6 items-start' : ''}>
        {!isAllDopplerEmpty && (
          <section className={`${hasFinalImpressionContent ? '' : 'mb-10'} avoid-break ${!printSections.doppler ? 'print:hidden' : ''}`}>
            <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
              <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                Pulsed Doppler
              </h2>
              {renderSectionEditIcon('Pulsed Doppler', 'Pulsed Doppler')}
            </div>

            {isMom ? (
              <div className="space-y-4">
                {momDopplerRows.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-800 font-bold uppercase text-[11px]">
                          <th className="py-2 px-4">Site</th>
                          {MOM_DOPPLER_COLUMNS.map((col) => (
                            <th key={col.suffix} className="py-2 px-3 text-center">
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {momDopplerRows.map((row, idx) => (
                          <tr key={row.label} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}>
                            <td className="py-2 px-4 font-semibold text-slate-900">{row.label}</td>
                            {row.values.map((val, cIdx) => (
                              <td key={cIdx} className="py-2 px-3 text-center">
                                {fmtValue(val)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {momTdiRows.length > 0 && (
                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-teal-900 uppercase tracking-wide mb-2">
                      Tissue Doppler Imaging (TDI)
                    </h3>
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-800 font-bold uppercase text-[11px]">
                            <th className="py-2 px-4">Site</th>
                            {MOM_TDI_COLUMNS.map((col) => (
                              <th key={col.suffix} className="py-2 px-3 text-center">
                                {col.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {momTdiRows.map((row, idx) => (
                            <tr key={row.label} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}>
                              <td className="py-2 px-4 font-semibold text-slate-900">{row.label}</td>
                              {row.values.map((val, cIdx) => (
                                <td key={cIdx} className="py-2 px-3 text-center">
                                  {fmtValue(val)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            ) : dopplerList.some((item) => !isEmptyValue(item.val)) && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="print:hidden">
                    <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-800 font-bold uppercase text-[11px]">
                      <th className="py-2 px-3 w-12 text-center">#</th>
                      <th className="py-2 px-4">Doppler Parameter</th>
                      <th className="py-2 px-4 w-52">Measured Velocity / Index</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {dopplerList
                      .filter((item) => !isEmptyValue(item.val))
                      .map((item, idx) => (
                        <tr
                          key={idx}
                          className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}
                        >
                          <td className="py-2 px-3 text-center text-slate-400 text-[11px]">{idx + 1}</td>
                          <td className="py-2 px-4 font-medium text-slate-900">{item.label}</td>
                          <td className="py-2 px-4">{fmtValue(item.val)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {(() => {
              const hasRateRhythm = isFetal && (!isEmptyValue(fhrDisplay) || !isEmptyValue(rhythmVal) || !isEmptyValue(rhythmCommentsVal))
              const hasDopplerComments = !isEmptyValue(dopplerComments)
              if (!hasRateRhythm && !hasDopplerComments) return null
              const twoCol = hasRateRhythm && hasDopplerComments
              return (
                <div className={`mt-3 grid grid-cols-1 ${twoCol ? 'md:grid-cols-2 print:grid-cols-2' : ''} gap-4 items-start`}>
                  {hasRateRhythm && (
                    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden avoid-break">
                      <div className="bg-slate-100/70 border-b border-slate-200 px-3.5 py-2">
                        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">Rate &amp; Rhythm</h3>
                      </div>
                      {isEmptyValue(rhythmCommentsVal) && !isEmptyValue(fhrDisplay) && !isEmptyValue(rhythmVal) ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 text-xs">
                          <div className="flex items-center justify-between gap-3 px-4 py-2 bg-white sm:border-r print:border-r border-slate-100">
                            <span className="font-medium text-slate-900">Heart Rate</span>
                            <span>{fmtValue(fhrDisplay)}</span>
                          </div>
                          <div className="flex items-center justify-between gap-3 px-4 py-2 bg-white border-t sm:border-t-0 print:border-t-0 border-slate-100">
                            <span className="font-medium text-slate-900">Rhythm</span>
                            <span>{fmtValue(rhythmVal)}</span>
                          </div>
                        </div>
                      ) : (
                        <table className="w-full border-collapse text-left text-xs">
                          <tbody className="divide-y divide-slate-100 text-slate-700">
                            {!isEmptyValue(fhrDisplay) && (
                              <tr className="bg-white">
                                <td className="py-2 px-4 font-medium text-slate-900">Heart Rate</td>
                                <td className="py-2 px-4 w-52">{fmtValue(fhrDisplay)}</td>
                              </tr>
                            )}
                            {!isEmptyValue(rhythmVal) && (
                              <tr className="bg-slate-50/40">
                                <td className="py-2 px-4 font-medium text-slate-900">Rhythm</td>
                                <td className="py-2 px-4 w-52">{fmtValue(rhythmVal)}</td>
                              </tr>
                            )}
                            {!isEmptyValue(rhythmCommentsVal) && (
                              <tr className="bg-white">
                                <td className="py-2 px-4 font-medium text-slate-900">Rhythm Comments</td>
                                <td className="py-2 px-4 whitespace-pre-line">{rhythmCommentsVal}</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {hasDopplerComments && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 avoid-break">
                      <div className="text-[11px] font-bold text-slate-600 uppercase mb-1">Doppler Comments:</div>
                      <div className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">{dopplerComments}</div>
                    </div>
                  )}
                </div>
              )
            })()}
          </section>
        )}

        {hasFinalImpressionContent && (
          <section className={`${!isAllDopplerEmpty ? '' : 'mb-10'} avoid-break ${!printSections.finalImpression ? 'print:hidden' : ''}`}>
            <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
              <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                Final Impression
              </h2>
              {renderSectionEditIcon('Final Impression', 'Final Impression')}
            </div>

            <div className="space-y-4">
              {!isEmptyValue(impressionText) && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 avoid-break">
                  <div className="text-xs sm:text-sm print:text-xs font-semibold text-slate-900 whitespace-pre-line leading-relaxed">
                    {String(impressionText).trim()}
                  </div>
                </div>
              )}

              {icdEntries.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-white p-4 avoid-break">
                  <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-1.5">
                    ICD Diagnosis Codes
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {icdEntries.map((item, idx) => (
                      <span
                        key={item.code || idx}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-800"
                      >
                        {item.code && <strong className="text-teal-800">{item.code}</strong>}
                        {(item.description || item.label) && <span>{item.description || item.label}</span>}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {!isEmptyValue(finalAdditionalComments) && (
                <div className="rounded-lg border border-slate-200 bg-white p-4 avoid-break">
                  <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-1">
                    Additional Comments
                  </div>
                  <div className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                    {String(finalAdditionalComments).trim()}
                  </div>
                </div>
              )}

              {!isEmptyValue(footerComments) && (
                <div className="rounded-lg border border-slate-200 bg-white p-4 avoid-break">
                  <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-1">
                    Footer Comments
                  </div>
                  <div className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                    {String(footerComments).trim()}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* 4. M MODE                                                                 */}
        {/* ========================================================================= */}
        {!isAllMModeEmpty && (
          <section className={`mb-10 avoid-break ${!printSections.mMode ? 'print:hidden' : ''}`}>
            <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
              <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                M Mode
              </h2>
              {renderSectionEditIcon('M mode', 'M Mode')}
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              {isMom ? (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="print:hidden">
                    <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-800 font-bold uppercase text-[11px]">
                      <th className="py-2 px-3 w-12 text-center">#</th>
                      <th className="py-2 px-4">M-Mode Parameter</th>
                      <th className="py-2 px-4 w-44">Dimension ({momUnit})</th>
                      <th className="py-2 px-4 w-32 text-center">Z Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {momMModeList.map((item, idx) => (
                      <tr key={item.label} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}>
                        <td className="py-2 px-3 text-center text-slate-400 text-[11px]">{idx + 1}</td>
                        <td className="py-2 px-4 font-medium text-slate-900">{item.label}</td>
                        <td className="py-2 px-4">{fmtValue(item.val)}</td>
                        <td className="py-2 px-4 text-center">{fmtZ(item.z)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="print:hidden">
                    <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-800 font-bold uppercase text-[11px]">
                      <th className="py-2 px-3 w-12 text-center">#</th>
                      <th className="py-2 px-4">M-Mode Parameter</th>
                      <th className="py-2 px-4 w-52">Measurement Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {mModeList
                      .filter((item) => !isEmptyValue(item.val))
                      .map((item, idx) => (
                        <tr
                          key={idx}
                          className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}
                        >
                          <td className="py-2 px-3 text-center text-slate-400 text-[11px]">{idx + 1}</td>
                          <td className="py-2 px-4 font-medium text-slate-900">{item.label}</td>
                          <td className="py-2 px-4">{fmtValue(item.val)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        )}

        {/* ========================================================================= */}
        {/* 5. IMAGES                                                                 */}
        {/* ========================================================================= */}
        {reportImages.length > 0 && (
          <section className={`mb-10 ${!printSections.images ? 'print:hidden' : ''}`}>
            <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
              <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                Images
              </h2>
              {renderSectionEditIcon('Images', 'Images')}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4">
              {reportImages.map((img, idx) => {
                const imgSrc = img.url || img.data_url || ''
                if (!imgSrc) return null
                return (
                  <div
                    key={img.id || imgSrc || idx}
                    className="rounded-lg border border-slate-200 bg-white overflow-hidden avoid-break"
                  >
                    <div className="bg-slate-950/95 flex items-center justify-center p-2 h-64">
                      <img
                        src={imgSrc}
                        alt={img.caption || img.name || `Study Image ${idx + 1}`}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    {(img.caption || img.name) && (
                      <div className="px-3 py-2 border-t border-slate-100 bg-slate-50/60 text-[11px] font-medium text-slate-700 truncate">
                        {img.caption || img.name}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* ========================================================================= */}
        {/* DISCLAIMER & DOCTOR SIGNATURE                                             */}
        {/* ========================================================================= */}
        <section className={`mb-8 avoid-break ${!printSections.finalImpression ? 'print:hidden' : ''}`}>
          {/* Disclaimer & Statutory Registration */}
          {(disclaimer || (isFetal && isIndia)) && (
            <div className="pt-6 border-t border-slate-300 space-y-2 avoid-break">
              {disclaimer && (
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[10px] sm:text-[11px] text-slate-500 leading-relaxed text-justify flex-1">
                    {disclaimer}
                  </p>
                  {renderSectionEditIcon('Final Impression', 'Final Impression')}
                </div>
              )}
              {isFetal && isIndia && (
                <div className="space-y-1 text-[11px] text-slate-800">
                  <p className="italic">{indiaDeclaration}</p>
                  <div className="font-bold text-slate-900">{doctorRegistration}</div>
                </div>
              )}
            </div>
          )}

          {/* Consultant Signatures Row: Secondary Consultant (Left) & Primary Consultant (Right) */}
          <div className="pt-10 grid grid-cols-2 items-end gap-8 avoid-break">
            {secondConsultant ? (
              <div className="text-left">
                <div className="text-base font-bold text-slate-950 uppercase tracking-wide leading-snug">
                  {secondConsultant}
                </div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 mt-1">
                  SECONDARY CONSULTANT
                </div>
                {matchedSecondDoctor?.qualification && (
                  <div className="text-[11px] font-medium text-slate-600 mt-0.5">
                    {matchedSecondDoctor.qualification}
                  </div>
                )}
                {matchedSecondDoctor?.designation && (
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {matchedSecondDoctor.designation}
                  </div>
                )}
              </div>
            ) : (
              <div />
            )}

            <div className="text-right">
              <div
                className="font-serif italic text-2xl text-slate-800 tracking-wider mb-1 select-none"
                style={{ fontFamily: 'Georgia, "Brush Script MT", cursive' }}
              >
                {primaryConsultant || 'Dr. Shanthi'}
              </div>
              <div className="text-base font-bold text-slate-950 uppercase tracking-wide leading-snug">
                {primaryConsultant || 'DR C.SHANTHI'}
              </div>
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 mt-1">
                PRIMARY CONSULTANT
              </div>
              <div className="text-[11px] font-medium text-slate-600 mt-0.5">
                MBBS, DCH, DNB(PED) FNB(PED CARDIO)
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Senior Consultant Fetal Cardiologist
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Dynamic Report Bottom Footer Controls */}
      <div className="no-print mt-6 flex flex-wrap xl:flex-nowrap items-end justify-between gap-4">
        <div className="shrink-0">
          {onPrevious && (
            <button
              type="button"
              onClick={onPrevious}
              className="secondary-button h-10 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" />
              Previous
            </button>
          )}
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-end justify-end gap-3">
          {footerTopRow}

          <div className="relative shrink-0" ref={printOptionsRef}>
            <button
              type="button"
              onClick={() => setPrintOptionsOpen((prev) => !prev)}
              aria-haspopup="true"
              aria-expanded={printOptionsOpen}
              className="h-10 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer whitespace-nowrap"
            >
              <span>Print Options</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-500 transition-transform duration-150 ${
                  printOptionsOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {printOptionsOpen && (
              <div className="absolute bottom-full left-0 mb-2 z-30 w-60 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Include in Print / PDF
                </div>
                <div className="mt-1 space-y-1">
                  {printSectionItems.map((sec) => (
                    <label
                      key={sec.key}
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={printSections[sec.key]}
                        onChange={() => togglePrintSection(sec.key)}
                        aria-label={`Include ${sec.label} in print/export`}
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-teal-600 cursor-pointer"
                      />
                      <span>{sec.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => isReportCompleted && window.print()}
            disabled={!isReportCompleted}
            className={`h-10 shrink-0 inline-flex items-center gap-2 rounded-lg px-4 text-xs font-bold shadow-sm transition whitespace-nowrap ${
              isReportCompleted
                ? 'bg-teal-600 text-white hover:bg-teal-700 cursor-pointer'
                : 'bg-slate-200 text-slate-400 cursor-not-allowed opacity-60'
            }`}
            title={
              isReportCompleted
                ? 'Print or Save as PDF (Ctrl + P)'
                : 'Report must be marked as Completed by a Doctor to enable printing / saving as PDF.'
            }
          >
            <Printer className="h-4 w-4" />
            Print / Save as PDF
          </button>

          {!isReportCompleted && (
            <span className="pb-2.5 text-xs text-amber-600 font-medium whitespace-nowrap">
              (Completion by Doctor required to print)
            </span>
          )}
        </div>
      </div>

      {/* Print CSS rules */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          body {
            background: white !important;
            color: black !important;
            padding: 10mm 12mm 12mm 12mm !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print,
          .no-print *,
          .print\\:hidden,
          [class*="print:hidden"],
          thead,
          .workspace-header,
          header,
          nav,
          aside,
          .app-sidebar,
          .app-header {
            display: none !important;
          }
          .avoid-break {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      `}</style>
    </div>
  )
}

function EchoSubsection({ title, items }) {
  const populatedItems = items.filter((i) => !isEmptyValue(i.val) || !isEmptyValue(i.comment))
  if (populatedItems.length === 0) return null

  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden avoid-break">
      <div className="bg-slate-100/70 border-b border-slate-200 px-3.5 py-2">
        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">{title}</h3>
      </div>
      <div className="grid grid-cols-[1fr_110px] items-center gap-3 border-b border-slate-100 bg-slate-50/60 px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        <span>Parameter</span>
        <span className="text-center">Finding</span>
      </div>
      <div className="divide-y divide-slate-100 text-xs">
        {populatedItems.map((item, idx) => (
          <div
            key={idx}
            className={`px-3.5 py-2 ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/30'}`}
          >
            <div className="grid grid-cols-[1fr_110px] items-center gap-3">
              <div>
                <span className="font-medium text-slate-900 break-words">{item.label}</span>
                {!isEmptyValue(item.comment) && (
                  <div className="mt-1 text-[11px] text-slate-600 leading-relaxed whitespace-pre-line">
                    <span className="font-semibold text-slate-700">Comment:</span>{' '}
                    {String(item.comment).trim()}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-center text-center">{fmtEchoVal(item.val)}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function fmtEchoVal(val) {
  if (isEmptyValue(val)) return null
  const str = String(val).trim()
  const isAbnormal = str.toLowerCase() === 'abnormal'
  return (
    <span className={`inline-block font-semibold px-2 py-0.5 rounded text-[11px] border ${
      isAbnormal ? 'bg-rose-50 text-rose-700 border-rose-200' : 'border-transparent text-slate-800'
    }`}>
      {str}
    </span>
  )
}

function fmtEchoComment(val) {
  if (isEmptyValue(val)) return null
  return <span className="text-slate-700 whitespace-pre-line text-xs">{String(val).trim()}</span>
}
