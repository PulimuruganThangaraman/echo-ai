import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  FileText,
  HeartPulse,
  Phone,
  Stethoscope,
  User,
  UserPlus,
  X,
} from 'lucide-react'
import { patientService } from '../api/patientService'
import { workspaceService } from '../api/workspaceService'
import { COUNTRY_STATES, getCitiesForState, getStatesForCountry } from '../data/locationData'
import { getISTTodayDateStr } from '../utils/dateTime'
import { findDuplicatePatients } from '../utils/duplicatePatient'
import {
  findMatchingOption,
  lookupPostalCode,
  lookupPostalCodesByLocation,
  validatePostalCodeFormat,
} from '../utils/postalCodeLookup'
import CustomSelect from './CustomSelect'
import CustomDatePicker from './CustomDatePicker'
import BillingInsuranceFields, { PAYMENT_METHODS, validateBillingInsurance } from './BillingInsuranceFields'

const SALUTATIONS = ['Mr.', 'Mrs.', 'Ms.', 'Dr.']
const SALUTATION_GENDER_MAP = {
  'Mr.': 'Male',
  'Mrs.': 'Female',
  'Ms.': 'Female',
  Miss: 'Female',
}
const GENDERS = ['Male', 'Female', 'Other']
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
const MARITAL_STATUSES = ['Single', 'Married', 'Widowed', 'Divorced']
const ETHNIC_ORIGINS = ['Indian', 'Asian', 'Other']
const RELATIONSHIPS = ['Father', 'Mother', 'Spouse', 'Son', 'Daughter', 'Guardian', 'Other']
const DEFAULT_CONSULTANT_DOCTORS = [
  'Dr. Shanthi (Pediatric Cardiologist & Fetal Specialist)',
  'Dr. Rajesh V. Varma (Senior Consultant Cardiologist)',
  'Dr. Shalini Reddy (Clinical Cardiologist)',
  'Dr. Anand Patel (Cardiology Specialist)',
  'Dr. Priya Sharma (Consultant)',
]
const INDIAN_STATES = COUNTRY_STATES.India || []
const INDIAN_STATE_ALIASES = {
  'Andhra Pradesh': ['AP'],
  'Arunachal Pradesh': ['AR'],
  'Assam': ['AS'],
  'Bihar': ['BR'],
  'Chhattisgarh': ['CG'],
  'Goa': ['GA'],
  'Gujarat': ['GJ'],
  'Haryana': ['HR'],
  'Himachal Pradesh': ['HP'],
  'Jharkhand': ['JH'],
  'Karnataka': ['KA'],
  'Kerala': ['KL'],
  'Madhya Pradesh': ['MP'],
  'Maharashtra': ['MH'],
  'Manipur': ['MN'],
  'Meghalaya': ['ML'],
  'Mizoram': ['MZ'],
  'Nagaland': ['NL'],
  'Odisha': ['OD', 'OR', 'Orissa'],
  'Punjab': ['PB'],
  'Rajasthan': ['RJ'],
  'Sikkim': ['SK'],
  'Tamil Nadu': ['TN', 'Tamilnadu'],
  'Telangana': ['TS', 'TG'],
  'Tripura': ['TR'],
  'Uttar Pradesh': ['UP'],
  'Uttarakhand': ['UK', 'UA'],
  'West Bengal': ['WB'],
  'Delhi': ['DL', 'New Delhi'],
  'Puducherry': ['PY', 'Pondicherry'],
  'Chandigarh': ['CH'],
  'Jammu and Kashmir': ['JK'],
  'Ladakh': ['LA'],
}
const INDIAN_STATE_OPTIONS = [
  { value: '', label: 'Select state', keywords: [] },
  ...INDIAN_STATES.map((st) => ({
    value: st,
    label: st,
    keywords: INDIAN_STATE_ALIASES[st] || [],
  })),
]

function normalizeLocalIndianPhone(raw) {
  if (!raw) return ''
  let str = String(raw).trim()
  if (str.startsWith('+91')) str = str.slice(3).trim()
  const digits = str.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  return digits
}

function formatIndianPhoneForStorage(raw) {
  const local = normalizeLocalIndianPhone(raw)
  return local ? `+91 ${local}` : ''
}

function formatContactFiveFive(raw) {
  const digits = normalizeLocalIndianPhone(raw).slice(0, 10)
  if (digits.length <= 5) return digits
  return `${digits.slice(0, 5)} ${digits.slice(5)}`
}

function capitalizeFirstChar(value) {
  if (!value) return ''
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function computeAgeFromDob(dob) {
  if (!dob) return { age: '', unit: 'Years' }
  const birth = new Date(dob)
  if (isNaN(birth.getTime())) return { age: '', unit: 'Years' }
  const today = new Date()
  let years = today.getFullYear() - birth.getFullYear()
  let months = today.getMonth() - birth.getMonth()
  if (today.getDate() < birth.getDate()) months -= 1
  if (months < 0) {
    years -= 1
    months += 12
  }
  if (years < 0) return { age: 0, unit: 'Months' }
  if (years === 0) return { age: months, unit: 'Months' }
  return { age: years, unit: 'Years' }
}

const inputClass = (error) =>
  `w-full h-9 px-3 text-xs bg-white border rounded-lg outline-none transition ${
    error
      ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-100'
      : 'border-slate-200 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
  }`

const phoneWrapperClass = (error) =>
  `flex items-center w-full h-9 bg-white border rounded-lg overflow-hidden transition ${
    error
      ? 'border-red-400 focus-within:border-red-500 focus-within:ring-2 focus-within:ring-red-100'
      : 'border-slate-200 focus-within:border-[#0b7a53] focus-within:ring-2 focus-within:ring-emerald-100'
  }`

const readOnlyInputClass =
  'w-full h-9 px-3 text-xs bg-slate-100 border border-slate-200 rounded-lg text-slate-600 outline-none cursor-not-allowed'

const textareaClass =
  'w-full min-h-[68px] px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100 transition resize-y'

function SectionHeader({ icon: Icon, title }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-[#eaf5f0] px-3.5 py-2 text-xs font-bold text-slate-900">
      <Icon className="h-4 w-4 text-[#1f6b58] shrink-0" />
      <span>{title}</span>
    </div>
  )
}

function FormField({ label, required = false, error = '', className = '', children }) {
  return (
    <div className={className}>
      <label className="block text-xs font-semibold text-slate-700 mb-1">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      {children}
      {error && <p className="mt-1 text-[11px] font-medium text-red-600">{error}</p>}
    </div>
  )
}

const CONVERSION_STEPS = [
  { key: 'patient', label: 'Patient Information', icon: User },
  { key: 'contact', label: 'Contact & Address', icon: Phone },
  { key: 'medical', label: 'Medical Information', icon: HeartPulse },
  { key: 'consultation', label: 'Consultation Details', icon: Stethoscope },
  { key: 'insurance', label: 'Insurance', icon: FileText },
]

export function ConvertToPatientForm({
  isPage = false,
  open = true,
  visitRecord = null,
  referralOptions = ['Self'],
  consultantDoctors = DEFAULT_CONSULTANT_DOCTORS,
  currentUser = null,
  onClose,
  onBeforeConvert,
  onConverted,
}) {
  const [activeStep, setActiveStep] = useState(0)
  const [maxCompletedStep, setMaxCompletedStep] = useState(-1)
  const [form, setForm] = useState({})
  const [errors, setErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [saving, setSaving] = useState(false)
  const [loadingId, setLoadingId] = useState(false)
  const [duplicateWarningMatches, setDuplicateWarningMatches] = useState([])
  const [pendingSavePayload, setPendingSavePayload] = useState(null)
  const [draftStatus, setDraftStatus] = useState('') // '' | 'saving' | 'saved' | 'restored'
  const draftLoadedForVisitRef = useRef(null)
  const lastSavedSnapshotRef = useRef('')
  const submittingRef = useRef(false)
  const [pinLookupStatus, setPinLookupStatus] = useState('')
  const [pinLookupMessage, setPinLookupMessage] = useState('')
  const [multiplePincodes, setMultiplePincodes] = useState([])
  const autoFilledAddressRef = useRef({ state: false, city: false, taluk: false, address_line_2: false, pincode: false })
  const skipNextForwardLookupRef = useRef(false)
  const skipNextReverseLookupRef = useRef(false)
  const forwardLookupSeqRef = useRef(0)
  const reverseLookupSeqRef = useRef(0)
  const contactInputRef = useRef(null)
  const altInputRef = useRef(null)
  const relationContactInputRef = useRef(null)
  const emergencyContactInputRef = useRef(null)

  // Scenario A: Forward PIN code lookup (Pincode -> State, City, Taluk, Area)
  useEffect(() => {
    if (!open || !visitRecord) return undefined
    if (skipNextForwardLookupRef.current) {
      skipNextForwardLookupRef.current = false
      return undefined
    }
    const formatCheck = validatePostalCodeFormat(form.pincode, 'India')
    if (!formatCheck.supported || !formatCheck.valid) {
      setPinLookupStatus('')
      setPinLookupMessage('')
      return undefined
    }

    const reqSeq = ++forwardLookupSeqRef.current
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setPinLookupStatus('loading')
      setPinLookupMessage('')
      setMultiplePincodes([])
      try {
        const result = await lookupPostalCode({
          postalCode: form.pincode,
          country: 'India',
          signal: controller.signal,
        })
        if (controller.signal.aborted || reqSeq !== forwardLookupSeqRef.current) return

        if (result.status === 'not_found' || result.status === 'invalid_format') {
          setPinLookupStatus('not_found')
          setPinLookupMessage('Invalid or unavailable PIN code — please check or enter address manually')
          return
        }
        if (result.status === 'error') {
          setPinLookupStatus('error')
          setPinLookupMessage('Unable to fetch PIN code details — please enter address manually')
          return
        }

        const autoFilled = autoFilledAddressRef.current
        skipNextReverseLookupRef.current = true
        setForm((prev) => {
          const next = { ...prev }
          if (result.data.state) {
            const matchedState =
              findMatchingOption(getStatesForCountry('India'), result.data.state) || result.data.state
            next.state = matchedState
            autoFilled.state = true
          }
          if (result.data.district) {
            const cityOptions = getCitiesForState(next.state || prev.state, 'India')
            next.city =
              findMatchingOption(cityOptions, result.data.district) || result.data.district
            autoFilled.city = true
          }
          next.taluk = result.data.taluk || ''
          autoFilled.taluk = Boolean(result.data.taluk)
          if (result.data.area && (!prev.address_line_2 || autoFilled.address_line_2)) {
            next.address_line_2 = result.data.area
            autoFilled.address_line_2 = true
          }
          return next
        })
        setErrors((prev) => {
          const next = { ...prev }
          delete next.state
          delete next.city
          delete next.pincode
          return next
        })
        setPinLookupStatus('found')
        setPinLookupMessage('✓ Address details auto-filled')
      } catch (err) {
        if (err?.name === 'AbortError') return
        setPinLookupStatus('error')
        setPinLookupMessage('Unable to fetch PIN code details — please enter address manually')
      }
    }, 350)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, visitRecord, form.pincode])

  // Scenario B: Reverse lookup (State + City + Taluk -> Pincode)
  useEffect(() => {
    if (!open || !visitRecord) return undefined
    if (skipNextReverseLookupRef.current) {
      skipNextReverseLookupRef.current = false
      return undefined
    }
    if (!form.state || (!form.city && !form.taluk)) return undefined
    const currentPin = String(form.pincode || '').trim()
    if (currentPin && !autoFilledAddressRef.current.pincode) return undefined

    const reqSeq = ++reverseLookupSeqRef.current
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setPinLookupStatus('loading')
      setPinLookupMessage('')
      setMultiplePincodes([])
      try {
        const res = await lookupPostalCodesByLocation({
          state: form.state,
          district: form.city,
          taluk: form.taluk,
          signal: controller.signal,
        })
        if (controller.signal.aborted || reqSeq !== reverseLookupSeqRef.current) return

        if (res.status === 'unique' && res.pincode) {
          skipNextForwardLookupRef.current = true
          autoFilledAddressRef.current.pincode = true
          setForm((prev) => ({ ...prev, pincode: res.pincode }))
          setErrors((prev) => {
            const next = { ...prev }
            delete next.pincode
            return next
          })
          setPinLookupStatus('found')
          setPinLookupMessage('✓ PIN code auto-detected')
        } else if (res.status === 'multiple' && res.pincodes.length > 1) {
          setMultiplePincodes(res.pincodes)
          setPinLookupStatus('multiple')
          setPinLookupMessage('Multiple PIN codes match this location — please select one:')
        } else {
          setPinLookupStatus('')
          setPinLookupMessage('')
        }
      } catch (err) {
        if (err?.name === 'AbortError') return
        setPinLookupStatus('')
        setPinLookupMessage('')
      }
    }, 450)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, visitRecord, form.state, form.city, form.taluk, form.pincode])

  useEffect(() => {
    if (!open || !visitRecord) return
    setActiveStep(0)
    setMaxCompletedStep(-1)
    setErrors({})
    setSubmitError('')
    setDraftStatus('')
    setPinLookupStatus('')
    setPinLookupMessage('')
    setMultiplePincodes([])
    autoFilledAddressRef.current = { state: false, city: false, taluk: false, address_line_2: false, pincode: false }
    skipNextForwardLookupRef.current = false
    skipNextReverseLookupRef.current = false
    draftLoadedForVisitRef.current = null
    lastSavedSnapshotRef.current = ''
    const p = visitRecord.patient || {}
    const genderNorm = p.gender === 'M' ? 'Male' : p.gender === 'F' ? 'Female' : p.gender || ''
    const initialForm = {
      patient_id: '',
      salutation: p.salutation || '',
      first_name: capitalizeFirstChar(p.first_name || ''),
      last_name: capitalizeFirstChar(p.last_name || ''),
      gender: genderNorm,
      dob: p.dob || '',
      age: p.age !== null && p.age !== undefined ? String(p.age) : '',
      age_unit: p.age_unit || 'Years',
      blood_group: p.blood_group || '',
      mobile: normalizeLocalIndianPhone(p.mobile || p.phone1 || visitRecord.patientMobile || '').slice(0, 10),
      phone2: normalizeLocalIndianPhone(p.phone2 || '').slice(0, 10),
      email: p.email || '',
      street: p.street || p.address || '',
      address_line_2: p.address_line_2 || p.area || '',
      taluk: p.taluk || '',
      city: p.district_city || p.city || '',
      state: p.state || '',
      pincode: p.zip_code || p.pincode || '',
      allergies: p.allergies || '',
      current_medicines: p.current_medicines || '',
      chronic_conditions: p.chronic_conditions || '',
      notes: p.notes || '',
      consultation_notes: visitRecord.notes || '',
      total_fee: visitRecord.total_fee !== null && visitRecord.total_fee !== undefined ? String(visitRecord.total_fee) : '',
      final_fee: visitRecord.final_fee !== null && visitRecord.final_fee !== undefined ? String(visitRecord.final_fee) : '',
      payment_method: visitRecord.payment_method || 'Cash',
      invoice_number: visitRecord.invoice_number || '',
      insurance_provider: p.insurance_provider || '',
      policy_number: p.policy_number || '',
      policy_start_date: p.policy_start_date || '',
      policy_expiry_date: p.policy_expiry_date || '',
      marital_status: p.marital_status || '',
      ethnic_origin: p.ethnic_origin || 'Indian',
      occupation: p.occupation || '',
      emergency_contact_relation: p.emergency_contact_relation || '',
      relationship_contact_number: normalizeLocalIndianPhone(p.relationship_contact_number || '').slice(0, 10),
      emergency_contact_phone: normalizeLocalIndianPhone(p.emergency_contact_phone || '').slice(0, 10),
      referral_doctor: p.family_doctor || p.referred_by || visitRecord.referral_doctor || 'Self',
      consultant_doctor: visitRecord.consultant_doctor || consultantDoctors[0] || '',
    }
    setForm(initialForm)

    let cancelled = false
    const visitIdForDraft = !visitRecord.isPatientOnly && visitRecord.id ? String(visitRecord.id) : null
    if (visitIdForDraft) {
      patientService
        .getConversionDraft(visitIdForDraft)
        .then((res) => {
          if (cancelled) return
          const saved = res?.data
          if (saved && saved.draft && typeof saved.draft === 'object') {
            const restoredForm = { ...initialForm, ...saved.draft }
            const restoredStep = Math.min(
              Math.max(0, Number(saved.step_index) || 0),
              CONVERSION_STEPS.length - 1
            )
            if (restoredForm.state && restoredForm.city && restoredForm.pincode) {
              skipNextForwardLookupRef.current = true
              skipNextReverseLookupRef.current = true
            }
            setForm((prev) => ({ ...restoredForm, patient_id: prev.patient_id || restoredForm.patient_id || '' }))
            setActiveStep(restoredStep)
            if (restoredStep > 0) setMaxCompletedStep(restoredStep - 1)
            lastSavedSnapshotRef.current = JSON.stringify({ step_index: restoredStep, draft: restoredForm })
            setDraftStatus('restored')
          } else {
            lastSavedSnapshotRef.current = JSON.stringify({ step_index: 0, draft: initialForm })
          }
        })
        .catch(() => {
          lastSavedSnapshotRef.current = JSON.stringify({ step_index: 0, draft: initialForm })
        })
        .finally(() => {
          if (!cancelled) {
            draftLoadedForVisitRef.current = visitIdForDraft
          }
        })
    }

    setLoadingId(true)
    workspaceService
      .getNextPatientId()
      .then((res) => {
        if (cancelled) return
        const nextId = res?.data?.patient_id || ''
        if (nextId) {
          setForm((prev) => ({ ...prev, patient_id: nextId }))
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingId(false)
      })

    return () => {
      cancelled = true
    }
  }, [open, visitRecord])

  // Auto-save draft to backend when form or activeStep changes
  // Scenario A: Forward PIN code lookup (Pincode -> State, City, Taluk, Area)
  useEffect(() => {
    if (!open || !visitRecord) return undefined
    if (skipNextForwardLookupRef.current) {
      skipNextForwardLookupRef.current = false
      return undefined
    }
    const formatCheck = validatePostalCodeFormat(form.pincode, 'India')
    if (!formatCheck.supported || !formatCheck.valid) {
      setPinLookupStatus('')
      setPinLookupMessage('')
      return undefined
    }

    const reqSeq = ++forwardLookupSeqRef.current
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setPinLookupStatus('loading')
      setPinLookupMessage('')
      setMultiplePincodes([])
      try {
        const result = await lookupPostalCode({
          postalCode: form.pincode,
          country: 'India',
          signal: controller.signal,
        })
        if (controller.signal.aborted || reqSeq !== forwardLookupSeqRef.current) return

        if (result.status === 'not_found' || result.status === 'invalid_format') {
          setPinLookupStatus('not_found')
          setPinLookupMessage('Invalid or unavailable PIN code — please check or enter address manually')
          return
        }
        if (result.status === 'error') {
          setPinLookupStatus('error')
          setPinLookupMessage('Unable to fetch PIN code details — please enter address manually')
          return
        }

        const autoFilled = autoFilledAddressRef.current
        skipNextReverseLookupRef.current = true
        setForm((prev) => {
          const next = { ...prev }
          if (result.data.state) {
            const matchedState =
              findMatchingOption(getStatesForCountry('India'), result.data.state) || result.data.state
            next.state = matchedState
            autoFilled.state = true
          }
          if (result.data.district) {
            const cityOptions = getCitiesForState(next.state || prev.state, 'India')
            next.city =
              findMatchingOption(cityOptions, result.data.district) || result.data.district
            autoFilled.city = true
          }
          next.taluk = result.data.taluk || ''
          autoFilled.taluk = Boolean(result.data.taluk)
          if (result.data.area && (!prev.address_line_2 || autoFilled.address_line_2)) {
            next.address_line_2 = result.data.area
            autoFilled.address_line_2 = true
          }
          return next
        })
        setErrors((prev) => {
          const next = { ...prev }
          delete next.state
          delete next.city
          delete next.pincode
          return next
        })
        setPinLookupStatus('found')
        setPinLookupMessage('✓ Address details auto-filled')
      } catch (err) {
        if (err?.name === 'AbortError') return
        setPinLookupStatus('error')
        setPinLookupMessage('Unable to fetch PIN code details — please enter address manually')
      }
    }, 350)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, visitRecord, form.pincode])

  // Scenario B: Reverse lookup (State + City + Taluk -> Pincode)
  useEffect(() => {
    if (!open || !visitRecord) return undefined
    if (skipNextReverseLookupRef.current) {
      skipNextReverseLookupRef.current = false
      return undefined
    }
    if (!form.state || (!form.city && !form.taluk)) return undefined
    const currentPin = String(form.pincode || '').trim()
    if (currentPin && !autoFilledAddressRef.current.pincode) return undefined

    const reqSeq = ++reverseLookupSeqRef.current
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setPinLookupStatus('loading')
      setPinLookupMessage('')
      setMultiplePincodes([])
      try {
        const res = await lookupPostalCodesByLocation({
          state: form.state,
          district: form.city,
          taluk: form.taluk,
          signal: controller.signal,
        })
        if (controller.signal.aborted || reqSeq !== reverseLookupSeqRef.current) return

        if (res.status === 'unique' && res.pincode) {
          skipNextForwardLookupRef.current = true
          autoFilledAddressRef.current.pincode = true
          setForm((prev) => ({ ...prev, pincode: res.pincode }))
          setErrors((prev) => {
            const next = { ...prev }
            delete next.pincode
            return next
          })
          setPinLookupStatus('found')
          setPinLookupMessage('✓ PIN code auto-detected')
        } else if (res.status === 'multiple' && res.pincodes.length > 1) {
          setMultiplePincodes(res.pincodes)
          setPinLookupStatus('multiple')
          setPinLookupMessage('Multiple PIN codes match this location — please select one:')
        } else {
          setPinLookupStatus('')
          setPinLookupMessage('')
        }
      } catch (err) {
        if (err?.name === 'AbortError') return
        setPinLookupStatus('')
        setPinLookupMessage('')
      }
    }, 450)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, visitRecord, form.state, form.city, form.taluk, form.pincode])

  useEffect(() => {
    if (!open || !visitRecord || visitRecord.isPatientOnly || !visitRecord.id || saving) return
    const visitIdStr = String(visitRecord.id)
    if (draftLoadedForVisitRef.current !== visitIdStr) return

    const snapshotObj = { step_index: activeStep, draft: form }
    const snapshotStr = JSON.stringify(snapshotObj)
    if (snapshotStr === lastSavedSnapshotRef.current) return

    const timer = setTimeout(() => {
      setDraftStatus('saving')
      patientService
        .saveConversionDraft(visitIdStr, {
          step_index: activeStep,
          patient_id: visitRecord.patient_id,
          draft: form,
        })
        .then(() => {
          lastSavedSnapshotRef.current = snapshotStr
          setDraftStatus('saved')
        })
        .catch(() => {})
    }, 450)

    return () => clearTimeout(timer)
  }, [open, visitRecord, form, activeStep, saving])

  // Scenario A: Forward PIN code lookup (Pincode -> State, City, Taluk, Area)
  useEffect(() => {
    if (!open || !visitRecord) return undefined
    if (skipNextForwardLookupRef.current) {
      skipNextForwardLookupRef.current = false
      return undefined
    }
    const formatCheck = validatePostalCodeFormat(form.pincode, 'India')
    if (!formatCheck.supported || !formatCheck.valid) {
      setPinLookupStatus('')
      setPinLookupMessage('')
      return undefined
    }

    const reqSeq = ++forwardLookupSeqRef.current
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setPinLookupStatus('loading')
      setPinLookupMessage('')
      setMultiplePincodes([])
      try {
        const result = await lookupPostalCode({
          postalCode: form.pincode,
          country: 'India',
          signal: controller.signal,
        })
        if (controller.signal.aborted || reqSeq !== forwardLookupSeqRef.current) return

        if (result.status === 'not_found' || result.status === 'invalid_format') {
          setPinLookupStatus('not_found')
          setPinLookupMessage('Invalid or unavailable PIN code — please check or enter address manually')
          return
        }
        if (result.status === 'error') {
          setPinLookupStatus('error')
          setPinLookupMessage('Unable to fetch PIN code details — please enter address manually')
          return
        }

        const autoFilled = autoFilledAddressRef.current
        skipNextReverseLookupRef.current = true
        setForm((prev) => {
          const next = { ...prev }
          if (result.data.state) {
            const matchedState =
              findMatchingOption(getStatesForCountry('India'), result.data.state) || result.data.state
            next.state = matchedState
            autoFilled.state = true
          }
          if (result.data.district) {
            const cityOptions = getCitiesForState(next.state || prev.state, 'India')
            next.city =
              findMatchingOption(cityOptions, result.data.district) || result.data.district
            autoFilled.city = true
          }
          next.taluk = result.data.taluk || ''
          autoFilled.taluk = Boolean(result.data.taluk)
          if (result.data.area && (!prev.address_line_2 || autoFilled.address_line_2)) {
            next.address_line_2 = result.data.area
            autoFilled.address_line_2 = true
          }
          return next
        })
        setErrors((prev) => {
          const next = { ...prev }
          delete next.state
          delete next.city
          delete next.pincode
          return next
        })
        setPinLookupStatus('found')
        setPinLookupMessage('✓ Address details auto-filled')
      } catch (err) {
        if (err?.name === 'AbortError') return
        setPinLookupStatus('error')
        setPinLookupMessage('Unable to fetch PIN code details — please enter address manually')
      }
    }, 350)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, visitRecord, form.pincode])

  // Scenario B: Reverse lookup (State + City + Taluk -> Pincode)
  useEffect(() => {
    if (!open || !visitRecord) return undefined
    if (skipNextReverseLookupRef.current) {
      skipNextReverseLookupRef.current = false
      return undefined
    }
    if (!form.state || (!form.city && !form.taluk)) return undefined
    const currentPin = String(form.pincode || '').trim()
    if (currentPin && !autoFilledAddressRef.current.pincode) return undefined

    const reqSeq = ++reverseLookupSeqRef.current
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setPinLookupStatus('loading')
      setPinLookupMessage('')
      setMultiplePincodes([])
      try {
        const res = await lookupPostalCodesByLocation({
          state: form.state,
          district: form.city,
          taluk: form.taluk,
          signal: controller.signal,
        })
        if (controller.signal.aborted || reqSeq !== reverseLookupSeqRef.current) return

        if (res.status === 'unique' && res.pincode) {
          skipNextForwardLookupRef.current = true
          autoFilledAddressRef.current.pincode = true
          setForm((prev) => ({ ...prev, pincode: res.pincode }))
          setErrors((prev) => {
            const next = { ...prev }
            delete next.pincode
            return next
          })
          setPinLookupStatus('found')
          setPinLookupMessage('✓ PIN code auto-detected')
        } else if (res.status === 'multiple' && res.pincodes.length > 1) {
          setMultiplePincodes(res.pincodes)
          setPinLookupStatus('multiple')
          setPinLookupMessage('Multiple PIN codes match this location — please select one:')
        } else {
          setPinLookupStatus('')
          setPinLookupMessage('')
        }
      } catch (err) {
        if (err?.name === 'AbortError') return
        setPinLookupStatus('')
        setPinLookupMessage('')
      }
    }, 450)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, visitRecord, form.state, form.city, form.taluk, form.pincode])

  useEffect(() => {
    if (!open || isPage) return
    const handleKey = (e) => {
      if (e.key === 'Escape' && !saving) onClose?.()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, isPage, saving, onClose])

  const dobAgeInfo = useMemo(() => computeAgeFromDob(form.dob), [form.dob])

  if (!open || !visitRecord) return null

  const updateField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
  }

  const getPhoneInputProps = (field, inputRef, placeholder) => ({
    ref: inputRef,
    type: 'tel',
    inputMode: 'numeric',
    maxLength: 11,
    placeholder,
    value: formatContactFiveFive(form[field]),
    onChange: (e) => {
      const nextDigits = normalizeLocalIndianPhone(e.target.value).slice(0, 10)
      updateField(field, nextDigits)
    },
    className: 'h-full w-full bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none',
  })

  const validateStep = (stepIdx) => {
    const nextErrors = {}
    if (stepIdx === 0) {
      if (!form.salutation) nextErrors.salutation = 'Salutation is required'
      if (!String(form.first_name || '').trim()) nextErrors.first_name = 'First name is required'
      if (!String(form.last_name || '').trim()) nextErrors.last_name = 'Last name is required'
      if (!form.gender) nextErrors.gender = 'Gender is required'
      if (!form.dob) nextErrors.dob = 'Date of birth is required'
    } else if (stepIdx === 1) {
      const phoneDigits = normalizeLocalIndianPhone(form.mobile).slice(0, 10)
      if (!/^\d{10}$/.test(phoneDigits)) {
        nextErrors.mobile = 'Please enter a valid 10-digit mobile number.'
      }
      if (form.phone2) {
        const altDigits = normalizeLocalIndianPhone(form.phone2).slice(0, 10)
        if (!/^\d{10}$/.test(altDigits)) {
          nextErrors.phone2 = 'Please enter a valid 10-digit alternate mobile number.'
        }
      }
      if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
        nextErrors.email = 'Enter a valid email address'
      }
      if (!String(form.street || '').trim()) nextErrors.street = 'Address Line 1 is required'
      if (!String(form.city || '').trim()) nextErrors.city = 'City is required'
      if (!form.state) nextErrors.state = 'State is required'
      if (!/^\d{6}$/.test(String(form.pincode || '').trim())) {
        nextErrors.pincode = 'Enter a valid 6-digit pincode'
      }
      if (form.relationship_contact_number) {
        const relDigits = normalizeLocalIndianPhone(form.relationship_contact_number).slice(0, 10)
        if (!/^\d{10}$/.test(relDigits)) {
          nextErrors.relationship_contact_number = 'Please enter a valid 10-digit contact number.'
        }
      }
      if (form.emergency_contact_phone) {
        const emgDigits = normalizeLocalIndianPhone(form.emergency_contact_phone).slice(0, 10)
        if (!/^\d{10}$/.test(emgDigits)) {
          nextErrors.emergency_contact_phone = 'Please enter a valid 10-digit emergency number.'
        }
      }
    } else if (stepIdx === 4 && !isPage) {
      Object.assign(nextErrors, validateBillingInsurance(form))
    }
    setErrors((prev) => {
      const merged = { ...prev }
      const stepFields =
        stepIdx === 0
          ? ['salutation', 'first_name', 'last_name', 'gender', 'dob']
          : stepIdx === 1
            ? ['mobile', 'phone2', 'email', 'street', 'city', 'state', 'pincode', 'relationship_contact_number', 'emergency_contact_phone']
            : ['total_fee', 'final_fee', 'insurance_provider', 'policy_number', 'policy_start_date', 'policy_expiry_date']
      stepFields.forEach((f) => delete merged[f])
      return { ...merged, ...nextErrors }
    })
    return Object.keys(nextErrors).length === 0
  }

  const validateAll = () => {
    const nextErrors = {}
    if (!form.salutation) nextErrors.salutation = 'Salutation is required'
    if (!String(form.first_name || '').trim()) nextErrors.first_name = 'First name is required'
    if (!String(form.last_name || '').trim()) nextErrors.last_name = 'Last name is required'
    if (!form.gender) nextErrors.gender = 'Gender is required'
    if (!form.dob) nextErrors.dob = 'Date of birth is required'

    const phoneDigits = normalizeLocalIndianPhone(form.mobile).slice(0, 10)
    if (!/^\d{10}$/.test(phoneDigits)) {
      nextErrors.mobile = 'Please enter a valid 10-digit mobile number.'
    }
    if (form.phone2) {
      const altDigits = normalizeLocalIndianPhone(form.phone2).slice(0, 10)
      if (!/^\d{10}$/.test(altDigits)) {
        nextErrors.phone2 = 'Please enter a valid 10-digit alternate mobile number.'
      }
    }
    if (form.relationship_contact_number) {
      const relDigits = normalizeLocalIndianPhone(form.relationship_contact_number).slice(0, 10)
      if (!/^\d{10}$/.test(relDigits)) {
        nextErrors.relationship_contact_number = 'Please enter a valid 10-digit contact number.'
      }
    }
    if (form.emergency_contact_phone) {
      const emgDigits = normalizeLocalIndianPhone(form.emergency_contact_phone).slice(0, 10)
      if (!/^\d{10}$/.test(emgDigits)) {
        nextErrors.emergency_contact_phone = 'Please enter a valid 10-digit emergency number.'
      }
    }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      nextErrors.email = 'Enter a valid email address'
    }

    if (!String(form.street || '').trim()) nextErrors.street = 'Address Line 1 is required'
    if (!String(form.city || '').trim()) nextErrors.city = 'City is required'
    if (!form.state) nextErrors.state = 'State is required'
    if (!/^\d{6}$/.test(String(form.pincode || '').trim())) {
      nextErrors.pincode = 'Enter a valid 6-digit pincode'
    }

    if (!isPage) {
      Object.assign(nextErrors, validateBillingInsurance(form))
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0 && isPage) {
      if (nextErrors.salutation || nextErrors.first_name || nextErrors.last_name || nextErrors.gender || nextErrors.dob) {
        setActiveStep(0)
      } else if (
        nextErrors.mobile ||
        nextErrors.phone2 ||
        nextErrors.email ||
        nextErrors.street ||
        nextErrors.city ||
        nextErrors.state ||
        nextErrors.pincode ||
        nextErrors.relationship_contact_number ||
        nextErrors.emergency_contact_phone
      ) {
        setActiveStep(1)
      } else {
        setActiveStep(4)
      }
    }
    return Object.keys(nextErrors).length === 0
  }

  const handleNextStep = () => {
    if (!validateStep(activeStep)) return
    setMaxCompletedStep((prev) => Math.max(prev, activeStep))
    setActiveStep((prev) => Math.min(prev + 1, CONVERSION_STEPS.length - 1))
  }

  const handlePrevStep = () => {
    setActiveStep((prev) => Math.max(prev - 1, 0))
  }

  const proceedWithPayload = async (targetPid, payload) => {
    if (onBeforeConvert && !visitRecord.isPatientOnly) {
      onBeforeConvert({
        targetPatientId: targetPid,
        payload,
        previewPatient: {
          ...(visitRecord.patient || {}),
          ...payload,
          id: targetPid,
          registration_date: visitRecord.patient?.registration_date || new Date().toISOString(),
        },
      })
      submittingRef.current = false
      setSaving(false)
      return
    }

    const res = await patientService.convertToPatientVisit(targetPid, payload)
    onConverted?.(res?.data || null)
    onClose?.()
  }

  const handleSave = async (bypassDuplicateCheck = false) => {
    if (submittingRef.current || saving) return
    setSubmitError('')
    if (!validateAll()) return

    submittingRef.current = true
    setSaving(true)
    try {
      const targetPid = visitRecord.patient?.id || visitRecord.patient_id
      const computedAge = dobAgeInfo.age !== '' ? dobAgeInfo.age : form.age !== '' ? Number(form.age) : null
      const computedAgeUnit = dobAgeInfo.age !== '' ? dobAgeInfo.unit : form.age_unit || 'Years'
      const policyValidityStr =
        form.policy_start_date && form.policy_expiry_date
          ? `${form.policy_start_date} to ${form.policy_expiry_date}`
          : form.policy_start_date || form.policy_expiry_date || ''

      const payload = {
        patient_id: form.patient_id || undefined,
        salutation: form.salutation,
        first_name: capitalizeFirstChar(String(form.first_name || '').trim()),
        last_name: capitalizeFirstChar(String(form.last_name || '').trim()),
        gender: form.gender,
        dob: form.dob,
        age: computedAge,
        age_unit: computedAgeUnit,
        blood_group: form.blood_group,
        marital_status: form.marital_status,
        ethnic_origin: form.ethnic_origin,
        occupation: String(form.occupation || '').trim(),
        emergency_contact_relation: form.emergency_contact_relation,
        relationship_contact_number: formatIndianPhoneForStorage(form.relationship_contact_number),
        emergency_contact_phone: formatIndianPhoneForStorage(form.emergency_contact_phone),
        mobile: formatIndianPhoneForStorage(form.mobile),
        phone1: formatIndianPhoneForStorage(form.mobile),
        phone2: formatIndianPhoneForStorage(form.phone2),
        email: String(form.email || '').trim(),
        street: String(form.street || '').trim(),
        address: String(form.street || '').trim(),
        address_line_2: String(form.address_line_2 || '').trim(),
        area: String(form.address_line_2 || '').trim(),
        taluk: String(form.taluk || '').trim(),
        city: String(form.city || '').trim(),
        district_city: String(form.city || '').trim(),
        state: form.state,
        pincode: String(form.pincode || '').trim(),
        zip_code: String(form.pincode || '').trim(),
        country: 'India',
        allergies: String(form.allergies || '').trim(),
        current_medicines: String(form.current_medicines || '').trim(),
        chronic_conditions: String(form.chronic_conditions || '').trim(),
        notes: String(form.notes || '').trim(),
        family_doctor: form.referral_doctor || 'Self',
        referred_by: form.referral_doctor || 'Self',
        consultant_doctor: form.consultant_doctor || '',
        visit_notes: String(form.consultation_notes || '').trim(),
        insurance_provider: String(form.insurance_provider || '').trim(),
        policy_number: String(form.policy_number || '').trim(),
        policy_start_date: form.policy_start_date,
        policy_expiry_date: form.policy_expiry_date,
        policy_validity: policyValidityStr,
        visit_id: !visitRecord.isPatientOnly ? visitRecord.id : undefined,
        total_fee: form.total_fee !== '' ? Number(form.total_fee) : null,
        final_fee: form.final_fee !== '' ? Number(form.final_fee) : null,
        payment_method: form.payment_method,
        invoice_number: String(form.invoice_number || '').trim(),
        role: currentUser?.role,
        performed_by: currentUser?.name,
      }

      if (!bypassDuplicateCheck) {
        try {
          const allRes = await patientService.getPatients()
          const matches = findDuplicatePatients(allRes?.data || [], payload, targetPid)
          if (matches.length > 0) {
            setDuplicateWarningMatches(matches)
            setPendingSavePayload({ targetPid, payload })
            submittingRef.current = false
            setSaving(false)
            return
          }
        } catch {
          // Proceed if lookup fails
        }
      }

      await proceedWithPayload(targetPid, payload)
    } catch (err) {
      setSubmitError(err?.response?.data?.detail || err?.message || 'Unable to convert patient record')
    } finally {
      submittingRef.current = false
      setSaving(false)
    }
  }

  const showStep = (stepIdx) => !isPage || activeStep === stepIdx
  const isFinalStep = !isPage || activeStep === CONVERSION_STEPS.length - 1

  const cardContent = (
    <div
      className={
        isPage
          ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]'
          : 'flex h-[90vh] max-h-[820px] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl'
      }
    >
      {/* Fixed Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e9f3f0] text-[#1f6b58] border border-[#d4e5df]">
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            {isPage ? (
              <h1 id="convert-to-patient-modal-title" className="text-base font-bold text-slate-900">
                {!visitRecord.isPatientOnly ? 'Convert to Patient & Visit' : 'Convert to Patient'}
              </h1>
            ) : (
              <h2 id="convert-to-patient-modal-title" className="text-base font-bold text-slate-900">
                {!visitRecord.isPatientOnly ? 'Convert to Patient & Visit' : 'Convert to Patient'}
              </h2>
            )}
            <p className="text-xs text-slate-500">
              Complete patient registration details while preserving appointment A.No{' '}
              <strong>{visitRecord.s_no ?? visitRecord.id}</strong>.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {draftStatus && (
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                draftStatus === 'saving'
                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700'
              }`}
            >
              {draftStatus === 'saving'
                ? 'Saving draft…'
                : draftStatus === 'restored'
                  ? 'Draft restored'
                  : 'Draft saved'}
            </span>
          )}
          {isPage ? (
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Appointments</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        )}
        </div>
      </div>

      {/* Horizontal 5-Step Stepper (Full-Page Mode) */}
      {isPage && (
        <nav
          aria-label="Registration steps"
          className="shrink-0 border-b border-slate-200 bg-slate-50/50 px-4 py-2.5 sm:px-5 overflow-x-auto no-scrollbar"
        >
          <ol className="flex items-center justify-between gap-2 min-w-[680px]">
            {CONVERSION_STEPS.map((step, idx) => {
              const Icon = step.icon
              const isCurrent = idx === activeStep
              const isCompleted = idx <= maxCompletedStep && !isCurrent
              const canJump = idx <= maxCompletedStep || idx < activeStep
              return (
                <li key={step.key} className="flex flex-1 items-center gap-2 min-w-0">
                  <button
                    type="button"
                    disabled={!canJump && !isCurrent}
                    onClick={() => {
                      if (canJump) setActiveStep(idx)
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition ${
                      isCurrent
                        ? 'bg-[#e9f3f0] border border-[#0b7a53]/40 text-[#0b7a53] shadow-2xs cursor-default'
                        : isCompleted
                          ? 'bg-white border border-emerald-200 text-slate-800 hover:bg-emerald-50/60 cursor-pointer'
                          : canJump
                            ? 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer'
                            : 'bg-white/60 border border-slate-200/70 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                        isCurrent
                          ? 'bg-[#0b7a53] text-white'
                          : isCompleted
                            ? 'bg-emerald-100 text-[#0b7a53]'
                            : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {isCompleted ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Icon className={`h-3.5 w-3.5 shrink-0 ${isCurrent || isCompleted ? 'text-[#1f6b58]' : 'text-slate-400'}`} />
                        <span className="truncate text-xs font-semibold">{step.label}</span>
                      </div>
                    </div>
                  </button>
                  {idx < CONVERSION_STEPS.length - 1 && (
                    <div
                      className={`h-0.5 w-3 shrink-0 rounded-full ${
                        idx < activeStep || idx <= maxCompletedStep ? 'bg-[#0b7a53]/40' : 'bg-slate-200'
                      }`}
                    />
                  )}
                </li>
              )
            })}
          </ol>
        </nav>
      )}

      {/* Scrollable Form Content */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 bg-white">
        {submitError && (
          <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Step 1: Patient Information */}
        {showStep(0) && (
          <div className="space-y-3.5">
            <SectionHeader icon={User} title="Patient Information" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <FormField label="Patient ID">
                <input
                  type="text"
                  readOnly
                  value={loadingId ? 'Generating…' : form.patient_id || ''}
                  className={`${readOnlyInputClass} font-bold text-[#1f6b58] bg-[#e9f3f0]/60 border-[#cde3db]`}
                />
              </FormField>

              <FormField label="Salutation" required error={errors.salutation}>
                <CustomSelect
                  value={form.salutation}
                  error={errors.salutation}
                  onChange={(e) => {
                    const nextSal = e.target.value
                    updateField('salutation', nextSal)
                    const mappedGender = SALUTATION_GENDER_MAP[nextSal]
                    if (mappedGender) updateField('gender', mappedGender)
                  }}
                  className={inputClass(errors.salutation)}
                >
                  <option value="">Select Salutation</option>
                  {SALUTATIONS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </CustomSelect>
              </FormField>

              <FormField label="First Name" required error={errors.first_name}>
                <input
                  type="text"
                  placeholder="Enter first name"
                  value={form.first_name || ''}
                  onChange={(e) => updateField('first_name', capitalizeFirstChar(e.target.value))}
                  className={inputClass(errors.first_name)}
                />
              </FormField>

              <FormField label="Last Name" required error={errors.last_name}>
                <input
                  type="text"
                  placeholder="Enter last name"
                  value={form.last_name || ''}
                  onChange={(e) => updateField('last_name', capitalizeFirstChar(e.target.value))}
                  className={inputClass(errors.last_name)}
                />
              </FormField>

              <FormField label="Gender" required error={errors.gender}>
                <CustomSelect
                  value={form.gender}
                  error={errors.gender}
                  onChange={(e) => updateField('gender', e.target.value)}
                  className={inputClass(errors.gender)}
                >
                  <option value="">Select gender</option>
                  {GENDERS.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </CustomSelect>
              </FormField>

              <FormField label="Date of Birth" required error={errors.dob}>
                <CustomDatePicker
                  max={getISTTodayDateStr()}
                  value={form.dob}
                  error={errors.dob}
                  onChange={(e) => updateField('dob', e.target.value)}
                  className={inputClass(errors.dob)}
                />
              </FormField>

              <FormField label="Age">
                <input
                  type="text"
                  readOnly
                  placeholder="Auto"
                  value={
                    dobAgeInfo.age !== ''
                      ? `${dobAgeInfo.age} ${dobAgeInfo.unit}`
                      : form.age
                        ? `${form.age} ${form.age_unit || 'Years'}`
                        : ''
                  }
                  className={readOnlyInputClass}
                />
              </FormField>

              <FormField label="Blood Group">
                <CustomSelect
                  value={form.blood_group}
                  onChange={(e) => updateField('blood_group', e.target.value)}
                  className={inputClass()}
                >
                  <option value="">Select blood group</option>
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg} value={bg}>{bg}</option>
                  ))}
                </CustomSelect>
              </FormField>

              {isPage && (
                <>
                  <FormField label="Marital Status">
                    <CustomSelect
                      value={form.marital_status}
                      onChange={(e) => updateField('marital_status', e.target.value)}
                      className={inputClass()}
                    >
                      <option value="">Select</option>
                      {MARITAL_STATUSES.map((ms) => (
                        <option key={ms} value={ms}>{ms}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="Ethnic Origin">
                    <CustomSelect
                      value={form.ethnic_origin}
                      onChange={(e) => updateField('ethnic_origin', e.target.value)}
                      className={inputClass()}
                    >
                      {ETHNIC_ORIGINS.map((eo) => (
                        <option key={eo} value={eo}>{eo}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="Occupation">
                    <input
                      type="text"
                      placeholder="Enter occupation"
                      value={form.occupation || ''}
                      onChange={(e) => updateField('occupation', e.target.value)}
                      className={inputClass()}
                    />
                  </FormField>
                </>
              )}
            </div>
          </div>
        )}

        {/* Step 2: Contact & Address */}
        {showStep(1) && (
          <div className="space-y-3.5">
            <SectionHeader icon={Phone} title="Contact & Address" />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <FormField label="Phone Number" required error={errors.mobile}>
                <div className={phoneWrapperClass(errors.mobile)}>
                  <span className="flex h-full items-center border-r border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-600 select-none">
                    +91
                  </span>
                  <input {...getPhoneInputProps('mobile', contactInputRef, '98765 43210')} />
                </div>
              </FormField>

              <FormField label="Alternate Number" error={errors.phone2}>
                <div className={phoneWrapperClass(errors.phone2)}>
                  <span className="flex h-full items-center border-r border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-600 select-none">
                    +91
                  </span>
                  <input {...getPhoneInputProps('phone2', altInputRef, 'Optional')} />
                </div>
              </FormField>

              <FormField label="Email" error={errors.email}>
                <input
                  type="email"
                  placeholder="name@example.com"
                  value={form.email || ''}
                  onChange={(e) => updateField('email', e.target.value)}
                  className={inputClass(errors.email)}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <FormField label="Address Line 1" required error={errors.street}>
                <input
                  type="text"
                  placeholder="House / Flat No., Building, Street"
                  value={form.street || ''}
                  onChange={(e) => updateField('street', e.target.value)}
                  className={inputClass(errors.street)}
                />
              </FormField>

              <FormField label="Address Line 2">
                <input
                  type="text"
                  placeholder="Area, Landmark (optional)"
                  value={form.address_line_2 || ''}
                  onChange={(e) => updateField('address_line_2', e.target.value)}
                  className={inputClass()}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <FormField label="State" required error={errors.state}>
                <CustomSelect
                  searchable
                  searchPlaceholder="Search state (e.g. Tamil Nadu, TN)..."
                  emptyMessage="No matching state found"
                  value={form.state}
                  error={errors.state}
                  options={INDIAN_STATE_OPTIONS}
                  onChange={(e) => {
                    const nextState = e.target.value
                    autoFilledAddressRef.current.state = false
                    autoFilledAddressRef.current.city = false
                    autoFilledAddressRef.current.taluk = false
                    autoFilledAddressRef.current.pincode = false
                    setMultiplePincodes([])
                    setPinLookupStatus('')
                    setPinLookupMessage('')
                    setForm((prev) => ({ ...prev, state: nextState, city: '', taluk: '', pincode: '' }))
                    if (errors.state) {
                      setErrors((prev) => {
                        const next = { ...prev }
                        delete next.state
                        return next
                      })
                    }
                  }}
                  className={inputClass(errors.state)}
                />
              </FormField>

              {(() => {
                const stateCities = form.state ? getCitiesForState(form.state, 'India') : []
                const currentCity = String(form.city || '').trim()
                const hasCurrentInList = currentCity && stateCities.some((c) => c.toLowerCase() === currentCity.toLowerCase())
                const cityList = hasCurrentInList || !currentCity ? stateCities : [currentCity, ...stateCities]
                const cityOptions = [
                  { value: '', label: form.state ? 'Select city' : 'Select state first' },
                  ...cityList.map((c) => ({ value: c, label: c })),
                ]
                return (
                  <FormField label="City" required error={errors.city}>
                    {cityList.length > 0 ? (
                      <CustomSelect
                        searchable
                        searchPlaceholder="Search city..."
                        emptyMessage="No matching city found"
                        value={form.city || ''}
                        error={errors.city}
                        options={cityOptions}
                        onChange={(e) => {
                          autoFilledAddressRef.current.city = false
                          autoFilledAddressRef.current.taluk = false
                          autoFilledAddressRef.current.pincode = false
                          setMultiplePincodes([])
                          setPinLookupStatus('')
                          setPinLookupMessage('')
                          setForm((prev) => ({ ...prev, city: e.target.value, taluk: '', pincode: '' }))
                          if (errors.city) {
                            setErrors((prev) => {
                              const next = { ...prev }
                              delete next.city
                              return next
                            })
                          }
                        }}
                        className={inputClass(errors.city)}
                      />
                    ) : (
                      <input
                        type="text"
                        placeholder={form.state ? 'Enter city' : 'Select state first'}
                        value={form.city || ''}
                        onChange={(e) => {
                          autoFilledAddressRef.current.city = false
                          autoFilledAddressRef.current.taluk = false
                          autoFilledAddressRef.current.pincode = false
                          setMultiplePincodes([])
                          setPinLookupStatus('')
                          setPinLookupMessage('')
                          setForm((prev) => ({ ...prev, city: e.target.value, taluk: '', pincode: '' }))
                        }}
                        className={inputClass(errors.city)}
                      />
                    )}
                  </FormField>
                )
              })()}

              <FormField label="Taluk">
                <input
                  type="text"
                  placeholder="Auto-filled by pincode"
                  value={form.taluk || ''}
                  onChange={(e) => {
                    autoFilledAddressRef.current.taluk = false
                    autoFilledAddressRef.current.pincode = false
                    setMultiplePincodes([])
                    updateField('taluk', e.target.value)
                  }}
                  className={inputClass()}
                />
              </FormField>

              <FormField label="Pincode" required error={errors.pincode}>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-digit pincode"
                  value={form.pincode || ''}
                  onChange={(e) => {
                    autoFilledAddressRef.current.pincode = false
                    setMultiplePincodes([])
                    updateField('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))
                  }}
                  className={inputClass(errors.pincode)}
                />
                {pinLookupStatus === 'loading' && (
                  <p className="mt-1 text-[11px] text-slate-500 font-medium">Looking up PIN code…</p>
                )}
                {pinLookupStatus === 'found' && pinLookupMessage && (
                  <p className="mt-1 text-[11px] text-teal-600 font-medium">{pinLookupMessage}</p>
                )}
                {pinLookupStatus === 'not_found' && pinLookupMessage && (
                  <p className="mt-1 text-[11px] text-red-600 font-medium">{pinLookupMessage}</p>
                )}
                {pinLookupStatus === 'error' && pinLookupMessage && (
                  <p className="mt-1 text-[11px] text-slate-500 font-medium">{pinLookupMessage}</p>
                )}
                {pinLookupStatus === 'multiple' && pinLookupMessage && (
                  <div className="mt-1.5 space-y-1">
                    <p className="text-[11px] text-amber-700 font-medium">{pinLookupMessage}</p>
                    <div className="flex flex-wrap gap-1">
                      {multiplePincodes.map((pin) => (
                        <button
                          key={pin}
                          type="button"
                          onClick={() => {
                            skipNextForwardLookupRef.current = true
                            autoFilledAddressRef.current.pincode = false
                            setMultiplePincodes([])
                            setPinLookupStatus('found')
                            setPinLookupMessage('✓ PIN code selected')
                            updateField('pincode', pin)
                          }}
                          className="rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                        >
                          {pin}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </FormField>
            </div>

            {isPage && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <FormField label="Relationship">
                  <CustomSelect
                    value={form.emergency_contact_relation}
                    onChange={(e) => updateField('emergency_contact_relation', e.target.value)}
                    className={inputClass()}
                  >
                    <option value="">Select relationship</option>
                    {RELATIONSHIPS.map((rel) => (
                      <option key={rel} value={rel}>{rel}</option>
                    ))}
                  </CustomSelect>
                </FormField>

                <FormField label="Relationship Contact Number" error={errors.relationship_contact_number}>
                  <div className={phoneWrapperClass(errors.relationship_contact_number)}>
                    <span className="flex h-full items-center border-r border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-600 select-none">
                      +91
                    </span>
                    <input {...getPhoneInputProps('relationship_contact_number', relationContactInputRef, 'Optional')} />
                  </div>
                </FormField>

                <FormField label="Emergency Contact Number" error={errors.emergency_contact_phone}>
                  <div className={phoneWrapperClass(errors.emergency_contact_phone)}>
                    <span className="flex h-full items-center border-r border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-600 select-none">
                      +91
                    </span>
                    <input {...getPhoneInputProps('emergency_contact_phone', emergencyContactInputRef, 'Optional')} />
                  </div>
                </FormField>
              </div>
            )}
          </div>
        )}

        {/* Step 3: Medical Information */}
        {showStep(2) && (
          <div className="space-y-3.5">
            <SectionHeader icon={HeartPulse} title="Medical Information" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <FormField label="Allergies">
                <textarea
                  placeholder="Known drug, food, or contrast allergies"
                  value={form.allergies || ''}
                  onChange={(e) => updateField('allergies', e.target.value)}
                  className={textareaClass}
                />
              </FormField>

              <FormField label="Current Medication">
                <textarea
                  placeholder="Active medications or dosage"
                  value={form.current_medicines || ''}
                  onChange={(e) => updateField('current_medicines', e.target.value)}
                  className={textareaClass}
                />
              </FormField>

              <FormField label="Chronic Conditions">
                <textarea
                  placeholder="e.g. Hypertension, Type 2 Diabetes"
                  value={form.chronic_conditions || ''}
                  onChange={(e) => updateField('chronic_conditions', e.target.value)}
                  className={textareaClass}
                />
              </FormField>

              <FormField label="Relevant Medical History">
                <textarea
                  placeholder="Prior surgeries, cardiac history, or clinical notes"
                  value={form.notes || ''}
                  onChange={(e) => updateField('notes', e.target.value)}
                  className={textareaClass}
                />
              </FormField>
            </div>
          </div>
        )}

        {/* Step 4: Consultation Details (Page Stepper) */}
        {isPage && showStep(3) && (
          <div className="space-y-3.5">
            <SectionHeader icon={Stethoscope} title="Consultation Details" />
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3.5 items-start">
              <FormField label="Referred By" className="sm:col-span-2">
                <CustomSelect
                  value={form.referral_doctor}
                  onChange={(e) => updateField('referral_doctor', e.target.value)}
                  className={inputClass()}
                >
                  {referralOptions.map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </CustomSelect>
              </FormField>

              <FormField label="Consultation Notes" className="sm:col-span-3">
                <textarea
                  rows={1}
                  placeholder="Consultation notes or appointment remarks"
                  value={form.consultation_notes || ''}
                  onChange={(e) => updateField('consultation_notes', e.target.value)}
                  className="w-full h-9 min-h-[36px] px-3 py-2 text-xs leading-[18px] bg-white border border-slate-200 rounded-lg outline-none focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100 transition resize-none overflow-y-auto"
                />
              </FormField>
            </div>
          </div>
        )}

        {/* Step 5: Insurance (Page) / Billing & Insurance + Additional Details (Modal) */}
        {showStep(4) && (
          <div className="space-y-5">
            <BillingInsuranceFields
              form={form}
              errors={errors}
              updateField={updateField}
              inputClass={inputClass}
              showBilling={!isPage}
            />

            {!isPage && (
              <div className="space-y-3.5">
                <SectionHeader icon={ClipboardList} title="Additional Details" />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <FormField label="Marital Status">
                    <CustomSelect
                      value={form.marital_status}
                      onChange={(e) => updateField('marital_status', e.target.value)}
                      className={inputClass()}
                    >
                      <option value="">Select</option>
                      {MARITAL_STATUSES.map((ms) => (
                        <option key={ms} value={ms}>{ms}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="Ethnic Origin">
                    <CustomSelect
                      value={form.ethnic_origin}
                      onChange={(e) => updateField('ethnic_origin', e.target.value)}
                      className={inputClass()}
                    >
                      {ETHNIC_ORIGINS.map((eo) => (
                        <option key={eo} value={eo}>{eo}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="Occupation">
                    <input
                      type="text"
                      placeholder="Enter occupation"
                      value={form.occupation || ''}
                      onChange={(e) => updateField('occupation', e.target.value)}
                      className={inputClass()}
                    />
                  </FormField>

                  <FormField label="Emergency Relation">
                    <CustomSelect
                      value={form.emergency_contact_relation}
                      onChange={(e) => updateField('emergency_contact_relation', e.target.value)}
                      className={inputClass()}
                    >
                      {RELATIONSHIPS.map((rel) => (
                        <option key={rel} value={rel}>{rel}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="Referred By" className="sm:col-span-2">
                    <CustomSelect
                      value={form.referral_doctor}
                      onChange={(e) => updateField('referral_doctor', e.target.value)}
                      className={inputClass()}
                    >
                      {referralOptions.map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </CustomSelect>
                  </FormField>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Fixed Footer */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-white px-5 py-3">
        <div className="flex items-center gap-2">
          {isPage && activeStep > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={handlePrevStep}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            Cancel
          </button>
        </div>

        <div className="flex items-center gap-2">
          {!isFinalStep ? (
            <button
              type="button"
              onClick={handleNextStep}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b7a53] hover:bg-[#096444] px-5 py-2 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
            >
              <span>Next</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving || loadingId}
              onClick={() => handleSave(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b7a53] hover:bg-[#096444] disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving…' : 'Save & Create Patient'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )

  const duplicateWarningModal = duplicateWarningMatches.length > 0 && pendingSavePayload && (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Duplicate patient warning"
    >
      <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-5 py-3.5">
          <div className="flex items-center gap-2 text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
            <h3 className="text-sm font-bold">Possible Duplicate Patient</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setDuplicateWarningMatches([])
              setPendingSavePayload(null)
            }}
            className="rounded-lg p-1 text-amber-700 hover:bg-amber-100 cursor-pointer"
            aria-label="Close duplicate warning"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 space-y-3 text-xs text-slate-700">
          <p className="leading-relaxed">
            An existing registered patient matches all mandatory details (Patient ID, name, gender, DOB, mobile number, and address). Please verify before continuing.
          </p>
          <div className="space-y-1.5">
            {duplicateWarningMatches.slice(0, 3).map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[11px]"
              >
                <span className="font-semibold text-slate-900">
                  {[m.salutation, m.first_name, m.last_name].filter(Boolean).join(' ')}
                </span>
                <span className="font-mono font-semibold text-[#1f6b58]">
                  {m.patient_id || '#'}
                </span>
                <span className="text-slate-600">
                  {m.mobile || m.phone1 || '—'}
                  {m.dob ? ` · DOB: ${m.dob}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 bg-white">
          <button
            type="button"
            onClick={() => {
              setDuplicateWarningMatches([])
              setPendingSavePayload(null)
            }}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            Cancel &amp; Review
          </button>
          <button
            type="button"
            onClick={async () => {
              const saved = pendingSavePayload
              setDuplicateWarningMatches([])
              setPendingSavePayload(null)
              if (!saved) return
              submittingRef.current = true
              setSaving(true)
              try {
                await proceedWithPayload(saved.targetPid, saved.payload)
              } catch (err) {
                setSubmitError(err?.response?.data?.detail || err?.message || 'Unable to convert patient record')
              } finally {
                submittingRef.current = false
                setSaving(false)
              }
            }}
            className="rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
          >
            Proceed Anyway
          </button>
        </div>
      </div>
    </div>
  )

  if (isPage) {
    return (
      <>
        {cardContent}
        {duplicateWarningModal}
      </>
    )
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-5 backdrop-blur-[1px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="convert-to-patient-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !saving) onClose?.()
        }}
      >
        {cardContent}
      </div>
      {duplicateWarningModal}
    </>
  )
}

export default function ConvertToPatientModal(props) {
  if (!props.open) return null
  return <ConvertToPatientForm {...props} isPage={false} />
}
