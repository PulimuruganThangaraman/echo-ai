import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Printer, Edit, Eye, CheckCircle2, ArrowLeft, ChevronDown } from 'lucide-react'
import { formatPatientAgeYearsAndMonths } from '../data/locationData'
import { getCurrentUser } from '../api/authService'
import { DEFAULT_DOCTOR_PROFILE, PROFILE_STORAGE_KEY } from '../pages/Profile'
import {
  ADULT_DISCLAIMER, ADULT_TABS, adultBiometryFields, adultBiometrySections, adultDopplerSites, adultFindingSections, adultMModeFields, adultMModeSections, adultTdiSites,
} from '../data/adultEchoFields'
import { adultRetiredEntries } from '../utils/adultEcho'
import {
  PED_TABS, pediatric2DFields, pediatric2DSections, pediatricAnatomySections, pediatricDopplerSites, pediatricMModeFields, pediatricMModeSections, pediatricTdiSites,
} from '../data/pediatricEchoFields'
import { reportRows, retiredEntries } from '../utils/pediatricEcho'

// Value empty check helper: distinguishes actual values (0, '0', false, 'No') from missing values
function isEmptyValue(val) {
  if (val === undefined || val === null) return true
  if (typeof val === 'number') return false
  if (typeof val === 'boolean') return false
  const s = String(val).trim()
  return s === '' || s === '-' || s === '—'
}

const FETAL_DISCLAIMER_TEXT =
  'Fetal Echocardiography has inherent technical limitations related to fetal lie, gestational age and acoustic windows. Subtle defects (certain holes/ valve lesions), lesions which evolve in-utero (like heart muscle diseases, arrhythmias) cannot be completely ruled out prenatally. This study evaluates fetal heart and does not exclude chromosomal or extracardiac abnormalities.'
const PEDIATRIC_DISCLAIMER_TEXT =
  'Pediatric Echocardiography has inherent technical limitations related to patient cooperation, body habitus and acoustic windows. Subtle defects or evolving cardiac conditions cannot be completely excluded on a single study.'

export default function FetalEchoTemplateReport({
  data = {},
  setData,
  patient = null,
  patientId = '',
  patients = [],
  visit = null,
  visitId = '',
  doctors = [],
  facilitySettings = null,
  onNavigateTab = null,
  onPrevious = null,
  footerTopRow = null,
  report = null,
  images = [],
  scanType = 'Fetal Echo',
  scanId = null,
  printOptionsConfirmed = false,
  confirmedPrintSections = null,
  onConfirmPrintOptions = null,
}) {
  const normalizedScanType = String(scanType || 'Fetal Echo').trim().toLowerCase()
  const isFetal = normalizedScanType.includes('fetal')
  const isPediatric = normalizedScanType.includes('pediatric')
  const isAdult = !isFetal && !isPediatric
  const isMom = isAdult || isPediatric
  const biometryTitle = isMom ? PED_TABS.twoD : 'Adult Biometry'
  const reportHeading = `${String(scanType || 'Fetal Echo').replace(/\s*Echo$/i, '')} Echocardiography Report`
  const [zoom, setZoom] = useState(100)
  const [printOptionsOpen, setPrintOptionsOpen] = useState(false)
  const printOptionsRef = useRef(null)
  const defaultPrintSections = {
    gestation: true,
    structural: true,
    biometry: true,
    doppler: true,
    mMode: true,
    images: true,
    finalImpression: true,
  }
  const MANDATORY_PRINT_KEYS = useMemo(() => new Set(['gestation', 'structural', 'finalImpression']), [])
  const [printSections, setPrintSections] = useState(() => ({
    ...defaultPrintSections,
    ...(confirmedPrintSections && typeof confirmedPrintSections === 'object'
      ? confirmedPrintSections
      : data?.printSections && typeof data.printSections === 'object'
        ? data.printSections
        : {}),
    gestation: true,
    structural: true,
    finalImpression: true,
  }))
  const [isPrintConfirmed, setIsPrintConfirmed] = useState(() => Boolean(printOptionsConfirmed))
  const [confirmingPrint, setConfirmingPrint] = useState(false)
  const [printConfirmError, setPrintConfirmError] = useState('')

  useEffect(() => {
    setIsPrintConfirmed(Boolean(printOptionsConfirmed))
  }, [printOptionsConfirmed, scanId])

  useEffect(() => {
    if (confirmedPrintSections && typeof confirmedPrintSections === 'object') {
      setPrintSections({
        ...defaultPrintSections,
        ...confirmedPrintSections,
        gestation: true,
        structural: true,
        finalImpression: true,
      })
    }
  }, [confirmedPrintSections])

  useEffect(() => {
    if (!confirmedPrintSections && data?.printSections && typeof data.printSections === 'object') {
      setPrintSections((prev) => ({
        ...defaultPrintSections,
        ...prev,
        ...data.printSections,
        gestation: true,
        structural: true,
        finalImpression: true,
      }))
    }
  }, [confirmedPrintSections, data?.printSections])

  const isFrontDeskViewer = Boolean(getCurrentUser()?.isFrontDesk)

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
        { key: 'structural', label: isMom ? PED_TABS.anatomy : 'Situs & Valves' },
        { key: 'biometry', label: biometryTitle },
        { key: 'doppler', label: 'Pulsed Doppler' },
        { key: 'mMode', label: 'M Mode' },
        { key: 'images', label: 'Images' },
        { key: 'finalImpression', label: 'Final Impression' },
      ]
    : [
        { key: 'gestation', label: 'Gestational Details' },
        { key: 'structural', label: 'Structural Details' },
        { key: 'biometry', label: 'Cardiac Biometry' },
        { key: 'doppler', label: 'Pulsed Doppler' },
        { key: 'mMode', label: 'M Mode' },
        { key: 'images', label: 'Images' },
        { key: 'finalImpression', label: 'Final Impression' },
      ]

  const togglePrintSection = (key) => {
    if (isFrontDeskViewer || MANDATORY_PRINT_KEYS.has(key)) return
    setIsPrintConfirmed(false)
    setPrintConfirmError('')
    setPrintSections((prev) => {
      const next = {
        ...prev,
        [key]: !prev[key],
        gestation: true,
        structural: true,
        finalImpression: true,
      }
      if (typeof setData === 'function') {
        setData((d) => ({ ...d, printSections: next }))
      }
      return next
    })
  }

  const optionalPrintSectionItems = useMemo(
    () => printSectionItems.filter((sec) => !MANDATORY_PRINT_KEYS.has(sec.key)),
    [printSectionItems, MANDATORY_PRINT_KEYS]
  )

  const handleConfirmPrint = async () => {
    if (isFrontDeskViewer || confirmingPrint) return
    const sanitized = {
      ...printSections,
      gestation: true,
      structural: true,
      finalImpression: true,
    }
    setPrintConfirmError('')
    if (typeof onConfirmPrintOptions === 'function') {
      setConfirmingPrint(true)
      try {
        await onConfirmPrintOptions(sanitized)
        setIsPrintConfirmed(true)
        setPrintOptionsOpen(false)
      } catch (err) {
        setPrintConfirmError(err?.response?.data?.detail || err?.message || 'Unable to confirm print options')
      } finally {
        setConfirmingPrint(false)
      }
    } else {
      setIsPrintConfirmed(true)
      setPrintOptionsOpen(false)
    }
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
  const primaryConsultantVal = resolve('primaryConsultant', 'primary_consultant')
  const primaryConsultant = isEmptyValue(primaryConsultantVal) ? '' : String(primaryConsultantVal).trim()
  const matchedPrimaryDoctor = useMemo(() => {
    if (!primaryConsultant || !Array.isArray(doctors)) return null
    const target = primaryConsultant.toLowerCase()
    const normalizeTokens = (val) =>
      String(val || '')
        .toLowerCase()
        .replace(/\bdr\.?\b/g, ' ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter((tok) => tok.length > 1)
    const targetTokens = normalizeTokens(primaryConsultant)
    return (
      doctors.find((doc) => {
        const name = (doc.doctor_type === 'hospital' ? doc.institution_name : `${doc.first_name || ''} ${doc.last_name || ''}`.trim()) || doc.name || ''
        if (name.trim().toLowerCase() === target) return true
        const docTokens = normalizeTokens(name)
        return targetTokens.length > 0 && docTokens.length > 0 && targetTokens.some((tok) => docTokens.includes(tok))
      }) || null
    )
  }, [primaryConsultant, doctors])
  const primaryDoctorDetails = useMemo(() => {
    let storedProfile = null
    try {
      const rawFull = localStorage.getItem(PROFILE_STORAGE_KEY)
      if (rawFull) storedProfile = JSON.parse(rawFull)
      if (!storedProfile) {
        const rawLegacy = localStorage.getItem('doctorProfile')
        if (rawLegacy) storedProfile = JSON.parse(rawLegacy)
      }
    } catch {}
    const profileSource = storedProfile || DEFAULT_DOCTOR_PROFILE
    const profileName = String(profileSource?.name || '').toLowerCase()
    const targetLower = primaryConsultant.toLowerCase()
    const matchesProfile =
      Boolean(primaryConsultant) &&
      (profileName === targetLower ||
        profileName.includes('shanthi') && targetLower.includes('shanthi') ||
        targetLower.split(/[^a-z0-9]+/).some((tok) => tok.length > 2 && profileName.includes(tok)))

    const qualification =
      matchedPrimaryDoctor?.qualification ||
      matchedPrimaryDoctor?.degrees ||
      (matchesProfile ? (profileSource?.degrees || profileSource?.degree || '') : '')
    const designation =
      matchedPrimaryDoctor?.designation ||
      (matchesProfile ? (profileSource?.designation || '') : '')
    const registrationNo =
      matchedPrimaryDoctor?.registration_no ||
      matchedPrimaryDoctor?.registration_number ||
      (matchesProfile ? (profileSource?.registrationNo || profileSource?.registration_no || '') : '')

    return { qualification, designation, registrationNo }
  }, [primaryConsultant, matchedPrimaryDoctor])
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
  const disclaimer = rawDisclaimer || (isFetal ? FETAL_DISCLAIMER_TEXT : isPediatric ? PEDIATRIC_DISCLAIMER_TEXT : ADULT_DISCLAIMER)

  const isReportCompleted = Boolean(d.isFinalized || d.finalized || d.is_finalized)

  // Country & PCPNDT registration come from facility settings (Settings -> Company), never from patient nationality.
  const facilityCountry = String(
    facilitySettings?.country || facilitySettings?.defaultCountry || d.facilityCountry || ''
  ).trim()
  const isIndia = facilityCountry.toLowerCase().includes('india')
  const facilityRegNo = String(
    facilitySettings?.registration_no || facilitySettings?.registrationNo || ''
  ).trim()
  const indiaDeclaration = 'This examination was performed strictly for medical indication in accordance with the PC-PNDT Act 1994. Fetal sex was neither determined nor disclosed during the study.'
  const doctorRegistration = facilityRegNo
    ? `PCPNDT registration number ${facilityRegNo}.`
    : 'PCPNDT registration number not configured (configure in Settings -> Company -> Registration No).'

  // Adult / Pediatric (MOM) dynamic datasets
  const heightVal = resolve('height')
  const weightVal = resolve('weight')
  const bsaVal = resolve('bsa')
  const bmiVal = isMom ? resolve('bmi') : ''
  const firstLine = resolve('firstLine', 'first_line')
  const hasMomBodyInfo = isMom && (!isEmptyValue(heightVal) || !isEmptyValue(weightVal) || !isEmptyValue(bsaVal))

  const momStructuralSubsections = useMemo(() => {
    if (!isMom) return []
    if (isPediatric) {
      const earlier = retiredEntries(d, PED_TABS.anatomy)
      return [
        ...pediatricAnatomySections.map((sec) => ({
          title: sec.title,
          items: sec.fields.map((f) => ({ label: f.label, val: d[f.key], comment: f.comment ? d[`${f.key}Comment`] : '' })),
        })),
        ...(earlier.length ? [{ title: 'Recorded in the earlier form', items: earlier }] : []),
      ]
    }
    const earlier = adultRetiredEntries(d, ADULT_TABS.anatomy)
    return [
      ...adultFindingSections.map((sec) => ({
        title: sec.title,
        items: sec.fields.map((f) => ({ label: f.label, val: d[f.key], comment: f.comment ? d[`${f.key}Comment`] : '' })),
      })),
      ...(earlier.length ? [{ title: 'Recorded in the earlier form', items: earlier }] : []),
    ]
  }, [isMom, isPediatric, d])

  const momBiometryGroups = useMemo(() => {
    if (!isMom) return []
    const sections = isPediatric ? pediatric2DSections : adultBiometrySections
    const earlier = isPediatric ? retiredEntries(d, PED_TABS.twoD) : adultRetiredEntries(d, ADULT_TABS.twoD)
    return [
      ...sections.map((sec) => ({ title: sec.title, rows: reportRows(sec.fields, d) })),
      ...(earlier.length ? [{ title: 'Recorded in the earlier form', rows: earlier }] : []),
    ].filter((g) => g.rows.length > 0)
  }, [isMom, isPediatric, d])

  const momBiometryList = useMemo(() => momBiometryGroups.flatMap((g) => g.rows), [momBiometryGroups])

  const momDopplerGroups = useMemo(() => {
    if (!isMom) return []
    const sites = isPediatric ? pediatricDopplerSites : adultDopplerSites
    const tdiSites = isPediatric ? pediatricTdiSites : adultTdiSites
    const earlier = isPediatric ? retiredEntries(d, PED_TABS.doppler) : adultRetiredEntries(d, ADULT_TABS.doppler)
    return [
      ...[...sites, ...tdiSites.map((s) => ({ ...s, title: `Tissue Doppler – ${s.title}` }))]
        .map((site) => ({ title: site.title, rows: reportRows(site.fields, d) })),
      { title: 'Recorded in the earlier form', rows: earlier.filter((e) => e.key !== 'dopplerComments') },
    ].filter((group) => group.rows.length > 0)
  }, [isMom, isPediatric, d])

  const momMModeGroups = useMemo(() => {
    if (!isMom) return []
    const sections = isPediatric ? pediatricMModeSections : adultMModeSections
    const earlier = isPediatric ? retiredEntries(d, PED_TABS.mMode) : adultRetiredEntries(d, ADULT_TABS.mMode)
    return [
      ...sections.map((sec) => ({ title: sec.title, rows: reportRows(sec.fields, d) })),
      ...(earlier.length ? [{ title: 'Recorded in the earlier form', rows: earlier }] : []),
    ].filter((g) => g.rows.length > 0)
  }, [isMom, isPediatric, d])

  const momMModeList = useMemo(() => momMModeGroups.flatMap((g) => g.rows), [momMModeGroups])

  const impressionText = resolve('impression')
  const icdEntries = Array.isArray(d.icdComments) ? d.icdComments.filter((item) => item && (item.code || item.description || item.label)) : []
  const footerComments = resolve('footerComments', 'footer_comments')
  const finalAdditionalComments = resolve('finalAdditionalComments')
  const hasFinalImpressionContent =
    !isEmptyValue(impressionText) ||
    !isEmptyValue(footerComments) ||
    Boolean(primaryConsultant) ||
    Boolean(secondConsultant)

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
    ? momDopplerGroups.length === 0 &&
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
                    {!isEmptyValue(bmiVal) && (
                      <div className="grid grid-cols-[120px_1fr] items-baseline">
                        <span className="font-semibold text-slate-600">BMI:</span>
                        <span className="font-medium text-slate-900">{String(bmiVal).trim()} kg/m²</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        })()}

        {(!isEmptyValue(firstLine) || !isEmptyValue(indication) || headerComments) && (
          <div className="mb-8 space-y-4">
            {(!isEmptyValue(firstLine) || !isEmptyValue(indication)) && (
              <div
                className={`grid grid-cols-1 ${
                  !isEmptyValue(firstLine) && !isEmptyValue(indication)
                    ? 'md:grid-cols-2 print:grid-cols-2'
                    : ''
                } gap-4 items-stretch`}
              >
                {!isEmptyValue(firstLine) && (
                  <div className="rounded-lg border border-slate-300 bg-slate-50/60 p-4 sm:p-5 avoid-break flex flex-col">
                    <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-1.5">
                      First Line of Report
                    </div>
                    <div className="text-xs sm:text-sm print:text-xs font-medium text-slate-900 leading-relaxed whitespace-pre-line break-words">
                      {String(firstLine).trim()}
                    </div>
                  </div>
                )}

                {!isEmptyValue(indication) && (
                  <div className="rounded-lg border border-slate-300 bg-slate-50/60 p-4 sm:p-5 avoid-break flex flex-col">
                    <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-1.5">
                      Indication
                    </div>
                    <div className="text-xs sm:text-sm print:text-xs font-medium text-slate-900 leading-relaxed whitespace-pre-line break-words">
                      {String(indication).trim()}
                    </div>
                  </div>
                )}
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
        {/* BODY SECTIONS IN TAB ORDER (PAIRING CONSECUTIVE SINGLE-SUBSECTION CARDS)  */}
        {/* ========================================================================= */}
        {(() => {
          const orderedBodySections = []

          // 1. Anatomy / Structural Details
          if (isMom) {
            if (!isAllStructuralEmpty) {
              const populatedMomSubsections = momStructuralSubsections.filter((sec) =>
                sec.items.some((i) => !isEmptyValue(i.val) || !isEmptyValue(i.comment))
              )
              const structuralCount = populatedMomSubsections.length + (!isEmptyValue(additionalComments) ? 1 : 0)
              orderedBodySections.push({
                key: 'anatomy',
                subsectionCount: structuralCount,
                node: (
                  <section className={!printSections.structural ? 'print:hidden' : ''}>
                    <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                      <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                        {PED_TABS.anatomy}
                      </h2>
                      {renderSectionEditIcon(PED_TABS.anatomy, PED_TABS.anatomy)}
                    </div>

                    <div className={`grid grid-cols-1 ${structuralCount > 1 ? 'md:grid-cols-2 print:grid-cols-2' : ''} gap-4 items-start`}>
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
                ),
              })
            }
          } else if (!isAllStructuralEmpty) {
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

            const structuralCount = visibleSubsections.length + (!isEmptyValue(additionalComments) ? 1 : 0)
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
              } else {
                rightCol.push(addNode)
              }
            }

            orderedBodySections.push({
              key: 'structural',
              subsectionCount: structuralCount,
              node: (
                <section className={!printSections.structural ? 'print:hidden' : ''}>
                  <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                      Structural Details
                    </h2>
                    {renderSectionEditIcon('Structural Details', 'Structural Details')}
                  </div>

                  {structuralCount === 1 ? (
                    <div className="space-y-4">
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
                  ) : (
                    <>
                      <div className="hidden md:grid print:grid grid-cols-2 gap-4 items-start">
                        <div className="space-y-4">{leftCol}</div>
                        <div className="space-y-4">{rightCol}</div>
                      </div>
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
                    </>
                  )}
                </section>
              ),
            })
          }

          // 2. 2D Measurements / Cardiac Biometry
          if (isMom) {
            if (!isAllCardiometryEmpty) {
              orderedBodySections.push({
                key: 'biometry',
                subsectionCount: momBiometryGroups.length,
                node: (
                  <section className={`avoid-break ${!printSections.biometry ? 'print:hidden' : ''}`}>
                    <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                      <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                        {biometryTitle}
                      </h2>
                      {renderSectionEditIcon(biometryTitle, biometryTitle)}
                    </div>

                    <div className={`grid grid-cols-1 ${momBiometryGroups.length > 1 ? 'md:grid-cols-2 print:grid-cols-2' : ''} gap-4 items-start`}>
                      {momBiometryGroups.map((group) => (
                        <div key={group.title} className="avoid-break overflow-hidden rounded-lg border border-slate-200 bg-white text-xs">
                          <h3 className="border-b border-slate-200 bg-slate-100/70 px-3.5 py-2 font-bold text-slate-800 uppercase tracking-wide">
                            {group.title}
                          </h3>
                          <table className="w-full border-collapse text-left text-xs">
                            <tbody className="divide-y divide-slate-100 text-slate-700">
                              {group.rows.map((item, idx) => (
                                <tr key={item.label} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}>
                                  <td className="py-1.5 px-3.5 font-medium text-slate-900">{item.label}</td>
                                  <td className="py-1.5 px-3 text-right"><MeasuredValue row={item} /></td>
                                  <td className="py-1.5 px-3 w-24 text-center">
                                    {fmtZ(!isEmptyValue(item.z) ? `Z ${item.z}${item.zCalculated ? ' (calculated)' : ''}` : item.z)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  </section>
                ),
              })
            }
          } else if (!isAllCardiometryEmpty) {
            const fetalBiometrySubCount = (!isAllGeneralBiometryEmpty ? 1 : 0) + (!isAllCardiacStructuresEmpty ? 1 : 0)
            orderedBodySections.push({
              key: 'biometry',
              subsectionCount: fetalBiometrySubCount,
              node: (
                <section className={`avoid-break ${!printSections.biometry ? 'print:hidden' : ''}`}>
                  <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                      Cardiac Biometry
                    </h2>
                    {renderSectionEditIcon('Cardiac Biometry', 'Cardiac Biometry')}
                  </div>

                  {!isAllGeneralBiometryEmpty && (
                    <div className={!isAllCardiacStructuresEmpty ? 'mb-6' : ''}>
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
                                  <td className="py-2 px-3 align-top font-semibold text-slate-900">{item.group}</td>
                                  <td className="py-2 px-3 align-top">
                                    {Array.isArray(item.rightList) ? (
                                      <div className="space-y-1.5">
                                        {item.rightList
                                          .filter((sub) => !isEmptyValue(sub.val))
                                          .map((sub) => (
                                            <div key={sub.label}>
                                              <span className="block text-[10px] leading-tight text-slate-500">{sub.label}</span>
                                              <span className="block font-medium text-slate-900">{fmtValue(sub.val)}</span>
                                            </div>
                                          ))}
                                      </div>
                                    ) : !isEmptyValue(item.right?.val) ? (
                                      <>
                                        <span className="block text-[10px] leading-tight text-slate-500">{item.right?.label}</span>
                                        <span className="block font-medium text-slate-900">{fmtValue(item.right?.val)}</span>
                                      </>
                                    ) : (
                                      item.leftList ? <span className="text-slate-300">—</span> : null
                                    )}
                                  </td>
                                  <td className="py-2 px-3 align-top text-center">
                                    {Array.isArray(item.rightList) ? (
                                      <div className="space-y-1.5">
                                        {item.rightList
                                          .filter((sub) => !isEmptyValue(sub.val))
                                          .map((sub) => (
                                            <div key={sub.label}>
                                              <span className="block text-[10px] leading-tight text-transparent select-none" aria-hidden="true">&nbsp;</span>
                                              <span className="block">{fmtZ(sub.z)}</span>
                                            </div>
                                          ))}
                                      </div>
                                    ) : item.leftList && isEmptyValue(item.right?.val) ? (
                                      <span className="text-slate-300">—</span>
                                    ) : !isEmptyValue(item.right?.val) ? (
                                      <>
                                        <span className="block text-[10px] leading-tight text-transparent select-none" aria-hidden="true">&nbsp;</span>
                                        <span className="block">{fmtZ(item.right?.z)}</span>
                                      </>
                                    ) : (
                                      fmtZ(item.right?.z)
                                    )}
                                  </td>
                                  <td className="py-2 px-3 align-top">
                                    {Array.isArray(item.leftList) ? (
                                      <div className="space-y-1.5">
                                        {item.leftList
                                          .filter((sub) => !isEmptyValue(sub.val))
                                          .map((sub) => (
                                            <div key={sub.label}>
                                              <span className="block text-[10px] leading-tight text-slate-500">{sub.label}</span>
                                              <span className="block font-medium text-slate-900">{fmtValue(sub.val)}</span>
                                            </div>
                                          ))}
                                      </div>
                                    ) : !isEmptyValue(item.left?.val) ? (
                                      <>
                                        <span className="block text-[10px] leading-tight text-slate-500">{item.left?.label}</span>
                                        <span className="block font-medium text-slate-900">{fmtValue(item.left?.val)}</span>
                                      </>
                                    ) : (
                                      item.rightList ? <span className="text-slate-300">—</span> : null
                                    )}
                                  </td>
                                  <td className="py-2 px-3 align-top text-center">
                                    {Array.isArray(item.leftList) ? (
                                      <div className="space-y-1.5">
                                        {item.leftList
                                          .filter((sub) => !isEmptyValue(sub.val))
                                          .map((sub) => (
                                            <div key={sub.label}>
                                              <span className="block text-[10px] leading-tight text-transparent select-none" aria-hidden="true">&nbsp;</span>
                                              <span className="block">{fmtZ(sub.z)}</span>
                                            </div>
                                          ))}
                                      </div>
                                    ) : item.rightList && isEmptyValue(item.left?.val) ? (
                                      <span className="text-slate-300">—</span>
                                    ) : !isEmptyValue(item.left?.val) ? (
                                      <>
                                        <span className="block text-[10px] leading-tight text-transparent select-none" aria-hidden="true">&nbsp;</span>
                                        <span className="block">{fmtZ(item.left?.z)}</span>
                                      </>
                                    ) : (
                                      fmtZ(item.left?.z)
                                    )}
                                  </td>
                                  <td className="py-2 px-3 align-top text-center">
                                    {item.ratio && !isEmptyValue(item.ratio?.val) ? (
                                      <>
                                        <span className="block text-[10px] leading-tight text-transparent select-none" aria-hidden="true">&nbsp;</span>
                                        <span className="block font-semibold text-teal-800">{fmtValue(item.ratio?.val)}</span>
                                      </>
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
              ),
            })
          }

          // 3. Pulsed Doppler
          if (!isAllDopplerEmpty) {
            const populatedDoppler = !isMom ? dopplerList.filter((item) => !isEmptyValue(item.val)) : []
            const valveDoppler = populatedDoppler.filter((item) => !/(Umbilical|MCA|Ductus Venosus)/i.test(item.label))
            const vesselDoppler = populatedDoppler.filter((item) => /(Umbilical|MCA|Ductus Venosus)/i.test(item.label))
            const hasRateRhythm = !isMom && (!isEmptyValue(fhrDisplay) || !isEmptyValue(rhythmVal) || !isEmptyValue(rhythmCommentsVal))
            const hasDopplerComments = !isMom && !isEmptyValue(dopplerComments)
            const fetalDopplerCardCount =
              (valveDoppler.length > 0 ? 1 : 0) +
              (vesselDoppler.length > 0 ? 1 : 0) +
              (hasRateRhythm ? 1 : 0) +
              (hasDopplerComments ? 1 : 0)
            const dopplerCount = isMom ? momDopplerGroups.length : fetalDopplerCardCount

            orderedBodySections.push({
              key: 'doppler',
              subsectionCount: dopplerCount,
              node: (
                <section className={`avoid-break ${!printSections.doppler ? 'print:hidden' : ''}`}>
                  <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                      Pulsed Doppler
                    </h2>
                    {renderSectionEditIcon('Pulsed Doppler', 'Pulsed Doppler')}
                  </div>

                  {isMom ? (
                    <div className={`grid grid-cols-1 items-start gap-4 ${momDopplerGroups.length > 1 ? 'md:grid-cols-2 print:grid-cols-2' : ''}`}>
                      {momDopplerGroups.map((group) => (
                        <div key={group.title} className="avoid-break overflow-hidden rounded-lg border border-slate-200 bg-white text-xs">
                          <h3 className="border-b border-slate-200 bg-slate-100/70 px-3.5 py-2 font-bold text-slate-800">{group.title}</h3>
                          <dl className="divide-y divide-slate-100">
                            {group.rows.map((row) => (
                              <div key={row.label} className="flex justify-between gap-3 px-3.5 py-1.5">
                                <dt className="text-slate-700">{row.label}</dt>
                                <dd><MeasuredValue row={row} /></dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className={`grid grid-cols-1 ${fetalDopplerCardCount > 1 ? 'md:grid-cols-2 print:grid-cols-2' : ''} gap-4 items-start`}>
                      {valveDoppler.length > 0 && (
                        <div className="avoid-break overflow-hidden rounded-lg border border-slate-200 bg-white text-xs">
                          <h3 className="border-b border-slate-200 bg-slate-100/70 px-3.5 py-2 font-bold text-slate-800 uppercase tracking-wide">
                            Valvular &amp; Intracardiac Doppler
                          </h3>
                          <dl className="divide-y divide-slate-100">
                            {valveDoppler.map((item) => (
                              <div key={item.label} className="flex justify-between gap-3 px-3.5 py-1.5">
                                <dt className="text-slate-700 font-medium">{item.label}</dt>
                                <dd>{fmtValue(item.val)}</dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      )}

                      {vesselDoppler.length > 0 && (
                        <div className="avoid-break overflow-hidden rounded-lg border border-slate-200 bg-white text-xs">
                          <h3 className="border-b border-slate-200 bg-slate-100/70 px-3.5 py-2 font-bold text-slate-800 uppercase tracking-wide">
                            Arterial &amp; Venous Doppler
                          </h3>
                          <dl className="divide-y divide-slate-100">
                            {vesselDoppler.map((item) => (
                              <div key={item.label} className="flex justify-between gap-3 px-3.5 py-1.5">
                                <dt className="text-slate-700 font-medium">{item.label}</dt>
                                <dd>{fmtValue(item.val)}</dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      )}

                      {hasRateRhythm && (
                        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden avoid-break">
                          <div className="bg-slate-100/70 border-b border-slate-200 px-3.5 py-2">
                            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">Rate &amp; Rhythm</h3>
                          </div>
                          <dl className="divide-y divide-slate-100 text-xs">
                            {!isEmptyValue(fhrDisplay) && (
                              <div className="flex justify-between gap-3 px-3.5 py-1.5">
                                <dt className="font-medium text-slate-700">Heart Rate</dt>
                                <dd>{fmtValue(fhrDisplay)}</dd>
                              </div>
                            )}
                            {!isEmptyValue(rhythmVal) && (
                              <div className="flex justify-between gap-3 px-3.5 py-1.5">
                                <dt className="font-medium text-slate-700">Rhythm</dt>
                                <dd>{fmtValue(rhythmVal)}</dd>
                              </div>
                            )}
                            {!isEmptyValue(rhythmCommentsVal) && (
                              <div className="px-3.5 py-1.5">
                                <dt className="font-medium text-slate-700 mb-0.5">Rhythm Comments</dt>
                                <dd className="whitespace-pre-line text-slate-800">{rhythmCommentsVal}</dd>
                              </div>
                            )}
                          </dl>
                        </div>
                      )}

                      {hasDopplerComments && (
                        <div className="rounded-lg border border-slate-200 bg-white p-4 avoid-break">
                          <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-1.5 border-b border-slate-100 pb-1">
                            Doppler Comments
                          </h3>
                          <div className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">{dopplerComments}</div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              ),
            })
          }

          // 4. M Mode
          if (!isAllMModeEmpty) {
            const populatedMMode = !isMom ? mModeList.filter((item) => !isEmptyValue(item.val)) : []
            const lvMMode = populatedMMode.filter((item) => /LV/i.test(item.label))
            const rvMMode = populatedMMode.filter((item) => !/LV/i.test(item.label))
            const fetalMModeGroups = [
              ...(lvMMode.length > 0 ? [{ title: 'Left Ventricle', items: lvMMode }] : []),
              ...(rvMMode.length > 0 ? [{ title: 'Right Ventricle & TAPSE', items: rvMMode }] : []),
            ]
            const mModeCount = isMom ? momMModeGroups.length : fetalMModeGroups.length

            orderedBodySections.push({
              key: 'mMode',
              subsectionCount: mModeCount,
              node: (
                <section className={`avoid-break ${!printSections.mMode ? 'print:hidden' : ''}`}>
                  <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                      M Mode
                    </h2>
                    {renderSectionEditIcon('M mode', 'M Mode')}
                  </div>

                  {isMom ? (
                    <div className={`grid grid-cols-1 ${momMModeGroups.length > 1 ? 'md:grid-cols-2 print:grid-cols-2' : ''} gap-4 items-start`}>
                      {momMModeGroups.map((group) => (
                        <div key={group.title} className="avoid-break overflow-hidden rounded-lg border border-slate-200 bg-white text-xs">
                          <h3 className="border-b border-slate-200 bg-slate-100/70 px-3.5 py-2 font-bold text-slate-800 uppercase tracking-wide">
                            {group.title}
                          </h3>
                          <table className="w-full border-collapse text-left text-xs">
                            <tbody className="divide-y divide-slate-100 text-slate-700">
                              {group.rows.map((item, idx) => (
                                <tr key={item.label} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}>
                                  <td className="py-1.5 px-3.5 font-medium text-slate-900">{item.label}</td>
                                  <td className="py-1.5 px-3 text-right"><MeasuredValue row={item} /></td>
                                  <td className="py-1.5 px-3 w-24 text-center">
                                    {fmtZ(!isEmptyValue(item.z) ? `Z ${item.z}${item.zCalculated ? ' (calculated)' : ''}` : item.z)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className={`grid grid-cols-1 ${fetalMModeGroups.length > 1 ? 'md:grid-cols-2 print:grid-cols-2' : ''} gap-4 items-start`}>
                      {fetalMModeGroups.map((group) => (
                        <div key={group.title} className="avoid-break overflow-hidden rounded-lg border border-slate-200 bg-white text-xs">
                          <h3 className="border-b border-slate-200 bg-slate-100/70 px-3.5 py-2 font-bold text-slate-800 uppercase tracking-wide">
                            {group.title}
                          </h3>
                          <dl className="divide-y divide-slate-100">
                            {group.items.map((item) => (
                              <div key={item.label} className="flex justify-between gap-3 px-3.5 py-1.5">
                                <dt className="font-medium text-slate-700">{item.label}</dt>
                                <dd>{fmtValue(item.val)}</dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              ),
            })
          }

          // 5. Images
          if (reportImages.length > 0) {
            orderedBodySections.push({
              key: 'images',
              subsectionCount: reportImages.length === 1 ? 1 : 2,
              node: (
                <section className={!printSections.images ? 'print:hidden' : ''}>
                  <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                      Images
                    </h2>
                    {renderSectionEditIcon('Images', 'Images')}
                  </div>

                  <div className={`grid grid-cols-1 ${reportImages.length > 1 ? 'sm:grid-cols-2 print:grid-cols-2' : ''} gap-4`}>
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
                          {isMom && <PediatricImageNotes meta={d.imageMeta?.[String(img.id || img.url || img.data_url || img.name || '')]} />}
                        </div>
                      )
                    })}
                  </div>
                </section>
              ),
            })
          }

          // Pair consecutive single-subsection sections in 2 columns; multi-subsection or odd sections get full width.
          const renderedBodyRows = []
          for (let i = 0; i < orderedBodySections.length; i += 1) {
            const current = orderedBodySections[i]
            const next = orderedBodySections[i + 1]
            if (current.subsectionCount === 1 && next && next.subsectionCount === 1) {
              renderedBodyRows.push(
                <div key={`${current.key}-${next.key}`} className="mb-10 grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-6 items-start">
                  {current.node}
                  {next.node}
                </div>
              )
              i += 1
            } else {
              renderedBodyRows.push(
                <div key={current.key} className="mb-10">
                  {current.node}
                </div>
              )
            }
          }
          return renderedBodyRows
        })()}

        {/* ========================================================================= */}
        {/* 6. FINAL IMPRESSION (ONLY: FINAL IMPRESSION, FOOTER COMMENTS, DISCLAIMER) */}
        {/* ========================================================================= */}
        {hasFinalImpressionContent && (
          <section className={`mb-8 avoid-break ${!printSections.finalImpression ? 'print:hidden' : ''}`}>
            <div className="flex items-center justify-between gap-2 border-b-2 border-slate-800 pb-2 mb-4">
              <h2 className="text-lg sm:text-xl font-bold text-slate-950 uppercase tracking-wide">
                Final Impression
              </h2>
              {renderSectionEditIcon('Final Impression', 'Final Impression')}
            </div>

            <div className="space-y-4">
              {(!isEmptyValue(impressionText) || !isEmptyValue(footerComments)) && (
                <div className={`grid grid-cols-1 ${!isEmptyValue(impressionText) && !isEmptyValue(footerComments) ? 'md:grid-cols-2 print:grid-cols-2' : ''} gap-4 items-start`}>
                  {!isEmptyValue(impressionText) && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 avoid-break">
                      <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-1.5">
                        Final Impression
                      </div>
                      <div className="text-xs sm:text-sm print:text-xs font-semibold text-slate-900 whitespace-pre-line leading-relaxed">
                        {String(impressionText).trim()}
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
              )}

              {(primaryConsultant || secondConsultant) && (
                <div className="pt-8 grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 items-end gap-8 avoid-break">
                  {secondConsultant ? (
                    <div className="text-left">
                      <div
                        className="font-serif italic text-xl text-slate-800 tracking-wider mb-1 select-none"
                        style={{ fontFamily: 'Georgia, "Brush Script MT", cursive' }}
                      >
                        {secondConsultant}
                      </div>
                      <div className="text-base font-bold text-slate-950 uppercase tracking-wide leading-snug">
                        {secondConsultant}
                      </div>
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 mt-1">
                        SECONDARY CONSULTANT
                      </div>
                    </div>
                  ) : (
                    <div />
                  )}

                  {primaryConsultant && (
                    <div className="text-right">
                      <div
                        className="font-serif italic text-2xl text-slate-800 tracking-wider mb-1 select-none"
                        style={{ fontFamily: 'Georgia, "Brush Script MT", cursive' }}
                      >
                        {primaryConsultant}
                      </div>
                      <div className="text-base font-bold text-slate-950 uppercase tracking-wide leading-snug">
                        {primaryConsultant}
                      </div>
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 mt-1">
                        PRIMARY CONSULTANT
                      </div>
                      {primaryDoctorDetails.qualification && (
                        <div className="text-[11px] font-medium text-slate-600 mt-0.5">
                          {primaryDoctorDetails.qualification}
                        </div>
                      )}
                      {primaryDoctorDetails.designation && (
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {primaryDoctorDetails.designation}
                        </div>
                      )}
                      {primaryDoctorDetails.registrationNo && (
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Reg. No: {primaryDoctorDetails.registrationNo}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ========================================================================= */}
        {/* 7. DISCLAIMER COMMENTS (SEPARATE SECTION BELOW FINAL IMPRESSION)          */}
        {/* ========================================================================= */}
        {!isEmptyValue(disclaimer) && (
          <section className={`mt-6 pt-4 border-t border-slate-200 avoid-break ${!printSections.finalImpression ? 'print:hidden' : ''}`}>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                Disclaimer Comments
              </div>
              {renderSectionEditIcon('Final Impression', 'Disclaimer Comments')}
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-600 leading-relaxed text-justify whitespace-pre-line">
              {String(disclaimer).trim()}
            </p>
          </section>
        )}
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

          {!isFrontDeskViewer && (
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
              <div className="absolute bottom-full left-0 mb-2 z-30 w-64 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xl">
                <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Optional Sections in Print / PDF
                </div>
                <div className="mt-1 space-y-1">
                  {optionalPrintSectionItems.map((sec) => (
                    <label
                      key={sec.key}
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(printSections[sec.key])}
                        onChange={() => togglePrintSection(sec.key)}
                        aria-label={`Include ${sec.label} in print/export`}
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-teal-600 cursor-pointer"
                      />
                      <span>{sec.label}</span>
                    </label>
                  ))}
                </div>
                <div className="mt-2 border-t border-slate-100 pt-2">
                  <button
                    type="button"
                    disabled={confirmingPrint || !scanId}
                    onClick={handleConfirmPrint}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0b7a53] hover:bg-[#096444] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{confirmingPrint ? 'Confirming…' : 'Confirm Print Options'}</span>
                  </button>
                  {!scanId && (
                    <p className="mt-1 text-[10px] text-amber-600">Save report first to confirm print options.</p>
                  )}
                  {printConfirmError && (
                    <p className="mt-1 text-[10px] text-red-600">{printConfirmError}</p>
                  )}
                </div>
              </div>
            )}
          </div>
          )}

          {(() => {
            const canPrintNow = isFrontDeskViewer
              ? isReportCompleted && isPrintConfirmed
              : isReportCompleted
            const disabledReason = !isReportCompleted
              ? 'Report must be marked as Completed by a Doctor to enable printing / saving as PDF.'
              : isFrontDeskViewer && !isPrintConfirmed
                ? 'Print options are pending Doctor confirmation.'
                : 'Print or Save as PDF (Ctrl + P)'
            return (
              <>
                <button
                  type="button"
                  onClick={() => canPrintNow && window.print()}
                  disabled={!canPrintNow}
                  className={`h-10 shrink-0 inline-flex items-center gap-2 rounded-lg px-4 text-xs font-bold shadow-sm transition whitespace-nowrap ${
                    canPrintNow
                      ? 'bg-teal-600 text-white hover:bg-teal-700 cursor-pointer'
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed opacity-60'
                  }`}
                  title={disabledReason}
                >
                  <Printer className="h-4 w-4" />
                  Print / Save as PDF
                </button>

                {!isReportCompleted && (
                  <span className="pb-2.5 text-xs text-amber-600 font-medium whitespace-nowrap">
                    (Completion by Doctor required to print)
                  </span>
                )}
                {isReportCompleted && isFrontDeskViewer && !isPrintConfirmed && (
                  <span className="pb-2.5 text-xs text-amber-700 font-semibold whitespace-nowrap">
                    Print options are pending Doctor confirmation.
                  </span>
                )}
              </>
            )
          })()}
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

function MeasuredValue({ row }) {
  if (isEmptyValue(row.val)) return null
  return (
    <span className="font-medium text-slate-900">
      {String(row.val).trim()}{row.unit ? ` ${row.unit}` : ''}
      {row.calculated && <span className="ml-1 font-normal text-slate-500">(calculated{row.basis ? `, ${row.basis}` : ''})</span>}
    </span>
  )
}

function PediatricImageNotes({ meta }) {
  const lines = [['View', meta?.view], ['Description', meta?.description], ['Comments', meta?.comments]].filter(([, v]) => !isEmptyValue(v))
  if (lines.length === 0) return null
  return (
    <div className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-700">
      {lines.map(([label, value]) => (
        <p key={label} className="break-words"><strong>{label}:</strong> {value}</p>
      ))}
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
