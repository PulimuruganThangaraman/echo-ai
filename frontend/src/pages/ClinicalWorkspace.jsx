import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, FileDown, FileText, Lock, Mail, Pencil, Plus, Printer, Save, Sparkles, Trash2, X } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { Field, FieldGrid, Section, Tabs, Workspace } from '../components/WorkspaceUI'
import SearchableSelect from '../components/SearchableSelect'
import CustomSelect from '../components/CustomSelect'
import FetalEchoTemplateReport from '../components/FetalEchoTemplateReport'
import ReportImagesTab from '../components/ReportImagesTab'
import IcdCommentsInput from '../components/IcdCommentsInput'
import { normalizeIcdEntries } from '../data/icd10Codes'
import {
  ADDITIONAL_FETAL_ZSCORE_EQUATIONS,
  TABLE_4A_EQUATIONS,
  calculateAdditionalFetalZScore,
  calculateTable4AZScore,
  hasFetalZScoreEquation,
  hasTable4AEquation,
} from '../utils/zScoreCalculations'
import { patientService } from '../api/patientService'
import { referralDoctorService } from '../api/referralDoctorService'
import { workspaceService } from '../api/workspaceService'
import { getCurrentUser } from '../api/authService'
import {
  adult2D, adultDoppler, adultEchoSections, adultNormalImpressionLines, splitImpressionLines, aortic, echoSections, fetalBiometry, fetalDoppler, impressionFields,
  mMode, mModeFields, pediatricBiometry, pediatricDoppler, pisa,
} from '../data/clinicalFields'

// Adult and Pediatric reports use the same tabs, fields and preview as Fetal.
const FETAL_LAYOUT_TABS = ['Gestation Details', 'Structural Details', 'Cardiac Biometry', 'Pulsed Doppler', 'M mode', 'Images', 'Final Impression', 'Preview']
const FETAL_LAYOUT_TYPES = new Set(['Fetal Echo', 'Adult Echo', 'Pediatric Echo'])

function usesFetalLayout(type) {
  return FETAL_LAYOUT_TYPES.has(type)
}

// Scan types whose structural/biometry/M-mode/doppler fields follow the EchoAI MOM (8 Dec) field list
// instead of the fetal ones. Pediatric uses mm (per the MOM pediatric sheet); adult uses cm.
const MOM_FIELD_TYPES = ['Adult Echo', 'Pediatric Echo']
const usesMomFields = (type) => MOM_FIELD_TYPES.includes(type)
const momUnitFor = (type) => (type === 'Pediatric Echo' ? 'mm' : 'cm')

// Adult and Pediatric Echo tabs follow the EchoAI MOM (8 Dec) sections; only the biometry tab name differs.
const ADULT_SITUS_TAB = 'Situs & Cardiac Connections'
const ADULT_VALVES_TAB = 'Valves & Ventricular Function'
const momTabs = (biometryTab) => ['Patient Information', ADULT_SITUS_TAB, ADULT_VALVES_TAB, biometryTab, 'Pulsed Doppler', 'M mode', 'Images', 'Final Impression', 'Preview']
const MOM_BIOMETRY_TAB = { 'Adult Echo': 'Adult Biometry', 'Pediatric Echo': 'Pediatric Biometry' }

const isBiometryTab = (tab) => ['Cardiac Biometry', 'Cardiometry', 'Biometry', 'Adult Biometry', 'Pediatric Biometry'].includes(tab)
const isStructuralTab = (tab) => ['Structural Details', 'Echo details', ADULT_SITUS_TAB, ADULT_VALVES_TAB].includes(tab)
const biometryTabFor = (type) => MOM_BIOMETRY_TAB[type] || 'Cardiac Biometry'

const tabsByType = {
  'Adult Echo': momTabs(MOM_BIOMETRY_TAB['Adult Echo']),
  'Pediatric Echo': momTabs(MOM_BIOMETRY_TAB['Pediatric Echo']),
  'Fetal Echo': FETAL_LAYOUT_TABS,
}

function resolveWorkspaceStudyType(rawType, fallback = 'Adult Echo') {
  const norm = String(rawType || '').trim().toLowerCase()
  if (norm.includes('fetal')) return 'Fetal Echo'
  if (norm.includes('pediatric')) return 'Pediatric Echo'
  if (norm.includes('adult')) return 'Adult Echo'
  return tabsByType[fallback] ? fallback : 'Adult Echo'
}

function normalizeTabName(tab, type) {
  if (usesMomFields(type)) {
    if (tab === 'Gestation Details' || tab === 'LMP details') return 'Patient Information'
    if (tab === 'Structural Details' || tab === 'Echo details') return ADULT_SITUS_TAB
    if (isBiometryTab(tab)) return biometryTabFor(type)
  }
  if (usesFetalLayout(type)) {
    if (tab === 'LMP details') return 'Gestation Details'
    if (tab === 'Echo details') return 'Structural Details'
    if (tab === 'Biometry' || tab === 'Cardiometry') return 'Cardiac Biometry'
    if (tab === 'Doppler') return 'Pulsed Doppler'
    if (tab === 'Impression') return 'Final Impression'
  }
  return tab
}

const emptyData = (type = 'Adult Echo') => ({
  reportTitle: `${type} Report`,
  indication: '',
  reportType: 'Normal',
  auditDone: 'No',
  reportCompleted: false,
  reportDone: 'Not completed',
  // Doctor's "Complete" tick = sign-off. Independent of reportDone (clinician's completion).
  doctorSignedOff: false,
  primaryConsultant: 'DR C.SHANTHI',
  secondConsultant: '',
  signedByLeft: 'DR C.SHANTHI',
  signedByRight: '',
  headerComments: '',
  impression: '',
  recommendations: '',
  disclaimer: 'Fetal Echocardiography has inherent technical limitations related to fetal lie, gestational age and acoustic windows. Subtle defects (certain holes/ valve lesions), lesions which evolve in-utero (like heart muscle diseases, arrhythmias) cannot be completely ruled out prenatally. This study evaluates fetal heart and does not exclude chromosomal or extracardiac abnormalities.',
  auditorComments: '',
  rhythm: 'Normal',
  rhythmComments: '',
  imageColumns: '1',
  imageWidth: '600',
  imageHeight: '450',
  imageRows: '2',
  investigationStatus: 'Draft',
  customMeasurements: [{ name: '', value: '', unit: 'mm' }],
  clips: [],
})

const DEFAULT_BOILERPLATE_KEYS = new Set([
  'reportTitle',
  'reportType',
  'auditDone',
  'reportDone',
  'reportCompleted',
  'primaryConsultant',
  'secondConsultant',
  'signedByLeft',
  'signedByRight',
  'disclaimer',
  'rhythm',
  'imageColumns',
  'imageWidth',
  'imageHeight',
  'imageRows',
  'investigationStatus',
  'patientName',
  'patientDisplayId',
  'clips',
  'customMeasurements',
])

function hasEnteredReportData(reportData = {}, images = []) {
  if (Array.isArray(images) && images.length > 0) return true
  if (Array.isArray(reportData.customMeasurements)) {
    const hasCustom = reportData.customMeasurements.some(
      (item) => String(item?.name || '').trim() !== '' || String(item?.value || '').trim() !== '',
    )
    if (hasCustom) return true
  }
  return Object.entries(reportData).some(([key, value]) => {
    if (DEFAULT_BOILERPLATE_KEYS.has(key)) return false
    if (value === null || value === undefined || value === false) return false
    if (typeof value === 'string') return value.trim() !== ''
    if (typeof value === 'number') return !Number.isNaN(value)
    if (Array.isArray(value)) return value.length > 0
    if (typeof value === 'object') return Object.keys(value).length > 0
    return Boolean(value)
  })
}

function parseDateOnly(str) {
  if (!str) return null
  if (str instanceof Date) return isNaN(str.getTime()) ? null : str
  const datePart = String(str).split('T')[0].split(' ')[0]
  const parts = datePart.split('-')
  if (parts.length === 3 && parts[0].length === 4) {
    const y = parseInt(parts[0], 10)
    const m = parseInt(parts[1], 10) - 1
    const d = parseInt(parts[2], 10)
    const dt = new Date(y, m, d)
    return isNaN(dt.getTime()) ? null : dt
  }
  const dt = new Date(str)
  return isNaN(dt.getTime()) ? null : dt
}

function formatDateOnly(date) {
  if (!date || isNaN(date.getTime())) return ''
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function calculateFractionalShortening(diastolic, systolic) {
  const hasD = diastolic !== undefined && diastolic !== null && String(diastolic).trim() !== ''
  const hasS = systolic !== undefined && systolic !== null && String(systolic).trim() !== ''
  if (!hasD || !hasS) return ''
  const d = Number(diastolic)
  const s = Number(systolic)
  if (isNaN(d) || isNaN(s) || d <= 0) return ''
  return (((d - s) / d) * 100).toFixed(2)
}

function addDaysToDate(date, days) {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  result.setDate(result.getDate() + days)
  return result
}

function calculateGAFromLmp(lmpStr, examDateStr) {
  const lmp = parseDateOnly(lmpStr)
  if (!lmp) return { weeks: '', days: '' }
  const exam = parseDateOnly(examDateStr) || new Date()
  const lmpMid = new Date(lmp.getFullYear(), lmp.getMonth(), lmp.getDate())
  const examMid = new Date(exam.getFullYear(), exam.getMonth(), exam.getDate())
  const diffDays = Math.round((examMid.getTime() - lmpMid.getTime()) / (1000 * 60 * 60 * 24))
  if (diffDays < 0) return { weeks: 0, days: 0 }
  return {
    weeks: Math.floor(diffDays / 7),
    days: diffDays % 7,
  }
}

export default function ClinicalWorkspace({ initialType = 'Adult Echo' }) {
  const [params, setParams] = useSearchParams()
  const initialScanType = resolveWorkspaceStudyType(params.get('type'), initialType)
  const [scanType, setScanType] = useState(initialScanType)
  const [activeTab, setActiveTab] = useState(() => {
    const requestedTab = params.get('tab')
    const validTabs = tabsByType[initialScanType] || FETAL_LAYOUT_TABS
    if (requestedTab) {
      const normalizedRequested = normalizeTabName(requestedTab, initialScanType)
      const matchedTab = validTabs.find(
        (t) => t.toLowerCase() === normalizedRequested.toLowerCase(),
      )
      if (matchedTab) return matchedTab
    }
    return normalizeTabName(validTabs[0] || 'Echo details', initialScanType)
  })
  const [data, setData] = useState(() => emptyData(initialScanType))
  const [errors, setErrors] = useState({})
  const [saveError, setSaveError] = useState('')
  const savingRef = useRef(false)
  const [reportId, setReportId] = useState('')
  const [patients, setPatients] = useState([])
  const [visits, setVisits] = useState([])
  const [doctors, setDoctors] = useState([])
  const [patientId, setPatientId] = useState(params.get('patient') || '')
  const [visitId, setVisitId] = useState(params.get('visit') || '')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [savedTick, setSavedTick] = useState(0)
  const [finalizeModalOpen, setFinalizeModalOpen] = useState(false)
  const [isFinalizing, setIsFinalizing] = useState(false)
  const [currentUser, setCurrentUser] = useState(() => getCurrentUser())
  const [zScoreRefs, setZScoreRefs] = useState({})

  const isClinician = Boolean(currentUser?.isClinician)
  const isDoctor = !currentUser?.isFrontDesk && !isClinician && (
    currentUser?.role === 'Doctor' ||
    currentUser?.role === 'Founder' ||
    currentUser?.role === 'Clinical' ||
    String(currentUser?.role || '').toLowerCase().includes('doctor') ||
    String(currentUser?.role || '').toLowerCase().includes('clinical') ||
    String(currentUser?.role || '').toLowerCase().includes('founder')
  )

  useEffect(() => {
    const handleUserUpdate = () => setCurrentUser(getCurrentUser())
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    return () => window.removeEventListener('echoai_user_updated', handleUserUpdate)
  }, [])

  useEffect(() => {
    if (!saved) return undefined
    const timer = setTimeout(() => {
      setSaved(false)
    }, 8000)
    return () => clearTimeout(timer)
  }, [saved, savedTick])

  useEffect(() => {
    workspaceService.getZScoreReferences()
      .then((res) => {
        if (Array.isArray(res?.data)) {
          const map = {}
          res.data.forEach((item) => {
            if (item?.parameter_key) {
              map[item.parameter_key] = item
            }
          })
          setZScoreRefs(map)
        } else if (res?.data && typeof res.data === 'object') {
          setZScoreRefs(res.data)
        }
      })
      .catch(() => {})
  }, [])

  const patientOptions = useMemo(() => {
    return patients.map((item) => ({
      value: item.id,
      label: `${item.patient_id || ''} — ${item.first_name || ''} ${item.last_name || ''}`.trim(),
    }))
  }, [patients])

  useEffect(() => {
    Promise.all([patientService.getPatients(), referralDoctorService.getReferralDoctors()])
      .then(([p, d]) => { setPatients(p.data || []); setDoctors(d.data || []) })
      .catch(() => { setPatients([]); setDoctors([]) })
  }, [])

  useEffect(() => {
    if (!patientId) { setVisits([]); setVisitId(''); return }
    patientService.getVisits(patientId).then((result) => setVisits(result.data || [])).catch(() => setVisits([]))
  }, [patientId])

  useEffect(() => {
    setSaved(false)
    setErrors({})
    workspaceService.getReports({ patient_id: patientId || undefined, visit_id: visitId || undefined })
      .then((result) => {
        const urlScanId = params.get('scanId')
        const list = result.data || []
        const match =
          (urlScanId && list.find((report) => String(report.scan_id) === String(urlScanId))) ||
          list.find((report) => report.scan_type === scanType && (!urlScanId || !report.scan_id)) ||
          list.find((report) => report.scan_type === scanType)
        const defaultTitle = `${scanType} Report`
        const selectedVisit = visits.find((v) => String(v.id) === String(visitId))
        if (match) {
          setReportId(match.id)
          let parsedData = match.data || {}
          if (match.findings && typeof match.findings === 'string' && match.findings.startsWith('{')) {
            try {
              parsedData = { ...parsedData, ...JSON.parse(match.findings) }
            } catch (e) {}
          }
          const resolvedStatus = match.status || parsedData.investigationStatus || 'Draft'
          const hasExplicitCompleted = typeof parsedData.reportCompleted === 'boolean'
          const isCompletedStatus = hasExplicitCompleted
            ? parsedData.reportCompleted
            : String(resolvedStatus).toLowerCase() === 'completed' || parsedData.reportDone === 'Completed'
          const isFinalizedRecord = Boolean(
            parsedData.isFinalized ||
              parsedData.finalized ||
              parsedData.is_finalized ||
              String(resolvedStatus).toLowerCase() === 'completed' ||
              isCompletedStatus,
          )
          const mergedData = {
            ...emptyData(scanType),
            indication: parsedData.indication || selectedVisit?.notes || '',
            ...parsedData,
            reportTitle: parsedData.reportTitle || match.report_title || defaultTitle,
            // Reports saved before the flag existed: the old tick set reportCompleted.
            doctorSignedOff: parsedData.doctorSignedOff ?? Boolean(parsedData.reportCompleted),
            isFinalized: isFinalizedRecord,
            reportCompleted: isFinalizedRecord ? true : isCompletedStatus,
            reportDone: isFinalizedRecord
              ? 'Completed'
              : parsedData.reportDone === 'Completed'
                ? 'In progress'
                : parsedData.reportDone || 'Not completed',
            investigationStatus: isFinalizedRecord ? 'Completed' : resolvedStatus,
          }
          setData(mergedData)
          if (isFinalizedRecord) {
            setActiveTab('Preview')
          }
        } else {
          setReportId('')
          setData({
            ...emptyData(scanType),
            indication: selectedVisit?.notes || '',
          })
        }
      }).catch(() => {
        setReportId('')
        const selectedVisit = visits.find((v) => String(v.id) === String(visitId))
        setData({
          ...emptyData(scanType),
          indication: selectedVisit?.notes || '',
        })
      })
  }, [patientId, visitId, scanType, visits])

  // Sync visit notes into indication if indication is currently blank
  useEffect(() => {
    if (visitId && visits.length > 0) {
      const selectedVisit = visits.find((v) => String(v.id) === String(visitId))
      if (selectedVisit?.notes) {
        setData((prev) => {
          if (!prev.indication) {
            return { ...prev, indication: selectedVisit.notes }
          }
          return prev
        })
      }
    }
  }, [visitId, visits])

  const patient = useMemo(() => {
    if (!patientId) return null
    return (
      patients.find(
        (item) =>
          String(item.id) === String(patientId) ||
          String(item.patient_id) === String(patientId)
      ) || null
    )
  }, [patients, patientId])

  const changeType = (type) => {
    const prevDefault = `${scanType} Report`
    setScanType(type)
    setActiveTab(normalizeTabName(tabsByType[type][0], type))
    setParams((current) => { current.set('type', type); return current })
    setData((prev) => {
      const shouldUpdateTitle = !prev.reportTitle || prev.reportTitle === prevDefault
      return {
        ...prev,
        reportTitle: shouldUpdateTitle ? `${type} Report` : prev.reportTitle,
      }
    })
  }

  const [reportImages, setReportImages] = useState([])
  const [loadingImages, setLoadingImages] = useState(false)

  useEffect(() => {
    if (!patientId) {
      setReportImages([])
      return
    }
    let cancelled = false
    setLoadingImages(true)
    workspaceService
      .getReportImages(patientId, visitId, currentUser)
      .then((res) => {
        if (!cancelled) {
          setReportImages(res?.data || [])
        }
      })
      .catch(() => {
        if (!cancelled) setReportImages([])
      })
      .finally(() => {
        if (!cancelled) setLoadingImages(false)
      })
    return () => {
      cancelled = true
    }
  }, [patientId, visitId, currentUser])

  // Recalculate gestational age if visit date changes and LMP is present
  useEffect(() => {
    if (data.lmp && usesFetalLayout(scanType)) {
      const selectedVisit = visits.find((v) => String(v.id) === String(visitId))
      const ga = calculateGAFromLmp(data.lmp, selectedVisit?.visit_date)
      if (ga.weeks !== '' && (data.gaWeeks === undefined || data.gaWeeks === '')) {
        setData((prev) => ({
          ...prev,
          gaWeeks: ga.weeks,
          gaDays: ga.days,
        }))
      }
    }
  }, [visitId, visits, data.lmp, scanType])

  const calculated = useMemo(() => {
    const next = {}
    const weight = Number(data.weight), height = Number(data.height)
    if (weight && height) next.bsa = Math.sqrt((weight * height) / 3600).toFixed(2)
    const lvedd = Number(data.lvedd), lvesd = Number(data.lvesd)
    if (lvedd && lvesd) next.fractionalShortening = (((lvedd - lvesd) / lvedd) * 100).toFixed(1)
    const av = Number(data.avVmax || data.aorticValveVmax)
    if (av) next.avPeakGrad = (4 * av * av).toFixed(1)
    const tr = Number(data.trVmax)
    if (tr) next.rvsp = (4 * tr * tr + Number(data.rap || 3)).toFixed(1)

    // Fetal Echo calculations
    if (usesFetalLayout(scanType)) {
      // Cardiothoracic ratio:
      const ha = Number(data.heartArea), ta = Number(data.thoraxArea)
      const cc = Number(data.cardiacCircumference), tc = Number(data.thoracicCircumference)
      if (ha && ta && ta > 0) {
        next.ctRatio = (ha / ta).toFixed(2)
      } else if (cc && tc && tc > 0) {
        next.ctRatio = (cc / tc).toFixed(2)
      }

      // Right / Left Cardiac Structure Ratios
      const tv = Number(data.tvAnnulus), mv = Number(data.mvAnnulus)
      if (tv && mv && mv > 0) next.tvMvRatio = (tv / mv).toFixed(2)

      const pv = Number(data.pvAnnulus), aov = Number(data.avAnnulus)
      if (pv && aov && aov > 0) next.pvAvRatio = (pv / aov).toFixed(2)

      const raw = Number(data.raWidth), law = Number(data.laWidth)
      if (raw && law && law > 0) next.raLaRatio = (raw / law).toFixed(2)

      const ral = Number(data.raLength), lal = Number(data.laLength)
      if (ral && lal && lal > 0) next.raLaLengthRatio = (ral / lal).toFixed(2)

      const rvw = Number(data.rvWidth), lvw = Number(data.lvWidth)
      if (rvw && lvw && lvw > 0) next.rvLvRatio = (rvw / lvw).toFixed(2)

      const rvl = Number(data.rvLength), lvl = Number(data.lvLength)
      if (rvl && lvl && lvl > 0) next.rvLvLengthRatio = (rvl / lvl).toFixed(2)

      const mpa = Number(data.mpa), ascAo = Number(data.ascendingAorta)
      if (mpa && ascAo && ascAo > 0) next.mpaAoRatio = (mpa / ascAo).toFixed(2)

      const da = Number(data.ductalArch3vt), aa = Number(data.aorticArch3vt)
      if (da && aa && aa > 0) next.daAaRatio = (da / aa).toFixed(2)

      // Doppler E/A ratios
      const mvE = Number(data.mvE), mvA = Number(data.mvA)
      if (mvE && mvA && mvA > 0) next.mvEaRatio = (mvE / mvA).toFixed(2)

      const tvE = Number(data.tvE), tvA = Number(data.tvA)
      if (tvE && tvA && tvA > 0) next.tvEaRatio = (tvE / tvA).toFixed(2)

      // M Mode: Shared FS (%) = ((Diastolic - Systolic) / Diastolic) * 100 rounded to 2 decimal places
      const lvFsVal = calculateFractionalShortening(data.lvidD, data.lvidS)
      if (lvFsVal !== '') next.lvFs = lvFsVal

      const rvFsVal = calculateFractionalShortening(data.rvidD, data.rvidS)
      if (rvFsVal !== '') next.rvFs = rvFsVal

      // Krishnan et al. (2016) Table 4A Z-Scores using EGA = gaWeeks + (gaDays / 7)
      Object.keys(TABLE_4A_EQUATIONS).forEach((paramKey) => {
        next[`${paramKey}ZScore`] = calculateTable4AZScore(
          paramKey,
          data[paramKey],
          data.gaWeeks,
          data.gaDays,
        )
      })

      // Additional Fetal Echo Z-Scores (Tan 1992, Lee 2010, Vigneswaran 2018, Krishnan 2016 AoI)
      Object.keys(ADDITIONAL_FETAL_ZSCORE_EQUATIONS).forEach((paramKey) => {
        next[`${paramKey}ZScore`] = calculateAdditionalFetalZScore(
          paramKey,
          data[paramKey],
          data.gaWeeks,
          data.gaDays,
        )
      })

      // Dynamic Z-Scores from zScoreRefs (only when approved clinical Mean and SD > 0 are configured, for parameters without built-in equations)
      if (zScoreRefs && typeof zScoreRefs === 'object') {
        Object.entries(zScoreRefs).forEach(([param, ref]) => {
          if (hasTable4AEquation(param) || hasFetalZScoreEquation(param)) return
          const val = Number(data[param])
          const rawMean = ref?.mean
          const rawSd = ref?.standard_deviation ?? ref?.sd
          const hasMean = rawMean !== null && rawMean !== undefined && String(rawMean).trim() !== ''
          const hasSd = rawSd !== null && rawSd !== undefined && String(rawSd).trim() !== ''
          if (!isNaN(val) && val > 0 && hasMean && hasSd && Number(rawSd) > 0) {
            const meanNum = Number(rawMean)
            const sdNum = Number(rawSd)
            if (meanNum === 0 && sdNum === 1) return
            const zKey = `${param}ZScore`
            if (!data[zKey]) {
              next[zKey] = ((val - meanNum) / sdNum).toFixed(2)
            }
          }
        })
      }
    }

    return next
  }, [
    data.weight, data.height, data.lvedd, data.lvesd, data.avVmax, data.aorticValveVmax, data.trVmax, data.rap,
    scanType, data.gaWeeks, data.gaDays, data.heartArea, data.thoraxArea, data.cardiacCircumference, data.thoracicCircumference,
    data.tvAnnulus, data.mvAnnulus, data.pvAnnulus, data.avAnnulus, data.raWidth, data.laWidth,
    data.rvWidth, data.lvWidth, data.rvLength, data.lvLength, data.mpa, data.ascendingAorta, data.ductalArch3vt, data.aorticArch3vt, data.aorticArchIsthmusSag,
    data.mvE, data.mvA, data.tvE, data.tvA, data.lvidD, data.lvidS, data.rvidD, data.rvidS,
    zScoreRefs, data
  ])

  const DEFAULT_NORMAL_IMPRESSION_BY_TYPE = {
    'Fetal Echo':
      'Fetal Echocardiography did not reveal any major abnormality in the structure, function or rhythm of the Fetal heart',
    'Pediatric Echo':
      'NORMAL CARDIAC STRUCTURES AND CHAMBER DIMENSIONS FOR AGE.\nNORMAL BIVENTRICULAR CONTRACTILITY AND VALVULAR DYNAMICS.\nNO SHUNT OR OBSTRUCTION DEMONSTRATED.',
    'Adult Echo':
      'NO VALVAR REGURGITATION\nNORMAL LV AND RV CONTRACTILITY\nNO EVIDENCE OF PAH\nNO EFFUSION',
  }

  const handleScatterNormal = () => {
    if (isFinalized) return
    const defaultImpression =
      DEFAULT_NORMAL_IMPRESSION_BY_TYPE[scanType] || DEFAULT_NORMAL_IMPRESSION_BY_TYPE['Adult Echo']
    const existingImpression = String(data.impression || '').trim()
    const shouldReplaceImpression =
      !existingImpression ||
      existingImpression === defaultImpression ||
      window.confirm('Final Impression already contains text. Replace it with the default normal impression?')

    setData((prev) => {
      const updated = { ...prev }
      echoSectionsFor(scanType).forEach((section) => {
        section.fields.forEach((field) => {
          if (field.type === 'select') {
            if (field.options?.includes('Absent')) {
              updated[field.key] = 'Absent'
            } else if (field.options?.includes('Normal')) {
              updated[field.key] = 'Normal'
            } else if (field.options?.length > 0) {
              updated[field.key] = field.options[0]
            }
          }
        })
      })
      updated.rhythm = 'Normal'
      if (usesMomFields(scanType) && !String(prev.impression || '').trim()) {
        updated.impression = adultNormalImpressionLines.join('\n')
      }
      updated.reportType = 'Normal'
      updated.abnormal = false
      updated.ambiguity = false
      updated.headerComments = ''
      updated.footerComments = ''
      updated.finalAdditionalComments = ''
      updated.dopplerComments = ''
      updated.comments = ''
      if (shouldReplaceImpression) {
        updated.impression = defaultImpression
      }
      return updated
    })
    if (shouldReplaceImpression) {
      setErrors((prev) => ({ ...prev, impression: '' }))
    }
  }

  const handleLmpChange = (val) => {
    const errorsToClear = {}
    if (val) {
      errorsToClear.lmp = ''
      errorsToClear.edd = ''
      errorsToClear.etDate = ''
    }

    const lmpDate = parseDateOnly(val)
    let eddVal = data.edd || ''
    let gaWeeksVal = data.gaWeeks ?? ''
    let gaDaysVal = data.gaDays ?? ''

    if (lmpDate) {
      const calculatedEdd = addDaysToDate(lmpDate, 280)
      eddVal = formatDateOnly(calculatedEdd)
      errorsToClear.edd = ''
      const currentVisit = visits.find((v) => String(v.id) === String(visitId))
      const ga = calculateGAFromLmp(val, currentVisit?.visit_date)
      gaWeeksVal = ga.weeks
      gaDaysVal = ga.days
    }

    setErrors((prev) => ({ ...prev, ...errorsToClear }))
    setData((prev) => ({
      ...prev,
      lmp: val,
      edd: eddVal,
      gaWeeks: gaWeeksVal,
      gaDays: gaDaysVal,
    }))
  }

  const handleEddChange = (val) => {
    const errorsToClear = {}
    if (val) {
      errorsToClear.edd = ''
      errorsToClear.lmp = ''
      errorsToClear.etDate = ''
    }

    const eddDate = parseDateOnly(val)
    let lmpVal = data.lmp || ''
    let gaWeeksVal = data.gaWeeks ?? ''
    let gaDaysVal = data.gaDays ?? ''

    if (eddDate) {
      const calculatedLmp = addDaysToDate(eddDate, -280)
      lmpVal = formatDateOnly(calculatedLmp)
      errorsToClear.lmp = ''
      const currentVisit = visits.find((v) => String(v.id) === String(visitId))
      const ga = calculateGAFromLmp(lmpVal, currentVisit?.visit_date)
      gaWeeksVal = ga.weeks
      gaDaysVal = ga.days
    }

    setErrors((prev) => ({ ...prev, ...errorsToClear }))
    setData((prev) => ({
      ...prev,
      edd: val,
      lmp: lmpVal,
      gaWeeks: gaWeeksVal,
      gaDays: gaDaysVal,
    }))
  }

  const handleEtDateChange = (val) => {
    const etDate = parseDateOnly(val)
    if (!etDate) {
      setData((prev) => ({ ...prev, etDate: val }))
      return
    }
    // Day 3 ET: LMP = ET - 17 days, EDD = ET + 263 days
    const lmpDate = addDaysToDate(etDate, -17)
    const eddDate = addDaysToDate(etDate, 263)
    const lmpVal = formatDateOnly(lmpDate)
    const eddVal = formatDateOnly(eddDate)
    const currentVisit = visits.find((v) => String(v.id) === String(visitId))
    const ga = calculateGAFromLmp(lmpVal, currentVisit?.visit_date)

    setErrors((prev) => ({ ...prev, lmp: '', edd: '', etDate: '' }))
    setData((prev) => ({
      ...prev,
      etDate: val,
      lmp: lmpVal,
      edd: eddVal,
      gaWeeks: ga.weeks,
      gaDays: ga.days,
    }))
  }

  const handleBtDateChange = (val) => {
    const btDate = parseDateOnly(val)
    if (!btDate) {
      setData((prev) => ({ ...prev, btDate: val }))
      return
    }
    // Day 5 BT: LMP = BT - 19 days, EDD = BT + 261 days
    const lmpDate = addDaysToDate(btDate, -19)
    const eddDate = addDaysToDate(btDate, 261)
    const lmpVal = formatDateOnly(lmpDate)
    const eddVal = formatDateOnly(eddDate)
    const currentVisit = visits.find((v) => String(v.id) === String(visitId))
    const ga = calculateGAFromLmp(lmpVal, currentVisit?.visit_date)

    setErrors((prev) => ({ ...prev, lmp: '', edd: '', etDate: '' }))
    setData((prev) => ({
      ...prev,
      btDate: val,
      lmp: lmpVal,
      edd: eddVal,
      gaWeeks: ga.weeks,
      gaDays: ga.days,
    }))
  }

  const validateReport = (checkImpression = false, scopeTab = null) => {
    const newErrors = {}
    if (!data.reportTitle || !String(data.reportTitle).trim()) {
      newErrors.reportTitle = 'Report title is required'
    }
    if (!data.indication || !String(data.indication).trim()) {
      newErrors.indication = 'Indication is required'
    }
    const validateNonNegativeKeys = (keys) => {
      keys.forEach((fieldKey) => {
        const raw = data[fieldKey]
        if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
          const trimmed = String(raw).trim()
          const num = Number(trimmed)
          if (!Number.isNaN(num) && (num < 0 || trimmed.startsWith('-'))) {
            newErrors[fieldKey] = 'Value must be 0 or greater'
          }
        }
      })
    }

    if (usesMomFields(scanType) && (!scopeTab || scopeTab === 'Patient Information')) {
      validateNonNegativeKeys(['height', 'weight'])
    }

    if (usesFetalLayout(scanType)) {
      // Pregnancy dating applies to fetal only; Adult/Pediatric have no Gestation Details tab.
      if (!usesMomFields(scanType) && (!scopeTab || scopeTab === 'Gestation Details')) {
        const hasLmp = Boolean(data.lmp && String(data.lmp).trim())
        const hasEdd = Boolean(data.edd && String(data.edd).trim())
        const hasEt = Boolean(data.etDate && String(data.etDate).trim())
        if (!hasLmp && !hasEdd && !hasEt) {
          const msg = 'At least one: LMP, EDD, or Embryo transfer date is required'
          newErrors.lmp = msg
          newErrors.edd = msg
          newErrors.etDate = msg
        }
        if (!data.fetuses || !String(data.fetuses).trim() || String(data.fetuses).trim().toLowerCase() === 'select') {
          newErrors.fetuses = 'Number of fetuses is required'
        }
        validateNonNegativeKeys(['gaWeeks', 'gaDays'])
      }

      if (!scopeTab || isBiometryTab(scopeTab)) {
        validateNonNegativeKeys(biometryKeysFor(scanType))
      }

      if (!scopeTab || scopeTab === 'Pulsed Doppler' || scopeTab === 'Doppler') {
        validateNonNegativeKeys(dopplerKeysFor(scanType))
        if (String(data.rhythm || 'Normal').toLowerCase() === 'abnormal') {
          if (!data.rhythmComments || !String(data.rhythmComments).trim()) {
            newErrors.rhythmComments = 'Rhythm comment is required when marked abnormal'
          }
        }
      }

      if (!scopeTab || scopeTab === 'M mode' || scopeTab === 'M-Mode') {
        validateNonNegativeKeys(mModeKeysFor(scanType))
      }
    }

    // Check all echo finding fields: if marked 'Abnormal', the comment is mandatory!
    if (!scopeTab || isStructuralTab(scopeTab)) {
      echoSectionsFor(scanType)
        // Adult/Pediatric split the sections over two tabs: only check the tab being saved.
        .filter((section) => !scopeTab || !usesMomFields(scanType) || section.title === scopeTab)
        .forEach((section) => {
        section.fields.forEach((field) => {
          const val = data[field.key]
          if (val && String(val).toLowerCase() === 'abnormal') {
            const commentKey = `${field.key}Comment`
            const commentVal = data[commentKey]
            if (!commentVal || !String(commentVal).trim()) {
              newErrors[commentKey] = `${field.label} comment is required when marked abnormal`
            }
          }
        })
      })
    }

    const isCompleted = data.reportDone === 'Completed' || data.reportCompleted || data.doctorSignedOff
    if (
      (!scopeTab || scopeTab === 'Final Impression' || scopeTab === 'Impression') &&
      (checkImpression || activeTab === 'Impression' || activeTab === 'Final Impression' || activeTab === 'Preview' || isCompleted)
    ) {
      if (!data.primaryConsultant || !String(data.primaryConsultant).trim()) {
        newErrors.primaryConsultant = 'Primary consultant is required'
      }
      if (!data.impression || !String(data.impression).trim()) {
        newErrors.impression = 'Final impression is required'
      }
      if (usesFetalLayout(scanType) && (!data.disclaimer || !String(data.disclaimer).trim())) {
        newErrors.disclaimer = 'Disclaimer is required'
      }
      if (isCompleted && !isDoctor) {
        newErrors.reportDone = 'Only a Doctor can mark the report as Completed'
      } else if (isCompleted && Object.keys(newErrors).length > 0) {
        newErrors.reportDone = 'All mandatory fields and impression must be filled before marking report as Completed'
      }
    }

    setErrors(newErrors)
    return {
      isValid: Object.keys(newErrors).length === 0,
      errors: newErrors,
    }
  }

  const isFinalized = Boolean(data.isFinalized || data.finalized)

  useEffect(() => {
    if (isFinalized && activeTab !== 'Preview') {
      setActiveTab('Preview')
    }
  }, [isFinalized, activeTab])

  const handleConfirmFinalization = async () => {
    if (isFinalizing || savingRef.current || isFinalized || !isDoctor) return
    setIsFinalizing(true)
    try {
      const ok = await save({ finalize: true })
      if (ok) {
        setFinalizeModalOpen(false)
        setActiveTab('Preview')
      }
    } finally {
      setIsFinalizing(false)
    }
  }

  const save = async (options = {}) => {
    if (savingRef.current || isFinalized) return false
    const { checkImpression = false, scopeTab = null, submitForSignOff = false, finalize = false } = options
    setSaveError('')
    const { isValid, errors: validationErrors } = validateReport(
      checkImpression || submitForSignOff || finalize,
      scopeTab,
    )
    if (!isValid) {
      const errorKeys = Object.keys(validationErrors)
      const firstErrorMsg = validationErrors[errorKeys[0]] || 'Please resolve the highlighted validation errors.'
      setSaveError(firstErrorMsg)
      if (!scopeTab) {
        if ((validationErrors.lmp || validationErrors.edd || validationErrors.etDate || validationErrors.fetuses) && usesFetalLayout(scanType) && activeTab !== 'Gestation Details') {
          setActiveTab('Gestation Details')
        } else if (
          usesFetalLayout(scanType) &&
          biometryKeysFor(scanType).some((k) => validationErrors[k]) &&
          activeTab !== biometryTabFor(scanType)
        ) {
          setActiveTab(biometryTabFor(scanType))
        } else if (
          usesFetalLayout(scanType) &&
          [...dopplerKeysFor(scanType), 'rhythmComments'].some((k) => validationErrors[k]) &&
          activeTab !== 'Pulsed Doppler'
        ) {
          setActiveTab('Pulsed Doppler')
        } else if (
          usesFetalLayout(scanType) &&
          mModeKeysFor(scanType).some((k) => validationErrors[k]) &&
          activeTab !== 'M mode'
        ) {
          setActiveTab('M mode')
        } else {
          const hasEchoCommentError = errorKeys.some((k) => k.endsWith('Comment'))
          const adultCommentTab = usesMomFields(scanType)
            ? adultEchoSections.find((section) =>
              section.fields.some((field) => validationErrors[`${field.key}Comment`])
            )?.title
            : null
          if (hasEchoCommentError && adultCommentTab) {
            if (activeTab !== adultCommentTab) setActiveTab(adultCommentTab)
          } else if (hasEchoCommentError && activeTab !== 'Structural Details' && activeTab !== 'Echo details') {
            setActiveTab(usesFetalLayout(scanType) ? 'Structural Details' : 'Echo details')
          } else if ((validationErrors.impression || validationErrors.primaryConsultant || validationErrors.signedByLeft || validationErrors.disclaimer || validationErrors.reportDone) && activeTab !== 'Final Impression' && activeTab !== 'Impression') {
            setActiveTab(usesFetalLayout(scanType) ? 'Final Impression' : 'Impression')
          }
        }
      }
      return false
    }
    savingRef.current = true
    setSaving(true); setSaved(false)
    try {
      const resolvedPatientName = patient
        ? `${patient.salutation ? `${patient.salutation} ` : ''}${patient.first_name || ''} ${patient.last_name || ''}`.replace(/\s+/g, ' ').trim()
        : (data.patientName || '')
      const resolvedPatientId = patient?.patient_id || data.patientDisplayId || ''
      const fullData = {
        ...data,
        ...calculated,
        patientName: resolvedPatientName,
        patientDisplayId: resolvedPatientId,
        indication: data.indication || visits.find((v) => String(v.id) === String(visitId))?.notes || '',
      }
      const hasData = hasEnteredReportData(data, reportImages)
      const isFinalizingNow = Boolean(finalize && isDoctor)
      const isCompleted = isFinalizingNow || Boolean(isDoctor && fullData.reportCompleted)
      const resolvedStatus =
        isClinician && submitForSignOff
          ? 'Pending Sign-off'
          : isCompleted
            ? 'Completed'
            : hasData
              ? 'In Progress'
              : 'Draft'

      fullData.isFinalized = isFinalizingNow ? true : Boolean(fullData.isFinalized)
      fullData.reportCompleted = isCompleted
      fullData.reportDone =
        resolvedStatus === 'Completed'
          ? 'Completed'
          : resolvedStatus === 'Pending Sign-off'
            ? 'Pending Sign-off'
            : hasData
              ? 'In progress'
              : 'Not completed'
      fullData.investigationStatus = resolvedStatus

      const payload = {
        patient_id: patientId,
        patient_display_id: resolvedPatientId,
        patient_name: resolvedPatientName,
        visit_id: visitId,
        scan_id: params.get('scanId') || undefined,
        scan_type: scanType,
        report_title: fullData.reportTitle || `${scanType} Report`,
        findings: JSON.stringify(fullData),
        conclusion: fullData.recommendations || fullData.impression || '',
        status: resolvedStatus,
        is_finalized: fullData.isFinalized,
        data: fullData,
        role: currentUser?.role || 'Doctor',
        performed_by: currentUser?.name || 'Dr Shanthi',
      }
      const result = reportId ? await workspaceService.updateReport(reportId, payload) : await workspaceService.createReport(payload)
      const savedId = result?.data?.id ?? result?.id ?? reportId
      if (savedId) setReportId(savedId)
      setData(fullData)
      setSaved(true)
      setSavedTick((t) => t + 1)
      return true
    } catch (err) {
      console.error('Failed to save report', err)
      setSaveError(err?.response?.data?.detail || err?.message || 'Failed to save report. Please try again.')
      return false
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const currentTabs = tabsByType[scanType] || FETAL_LAYOUT_TABS
  const currentIndex = currentTabs.indexOf(normalizeTabName(activeTab, scanType))

  const handlePrevious = () => {
    setSaveError('')
    if (currentIndex > 0) {
      setActiveTab(currentTabs[currentIndex - 1])
    }
  }

  const handleSaveAndNext = async () => {
    if (savingRef.current) return
    const tabs = tabsByType[scanType] || []
    const current = normalizeTabName(activeTab, scanType)
    const idx = tabs.indexOf(current)
    const ok = await save({ scopeTab: current })
    if (!ok) return
    if (idx >= 0 && idx < tabs.length - 1) {
      setActiveTab(tabs[idx + 1])
    }
  }

  const overallReportStatus = useMemo(() => {
    const rawStatus = String(data.investigationStatus || '').trim().toLowerCase()
    if (isFinalized || data.reportCompleted || rawStatus === 'completed' || data.reportDone === 'Completed') {
      return 'Completed'
    }
    if (rawStatus === 'pending sign-off' || rawStatus === 'pending signoff') {
      return 'Pending Sign-off'
    }
    if (
      rawStatus === 'in progress' ||
      data.reportDone === 'In progress' ||
      hasEnteredReportData(data, reportImages)
    ) {
      return 'In Progress'
    }
    return 'Draft'
  }, [isFinalized, data, reportImages])

  const overallStatusBadgeClass =
    overallReportStatus === 'Completed'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : overallReportStatus === 'Pending Sign-off'
        ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
        : overallReportStatus === 'In Progress'
          ? 'border-amber-200 bg-amber-50 text-amber-700'
          : 'border-slate-200 bg-slate-100 text-slate-700'

  const fields = activeTab === '2D measurements' ? adult2D : activeTab === 'M-Mode' ? mMode : activeTab === 'PISA' ? pisa : activeTab === 'Aortic' || activeTab === 'Aortic Stenosis' ? aortic : activeTab === 'Biometry' ? (usesFetalLayout(scanType) ? fetalBiometry : pediatricBiometry) : activeTab === 'Doppler' ? (scanType === 'Adult Echo' ? adultDoppler : usesFetalLayout(scanType) ? fetalDoppler : pediatricDoppler) : []

  return (
    <Workspace
      title={`${scanType} reporting`}
      description="Patient-linked measurements, images, impression, referral letter and report output."
      actions={
        <>
          {isFinalized && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
              <Lock className="h-3.5 w-3.5" />
              Finalized / Read-only
            </span>
          )}
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${overallStatusBadgeClass}`}
            title="Overall report status"
          >
            {overallReportStatus}
          </span>
          <button
            type="button"
            className="secondary-button inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={handleScatterNormal}
            disabled={isFinalized}
            title="Scatter normal findings across all sections"
          >
            <Sparkles className="h-4 w-4 text-teal-600" />
            Scatter Normal
          </button>
          <button
            className="primary-button disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={() => save()}
            disabled={saving || isFinalized}
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving…' : 'Save report'}
          </button>
          {saved && (
            <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />Saved
            </span>
          )}
        </>
      }
    >
      {isFinalized && (
        <div className="no-print mb-4 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 text-xs font-medium text-emerald-900 print:hidden">
          <Lock className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>
            <strong>Finalized / Read-only:</strong> This report has been finalized and is permanently locked against further edits. You can view all tabs and print from Preview.
          </span>
        </div>
      )}
      <fieldset disabled={isFinalized} className="contents">
      <Section title="Patient Details" className={`mb-4 ${activeTab === 'Preview' ? 'no-print print:hidden' : ''}`}>
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(190px,1fr))]">
          <label className="field-label">
            <span className="select-none">Patient ID</span>
            <input
              type="text"
              readOnly
              className="field-control bg-slate-50 text-slate-700 cursor-default"
              value={
                patient
                  ? (patient.patient_id || String(patient.id || ''))
                  : (patientId || '')
              }
              placeholder="Patient ID"
            />
          </label>
          <label className="field-label">
            <span className="select-none">Visit</span>
            <CustomSelect
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              value={visitId}
              onChange={(e) => {
                const newVisitId = e.target.value
                setVisitId(newVisitId)
                const newVisit = visits.find((v) => String(v.id) === String(newVisitId))
                if (newVisit?.notes) {
                  setData((prev) => ({ ...prev, indication: newVisit.notes }))
                }
              }}
            >
              <option value="">Select</option>
              {visits.map((visit) => (
                <option key={visit.id} value={visit.id}>
                  {visit.visit_date ? new Date(visit.visit_date).toLocaleString() : visit.id}
                </option>
              ))}
            </CustomSelect>
          </label>
          <Field
            label="Report title *"
            value={data.reportTitle}
            onChange={(value) => {
              setData((prev) => ({ ...prev, reportTitle: value }))
              if (value?.trim()) setErrors((prev) => ({ ...prev, reportTitle: '' }))
            }}
            hasError={Boolean(errors.reportTitle)}
            error={errors.reportTitle}
          />
          <Field
            label="Indication *"
            value={data.indication}
            onChange={(value) => {
              setData((prev) => ({ ...prev, indication: value }))
              if (value?.trim()) setErrors((prev) => ({ ...prev, indication: '' }))
            }}
            hasError={Boolean(errors.indication)}
            error={errors.indication}
          />
          {!usesMomFields(scanType) && (
            <Field
              label="Type of report"
              type="select"
              options={['Normal', 'Abnormal', 'Variant']}
              value={data.reportType || 'Normal'}
              onChange={(val) => {
                setData((prev) => ({
                  ...prev,
                  reportType: val,
                  abnormal: val === 'Abnormal',
                  ambiguity: val === 'Variant',
                }))
              }}
            />
          )}
        </div>
      </Section>
      </fieldset>

      <div className="mt-4">
        <Tabs
          items={tabsByType[scanType] || FETAL_LAYOUT_TABS}
          value={activeTab}
          onChange={(nextTab) => {
            if (isFinalized && nextTab !== 'Preview') return
            setActiveTab(nextTab)
          }}
          isTabDisabled={(tab) => isFinalized && tab !== 'Preview'}
        />
      </div>
      <fieldset disabled={isFinalized} className="contents">

      {activeTab === 'Gestation Details' && (
        <Section title="Pregnancy dating">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field
              label="LMP *"
              type="date"
              value={data.lmp}
              onChange={handleLmpChange}
              hasError={Boolean(errors.lmp)}
              error={errors.lmp}
            />
            <Field
              label="EDD *"
              type="date"
              value={data.edd}
              onChange={handleEddChange}
              hasError={Boolean(errors.edd)}
              error={errors.edd}
            />
            <Field
              label="Gestational age – weeks"
              type="number"
              min={0}
              value={data.gaWeeks}
              onChange={(val) => setData((prev) => ({ ...prev, gaWeeks: val }))}
              hasError={Boolean(errors.gaWeeks)}
              error={errors.gaWeeks}
            />
            <Field
              label="Days"
              type="number"
              min={0}
              value={data.gaDays}
              onChange={(val) => setData((prev) => ({ ...prev, gaDays: val }))}
              hasError={Boolean(errors.gaDays)}
              error={errors.gaDays}
            />
            <Field
              label="Dating method"
              type="select"
              options={['LMP', 'EDD', 'Embryo transfer', 'Ultrasound']}
              addable
              optionField="datingMethod"
              value={data.datingMethod}
              onChange={(val) => setData((prev) => ({ ...prev, datingMethod: val }))}
            />
            <Field
              label="Embryo transfer date"
              type="date"
              value={data.etDate}
              onChange={handleEtDateChange}
              hasError={Boolean(errors.etDate)}
              error={errors.etDate}
            />
            <Field
              label="Blastocyst transfer date"
              type="date"
              value={data.btDate}
              onChange={handleBtDateChange}
            />
            <Field
              label="Number of fetuses *"
              type="select"
              options={['Single', 'Twins', 'Triplets', 'Four']}
              addable
              optionField="fetuses"
              value={data.fetuses}
              onChange={(val) => {
                setData((prev) => ({ ...prev, fetuses: val }))
                if (val && String(val).trim()) setErrors((prev) => ({ ...prev, fetuses: '' }))
              }}
              hasError={Boolean(errors.fetuses)}
              error={errors.fetuses}
            />
          </div>
        </Section>
      )}

      {usesMomFields(scanType) && activeTab === 'Patient Information' && (
        <AdultPatientInformation
          patient={patient}
          visit={visits.find((v) => String(v.id) === String(visitId))}
          data={{ ...data, ...calculated }}
          setData={setData}
          errors={errors}
          setErrors={setErrors}
        />
      )}

      {usesMomFields(scanType) && (activeTab === ADULT_SITUS_TAB || activeTab === ADULT_VALVES_TAB) && (
        <div className="space-y-4">
          {adultEchoSections
            .filter((section) => section.title === activeTab)
            .map((section) => (
              <Section key={section.title} title={section.title}>
                <FindingGrid fields={section.fields} data={data} setData={setData} errors={errors} setErrors={setErrors} />
              </Section>
            ))}
          {activeTab === ADULT_VALVES_TAB && (
            <Section title="Additional Comments">
              <Field
                type="textarea"
                rows={5}
                label="Additional comments"
                value={data.comments}
                onChange={(value) => setData((prev) => ({ ...prev, comments: value }))}
              />
            </Section>
          )}
        </div>
      )}

      {/* Structural Details / Echo details */}
      {(activeTab === 'Structural Details' || activeTab === 'Echo details') && (
        <div className="space-y-4">
          {echoSectionsFor(scanType).map((section) => (
            <Section key={section.title} title={section.title}>
              <FindingGrid fields={section.fields} data={data} setData={setData} errors={errors} setErrors={setErrors} />
            </Section>
          ))}
          <Section title="Additional details">
            <div className="grid gap-3">
              <Field
                type="textarea"
                rows={5}
                label="Additional comments"
                value={data.comments}
                onChange={(value) => setData({ ...data, comments: value })}
              />
            </div>
          </Section>
        </div>
      )}

      {/* Fetal Cardiac Biometry */}
      {usesMomFields(scanType) && isBiometryTab(activeTab) && (
        <AdultCardiometry data={{ ...data, ...calculated }} setData={setData} errors={errors} scanType={scanType} />
      )}
      {usesFetalLayout(scanType) && !usesMomFields(scanType) && (activeTab === 'Cardiac Biometry' || activeTab === 'Cardiometry' || activeTab === 'Biometry') && (
        <FetalCardiometry
          data={{ ...data, ...calculated }}
          setData={setData}
          calculated={calculated}
          zScoreRefs={zScoreRefs}
        />
      )}

      {/* Fetal Pulsed Doppler */}
      {usesMomFields(scanType) && (activeTab === 'Pulsed Doppler' || activeTab === 'Doppler') && (
        <AdultPulsedDoppler data={data} setData={setData} errors={errors} />
      )}
      {usesFetalLayout(scanType) && !usesMomFields(scanType) && (activeTab === 'Pulsed Doppler' || activeTab === 'Doppler') && (
        <FetalPulsedDoppler
          data={{ ...data, ...calculated }}
          setData={setData}
          calculated={calculated}
          errors={errors}
          setErrors={setErrors}
        />
      )}

      {/* Fetal M Mode */}
      {usesMomFields(scanType) && activeTab === 'M mode' && (
        <AdultMMode data={{ ...data, ...calculated }} setData={setData} errors={errors} scanType={scanType} />
      )}
      {usesFetalLayout(scanType) && !usesMomFields(scanType) && activeTab === 'M mode' && (
        <FetalMMode
          data={{ ...data, ...calculated }}
          setData={setData}
          calculated={calculated}
          errors={errors}
        />
      )}

      {/* Fetal Images */}
      {usesFetalLayout(scanType) && activeTab === 'Images' && (
        <ReportImagesTab
          patientId={patientId}
          visitId={visitId}
          images={reportImages}
          setImages={setReportImages}
          selectedImageIds={data.selectedImageIds}
          onSelectedImageIdsChange={(ids) => setData((prev) => ({ ...prev, selectedImageIds: ids }))}
          currentUser={currentUser}
          loading={loadingImages}
        />
      )}

      {/* Fetal Final Impression */}
      {usesFetalLayout(scanType) && (activeTab === 'Final Impression' || activeTab === 'Impression') && (
        <FetalFinalImpression
          data={data}
          setData={setData}
          doctors={doctors}
          errors={errors}
          setErrors={setErrors}
          isDoctor={isDoctor}
          isClinician={isClinician}
          isFinalized={isFinalized}
          onRequestFinalize={() => setFinalizeModalOpen(true)}
          onSubmitForSignOff={() => save({ submitForSignOff: true })}
          saving={saving}
          onScatterNormal={handleScatterNormal}
          normalImpressionLines={usesMomFields(scanType) ? adultNormalImpressionLines : []}
          isMomWorkflow={usesMomFields(scanType)}
        />
      )}

      {/* Non-Fetal Echo tabs */}
      {!usesFetalLayout(scanType) && fields.length > 0 && (
        <Section title={activeTab} description="All blank measurements are omitted from the final report. Calculated fields update when their source measurements are entered.">
          {['Biometry', 'Aortic'].includes(activeTab) ? (
            <ZScoreGrid fields={fields} data={{ ...data, ...calculated }} setData={setData} />
          ) : (
            <FieldGrid fields={fields} data={{ ...data, ...calculated }} setData={setData} />
          )}
          {Object.keys(calculated).length > 0 && (
            <div className="mt-4 rounded-lg bg-primary-50 p-3 text-sm text-primary-800">
              Calculated: {Object.entries(calculated).map(([key, value]) => (
                <span className="mr-4" key={key}>
                  <strong>{key.replace(/([A-Z])/g, ' $1')}:</strong> {value}
                </span>
              ))}
            </div>
          )}
        </Section>
      )}

      {!usesFetalLayout(scanType) && activeTab === 'Custom measurements' && <CustomMeasurements data={data} setData={setData} />}
      {!usesFetalLayout(scanType) && activeTab === 'Impression' && (
        <Impression
          data={data}
          setData={setData}
          doctors={doctors}
          errors={errors}
          setErrors={setErrors}
          isDoctor={isDoctor}
          isClinician={Boolean(currentUser?.isClinician)}
          isFinalized={isFinalized}
          onRequestFinalize={() => setFinalizeModalOpen(true)}
        />
      )}
      {activeTab === 'Referral letter' && <ReferralLetter data={data} setData={setData} doctors={doctors} patient={patient} />}
      </fieldset>
      {activeTab === 'Preview' && (
        <ReportPreview
          scanType={scanType}
          data={{ ...data, ...calculated }}
          setData={setData}
          patient={patient}
          patientId={patientId}
          patients={patients}
          visit={visits.find((v) => String(v.id) === String(visitId))}
          doctors={doctors}
          images={reportImages}
          onNavigateTab={isFinalized ? null : (tab) => setActiveTab(normalizeTabName(tab, scanType))}
          onPrevious={isFinalized ? null : (currentIndex > 0 ? handlePrevious : null)}
          footerTopRow={
            usesMomFields(scanType) ? (
              <>
                <div className="w-full sm:w-44 shrink-0">
                  <Field
                    label="Type of report"
                    type="select"
                    options={['Normal', 'Abnormal', 'Variant']}
                    value={data.reportType || 'Normal'}
                    disabled={isFinalized}
                    onChange={(val) => {
                      if (isFinalized) return
                      setData((prev) => ({
                        ...prev,
                        reportType: val,
                        abnormal: val === 'Abnormal',
                        ambiguity: val === 'Variant',
                      }))
                    }}
                  />
                </div>

                <div className="shrink-0">
                  {isClinician ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2">
                      <div>
                        <p className="text-xs font-semibold text-indigo-900">
                          {data.investigationStatus === 'Pending Sign-off'
                            ? 'Submitted for Doctor Sign-off'
                            : 'Ready for Doctor Review?'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={saving || isFinalized}
                        onClick={() => save({ submitForSignOff: true })}
                        className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition cursor-pointer"
                      >
                        {saving
                          ? 'Submitting...'
                          : data.investigationStatus === 'Pending Sign-off'
                            ? 'Resubmit for Sign-off'
                            : 'Submit for Sign-off'}
                      </button>
                    </div>
                  ) : (
                    <div className={`min-w-[180px] ${isFinalized ? 'opacity-70' : ''}`}>
                      <Field
                        label={isDoctor ? 'Finalize Report' : 'Finalize Report (Doctor role required)'}
                        checkboxLabel="Finalize Report"
                        type="checkbox"
                        value={Boolean(data.isFinalized || isFinalized)}
                        disabled={!isDoctor || isFinalized}
                        onChange={(val) => {
                          if (!isDoctor || isFinalized) return
                          if (val) {
                            setFinalizeModalOpen(true)
                          }
                        }}
                      />
                      {!isDoctor && (
                        <p className="mt-1 text-xs text-amber-700 font-medium select-none">
                          Non-doctor roles cannot finalize a report.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : null
          }
        />
      )}

      {activeTab !== 'Preview' && (
        <div className="no-print mt-6 space-y-2 print:hidden">
          {saveError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700">
              {saveError}
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            {currentIndex > 0 && (
              <button
                type="button"
                onClick={handlePrevious}
                className="secondary-button inline-flex items-center gap-2"
              >
                <ArrowLeft className="h-4 w-4" />
                Previous
              </button>
            )}
            <button
              type="button"
              onClick={handleSaveAndNext}
              disabled={saving || isFinalized}
              className="primary-button inline-flex items-center gap-2 ml-auto disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? 'Saving…' : 'Save & Next'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {finalizeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="finalize-report-title">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                  <Lock className="h-5 w-5" />
                </div>
                <h3 id="finalize-report-title" className="text-base font-bold text-slate-900">
                  Finalize Report
                </h3>
              </div>
              <button
                type="button"
                disabled={isFinalizing}
                onClick={() => setFinalizeModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Are you sure you want to finalize this report? Once finalized, this report will become permanently read-only. You will no longer be able to edit any report details or clinical information.
            </p>
            {saveError && (
              <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {saveError}
              </div>
            )}
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isFinalizing}
                onClick={() => setFinalizeModalOpen(false)}
                className="secondary-button"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isFinalizing}
                onClick={handleConfirmFinalization}
                className="primary-button disabled:opacity-50"
              >
                {isFinalizing ? 'Finalizing…' : 'Confirm Finalization'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Workspace>
  )
}

function FindingGrid({ fields, data, setData, errors = {}, setErrors }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {fields.map((field) => {
        const isAbnormal = String(data[field.key] || '').toLowerCase() === 'abnormal'
        const commentKey = `${field.key}Comment`
        const commentError = errors[commentKey]

        return (
          <div
            key={field.key}
            className={`grid gap-2 rounded-lg border border-slate-100 bg-slate-50 p-3 ${
              field.sideKey ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
            }`}
          >
            <Field
              label={field.label}
              type={field.type}
              options={field.options}
              addable={field.addable}
              optionField={field.key}
              value={data[field.key]}
              onChange={(value) => {
                setData((prev) => ({ ...prev, [field.key]: value }))
                if (String(value || '').toLowerCase() === 'abnormal') {
                  if (!data[commentKey]?.trim()) {
                    setErrors?.((prev) => ({
                      ...prev,
                      [commentKey]: `${field.label} comment is required when marked abnormal`,
                    }))
                  }
                } else {
                  setErrors?.((prev) => {
                    if (!prev[commentKey]) return prev
                    const next = { ...prev }
                    delete next[commentKey]
                    return next
                  })
                }
              }}
            />
            {field.sideKey && (
              <Field
                label={field.sideLabel}
                type="select"
                options={field.sideOptions || ['Left', 'Right']}
                addable={false}
                value={data[field.sideKey]}
                onChange={(value) => setData((prev) => ({ ...prev, [field.sideKey]: value }))}
              />
            )}
            <Field
              id={`comment-input-${field.key}`}
              label={`${field.label} comments${isAbnormal ? ' *' : ''}`}
              placeholder={isAbnormal ? 'Describe abnormal findings (required)...' : `${field.label} comments`}
              value={data[commentKey]}
              onChange={(value) => {
                setData((prev) => ({ ...prev, [commentKey]: value }))
                if (value?.trim()) {
                  setErrors?.((prev) => {
                    if (!prev[commentKey]) return prev
                    const next = { ...prev }
                    delete next[commentKey]
                    return next
                  })
                } else if (isAbnormal) {
                  setErrors?.((prev) => ({
                    ...prev,
                    [commentKey]: `${field.label} comment is required when marked abnormal`,
                  }))
                }
              }}
              onBlur={() => {
                if (isAbnormal && !data[commentKey]?.trim()) {
                  setErrors?.((prev) => ({
                    ...prev,
                    [commentKey]: `${field.label} comment is required when marked abnormal`,
                  }))
                }
              }}
              hasError={Boolean(commentError)}
              error={commentError}
            />
          </div>
        )
      })}
    </div>
  )
}

function ZScoreGrid({ fields, data, setData }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {fields.map((field) => (
        <div key={field.key} className="grid gap-2 rounded-lg border border-slate-100 bg-slate-50 p-3 sm:grid-cols-[1fr_140px]">
          <Field
            label={field.label}
            type={field.type}
            options={field.options}
            addable={field.addable}
            value={data[field.key]}
            onChange={(value) => setData({ ...data, [field.key]: value })}
          />
          <Field
            label="Z-score"
            type="number"
            value={data[`${field.key}ZScore`]}
            onChange={(value) => setData({ ...data, [`${field.key}ZScore`]: value })}
          />
        </div>
      ))}
    </div>
  )
}

function CustomMeasurements({ data, setData }) {
  const rows = data.customMeasurements || []
  const update = (index, key, value) => setData({ ...data, customMeasurements: rows.map((row, i) => i === index ? { ...row, [key]: value } : row) })
  return (
    <Section title="Custom measurements">
      <div className="space-y-2">
        {rows.map((row, index) => (
          <div key={index} className="grid gap-2 md:grid-cols-[1fr_1fr_140px_1fr_auto]">
            <input className="field-control" placeholder="Measurement name" value={row.name} onChange={(e) => update(index, 'name', e.target.value)} />
            <input className="field-control" placeholder="Value" value={row.value} onChange={(e) => update(index, 'value', e.target.value)} />
            <CustomSelect className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm" value={row.unit} onChange={(e) => update(index, 'unit', e.target.value)}>
              {['mm', 'cm', 'm/s', 'cm/s', 'mmHg', '%', 'ms'].map((unit) => <option key={unit}>{unit}</option>)}
            </CustomSelect>
            <input className="field-control" placeholder="Z-score / comment" value={row.comment || ''} onChange={(e) => update(index, 'comment', e.target.value)} />
            <button className="secondary-button" onClick={() => setData({ ...data, customMeasurements: rows.filter((_, i) => i !== index) })}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <button className="secondary-button mt-3" onClick={() => setData({ ...data, customMeasurements: [...rows, { name: '', value: '', unit: 'mm', comment: '' }] })}>
        <Plus className="h-4 w-4" />Add measurement
      </button>
    </Section>
  )
}

function Impression({
  data,
  setData,
  doctors,
  errors = {},
  setErrors,
  isDoctor = false,
  isClinician = false,
  isFinalized = false,
  onRequestFinalize,
}) {
  const names = doctors.map((doctor) => doctor.doctor_type === 'hospital' ? doctor.institution_name : `${doctor.first_name || ''} ${doctor.last_name || ''}`.trim()).filter(Boolean)

  const currentReportType = data.reportType || (
    data.abnormal ? 'Abnormal' :
    data.ambiguity ? 'Ambiguous' :
    'Normal'
  )

  const handleDetailsDataChange = (updated) => {
    if (updated.reportType !== (data.reportType || currentReportType)) {
      updated.abnormal = updated.reportType === 'Abnormal'
      updated.ambiguity = updated.reportType === 'Ambiguous'
    }
    if (updated.reportDone === 'Completed') {
      const isMissingRequired =
        !updated.indication?.trim() ||
        !updated.primaryConsultant?.trim() ||
        !updated.headerComments?.trim() ||
        !updated.impression?.trim()
      if (isMissingRequired) {
        setErrors?.((prev) => ({
          ...prev,
          reportDone: 'All mandatory values must be entered before marking report as Completed',
        }))
      } else {
        setErrors?.((prev) => ({ ...prev, reportDone: '' }))
        updated.reportCompleted = true
        updated.investigationStatus = 'Completed'
      }
    } else {
      setErrors?.((prev) => ({ ...prev, reportDone: '' }))
      if (updated.reportDone) {
        updated.investigationStatus = updated.reportDone
        updated.reportCompleted = false
      }
    }
    if (updated.primaryConsultant && String(updated.primaryConsultant).trim()) {
      setErrors?.((prev) => ({ ...prev, primaryConsultant: '' }))
    }
    setData(updated)
  }

  const fields = impressionFields.map((field) => {
    if (['signedByLeft', 'signedByRight', 'primaryConsultant', 'secondConsultant', 'auditedBy', 'typedBy'].includes(field.key)) {
      return { ...field, type: 'select', options: names, addable: true, optionField: field.key }
    }
    return field
  })

  return (
    <div className="space-y-4">
      <Section title="Report details">
        <FieldGrid
          fields={fields}
          data={{ ...data, reportType: currentReportType }}
          setData={handleDetailsDataChange}
          errors={errors}
        />
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Comments">
          <Field
            type="textarea"
            rows={5}
            label="Header comments *"
            value={data.headerComments}
            onChange={(value) => {
              setData((prev) => ({ ...prev, headerComments: value }))
              if (value?.trim()) setErrors?.((prev) => ({ ...prev, headerComments: '' }))
            }}
            hasError={Boolean(errors.headerComments)}
            error={errors.headerComments}
          />
          <div className="mt-3">
            <Field
              type="textarea"
              rows={5}
              label="Footer comments"
              value={data.footerComments}
              onChange={(value) => setData((prev) => ({ ...prev, footerComments: value }))}
            />
          </div>
          <div className="mt-3">
            <Field
              type="textarea"
              rows={4}
              label="Additional Comments"
              value={data.finalAdditionalComments || ''}
              placeholder="Additional clinical comments..."
              onChange={(value) => setData((prev) => ({ ...prev, finalAdditionalComments: value }))}
            />
          </div>
        </Section>
        <Section title="Finalisation">
          <Field
            type="textarea"
            rows={8}
            label="Final impression *"
            value={data.impression}
            onChange={(value) => {
              setData((prev) => ({ ...prev, impression: value }))
              if (value?.trim()) setErrors?.((prev) => ({ ...prev, impression: '' }))
            }}
            hasError={Boolean(errors.impression)}
            error={errors.impression}
          />
          <div className="mt-3">
            <IcdCommentsInput
              value={data.icdComments}
              onChange={(entries) =>
                setData((prev) => ({
                  ...prev,
                  icdComments: entries,
                  icdCode: entries.map((item) => item.code).filter(Boolean).join(', '),
                }))
              }
            />
          </div>
          <div className="mt-3">
            <Field
              type="textarea"
              rows={4}
              label="Recommendations"
              value={data.recommendations}
              onChange={(value) => setData((prev) => ({ ...prev, recommendations: value }))}
            />
          </div>
          <div className="mt-3">
            <Field
              type="textarea"
              rows={4}
              label="Disclaimer comments"
              value={data.disclaimer}
              onChange={(value) => setData((prev) => ({ ...prev, disclaimer: value }))}
            />
          </div>
          <div className="mt-3">
            <Field
              type="textarea"
              rows={4}
              label="Internal comments (not printed)"
              value={data.internalComments}
              onChange={(value) => setData({ ...data, internalComments: value })}
            />
          </div>
          {!isClinician && (
            <div className="mt-3">
              <Field
                label={isDoctor ? 'Finalize Report' : 'Finalize Report (Doctor role required to finalize report)'}
                checkboxLabel="Finalize Report"
                type="checkbox"
                value={Boolean(data.isFinalized || isFinalized || data.reportCompleted)}
                disabled={!isDoctor || isFinalized}
                onChange={(value) => {
                  if (isFinalized || !isDoctor) return
                  if (value) {
                    onRequestFinalize?.()
                  } else {
                    setData((prev) => ({
                      ...prev,
                      reportCompleted: false,
                      investigationStatus: 'In Progress',
                    }))
                  }
                }}
              />
            </div>
          )}
        </Section>
      </div>
    </div>
  )
}

// ---- Adult Echo measurement tabs (fields per EchoAI MOM 8 Dec, adult echocardiography list) ----

const adultBodyFields = [
  { key: 'height', label: 'Height', unit: 'cm' },
  { key: 'weight', label: 'Weight', unit: 'kg' },
  { key: 'bsa', label: 'BSA', unit: 'm²', readOnly: true },
]

// Biometry: Dimension (cm) + Z score
const adultBiometryRows = [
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

// M-Mode: Dimension (cm) + Z score
const adultMModeRows = [
  { key: 'rvidD', label: 'RVID d' },
  { key: 'ivsD', label: 'IVS d' },
  { key: 'ivsS', label: 'IVS s' },
  { key: 'lvidD', label: 'LVID d' },
  { key: 'lvidS', label: 'LVID s' },
  { key: 'lvpwD', label: 'LVPW d' },
  { key: 'lvpwS', label: 'LVPW s' },
  { key: 'mmLa', label: 'LA' },
  { key: 'mmAo', label: 'AO' },
  { key: 'laAoRatio', label: 'LA/AO', readOnly: true },
  { key: 'tapse', label: 'TAPSE' },
  { key: 'mapse', label: 'MAPSE' },
]

// Pulsed Doppler
const adultDopplerSites = [
  { prefix: 'pdTv', label: 'TV' },
  { prefix: 'pdTrJet', label: 'TR jet' },
  { prefix: 'pdMv', label: 'MV' },
  { prefix: 'pdAoV', label: 'Ao V' },
  { prefix: 'pdPulV', label: 'Pul. V' },
]
const adultDopplerColumns = [
  { suffix: 'E', label: 'E (m/s)' },
  { suffix: 'A', label: 'A (m/s)' },
  { suffix: 'PeakVel', label: 'Peak velocity (m/s)' },
  { suffix: 'PeakGrad', label: 'Peak gradient (mmHg)' },
  { suffix: 'MeanGrad', label: 'Mean gradient (mmHg)' },
]
const adultTdiSites = [
  { prefix: 'pdRvWall', label: 'RV Wall' },
  { prefix: 'pdLvWall', label: 'LV Wall' },
  { prefix: 'pdSeptal', label: 'Septal' },
]
const adultTdiColumns = [
  { suffix: 'EPrime', label: "E' (m/s)" },
  { suffix: 'APrime', label: "A' (m/s)" },
  { suffix: 'S', label: 'S (m/s)' },
]

const pediatricBiometryRows = [{ key: 'mvAnnulus', label: 'MV Annulus' }, ...adultBiometryRows]
const adultBiometryKeys = ['height', 'weight', ...pediatricBiometryRows.map((r) => r.key)]
const adultMModeKeys = adultMModeRows.filter((r) => !r.readOnly).map((r) => r.key)
const adultDopplerKeys = [
  ...adultDopplerSites.flatMap((s) => adultDopplerColumns.map((c) => `${s.prefix}${c.suffix}`)),
  ...adultTdiSites.flatMap((s) => adultTdiColumns.map((c) => `${s.prefix}${c.suffix}`)),
]
const fetalBiometryKeys = [
  'bpd', 'hc', 'ac', 'fl', 'efw', 'heartArea', 'thoraxArea', 'cardiacCircumference', 'thoracicCircumference',
  'mvAnnulus', 'tvAnnulus', 'raWidth', 'laWidth', 'raLength', 'laLength',
  'rvWidth', 'lvWidth', 'rvLength', 'lvLength', 'avAnnulus', 'pvAnnulus',
  'mpa', 'ductalArch3vt', 'aorticArch3vt', 'aorticArchSag', 'aorticArchIsthmusSag',
]
const fetalDopplerKeys = ['mvE', 'mvA', 'tvE', 'tvA', 'avVmax', 'pvVmax', 'ductusVmax', 'trVmax', 'umbilicalPi', 'umbilicalRi', 'mcaPi', 'mcaRi', 'dvPi', 'fhr']
const fetalMModeKeys = ['lvidD', 'lvidS', 'lvEf', 'rvidD', 'rvidS', 'rvEf', 'tapse']
const biometryKeysFor = (type) => (usesMomFields(type) ? adultBiometryKeys : fetalBiometryKeys)
const dopplerKeysFor = (type) => (usesMomFields(type) ? adultDopplerKeys : fetalDopplerKeys)
const mModeKeysFor = (type) => (usesMomFields(type) ? adultMModeKeys : fetalMModeKeys)
const echoSectionsFor = (type) => (usesMomFields(type) ? adultEchoSections : echoSections)

function useNonNegativeInput(setData) {
  const update = (key, val) => setData((prev) => ({ ...prev, [key]: val }))
  const updateNonNegative = (key, val) => {
    if (val !== '' && (String(val).trim().startsWith('-') || Number(val) < 0)) return
    update(key, val)
  }
  const blockNegativeKeyDown = (e) => {
    if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault()
  }
  const blockNegativePaste = (e) => {
    const pasted = e.clipboardData?.getData('text') ?? ''
    if (pasted.trim().startsWith('-') || (pasted.trim() !== '' && Number(pasted) < 0)) e.preventDefault()
  }
  return { update, updateNonNegative, blockNegativeKeyDown, blockNegativePaste }
}

function NumberCell({ value, onChange, readOnly = false, placeholder = '', inputs, errorText }) {
  return (
    <>
      <input
        type={readOnly ? 'text' : 'number'}
        min={readOnly ? undefined : '0'}
        step="any"
        readOnly={readOnly}
        className={`field-control text-xs py-1 ${readOnly ? 'bg-slate-100 text-teal-800 font-bold' : ''} ${errorText ? 'border-red-500' : ''}`}
        placeholder={readOnly ? 'Auto' : placeholder}
        value={value ?? ''}
        onKeyDown={readOnly ? undefined : inputs.blockNegativeKeyDown}
        onPaste={readOnly ? undefined : inputs.blockNegativePaste}
        onChange={readOnly ? undefined : onChange}
      />
      {errorText && <span className="text-[10px] text-red-600">{errorText}</span>}
    </>
  )
}

function DimensionZScoreTable({ title, rows, data, setData, errors = {}, unit = 'cm' }) {
  const inputs = useNonNegativeInput(setData)
  return (
    <Section title={title}>
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-bold uppercase text-[11px]">
              <th className="py-2.5 px-3">Parameter</th>
              <th className="py-2.5 px-3 w-48">Dimension ({unit})</th>
              <th className="py-2.5 px-3 w-40 text-center">Z score</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, idx) => (
              <tr key={row.key} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                <td className="py-2 px-3 font-semibold text-slate-800">{row.label}</td>
                <td className="py-2 px-3">
                  <NumberCell
                    value={data[row.key]}
                    readOnly={row.readOnly}
                    placeholder={unit}
                    inputs={inputs}
                    errorText={errors[row.key]}
                    onChange={(e) => inputs.updateNonNegative(row.key, e.target.value)}
                  />
                </td>
                <td className="py-2 px-3">
                  <input
                    type="text"
                    className="field-control text-xs py-1 text-center font-semibold text-teal-800"
                    placeholder="Z score"
                    value={data[`${row.key}ZScore`] ?? ''}
                    onChange={(e) => inputs.update(`${row.key}ZScore`, e.target.value)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function formatPatientAge(patient) {
  if (!patient) return ''
  if (patient.age !== undefined && patient.age !== null && String(patient.age).trim() !== '') {
    return `${patient.age} ${patient.age_unit || 'Years'}`
  }
  const dob = patient.dob ? new Date(patient.dob) : null
  if (!dob || Number.isNaN(dob.getTime())) return ''
  const now = new Date()
  let years = now.getFullYear() - dob.getFullYear()
  if (now.getMonth() < dob.getMonth() || (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate())) years -= 1
  return `${Math.max(years, 0)} Years`
}

function ReadOnlyField({ label, value }) {
  return (
    <label className="field-label">
      <span className="select-none">{label}</span>
      <input type="text" readOnly className="field-control bg-slate-50 text-slate-700 cursor-default" value={value || ''} placeholder="—" />
    </label>
  )
}

// Adult / Pediatric Echo "Patient Information" tab: Height (cm), Weight (kg), BSA (m²).
function AdultPatientInformation({ data, setData, errors = {} }) {
  const inputs = useNonNegativeInput(setData)

  return (
    <Section title="Patient Information">
      <div className="grid gap-3 sm:grid-cols-3">
        {adultBodyFields.map((field) => (
          <label key={field.key} className="field-label">
            <span className="select-none">{field.label} ({field.unit})</span>
            <NumberCell
              value={data[field.key]}
              readOnly={field.readOnly}
              placeholder={`Enter ${field.label}`}
              inputs={inputs}
              errorText={errors[field.key]}
              onChange={(e) => inputs.updateNonNegative(field.key, e.target.value)}
            />
          </label>
        ))}
      </div>
    </Section>
  )
}

function AdultCardiometry({ data, setData, errors = {}, scanType = 'Adult Echo' }) {
  const isPediatric = scanType === 'Pediatric Echo'
  // Height/weight live on the Patient Information tab.
  return (
    <div className="space-y-6">
      <DimensionZScoreTable
        title={biometryTabFor(scanType)}
        rows={isPediatric ? pediatricBiometryRows : adultBiometryRows}
        unit={momUnitFor(scanType)}
        data={data}
        setData={setData}
        errors={errors}
      />
    </div>
  )
}

function AdultMMode({ data, setData, errors = {}, scanType = 'Adult Echo' }) {
  return (
    <div className="space-y-6">
      <DimensionZScoreTable title="M-Mode" rows={adultMModeRows} unit={momUnitFor(scanType)} data={data} setData={setData} errors={errors} />
      {data.lvFs ? (
        <p className="text-xs text-slate-600">LV fractional shortening (from LVID d / LVID s): <strong className="text-teal-800">{data.lvFs}%</strong></p>
      ) : null}
    </div>
  )
}

// MOM "Options / Units" for each Doppler site is a choice of measurement, not separate columns:
// one value per site, with a dropdown picking which measurement (and unit) it is.
// Values are still stored under `${prefix}${suffix}`, so existing reports and the preview keep working.
const splitDopplerLabel = (label) => {
  const match = String(label).match(/^(.*?)\s*\(([^)]+)\)$/)
  return match ? { name: match[1], unit: match[2] } : { name: label, unit: '' }
}

function AdultPulsedDoppler({ data, setData, errors = {} }) {
  const inputs = useNonNegativeInput(setData)
  const renderTable = (title, sites, columns) => (
    <Section title={title}>
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[560px] text-xs text-left border-collapse">
          <thead>
            <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-bold uppercase text-[11px]">
              <th className="py-2.5 px-3 w-32">Site</th>
              <th className="py-2.5 px-3 w-64">Measurement</th>
              <th className="py-2.5 px-3">Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sites.map((site, idx) => {
              const paramKey = `${site.prefix}Param`
              // Default to the first measurement that already has a value (older reports), else the first one.
              const selected =
                columns.find((c) => c.suffix === data[paramKey]) ||
                columns.find((c) => data[`${site.prefix}${c.suffix}`] !== undefined && data[`${site.prefix}${c.suffix}`] !== '') ||
                columns[0]
              const valueKey = `${site.prefix}${selected.suffix}`
              const { unit } = splitDopplerLabel(selected.label)
              return (
                <tr key={site.prefix} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                  <td className="py-2 px-3 font-semibold text-slate-800">{site.label}</td>
                  <td className="py-2 px-2">
                    <CustomSelect
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                      value={selected.suffix}
                      onChange={(e) => inputs.update(paramKey, e.target.value)}
                    >
                      {columns.map((col) => (
                        <option key={col.suffix} value={col.suffix}>{col.label}</option>
                      ))}
                    </CustomSelect>
                  </td>
                  <td className="py-2 px-2">
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <NumberCell
                          value={data[valueKey]}
                          placeholder={unit}
                          inputs={inputs}
                          errorText={errors[valueKey]}
                          onChange={(e) => inputs.updateNonNegative(valueKey, e.target.value)}
                        />
                      </div>
                      {unit && <span className="w-12 shrink-0 text-xs font-medium text-slate-500">{unit}</span>}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Section>
  )
  return (
    <div className="space-y-6">
      {renderTable('Pulsed Doppler', adultDopplerSites, adultDopplerColumns)}
      {renderTable('Tissue Doppler', adultTdiSites, adultTdiColumns)}
    </div>
  )
}

function FetalCardiometry({ data, setData, calculated, zScoreRefs }) {
  const generalBiometryFields = [
    { key: 'bpd', label: 'BPD', unit: 'mm' },
    { key: 'hc', label: 'Head circumference', unit: 'mm' },
    { key: 'ac', label: 'Abdominal circumference', unit: 'mm' },
    { key: 'fl', label: 'Femur length', unit: 'mm' },
    { key: 'efw', label: 'Estimated fetal weight', unit: 'g' },
    { key: 'heartArea', label: 'Heart area', unit: 'cm²' },
    { key: 'thoraxArea', label: 'Thorax area', unit: 'cm²' },
    { key: 'ctRatio', label: 'Cardiothoracic ratio', unit: 'ratio', readOnly: true },
    { key: 'cardiacCircumference', label: 'Cardiac circumference', unit: 'cm' },
    { key: 'thoracicCircumference', label: 'Thoracic circumference', unit: 'cm' },
  ]

  const cardiacPairs = [
    {
      label: 'Atrioventricular Junction',
      right: { key: 'tvAnnulus', label: 'Tricuspid valve annulus', unit: 'mm', zKey: 'tvAnnulusZScore' },
      left: { key: 'mvAnnulus', label: 'Mitral valve annulus', unit: 'mm', zKey: 'mvAnnulusZScore' },
      ratio: { key: 'tvMvRatio', label: 'TV / MV ratio' },
    },
    {
      label: 'Semilunar Valves',
      right: { key: 'pvAnnulus', label: 'Pulmonary valve annulus', unit: 'mm', zKey: 'pvAnnulusZScore' },
      left: { key: 'avAnnulus', label: 'Aortic valve annulus', unit: 'mm', zKey: 'avAnnulusZScore' },
      ratio: { key: 'pvAvRatio', label: 'PV / AV ratio' },
    },
    {
      label: 'Atrial Dimensions (Width)',
      right: { key: 'raWidth', label: 'Right atrial width', unit: 'mm', zKey: 'raWidthZScore' },
      left: { key: 'laWidth', label: 'Left atrial width', unit: 'mm', zKey: 'laWidthZScore' },
      ratio: { key: 'raLaRatio', label: 'RA / LA width ratio' },
    },
    {
      label: 'Atrial Dimensions (Length)',
      right: { key: 'raLength', label: 'Right atrial length', unit: 'mm', zKey: 'raLengthZScore' },
      left: { key: 'laLength', label: 'Left atrial length', unit: 'mm', zKey: 'laLengthZScore' },
      ratio: { key: 'raLaLengthRatio', label: 'RA / LA length ratio' },
    },
    {
      label: 'Ventricular Dimensions (Width)',
      right: { key: 'rvWidth', label: 'Right ventricular width', unit: 'mm', zKey: 'rvWidthZScore' },
      left: { key: 'lvWidth', label: 'Left ventricular width', unit: 'mm', zKey: 'lvWidthZScore' },
      ratio: { key: 'rvLvRatio', label: 'RV / LV width ratio' },
    },
    {
      label: 'Ventricular Dimensions (Length)',
      right: { key: 'rvLength', label: 'Right ventricular length', unit: 'mm', zKey: 'rvLengthZScore' },
      left: { key: 'lvLength', label: 'Left ventricular length', unit: 'mm', zKey: 'lvLengthZScore' },
      ratio: { key: 'rvLvLengthRatio', label: 'RV / LV length ratio' },
    },
    {
      label: 'Great Arteries',
      right: { key: 'mpa', label: 'Main pulmonary artery', unit: 'mm', zKey: 'mpaZScore' },
      left: { key: 'ascendingAorta', label: 'Ascending aorta', unit: 'mm', zKey: 'ascendingAortaZScore' },
      ratio: { key: 'mpaAoRatio', label: 'MPA / Ao ratio' },
    },
    {
      label: '3-Vessel Trachea (3VT)',
      right: { key: 'ductalArch3vt', label: 'Ductal arch-3VT', unit: 'mm', zKey: 'ductalArch3vtZScore' },
      left: { key: 'aorticArch3vt', label: 'Aortic arch-3VT', unit: 'mm', zKey: 'aorticArch3vtZScore' },
      ratio: { key: 'daAaRatio', label: 'DA / AA ratio' },
    },
    {
      label: 'Sagittal Arches',
      right: null,
      leftList: [
        { key: 'aorticArchSag', label: 'Aortic arch-sag', unit: 'mm', zKey: 'aorticArchSagZScore' },
        { key: 'aorticArchIsthmusSag', label: 'Aortic arch isthmus-sag', unit: 'mm', zKey: 'aorticArchIsthmusSagZScore' },
      ],
    },
  ]

  const update = (key, val) => setData((prev) => ({ ...prev, [key]: val }))

  const updateNonNegative = (key, val) => {
    if (val !== '' && (String(val).trim().startsWith('-') || Number(val) < 0)) return
    update(key, val)
  }

  const blockNegativeKeyDown = (e) => {
    if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault()
  }

  const blockNegativePaste = (e) => {
    const pasted = e.clipboardData?.getData('text') ?? ''
    if (pasted.trim().startsWith('-') || (pasted.trim() !== '' && Number(pasted) < 0)) {
      e.preventDefault()
    }
  }

  return (
    <div className="space-y-6">
      <Section
        title="General Fetal Biometry"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {generalBiometryFields.map((field) => (
            <div key={field.key} className="rounded-lg border border-slate-200 bg-white p-3 shadow-2xs">
              <label className="block text-xs font-semibold text-slate-700 mb-1 select-none">
                {field.label} {field.unit !== 'ratio' ? `(${field.unit})` : ''}
              </label>
              <input
                type={field.readOnly ? 'text' : 'number'}
                min={field.readOnly ? undefined : '0'}
                step="any"
                readOnly={field.readOnly}
                className={`field-control ${field.readOnly ? 'bg-slate-100 text-teal-800 font-bold' : ''}`}
                value={data[field.key] ?? ''}
                placeholder={field.readOnly ? 'Auto-calculated' : `Enter ${field.label}`}
                onKeyDown={field.readOnly ? undefined : blockNegativeKeyDown}
                onPaste={field.readOnly ? undefined : blockNegativePaste}
                onChange={(e) => (field.readOnly ? update(field.key, e.target.value) : updateNonNegative(field.key, e.target.value))}
              />
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Cardiac Structures & Z-Score Analysis"
      >
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-bold uppercase text-[11px]">
                <th className="py-2.5 px-3">Anatomic Group</th>
                <th className="py-2.5 px-3 w-48">Right Structure (mm)</th>
                <th className="py-2.5 px-3 w-28 text-center">RT Z-Score*</th>
                <th className="py-2.5 px-3 w-48">Left Structure (mm)</th>
                <th className="py-2.5 px-3 w-28 text-center">LT Z-Score*</th>
                <th className="py-2.5 px-3 w-32 text-center">Rt / Lt Ratio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cardiacPairs.map((pair, idx) => (
                <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                  <td className="py-2.5 px-3 font-semibold text-slate-800 align-middle">
                    {pair.label}
                  </td>
                  <td className="py-2 px-3">
                    {pair.rightList ? (
                      <div className="space-y-2">
                        {pair.rightList.map((item) => (
                          <div key={item.key}>
                            <span className="block text-[10px] text-slate-500 mb-0.5 select-none">{item.label}</span>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              className="field-control text-xs py-1"
                              placeholder="mm"
                              value={data[item.key] ?? ''}
                              onKeyDown={blockNegativeKeyDown}
                              onPaste={blockNegativePaste}
                              onChange={(e) => updateNonNegative(item.key, e.target.value)}
                            />
                          </div>
                        ))}
                      </div>
                    ) : pair.right ? (
                      <>
                        <span className="block text-[10px] text-slate-500 mb-0.5 select-none">{pair.right.label}</span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="field-control text-xs py-1"
                          placeholder="mm"
                          value={data[pair.right.key] ?? ''}
                          onKeyDown={blockNegativeKeyDown}
                          onPaste={blockNegativePaste}
                          onChange={(e) => updateNonNegative(pair.right.key, e.target.value)}
                        />
                      </>
                    ) : (
                      <span className="block text-center text-slate-300">—</span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-center">
                    {pair.rightList ? (
                      <div className="space-y-2">
                        {pair.rightList.map((item) => {
                          const isAuto = hasTable4AEquation(item.key)
                          return (
                            <div key={item.zKey}>
                              <span className="block text-[10px] text-transparent mb-0.5 select-none" aria-hidden="true">{item.label}</span>
                              <input
                                type="text"
                                readOnly={isAuto}
                                className={`field-control text-xs py-1 text-center font-semibold text-teal-800 ${
                                  isAuto ? 'bg-slate-50 cursor-default' : ''
                                }`}
                                placeholder={isAuto ? 'Auto' : 'Z-score'}
                                value={isAuto ? (calculated[item.zKey] ?? '') : (data[item.zKey] ?? calculated[item.zKey] ?? '')}
                                onChange={isAuto ? undefined : (e) => update(item.zKey, e.target.value)}
                              />
                            </div>
                          )
                        })}
                      </div>
                    ) : pair.right ? (() => {
                      const isAuto = hasTable4AEquation(pair.right.key)
                      return (
                        <input
                          type="text"
                          readOnly={isAuto}
                          className={`field-control text-xs py-1 text-center font-semibold text-teal-800 ${
                            isAuto ? 'bg-slate-50 cursor-default' : ''
                          }`}
                          placeholder={isAuto ? 'Auto' : 'Z-score'}
                          value={isAuto ? (calculated[pair.right.zKey] ?? '') : (data[pair.right.zKey] ?? calculated[pair.right.zKey] ?? '')}
                          onChange={isAuto ? undefined : (e) => update(pair.right.zKey, e.target.value)}
                        />
                      )
                    })() : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="py-2 px-3">
                    {pair.leftList ? (
                      <div className="space-y-2">
                        {pair.leftList.map((item) => (
                          <div key={item.key}>
                            <span className="block text-[10px] text-slate-500 mb-0.5 select-none">{item.label}</span>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              className="field-control text-xs py-1"
                              placeholder="mm"
                              value={data[item.key] ?? ''}
                              onKeyDown={blockNegativeKeyDown}
                              onPaste={blockNegativePaste}
                              onChange={(e) => updateNonNegative(item.key, e.target.value)}
                            />
                          </div>
                        ))}
                      </div>
                    ) : pair.left ? (
                      <>
                        <span className="block text-[10px] text-slate-500 mb-0.5 select-none">{pair.left.label}</span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="field-control text-xs py-1"
                          placeholder="mm"
                          value={data[pair.left.key] ?? ''}
                          onKeyDown={blockNegativeKeyDown}
                          onPaste={blockNegativePaste}
                          onChange={(e) => updateNonNegative(pair.left.key, e.target.value)}
                        />
                      </>
                    ) : (
                      <span className="block text-center text-slate-300">—</span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-center">
                    {pair.leftList ? (
                      <div className="space-y-2">
                        {pair.leftList.map((item) => {
                          const isAuto = hasTable4AEquation(item.key)
                          return (
                            <div key={item.zKey}>
                              <span className="block text-[10px] text-transparent mb-0.5 select-none" aria-hidden="true">{item.label}</span>
                              <input
                                type="text"
                                readOnly={isAuto}
                                className={`field-control text-xs py-1 text-center font-semibold text-teal-800 ${
                                  isAuto ? 'bg-slate-50 cursor-default' : ''
                                }`}
                                placeholder={isAuto ? 'Auto' : 'Z-score'}
                                value={isAuto ? (calculated[item.zKey] ?? '') : (data[item.zKey] ?? calculated[item.zKey] ?? '')}
                                onChange={isAuto ? undefined : (e) => update(item.zKey, e.target.value)}
                              />
                            </div>
                          )
                        })}
                      </div>
                    ) : pair.left ? (() => {
                      const isAuto = hasTable4AEquation(pair.left.key)
                      return (
                        <input
                          type="text"
                          readOnly={isAuto}
                          className={`field-control text-xs py-1 text-center font-semibold text-teal-800 ${
                            isAuto ? 'bg-slate-50 cursor-default' : ''
                          }`}
                          placeholder={isAuto ? 'Auto' : 'Z-score'}
                          value={isAuto ? (calculated[pair.left.zKey] ?? '') : (data[pair.left.zKey] ?? calculated[pair.left.zKey] ?? '')}
                          onChange={isAuto ? undefined : (e) => update(pair.left.zKey, e.target.value)}
                        />
                      )
                    })() : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-center">
                    {pair.ratio ? (
                      <span className="inline-block px-2.5 py-1 rounded bg-teal-50 text-teal-900 font-bold text-xs border border-teal-200">
                        {data[pair.ratio.key] || calculated[pair.ratio.key] || '—'}
                      </span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2.5 text-xs text-slate-500">
          This calculation based on Krishnan et al. (2016).
        </p>
      </Section>
    </div>
  )
}

function FetalPulsedDoppler({ data, setData, calculated, errors = {}, setErrors }) {
  const update = (key, val) => setData((prev) => ({ ...prev, [key]: val }))
  const isRhythmAbnormal = String(data.rhythm || 'Normal').toLowerCase() === 'abnormal'

  return (
    <div className="space-y-6">
      <Section title="Atrioventricular Inflow & Ratios">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Mitral E (cm/s)" type="number" min={0} step="any" value={data.mvE} onChange={(v) => update('mvE', v)} hasError={Boolean(errors.mvE)} error={errors.mvE} />
          <Field label="Mitral A (cm/s)" type="number" min={0} step="any" value={data.mvA} onChange={(v) => update('mvA', v)} hasError={Boolean(errors.mvA)} error={errors.mvA} />
          <Field label="Mitral E/A ratio" value={data.mvEaRatio || calculated.mvEaRatio || ''} placeholder="Calculated" onChange={(v) => update('mvEaRatio', v)} />
          <Field label="Tricuspid E (cm/s)" type="number" min={0} step="any" value={data.tvE} onChange={(v) => update('tvE', v)} hasError={Boolean(errors.tvE)} error={errors.tvE} />
          <Field label="Tricuspid A (cm/s)" type="number" min={0} step="any" value={data.tvA} onChange={(v) => update('tvA', v)} hasError={Boolean(errors.tvA)} error={errors.tvA} />
          <Field label="Tricuspid E/A ratio" value={data.tvEaRatio || calculated.tvEaRatio || ''} placeholder="Calculated" onChange={(v) => update('tvEaRatio', v)} />
        </div>
      </Section>

      <Section title="Ventricular Outflow & Regurgitant Velocities">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Aortic valve Vmax (cm/s)" type="number" min={0} step="any" value={data.avVmax} onChange={(v) => update('avVmax', v)} hasError={Boolean(errors.avVmax)} error={errors.avVmax} />
          <Field label="Pulmonary valve Vmax (cm/s)" type="number" min={0} step="any" value={data.pvVmax} onChange={(v) => update('pvVmax', v)} hasError={Boolean(errors.pvVmax)} error={errors.pvVmax} />
          <Field label="Ductus arteriosus Vmax (cm/s)" type="number" min={0} step="any" value={data.ductusVmax} onChange={(v) => update('ductusVmax', v)} hasError={Boolean(errors.ductusVmax)} error={errors.ductusVmax} />
          <Field label="TR Vmax (cm/s)" type="number" min={0} step="any" value={data.trVmax} onChange={(v) => update('trVmax', v)} hasError={Boolean(errors.trVmax)} error={errors.trVmax} />
        </div>
      </Section>

      <Section title="Vascular Flow & Waveform Indices">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Umbilical artery PI" type="number" min={0} step="0.01" value={data.umbilicalPi} onChange={(v) => update('umbilicalPi', v)} hasError={Boolean(errors.umbilicalPi)} error={errors.umbilicalPi} />
          <Field label="Umbilical artery RI" type="number" min={0} step="0.01" value={data.umbilicalRi} onChange={(v) => update('umbilicalRi', v)} hasError={Boolean(errors.umbilicalRi)} error={errors.umbilicalRi} />
          <Field label="Middle cerebral artery PI" type="number" min={0} step="0.01" value={data.mcaPi} onChange={(v) => update('mcaPi', v)} hasError={Boolean(errors.mcaPi)} error={errors.mcaPi} />
          <Field label="Middle cerebral artery RI" type="number" min={0} step="0.01" value={data.mcaRi} onChange={(v) => update('mcaRi', v)} hasError={Boolean(errors.mcaRi)} error={errors.mcaRi} />
          <Field label="Ductus venosus PI" type="number" min={0} step="0.01" value={data.dvPi} onChange={(v) => update('dvPi', v)} hasError={Boolean(errors.dvPi)} error={errors.dvPi} />
        </div>
      </Section>

      <Section title="Rate & Rhythm">
        <div className="grid gap-3 md:grid-cols-3 items-start">
          <Field
            label="Heart Rate (bpm)"
            type="number"
            min={0}
            step="any"
            placeholder="e.g. 140"
            value={data.fhr}
            onChange={(v) => update('fhr', v)}
            hasError={Boolean(errors.fhr)}
            error={errors.fhr}
          />
          <Field
            label="Rhythm"
            type="select"
            options={['Normal', 'Abnormal']}
            value={data.rhythm || 'Normal'}
            onChange={(v) => {
              update('rhythm', v)
              if (String(v || '').toLowerCase() === 'abnormal') {
                if (!data.rhythmComments?.trim()) {
                  setErrors?.((prev) => ({
                    ...prev,
                    rhythmComments: 'Rhythm comment is required when marked abnormal',
                  }))
                }
              } else {
                setErrors?.((prev) => {
                  if (!prev.rhythmComments) return prev
                  const next = { ...prev }
                  delete next.rhythmComments
                  return next
                })
              }
            }}
          />
          <Field
            label={`Rhythm Comments${isRhythmAbnormal ? ' *' : ''}`}
            placeholder={isRhythmAbnormal ? 'Describe abnormal rhythm (required)...' : 'Rhythm comments'}
            value={data.rhythmComments || ''}
            onChange={(v) => {
              update('rhythmComments', v)
              if (v?.trim()) {
                setErrors?.((prev) => {
                  if (!prev.rhythmComments) return prev
                  const next = { ...prev }
                  delete next.rhythmComments
                  return next
                })
              } else if (isRhythmAbnormal) {
                setErrors?.((prev) => ({
                  ...prev,
                  rhythmComments: 'Rhythm comment is required when marked abnormal',
                }))
              }
            }}
            hasError={Boolean(errors.rhythmComments)}
            error={errors.rhythmComments}
          />
        </div>
      </Section>

      <Section title="Additional Comment">
        <Field type="textarea" rows={4} label="Additional comment" placeholder="Enter additional Doppler comments..." value={data.dopplerComments} onChange={(v) => update('dopplerComments', v)} />
      </Section>
    </div>
  )
}

function FetalMMode({ data, setData, calculated, errors = {} }) {
  const update = (key, val) => setData((prev) => ({ ...prev, [key]: val }))
  const updateLvDimension = (key, val) =>
    setData((prev) => ({ ...prev, [key]: val, lvFs: '' }))
  const updateRvDimension = (key, val) =>
    setData((prev) => ({ ...prev, [key]: val, rvFs: '' }))

  return (
    <div className="space-y-6">
      <Section title="M-Mode Ventricular Dimensions & Function">
        <div className="grid gap-4 md:grid-cols-2">
          {/* Left Ventricle */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <h4 className="text-sm font-bold text-slate-800 border-b border-slate-100 pb-2">Left Ventricular Measurements</h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="LVID-d (mm)" type="number" min={0} step="any" value={data.lvidD} onChange={(v) => updateLvDimension('lvidD', v)} hasError={Boolean(errors.lvidD)} error={errors.lvidD} />
              <Field label="LVID-s (mm)" type="number" min={0} step="any" value={data.lvidS} onChange={(v) => updateLvDimension('lvidS', v)} hasError={Boolean(errors.lvidS)} error={errors.lvidS} />
              <Field label="LV EF (%)" type="number" min={0} step="any" value={data.lvEf} onChange={(v) => update('lvEf', v)} hasError={Boolean(errors.lvEf)} error={errors.lvEf} />
              <Field label="LV FS (%)" value={calculated.lvFs || data.lvFs || ''} placeholder="Calculated" onChange={(v) => update('lvFs', v)} />
            </div>
          </div>

          {/* Right Ventricle */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <h4 className="text-sm font-bold text-slate-800 border-b border-slate-100 pb-2">Right Ventricular Measurements</h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="RVID-d (mm)" type="number" min={0} step="any" value={data.rvidD} onChange={(v) => updateRvDimension('rvidD', v)} hasError={Boolean(errors.rvidD)} error={errors.rvidD} />
              <Field label="RVID-s (mm)" type="number" min={0} step="any" value={data.rvidS} onChange={(v) => updateRvDimension('rvidS', v)} hasError={Boolean(errors.rvidS)} error={errors.rvidS} />
              <Field label="RV EF (%)" type="number" min={0} step="any" value={data.rvEf} onChange={(v) => update('rvEf', v)} hasError={Boolean(errors.rvEf)} error={errors.rvEf} />
              <Field label="RV FS (%)" value={calculated.rvFs || data.rvFs || ''} placeholder="Calculated" onChange={(v) => update('rvFs', v)} />
              <div className="sm:col-span-2">
                <Field label="TAPSE (mm)" type="number" min={0} step="any" value={data.tapse} onChange={(v) => update('tapse', v)} hasError={Boolean(errors.tapse)} error={errors.tapse} />
              </div>
            </div>
          </div>
        </div>
      </Section>
    </div>
  )
}

function FetalFinalImpression({
  data,
  setData,
  doctors,
  errors = {},
  setErrors,
  isDoctor,
  isClinician = false,
  isFinalized = false,
  onRequestFinalize,
  onSubmitForSignOff,
  saving = false,
  onScatterNormal,
  normalImpressionLines = [],
  isMomWorkflow = false,
}) {
  const doctorNames = doctors.map((d) => d.doctor_type === 'hospital' ? d.institution_name : `${d.first_name || ''} ${d.last_name || ''}`.trim()).filter(Boolean)

  const [disclaimerTemplates, setDisclaimerTemplates] = useState([])
  const [impressionTemplates, setImpressionTemplates] = useState([])
  const [templateModalOpen, setTemplateModalOpen] = useState(false)
  const [templateModalType, setTemplateModalType] = useState('disclaimer')
  const [editingTemplateId, setEditingTemplateId] = useState(null)
  const [templateName, setTemplateName] = useState('')
  const [templateContent, setTemplateContent] = useState('')
  const [templateError, setTemplateError] = useState('')
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [openTemplateDropdown, setOpenTemplateDropdown] = useState(null)
  const impressionDropdownRef = useRef(null)
  const disclaimerDropdownRef = useRef(null)

  useEffect(() => {
    if (!openTemplateDropdown) return
    const handleClickOutside = (event) => {
      const targetRef = openTemplateDropdown === 'impression' ? impressionDropdownRef : disclaimerDropdownRef
      if (targetRef.current && !targetRef.current.contains(event.target)) {
        setOpenTemplateDropdown(null)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpenTemplateDropdown(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [openTemplateDropdown])

  useEffect(() => {
    let active = true
    Promise.all([
      workspaceService.getDisclaimerTemplates().catch(() => null),
      workspaceService.getImpressionTemplates().catch(() => null),
    ]).then(([disclaimerRes, impressionRes]) => {
      if (!active) return
      if (disclaimerRes?.data) setDisclaimerTemplates(disclaimerRes.data)
      if (impressionRes?.data) setImpressionTemplates(impressionRes.data)
    })
    return () => { active = false }
  }, [])

  const openCreateTemplateModal = (type = 'disclaimer') => {
    setTemplateModalType(type)
    setEditingTemplateId(null)
    setTemplateName('')
    setTemplateContent(type === 'impression' ? (data.impression || '') : (data.disclaimer || ''))
    setTemplateError('')
    setTemplateModalOpen(true)
  }

  const openEditTemplateModal = (type, tpl, e) => {
    e.stopPropagation()
    setTemplateModalType(type)
    setEditingTemplateId(tpl.id)
    setTemplateName(tpl.name || '')
    setTemplateContent(tpl.content || '')
    setTemplateError('')
    setTemplateModalOpen(true)
  }

  const handleSaveTemplate = async () => {
    const isImpressionModal = templateModalType === 'impression'
    const trimmedName = templateName.trim()
    const trimmedContent = templateContent.trim()
    if (!trimmedName) {
      setTemplateError('Template name is required')
      return
    }
    if (!trimmedContent) {
      setTemplateError(isImpressionModal ? 'Final impression text is required' : 'Disclaimer comment text is required')
      return
    }
    const existingList = isImpressionModal ? impressionTemplates : disclaimerTemplates
    const duplicate = existingList.some(
      (t) => t.name.trim().toLowerCase() === trimmedName.toLowerCase() && t.id !== editingTemplateId
    )
    if (duplicate) {
      setTemplateError('A template with this name already exists')
      return
    }

    setSavingTemplate(true)
    setTemplateError('')
    try {
      if (editingTemplateId) {
        const res = isImpressionModal
          ? await workspaceService.updateImpressionTemplate(editingTemplateId, { name: trimmedName, content: trimmedContent })
          : await workspaceService.updateDisclaimerTemplate(editingTemplateId, { name: trimmedName, content: trimmedContent })
        if (res?.data) {
          const updater = (prev) => prev.map((t) => (t.id === editingTemplateId ? res.data : t))
          if (isImpressionModal) setImpressionTemplates(updater)
          else setDisclaimerTemplates(updater)
        }
      } else {
        const res = isImpressionModal
          ? await workspaceService.createImpressionTemplate({ name: trimmedName, content: trimmedContent })
          : await workspaceService.createDisclaimerTemplate({ name: trimmedName, content: trimmedContent })
        if (res?.data) {
          const prepender = (prev) => [res.data, ...prev]
          if (isImpressionModal) setImpressionTemplates(prepender)
          else setDisclaimerTemplates(prepender)
        }
      }
      setTemplateModalOpen(false)
    } catch (err) {
      setTemplateError(err?.response?.data?.detail || 'Unable to save template')
    } finally {
      setSavingTemplate(false)
    }
  }

  const handleDeleteTemplate = async (type, id, e) => {
    e.stopPropagation()
    try {
      if (type === 'impression') {
        await workspaceService.deleteImpressionTemplate(id)
        setImpressionTemplates((prev) => prev.filter((t) => t.id !== id))
      } else {
        await workspaceService.deleteDisclaimerTemplate(id)
        setDisclaimerTemplates((prev) => prev.filter((t) => t.id !== id))
      }
    } catch {
      // keep list intact on error
    }
  }

  const update = (key, val) => {
    setData((prev) => {
      const next = { ...prev, [key]: val }
      if (key === 'reportDone') {
        if (val === 'Completed') {
          next.reportCompleted = true
          next.investigationStatus = 'Completed'
        } else {
          next.reportCompleted = false
          next.investigationStatus = val
        }
      }
      return next
    })
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: '' }))
  }

  // Sign-off only: leaves reportDone / "Report to be Completed" untouched.
  const handleReportCompletedToggle = (val) => {
    if (!isDoctor || isFinalized) return
    if (val) {
      onRequestFinalize?.()
      return
    }
    setData((prev) => {
      const hasData = hasEnteredReportData(prev)
      const nextReportDone = hasData ? 'In progress' : 'Not completed'
      return {
        ...prev,
        reportCompleted: false,
        reportDone: nextReportDone,
        investigationStatus: hasData ? 'In Progress' : 'Draft',
      }
    })
  }

  return (
    <div className="space-y-6">
      <Section title="Report Administrative Details">
        <div className="flex flex-wrap gap-3 [&>*]:w-full sm:[&>*]:flex-[1_1_220px] [&>*]:min-w-0">
          {!isMomWorkflow && (
            <Field
              label="Type of report"
              type="select"
              options={['Normal', 'Abnormal', 'Variant']}
              value={data.reportType || 'Normal'}
              onChange={(v) => update('reportType', v)}
            />
          )}
          <Field
            label="First line of report"
            value={data.firstLine || ''}
            placeholder="e.g. Fetal Echo study performed"
            onChange={(v) => update('firstLine', v)}
          />
          <Field
            label="Primary consultant *"
            type="select"
            options={doctorNames}
            addable
            optionField="primaryConsultant"
            value={data.primaryConsultant}
            onChange={(v) => update('primaryConsultant', v)}
            hasError={Boolean(errors.primaryConsultant)}
            error={errors.primaryConsultant}
          />
          <Field
            label="Second consultant (optional)"
            type="select"
            options={doctorNames}
            addable
            optionField="secondConsultant"
            value={data.secondConsultant}
            onChange={(v) => update('secondConsultant', v)}
          />
          <Field
            label="Audit done"
            type="select"
            options={['No', 'Yes']}
            value={data.auditDone || 'No'}
            onChange={(v) => update('auditDone', v)}
          />
          <Field
            label="Report done"
            type="select"
            options={['In progress', 'Completed']}
            value={
              data.reportDone === 'Completed'
                ? 'Completed'
                : data.reportDone === 'Not completed'
                  ? 'In progress'
                  : data.reportDone || 'In progress'
            }
            disabled={!isDoctor}
            onChange={(v) => {
              if (!isDoctor) return
              setData((prev) => ({
                ...prev,
                reportDone: v,
                reportCompleted: v === 'Completed',
                investigationStatus: v === 'Completed' ? 'Completed' : 'In Progress',
              }))
            }}
            hasError={Boolean(errors.reportDone)}
            error={errors.reportDone}
          />
          <Field
            label="Audited by"
            type="select"
            options={doctorNames}
            addable
            optionField="auditedBy"
            value={data.auditedBy}
            onChange={(v) => update('auditedBy', v)}
          />
          <Field
            label="Report typed by"
            type="select"
            options={doctorNames}
            addable
            optionField="typedBy"
            value={data.typedBy}
            onChange={(v) => update('typedBy', v)}
          />
        </div>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Report Clinical Narrative">
          <Field
            type="textarea"
            rows={4}
            label="Header comments"
            value={data.headerComments}
            placeholder="Header comments (optional)..."
            onChange={(v) => update('headerComments', v)}
          />
          <div className="mt-4">
            <Field
              type="textarea"
              rows={4}
              label="Footer comments"
              value={data.footerComments}
              placeholder="Footer comments displayed before final sign-off..."
              onChange={(v) => update('footerComments', v)}
            />
          </div>
          <div className="mt-4">
            <Field
              type="textarea"
              rows={4}
              label="Additional Comments"
              value={data.finalAdditionalComments || ''}
              placeholder="Additional clinical comments..."
              onChange={(v) => update('finalAdditionalComments', v)}
            />
          </div>
        </Section>

        <Section title="Final Impression & Sign-Off">
          <div ref={impressionDropdownRef}>
            <div className="field-label">
              <span className="select-none">
                Final impression <span className="text-red-500 font-bold">*</span>
              </span>
              <div className="relative">
                <textarea
                  rows={5}
                  className={`field-control h-auto py-2 pr-16 ${errors.impression ? 'border-red-500 ring-1 ring-red-500 bg-red-50/10' : ''}`}
                  placeholder="Comprehensive clinical impression..."
                  value={data.impression ?? ''}
                  onChange={(e) => update('impression', e.target.value)}
                />
                <div className="absolute right-2 top-2 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openCreateTemplateModal('impression')}
                    title="Save current final impression as reusable template"
                    aria-label="Add final impression template"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 shadow-2xs transition hover:border-teal-400 hover:bg-teal-50 hover:text-teal-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenTemplateDropdown((prev) => (prev === 'impression' ? null : 'impression'))}
                    title="Select saved final impression template"
                    aria-label="Toggle final impression templates"
                    aria-expanded={openTemplateDropdown === 'impression'}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 shadow-2xs transition hover:border-teal-400 hover:bg-teal-50 hover:text-teal-700 cursor-pointer"
                  >
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-200 ${
                        openTemplateDropdown === 'impression' ? 'rotate-180 text-teal-600' : ''
                      }`}
                    />
                  </button>
                </div>

                {openTemplateDropdown === 'impression' && (
                  <div className="absolute left-0 right-0 top-10 z-40 rounded-lg border border-slate-200 bg-white p-2 shadow-xl">
                    <div className="mb-1.5 flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 select-none">
                        Saved Final Impression Templates ({impressionTemplates.length})
                      </span>
                    </div>
                    {impressionTemplates.length > 0 ? (
                      <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                        {impressionTemplates.map((tpl) => (
                          <div
                            key={tpl.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              update('impression', tpl.content)
                              setOpenTemplateDropdown(null)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                update('impression', tpl.content)
                                setOpenTemplateDropdown(null)
                              }
                            }}
                            className="group flex items-start justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-left transition hover:border-teal-300 hover:bg-teal-50/40 cursor-pointer"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-slate-800 truncate">{tpl.name}</div>
                              <div className="mt-0.5 text-[11px] text-slate-500 line-clamp-2">{tpl.content}</div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => openEditTemplateModal('impression', tpl, e)}
                                title="Edit template"
                                aria-label={`Edit ${tpl.name}`}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-teal-700"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleDeleteTemplate('impression', tpl.id, e)}
                                title="Delete template"
                                aria-label={`Delete ${tpl.name}`}
                                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="px-2 py-2 text-xs text-slate-500">No saved final impression templates yet.</p>
                    )}
                  </div>
                )}
              </div>
              {errors.impression && <span className="text-xs text-red-600 font-medium">{errors.impression}</span>}
            </div>
          </div>

          <div className="mt-4">
            <IcdCommentsInput
              value={data.icdComments}
              onChange={(entries) => {
                setData((prev) => ({
                  ...prev,
                  icdComments: entries,
                  icdCode: entries.map((item) => item.code).filter(Boolean).join(', '),
                }))
              }}
            />
          </div>

          <div className="mt-4" ref={disclaimerDropdownRef}>
            <div className="field-label">
              <span className="select-none">
                Disclaimer comments <span className="text-red-500 font-bold">*</span>
              </span>
              <div className="relative">
                <textarea
                  rows={3}
                  className={`field-control h-auto py-2 pr-16 ${errors.disclaimer ? 'border-red-500 ring-1 ring-red-500 bg-red-50/10' : ''}`}
                  value={data.disclaimer ?? ''}
                  onChange={(e) => update('disclaimer', e.target.value)}
                />
                <div className="absolute right-2 top-2 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openCreateTemplateModal('disclaimer')}
                    title="Save current disclaimer as reusable template"
                    aria-label="Add disclaimer template"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 shadow-2xs transition hover:border-teal-400 hover:bg-teal-50 hover:text-teal-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenTemplateDropdown((prev) => (prev === 'disclaimer' ? null : 'disclaimer'))}
                    title="Select saved disclaimer template"
                    aria-label="Toggle disclaimer templates"
                    aria-expanded={openTemplateDropdown === 'disclaimer'}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 shadow-2xs transition hover:border-teal-400 hover:bg-teal-50 hover:text-teal-700 cursor-pointer"
                  >
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-200 ${
                        openTemplateDropdown === 'disclaimer' ? 'rotate-180 text-teal-600' : ''
                      }`}
                    />
                  </button>
                </div>

                {openTemplateDropdown === 'disclaimer' && (
                  <div className="absolute left-0 right-0 top-10 z-40 rounded-lg border border-slate-200 bg-white p-2 shadow-xl">
                    <div className="mb-1.5 flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 select-none">
                        Saved Disclaimer Templates ({disclaimerTemplates.length})
                      </span>
                    </div>
                    {disclaimerTemplates.length > 0 ? (
                      <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                        {disclaimerTemplates.map((tpl) => (
                          <div
                            key={tpl.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              update('disclaimer', tpl.content)
                              setOpenTemplateDropdown(null)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                update('disclaimer', tpl.content)
                                setOpenTemplateDropdown(null)
                              }
                            }}
                            className="group flex items-start justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-left transition hover:border-teal-300 hover:bg-teal-50/40 cursor-pointer"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-slate-800 truncate">{tpl.name}</div>
                              <div className="mt-0.5 text-[11px] text-slate-500 line-clamp-2">{tpl.content}</div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => openEditTemplateModal('disclaimer', tpl, e)}
                                title="Edit template"
                                aria-label={`Edit ${tpl.name}`}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-teal-700"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleDeleteTemplate('disclaimer', tpl.id, e)}
                                title="Delete template"
                                aria-label={`Delete ${tpl.name}`}
                                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="px-2 py-2 text-xs text-slate-500">No saved disclaimer templates yet.</p>
                    )}
                  </div>
                )}
              </div>
              {errors.disclaimer && <span className="text-xs text-red-600 font-medium">{errors.disclaimer}</span>}
            </div>
          </div>

          {templateModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
              <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
                <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <h4 className="text-sm font-semibold text-slate-900">
                    {templateModalType === 'impression'
                      ? (editingTemplateId ? 'Edit Final Impression Template' : 'Save Final Impression Template')
                      : (editingTemplateId ? 'Edit Disclaimer Template' : 'Save Disclaimer Template')}
                  </h4>
                  <button
                    type="button"
                    onClick={() => setTemplateModalOpen(false)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    aria-label="Close modal"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Template Name *</label>
                    <input
                      type="text"
                      value={templateName}
                      onChange={(e) => setTemplateName(e.target.value)}
                      placeholder={
                        templateModalType === 'impression'
                          ? 'e.g. Normal Fetal Echo Impression'
                          : 'e.g. Standard Fetal Echo Disclaimer'
                      }
                      className="field-control"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {templateModalType === 'impression' ? 'Final Impression Text *' : 'Disclaimer Text *'}
                    </label>
                    <textarea
                      rows={4}
                      value={templateContent}
                      onChange={(e) => setTemplateContent(e.target.value)}
                      placeholder={
                        templateModalType === 'impression'
                          ? 'Enter final impression text...'
                          : 'Enter disclaimer text...'
                      }
                      className="field-control h-auto py-2"
                    />
                  </div>
                  {templateError && <p className="text-xs font-medium text-red-600">{templateError}</p>}
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setTemplateModalOpen(false)}
                    className="secondary-button"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveTemplate}
                    disabled={savingTemplate}
                    className="primary-button"
                  >
                    {savingTemplate ? 'Saving...' : editingTemplateId ? 'Update Template' : 'Save Template'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="mt-4">
            <Field
              type="textarea"
              rows={3}
              label="Auditor comments (not printed)"
              value={data.auditorComments || data.internalComments || ''}
              placeholder="Internal notes for peer review or audit..."
              onChange={(v) => {
                update('auditorComments', v)
                update('internalComments', v)
              }}
            />
          </div>

          {!isMomWorkflow && (isClinician ? (
            <div className="mt-5 rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-indigo-900">
                  {data.investigationStatus === 'Pending Sign-off'
                    ? 'Submitted for Doctor Sign-off'
                    : 'Ready for Doctor Review?'}
                </p>
                <p className="text-[11px] text-indigo-700">
                  Clinicians submit prepared reports to Pending Sign-off for Doctor approval.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => onSubmitForSignOff?.()}
                className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition cursor-pointer"
              >
                {saving
                  ? 'Submitting...'
                  : data.investigationStatus === 'Pending Sign-off'
                    ? 'Resubmit for Sign-off'
                    : 'Submit for Sign-off'}
              </button>
            </div>
          ) : (
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <Field
                label={isDoctor ? 'Finalize Report' : 'Finalize Report (Doctor role required to finalize report)'}
                checkboxLabel="Finalize Report"
                type="checkbox"
                value={Boolean(data.isFinalized || isFinalized)}
                disabled={!isDoctor || isFinalized}
                onChange={handleReportCompletedToggle}
              />
              {!isDoctor && (
                <p className="mt-1 text-xs text-amber-700 font-medium select-none">
                  Note: Non-doctor roles cannot finalize a report.
                </p>
              )}
            </div>
          ))}
        </Section>
      </div>
    </div>
  )
}

function ReferralLetter({ data, setData, doctors, patient }) {
  const names = doctors.map((doctor) => doctor.doctor_type === 'hospital' ? doctor.institution_name : `${doctor.first_name || ''} ${doctor.last_name || ''}`.trim()).filter(Boolean)
  const createLetter = () => setData({
    ...data,
    letter: `Dear Doctor,\n\nThank you for referring ${patient ? `${patient.salutation || ''} ${patient.first_name || ''} ${patient.last_name || ''}`.trim() : 'the patient'}.\n\n${data.impression || ''}\n\nThank you,\n${data.signedByRight || data.signedByLeft || ''}`
  })
  return (
    <Section title="Referral letter">
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <div className="space-y-3">
          <Field label="Letter name" value={data.letterName} onChange={(value) => setData({ ...data, letterName: value })} />
          <Field label="To" type="select" options={names} addable value={data.recipient} onChange={(value) => setData({ ...data, recipient: value })} />
          <Field label="Letter copy to" type="select" options={names} addable value={data.copyTo} onChange={(value) => setData({ ...data, copyTo: value })} />
          <Field label="Subject" value={data.subject} onChange={(value) => setData({ ...data, subject: value })} />
          <button className="secondary-button" onClick={createLetter}>
            <FileText className="h-4 w-4" />Generate letter text
          </button>
        </div>
        <Field type="textarea" rows={18} label="Letter body" value={data.letter} onChange={(value) => setData({ ...data, letter: value })} />
      </div>
    </Section>
  )
}

function ReportPreview({ scanType, data, setData, patient, patientId, patients, visit, doctors, images = [], onNavigateTab, onPrevious, footerTopRow = null }) {
  if (usesFetalLayout(scanType)) {
    return (
      <FetalEchoTemplateReport
        scanType={scanType}
        data={data}
        setData={setData}
        patient={patient}
        patientId={patientId}
        patients={patients}
        visit={visit}
        doctors={doctors}
        images={images}
        onNavigateTab={onNavigateTab}
        onPrevious={onPrevious}
        footerTopRow={footerTopRow}
      />
    )
  }

  const options = [
    { key: 'reportLayout', label: 'Report layout', type: 'select', options: ['Report only', 'Report with images', 'With biometry graphs'] },
    { key: 'preprinted', label: 'Preprinted stationery', type: 'checkbox' },
    { key: 'showLogo', label: 'Logo', type: 'checkbox' },
    { key: 'showAlias', label: 'Alias ID', type: 'checkbox' },
    { key: 'hideSectionTitles', label: 'Hide section titles', type: 'checkbox' },
    { key: 'reportBorder', label: 'Report border', type: 'checkbox' },
    { key: 'imageBorder', label: 'Image border', type: 'checkbox' },
    { key: 'leftMargin', label: 'Left margin', type: 'number' },
    { key: 'topMargin', label: 'Top margin', type: 'number' },
    { key: 'lineSpacing', label: 'Report line spacing', type: 'number' },
    { key: 'sectionSpacing', label: 'Section spacing', type: 'number' },
    { key: 'landscape', label: 'Landscape', type: 'checkbox' },
    { key: 'blackBackground', label: 'Black image background', type: 'checkbox' },
    { key: 'footerLine', label: 'Footer line', type: 'checkbox' },
    { key: 'pageNumberDate', label: 'Page number and date', type: 'checkbox' },
    { key: 'printFooterText', label: 'Print footer text', type: 'checkbox' }
  ]
  const isReportCompleted = Boolean(data.reportCompleted || data.reportDone === 'Completed')
  const entries = Object.entries(data).filter(([key, value]) => value !== '' && value !== false && !['customMeasurements', 'finalAdditionalComments', 'icdComments', 'icdCode', 'signedByLeft', 'signedByRight', 'impression', 'recommendations', 'headerComments', 'footerComments', 'auditorComments', 'internalComments'].includes(key) && typeof value !== 'object').slice(0, 90)
  return (
    <div className="grid gap-4 xl:grid-cols-[340px_1fr]">
      <Section title="Report layout and print options">
        <FieldGrid columns="lg:grid-cols-2" fields={options} data={data} setData={setData} />
        <p className="mt-3 text-xs text-slate-500">Layout choices are saved with the report when Save report is selected.</p>
      </Section>
      <div className="rounded border border-slate-300 bg-white p-8 shadow-lg">
        <div className="mb-6 flex justify-between border-b-2 border-primary-600 pb-4">
          <div>
            <p className="text-sm font-semibold text-primary-700">{data.companyName || 'echoAI'}</p>
            <h2 className="text-2xl font-bold">{data.reportTitle || `${scanType} Report`}</h2>
          </div>
          <div className="flex gap-2 print:hidden">
            <button
              type="button"
              disabled={!isReportCompleted}
              onClick={() => isReportCompleted && window.print()}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                isReportCompleted
                  ? 'secondary-button cursor-pointer'
                  : 'bg-slate-200 text-slate-400 cursor-not-allowed opacity-60'
              }`}
              title={isReportCompleted ? 'Print' : 'Mark report as Complete to enable printing'}
            >
              <Printer className="h-4 w-4" />Print
            </button>
            <button
              type="button"
              disabled={!isReportCompleted}
              onClick={() => isReportCompleted && window.print()}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                isReportCompleted
                  ? 'secondary-button cursor-pointer'
                  : 'bg-slate-200 text-slate-400 cursor-not-allowed opacity-60'
              }`}
              title={isReportCompleted ? 'Save as PDF' : 'Mark report as Complete to enable PDF export'}
            >
              <FileDown className="h-4 w-4" />PDF
            </button>
            <button onClick={() => window.location.href = `mailto:?subject=${encodeURIComponent(data.reportTitle || scanType)}`} className="secondary-button">
              <Mail className="h-4 w-4" />Mail
            </button>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <p><strong>Patient:</strong> {patient ? `${patient.first_name || ''} ${patient.last_name || ''}` : '—'}</p>
          <p><strong>Patient ID:</strong> {patient?.patient_id || '—'}</p>
        </div>
        {(data.indication || data.headerComments) && (
          <div
            className={`mt-4 grid grid-cols-1 ${
              data.indication && data.headerComments ? 'sm:grid-cols-2 print:grid-cols-2' : ''
            } gap-4`}
          >
            {data.indication && (
              <div className="rounded-lg border border-slate-300 bg-slate-50/60 p-4 avoid-break">
                <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-1.5">
                  Indication
                </div>
                <div className="text-xs sm:text-sm print:text-xs font-medium text-slate-900 leading-relaxed whitespace-pre-line break-words">
                  {data.indication}
                </div>
              </div>
            )}
            {data.headerComments && (
              <div className="rounded-lg border border-slate-300 bg-slate-50/60 p-4 avoid-break">
                <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-1.5">
                  Header Comments
                </div>
                <div className="text-xs sm:text-sm print:text-xs text-slate-900 leading-relaxed whitespace-pre-line break-words">
                  {data.headerComments}
                </div>
              </div>
            )}
          </div>
        )}
        <div className="mt-6 grid gap-x-8 gap-y-2 sm:grid-cols-2">
          {entries.map(([key, value]) => (
            <div className="flex justify-between gap-3 border-b border-slate-100 py-1 text-sm" key={key}>
              <span className="capitalize text-slate-500">{key.replace(/([A-Z])/g, ' $1')}</span>
              <span className="text-right font-medium">{String(value)}</span>
            </div>
          ))}
        </div>
        {data.disclaimer && <p className="mt-8 border-t pt-3 text-xs text-slate-500">{data.disclaimer}</p>}
      </div>
    </div>
  )
}
