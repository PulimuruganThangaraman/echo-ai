import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  FileText,
  HeartPulse,
  Info,
  MapPin,
  Phone,
  Plus,
  Save,
  Stethoscope,
  User,
  Users,
  X,
} from 'lucide-react'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { COUNTRY_STATES, formatPatientAge, getCitiesForState, getStatesForCountry } from '../data/locationData'
import { getEligibleScanTypes, suggestScanTypeFromPatient } from '../utils/scanTypeSuggestion'
import {
  findMatchingOption,
  lookupPostalCode,
  lookupPostalCodesByLocation,
  validatePostalCodeFormat,
} from '../utils/postalCodeLookup'
import {
  formatISTDateTime,
  getISTCurrentTimeStr,
  getISTTodayDateStr,
  resolveRegistrationTimestamp,
} from '../utils/dateTime'
import SearchableSelect from './SearchableSelect'
import CustomSelect from './CustomSelect'
import CustomDatePicker from './CustomDatePicker'
import CustomTimePicker, { getAvailableTimeSlots } from './CustomTimePicker'
import BillingInsuranceFields, { validateBillingInsurance } from './BillingInsuranceFields'
import { getPatientRegistrationState, PENDING_PATIENT_ID } from '../utils/patientId'

const SECTIONS = [
  { key: 'patient', label: 'Patient Information', icon: User },
  { key: 'contact', label: 'Contact Details', icon: Phone },
  { key: 'address', label: 'Address Details', icon: MapPin },
  { key: 'medical', label: 'Medical Information', icon: HeartPulse },
  { key: 'consultation', label: 'Consultation Details', icon: Stethoscope },
  { key: 'billing', label: 'Billing & Insurance', icon: FileText },
]

const SALUTATIONS = ['Mr.', 'Mrs.', 'Ms.', 'Dr.']
const SALUTATION_GENDER_MAP = {
  'Mr.': 'Male',
  'Mrs.': 'Female',
  'Ms.': 'Female',
  Miss: 'Female',
}
const GENDERS = ['Male', 'Female', 'Other']
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
const RELATIONSHIPS = ['Self', 'Father', 'Mother', 'Spouse', 'Son', 'Daughter', 'Guardian', 'Other']
const CONSULTATION_TYPES = ['Echo Scan', 'Doctor Consultation', 'Follow-up Visit']
const APPOINTMENT_CATEGORIES = ['Echo Scan', 'Doctor Consultation', 'Both']
const SCAN_TYPES = ['Adult Echo', 'Pediatric Echo', 'Fetal Echo', 'Doctor Consultation']
const ECHO_ONLY_SCAN_TYPES = ['Adult Echo', 'Pediatric Echo', 'Fetal Echo']
const INDIAN_STATES = COUNTRY_STATES.India || []

const getEnabledScanTypes = (appointmentType) => {
  if (appointmentType === 'Doctor Consultation') return ['Doctor Consultation']
  if (appointmentType === 'Both') return SCAN_TYPES
  return ECHO_ONLY_SCAN_TYPES
}

const getTodayDateStr = () => getISTTodayDateStr()
const getCurrentTimeStr = () => getISTCurrentTimeStr()
const formatNowDateTimeLabel = () => formatISTDateTime(new Date())

function normalizeLocalIndianPhone(raw) {
  if (!raw) return ''
  let str = String(raw).trim()
  if (str.startsWith('+91')) {
    str = str.slice(3).trim()
  }
  const digits = str.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2)
  }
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
  if (!dob) return { age: '', unit: 'Years', label: '' }
  const birth = new Date(dob)
  if (isNaN(birth.getTime())) return { age: '', unit: 'Years', label: '' }
  const today = new Date()
  let years = today.getFullYear() - birth.getFullYear()
  let months = today.getMonth() - birth.getMonth()
  if (today.getDate() < birth.getDate()) months -= 1
  if (months < 0) {
    years -= 1
    months += 12
  }
  if (years < 0) return { age: 0, unit: 'Months', label: '0 Months' }
  if (years === 0) {
    return { age: months, unit: 'Months', label: `${months} ${months === 1 ? 'Month' : 'Months'}` }
  }
  return { age: years, unit: 'Years', label: `${years} ${years === 1 ? 'Year' : 'Years'}` }
}

const createInitialFormState = (defaultDoctor) => ({
  // Section 1: Patient Information
  registration_date: new Date().toISOString(),
  registration_display: formatNowDateTimeLabel(),
  s_no: '',
  patient_id: '',
  salutation: '',
  first_name: '',
  last_name: '',
  gender: '',
  dob: '',
  age: '',
  blood_group: '',
  emergency_contact_relation: 'Self',
  mobile: '',
  phone2: '',
  email: '',
  street: '',
  address_line_2: '',
  taluk: '',
  city: '',
  state: '',
  pincode: '',
  // Section 2: Medical Information
  allergies: '',
  current_medicines: '',
  chronic_conditions: '',
  // Section 3: Consultation Details
  referral_doctor: 'Self',
  visit_date: getTodayDateStr(),
  consultation_type: 'Echo Scan',
  consultant_doctor: defaultDoctor,
  // Section 4: Appointment Details
  appointment_type: 'Echo Scan',
  scan_type: '',
  scan_types: [],
  appointment_date: getTodayDateStr(),
  appointment_time: getCurrentTimeStr(),
  assigned_doctor: defaultDoctor,
  notes: '',
  // Section 5: Billing & Insurance
  total_fee: '',
  final_fee: '',
  payment_method: 'Cash',
  invoice_number: '',
  insurance_provider: '',
  policy_number: '',
  policy_start_date: '',
  policy_expiry_date: '',
})

export function BookAppointmentForm({
  isPage = false,
  open = true,
  onClose,
  patients = [],
  patientOptions = [],
  initialPatientId = '',
  initialCategory = 'Scan',
  conversionVisit = null,
  pendingPatientConversion = null,
  referralOptions = ['Self'],
  consultantDoctors = [],
  currentUser,
  onOpenReferralModal,
  onBooked,
  onConverted,
}) {
  const isConversionMode = Boolean(conversionVisit)
  const defaultDoctor = consultantDoctors[0] || 'Dr. Shanthi (Pediatric Cardiologist & Fetal Specialist)'
  const [activeSectionIdx, setActiveSectionIdx] = useState(0)
  const [selectedExistingId, setSelectedExistingId] = useState('')
  const [form, setForm] = useState(() => createInitialFormState(defaultDoctor))
  const [allVisitsForSlots, setAllVisitsForSlots] = useState([])
  const [errors, setErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [saving, setSaving] = useState(false)
  const submittingRef = useRef(false)
  const submissionRequestIdRef = useRef('')
  const [successMsg, setSuccessMsg] = useState('')
  const contactInputRef = useRef(null)
  const altInputRef = useRef(null)
  const [scanTypeOpen, setScanTypeOpen] = useState(false)
  const scanTypeRef = useRef(null)
  const [outsideAttemptFeedback, setOutsideAttemptFeedback] = useState(false)
  const outsideFeedbackTimerRef = useRef(null)
  const audioCtxRef = useRef(null)
  const [pinLookupStatus, setPinLookupStatus] = useState('')
  const [pinLookupMessage, setPinLookupMessage] = useState('')
  const [multiplePincodes, setMultiplePincodes] = useState([])
  const autoFilledAddressRef = useRef({ state: false, city: false, taluk: false, address_line_2: false, pincode: false })
  const skipNextForwardLookupRef = useRef(false)
  const skipNextReverseLookupRef = useRef(false)
  const forwardLookupSeqRef = useRef(0)
  const reverseLookupSeqRef = useRef(0)

  useEffect(() => {
    return () => {
      if (outsideFeedbackTimerRef.current) {
        clearTimeout(outsideFeedbackTimerRef.current)
      }
      if (audioCtxRef.current && typeof audioCtxRef.current.close === 'function') {
        audioCtxRef.current.close().catch(() => {})
      }
    }
  }, [])

  const playSoftRejectSound = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (!AudioCtx) return
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx()
      }
      const ctx = audioCtxRef.current
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {})
      }
      const now = ctx.currentTime
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(320, now)
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.11)
      gain.gain.setValueAtTime(0.06, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.12)
    } catch {
      // Ignore audio errors when playback is blocked or unsupported
    }
  }, [])

  const triggerOutsideClickFeedback = useCallback(() => {
    playSoftRejectSound()
    if (outsideFeedbackTimerRef.current) {
      clearTimeout(outsideFeedbackTimerRef.current)
    }
    setOutsideAttemptFeedback(false)
    requestAnimationFrame(() => {
      setOutsideAttemptFeedback(true)
      outsideFeedbackTimerRef.current = setTimeout(() => {
        setOutsideAttemptFeedback(false)
      }, 380)
    })
  }, [playSoftRejectSound])

  // Reset / initialize when modal opens
  useEffect(() => {
    if (!open) return
    setActiveSectionIdx(0)
    setScanTypeOpen(false)
    setErrors({})
    setSubmitError('')
    setSuccessMsg('')
    setPinLookupStatus('')
    setPinLookupMessage('')
    setMultiplePincodes([])
    autoFilledAddressRef.current = { state: false, city: false, taluk: false, address_line_2: false, pincode: false }
    submissionRequestIdRef.current = `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`

    const base = createInitialFormState(defaultDoctor)
    if (initialCategory === 'Doctor') {
      base.consultation_type = 'Doctor Consultation'
      base.appointment_type = 'Doctor Consultation'
      base.scan_type = 'Doctor Consultation'
      base.scan_types = ['Doctor Consultation']
    }
    if (conversionVisit) {
      const rawType = conversionVisit.scan_type || conversionVisit.visit_type || conversionVisit.scanType || 'Adult Echo'
      const parsedTypes = String(rawType)
        .split(',')
        .map((s) => s.trim())
        .filter((s) => SCAN_TYPES.includes(s))
      const resolvedTypes = parsedTypes.length > 0 ? parsedTypes : ['Adult Echo']
      const hasConsult = resolvedTypes.includes('Doctor Consultation')
      const hasEcho = resolvedTypes.some((t) => t !== 'Doctor Consultation')
      base.appointment_type =
        conversionVisit.appointment_type ||
        (hasConsult && hasEcho ? 'Both' : hasConsult ? 'Doctor Consultation' : 'Echo Scan')
      base.scan_types = resolvedTypes
      base.scan_type = resolvedTypes.join(', ')
      if (conversionVisit.visit_date) {
        const dtStr = String(conversionVisit.visit_date)
        const [dPart, tPart] = dtStr.split('T')
        if (dPart && /^\d{4}-\d{2}-\d{2}$/.test(dPart)) base.appointment_date = dPart
        if (tPart && tPart.length >= 5) base.appointment_time = tPart.slice(0, 5)
      }
      base.referral_doctor = conversionVisit.referral_doctor || 'Self'
      const rawNotes = String(conversionVisit.notes || '')
      const cleanedNotes = rawNotes
        .split('|')
        .map((p) => p.trim())
        .filter((p) => p && !p.startsWith('Consultant:'))
        .join(' | ')
      base.notes = cleanedNotes
      if (conversionVisit.consultant_doctor) {
        base.assigned_doctor = conversionVisit.consultant_doctor
        base.consultant_doctor = conversionVisit.consultant_doctor
      }
      setSelectedExistingId(String(conversionVisit.patient?.id || conversionVisit.patient_id || ''))
    } else {
      setSelectedExistingId(initialPatientId ? String(initialPatientId) : '')
    }
    setForm(base)

    patientService
      .getNextVisitSerial()
      .then((res) => {
        const nextSNo = res?.data?.next_s_no
        if (nextSNo) {
          setForm((prev) => ({ ...prev, s_no: String(nextSNo) }))
        }
      })
      .catch(() => { })

    patientService
      .getAllVisits()
      .then((res) => {
        const visitsList = Array.isArray(res?.data) ? res.data : []
        setAllVisitsForSlots(visitsList)
        if (!conversionVisit && base.appointment_date) {
          const dateBooked = visitsList
            .filter((v) => {
              const status = String(v.appointment_status || '').trim().toLowerCase()
              if (status === 'cancelled' || status === 'canceled') return false
              const dtStr = String(v.visit_date || '')
              return dtStr.slice(0, 10) === base.appointment_date
            })
            .map((v) => {
              const parts = String(v.visit_date || '').split('T')
              return parts[1] ? parts[1].slice(0, 5) : ''
            })
            .filter(Boolean)
          const { all: available } = getAvailableTimeSlots({
            selectedDate: base.appointment_date,
            bookedSlots: dateBooked,
            hidePastSlots: true,
          })
          setForm((prev) => ({
            ...prev,
            appointment_time: available.length > 0 ? available[0].value : '',
          }))
        }
      })
      .catch(() => {
        setAllVisitsForSlots([])
        if (!conversionVisit && base.appointment_date) {
          const { all: available } = getAvailableTimeSlots({
            selectedDate: base.appointment_date,
            bookedSlots: [],
            hidePastSlots: true,
          })
          setForm((prev) => ({
            ...prev,
            appointment_time: available.length > 0 ? available[0].value : '',
          }))
        }
      })
  }, [open, initialPatientId, initialCategory, defaultDoctor, conversionVisit])

  // Populate form when previewing pending patient conversion data (combined Patient + Visit flow)
  useEffect(() => {
    if (!open || !pendingPatientConversion?.previewPatient) return
    const p = pendingPatientConversion.previewPatient
    const genderNormalized =
      p.gender === 'M' ? 'Male' : p.gender === 'F' ? 'Female' : p.gender || ''
    setForm((prev) => ({
      ...prev,
      patient_id: p.patient_id || PENDING_PATIENT_ID,
      registration_date: p.registration_date || prev.registration_date,
      registration_display: formatISTDateTime(resolveRegistrationTimestamp(p)) || prev.registration_display,
      salutation: p.salutation || prev.salutation,
      first_name: capitalizeFirstChar(p.first_name || prev.first_name),
      last_name: capitalizeFirstChar(p.last_name || prev.last_name),
      gender: genderNormalized || prev.gender,
      dob: p.dob || prev.dob,
      blood_group: p.blood_group || prev.blood_group,
      emergency_contact_relation: p.emergency_contact_relation || prev.emergency_contact_relation || 'Self',
      mobile: normalizeLocalIndianPhone(p.mobile || p.phone1 || prev.mobile).slice(0, 10),
      phone2: normalizeLocalIndianPhone(p.phone2 || prev.phone2).slice(0, 10),
      email: p.email || prev.email,
      street: p.street || p.address || prev.street,
      address_line_2: p.address_line_2 || p.area || prev.address_line_2,
      city: p.district_city || p.city || prev.city,
      state: p.state || prev.state,
      pincode: p.zip_code || p.pincode || prev.pincode,
      allergies: p.allergies || prev.allergies,
      current_medicines: p.current_medicines || prev.current_medicines,
      chronic_conditions: p.chronic_conditions || prev.chronic_conditions,
      referral_doctor: p.family_doctor || p.referred_by || prev.referral_doctor || 'Self',
      insurance_provider: p.insurance_provider || prev.insurance_provider,
      policy_number: p.policy_number || prev.policy_number,
      policy_start_date: p.policy_start_date || prev.policy_start_date,
      policy_expiry_date: p.policy_expiry_date || prev.policy_expiry_date,
    }))
  }, [open, pendingPatientConversion])

  const bookedSlotsForDate = useMemo(() => {
    const selected = String(form.appointment_date || '').slice(0, 10)
    if (!selected) return []
    const excludeId = conversionVisit?.id !== undefined && conversionVisit?.id !== null
      ? String(conversionVisit.id)
      : ''
    return allVisitsForSlots
      .filter((v) => {
        if (excludeId && String(v.id) === excludeId) return false
        const status = String(v.appointment_status || '').trim().toLowerCase()
        if (status === 'cancelled' || status === 'canceled') return false
        const dtStr = String(v.visit_date || '')
        return dtStr.slice(0, 10) === selected
      })
      .map((v) => {
        const parts = String(v.visit_date || '').split('T')
        return parts[1] ? parts[1].slice(0, 5) : ''
      })
      .filter(Boolean)
  }, [allVisitsForSlots, form.appointment_date, conversionVisit?.id])

  // Populate form when an existing patient is selected
  useEffect(() => {
    if (!open || !selectedExistingId || pendingPatientConversion) return
    const localMatch = patients.find((p) => String(p.id) === String(selectedExistingId))
    const applyPatient = (p) => {
      if (!p) return
      const suggestedScan = suggestScanTypeFromPatient(p) || 'Adult Echo'
      const genderNormalized =
        p.gender === 'M' ? 'Male' : p.gender === 'F' ? 'Female' : p.gender || ''
      const regState = getPatientRegistrationState(p)
      setForm((prev) => ({
        ...prev,
        patient_id: regState.isRegistered ? regState.displayId : '',
        registration_date: p.registration_date || prev.registration_date,
        registration_display: formatISTDateTime(resolveRegistrationTimestamp(p)) || prev.registration_display,
        salutation: p.salutation || '',
        first_name: capitalizeFirstChar(p.first_name || ''),
        last_name: capitalizeFirstChar(p.last_name || ''),
        gender: genderNormalized,
        dob: p.dob || '',
        blood_group: p.blood_group || '',
        emergency_contact_relation: p.emergency_contact_relation || 'Self',
        mobile: normalizeLocalIndianPhone(p.mobile || p.phone1 || '').slice(0, 10),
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
        referral_doctor: isConversionMode ? (prev.referral_doctor || 'Self') : (p.family_doctor || p.referred_by || prev.referral_doctor || 'Self'),
        scan_type: isConversionMode ? prev.scan_type : (initialCategory === 'Doctor' ? 'Doctor Consultation' : suggestedScan),
        scan_types: isConversionMode ? prev.scan_types : [initialCategory === 'Doctor' ? 'Doctor Consultation' : suggestedScan],
        insurance_provider: p.insurance_provider || '',
        policy_number: p.policy_number || '',
        policy_start_date: p.policy_start_date || '',
        policy_expiry_date: p.policy_expiry_date || '',
      }))
    }

    if (localMatch) applyPatient(localMatch)
    patientService
      .getPatient(selectedExistingId)
      .then((res) => {
        if (res?.data) applyPatient(res.data)
      })
      .catch(() => { })
  }, [open, selectedExistingId, patients, initialCategory])

  useEffect(() => {
    if (!open) return
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        if (scanTypeOpen) {
          setScanTypeOpen(false)
          return
        }
        if (!isPage) {
          onClose?.()
        }
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, onClose, scanTypeOpen, isPage])

  useEffect(() => {
    if (!scanTypeOpen) return
    const handleClickOutside = (e) => {
      if (scanTypeRef.current && !scanTypeRef.current.contains(e.target)) {
        setScanTypeOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [scanTypeOpen])

  const ageInfo = useMemo(() => computeAgeFromDob(form.dob), [form.dob])
  const existingPatientRecord = useMemo(
    () => patients.find((p) => String(p.id) === String(selectedExistingId)) || null,
    [patients, selectedExistingId],
  )

  const duplicateWarning = useMemo(() => {
    if (selectedExistingId) return null
    const cleanPhone = normalizeLocalIndianPhone(form.mobile)
    if (cleanPhone.length < 10) return null
    const match = patients.find((p) => {
      const pPhone = normalizeLocalIndianPhone(p.mobile || p.phone1 || '')
      return pPhone && pPhone === cleanPhone
    })
    return match || null
  }, [selectedExistingId, form.mobile, patients])

  const isDoctorRole = !currentUser?.isFrontDesk && !currentUser?.isClinician
  const visibleSections = useMemo(
    () =>
      currentUser?.isFrontDesk || isDoctorRole
        ? SECTIONS.filter((sec) => sec.key !== 'billing')
        : SECTIONS,
    [currentUser?.isFrontDesk, isDoctorRole],
  )

  if (!open) return null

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

  const getPhoneInputProps = (field, inputRef, placeholder, isReadOnly = false) => ({
    ref: inputRef,
    type: 'tel',
    inputMode: 'numeric',
    maxLength: 11,
    placeholder,
    readOnly: isReadOnly,
    disabled: isReadOnly,
    tabIndex: isReadOnly ? -1 : undefined,
    value: formatContactFiveFive(form[field]),
    onKeyDown: (e) => {
      if (isReadOnly) return
      if (
        e.key === 'Backspace' &&
        e.currentTarget.selectionStart === 6 &&
        e.currentTarget.selectionEnd === 6
      ) {
        e.preventDefault()
        const trimmed = normalizeLocalIndianPhone(form[field]).slice(0, 10)
        const nextDigits = trimmed.slice(0, 4) + trimmed.slice(5)
        updateField(field, nextDigits)
        requestAnimationFrame(() => {
          inputRef.current?.setSelectionRange(4, 4)
        })
      }
    },
    onChange: (e) => {
      if (isReadOnly) return
      const rawVal = e.target.value
      const selStart = e.target.selectionStart ?? rawVal.length
      const digitsBefore = rawVal.slice(0, selStart).replace(/\D/g, '').length
      const nextDigits = normalizeLocalIndianPhone(rawVal).slice(0, 10)
      updateField(field, nextDigits)
      const clamped = Math.min(digitsBefore, nextDigits.length)
      const nextCursor = clamped > 5 ? clamped + 1 : clamped
      requestAnimationFrame(() => {
        inputRef.current?.setSelectionRange(nextCursor, nextCursor)
      })
    },
    className: isReadOnly
      ? 'h-full w-full bg-slate-100 px-3 text-xs text-slate-600 placeholder:text-slate-400 outline-none cursor-not-allowed'
      : 'h-full w-full bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none',
  })

  const isConsultationDisabled =
    Boolean(currentUser?.isFrontDesk) &&
    form.appointment_type !== 'Doctor Consultation' &&
    form.appointment_type !== 'Both'
  const isExistingPatient = Boolean(selectedExistingId)
  const isNewUnregisteredBooking = !selectedExistingId && !form.patient_id

  const patientEligibleTypes = getEligibleScanTypes({
    gender: form.gender,
    dob: form.dob,
    age: form.age,
    unit: 'Years',
    includeConsultation: true,
  })
  const enabledScanTypes = getEnabledScanTypes(form.appointment_type).filter((st) =>
    patientEligibleTypes.includes(st)
  )

  const handleAppointmentTypeChange = (nextAppointmentType) => {
    const allowed = getEnabledScanTypes(nextAppointmentType).filter((st) =>
      patientEligibleTypes.includes(st)
    )
    const currentList = Array.isArray(form.scan_types)
      ? form.scan_types
      : form.scan_type
        ? [form.scan_type]
        : []
    let nextTypes = Array.from(new Set(currentList.filter((t) => allowed.includes(t))))
    if (nextAppointmentType === 'Doctor Consultation') {
      nextTypes = ['Doctor Consultation']
    } else if (nextAppointmentType === 'Both') {
      if (nextTypes.length === 0) {
        nextTypes = ['Adult Echo', 'Doctor Consultation']
      }
    } else if (nextTypes.length === 0) {
      nextTypes = ['Adult Echo']
    }
    setForm((prev) => ({
      ...prev,
      appointment_type: nextAppointmentType,
      scan_types: nextTypes,
      scan_type: nextTypes.join(', '),
    }))
    if (errors.appointment_type || errors.scan_type) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next.appointment_type
        delete next.scan_type
        return next
      })
    }
  }

  const handleToggleScanType = (option) => {
    if (!enabledScanTypes.includes(option)) return
    const currentList = Array.isArray(form.scan_types) ? form.scan_types : []
    const exists = currentList.includes(option)
    const nextSet = new Set(currentList.filter((t) => enabledScanTypes.includes(t)))
    if (exists) {
      nextSet.delete(option)
    } else {
      nextSet.add(option)
    }
    const nextTypes = SCAN_TYPES.filter((t) => nextSet.has(t))
    setForm((prev) => ({
      ...prev,
      scan_types: nextTypes,
      scan_type: nextTypes.join(', '),
    }))
    if (nextTypes.length > 0 && errors.scan_type) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next.scan_type
        return next
      })
    }
  }

  const isSectionDisabled = (secKey) => {
    if (secKey === 'consultation' && isConsultationDisabled) return true
    if (
      isNewUnregisteredBooking &&
      (secKey === 'contact' || secKey === 'address' || secKey === 'medical' || secKey === 'consultation')
    ) {
      return true
    }
    return false
  }

  const getNextSectionIdx = (fromIdx) => {
    for (let i = fromIdx + 1; i < visibleSections.length; i++) {
      if (isSectionDisabled(visibleSections[i].key)) continue
      return i
    }
    return null
  }

  const getPrevSectionIdx = (fromIdx) => {
    for (let i = fromIdx - 1; i >= 0; i--) {
      if (isSectionDisabled(visibleSections[i].key)) continue
      return i
    }
    return null
  }

  const resetToNewPatient = () => {
    setSelectedExistingId('')
    setActiveSectionIdx(0)
    setErrors({})
    setSubmitError('')
    const fresh = createInitialFormState(defaultDoctor)
    if (initialCategory === 'Doctor') {
      fresh.consultation_type = 'Doctor Consultation'
      fresh.appointment_type = 'Doctor Consultation'
      fresh.scan_type = 'Doctor Consultation'
      fresh.scan_types = ['Doctor Consultation']
    }
    fresh.s_no = form.s_no
    setForm(fresh)
  }

  const validateSection = (idx) => {
    const nextErrors = {}
    const secKey = visibleSections[idx]?.key
    if (secKey === 'patient') {
      if (!isExistingPatient) {
        if (!form.salutation) nextErrors.salutation = 'Salutation is required'
        if (!form.first_name.trim()) nextErrors.first_name = 'First name is required'
        if (!form.last_name.trim()) nextErrors.last_name = 'Last name is required'
        if (!form.gender) nextErrors.gender = 'Gender is required'
        if (!isNewUnregisteredBooking && !form.dob) nextErrors.dob = 'Date of birth is required'
        if (isNewUnregisteredBooking && form.age !== '' && (!/^\d+$/.test(String(form.age).trim()) || Number(form.age) <= 0)) {
          nextErrors.age = 'Enter a valid positive age'
        }
        if (isNewUnregisteredBooking) {
          const phoneDigits = normalizeLocalIndianPhone(form.mobile).slice(0, 10)
          if (!/^\d{10}$/.test(phoneDigits)) {
            nextErrors.mobile = 'Please enter a valid 10-digit phone number.'
          }
        }
      }
      if (!form.appointment_type) nextErrors.appointment_type = 'Appointment type is required'
      const validSelectedScanTypes = Array.from(
        new Set((form.scan_types || []).filter((t) => enabledScanTypes.includes(t)))
      )
      if (validSelectedScanTypes.length === 0) {
        nextErrors.scan_type = 'Select at least one applicable Scan Type'
      }
      const todayIst = getTodayDateStr()
      if (!form.appointment_date) {
        nextErrors.appointment_date = 'Appointment date is required'
      } else if (!isConversionMode && form.appointment_date < todayIst) {
        nextErrors.appointment_date = 'Appointment date cannot be in the past'
      }
      if (!form.appointment_time) nextErrors.appointment_time = 'Appointment time is required'
      if (!form.assigned_doctor) nextErrors.assigned_doctor = 'Assigned doctor is required'
    } else if (secKey === 'contact') {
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
    } else if (secKey === 'address') {
      if (!form.street.trim()) nextErrors.street = 'Address Line 1 is required'
      if (!form.city.trim()) nextErrors.city = 'City is required'
      if (!form.state) nextErrors.state = 'State is required'
      if (!/^\d{6}$/.test(String(form.pincode || '').trim())) {
        nextErrors.pincode = 'Enter a valid 6-digit pincode'
      }
    } else if (secKey === 'consultation') {
      if (!isConsultationDisabled) {
        if (!String(form.referral_doctor || '').trim()) nextErrors.referral_doctor = 'Referred By is required'
        if (!form.visit_date) nextErrors.visit_date = 'Date of visit is required'
        if (!form.consultation_type) nextErrors.consultation_type = 'Consultation type is required'
        if (!form.consultant_doctor) nextErrors.consultant_doctor = 'Consultant is required'
      }
    } else if (secKey === 'billing') {
      Object.assign(nextErrors, validateBillingInsurance(form))
    }
    setErrors(nextErrors)
    if (secKey === 'patient' && nextErrors.mobile) {
      setTimeout(() => contactInputRef.current?.focus(), 0)
    } else if (secKey === 'contact' && nextErrors.mobile) {
      setTimeout(() => contactInputRef.current?.focus(), 0)
    } else if (secKey === 'contact' && nextErrors.phone2) {
      setTimeout(() => altInputRef.current?.focus(), 0)
    }
    return Object.keys(nextErrors).length === 0
  }

  const handleNext = () => {
    if (!validateSection(activeSectionIdx)) return
    const nextIdx = getNextSectionIdx(activeSectionIdx)
    if (nextIdx !== null) {
      setActiveSectionIdx(nextIdx)
    }
  }

  const handlePrevious = () => {
    setErrors({})
    const prevIdx = getPrevSectionIdx(activeSectionIdx)
    if (prevIdx !== null) {
      setActiveSectionIdx(prevIdx)
    }
  }

  const handleSubmit = async (isDraft = false) => {
    if (submittingRef.current || saving) return
    setSubmitError('')
    if (!isDraft) {
      const sectionsToValidate = visibleSections
        .map((sec, idx) => ({ sec, idx }))
        .filter(({ sec }) => {
          if (sec.key === 'medical' || isSectionDisabled(sec.key)) return false
          if (isExistingPatient && (sec.key === 'contact' || sec.key === 'address' || sec.key === 'consultation')) {
            return false
          }
          return true
        })
        .map(({ idx }) => idx)
      for (const idx of sectionsToValidate) {
        if (!validateSection(idx)) {
          setActiveSectionIdx(idx)
          return
        }
      }
    } else if (!isExistingPatient && (!form.first_name.trim() || !form.mobile.trim())) {
      setActiveSectionIdx(0)
      setSubmitError('Please enter at least First Name and Contact Number to save a draft.')
      return
    }

    submittingRef.current = true
    setSaving(true)
    try {
      const computedAge = isNewUnregisteredBooking
        ? (form.age !== '' && Number(form.age) > 0 ? Number(form.age) : null)
        : (ageInfo.age !== '' ? ageInfo.age : existingPatientRecord?.age || null)
      const computedAgeUnit = ageInfo.unit || existingPatientRecord?.age_unit || 'Years'
      const policyValidityStr =
        form.policy_start_date && form.policy_expiry_date
          ? `${form.policy_start_date} to ${form.policy_expiry_date}`
          : form.policy_start_date || form.policy_expiry_date || ''

      const isNewPendingPatient = !(selectedExistingId && existingPatientRecord)
      const requestId = submissionRequestIdRef.current || `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
      submissionRequestIdRef.current = requestId
      const patientPayload = {
        client_request_id: `${requestId}_patient`,
        patient_id: isNewPendingPatient ? '' : existingPatientRecord.patient_id,
        auto_generate_id: false,
        pending_registration: isNewPendingPatient,
        registration_status: isNewPendingPatient ? 'pending' : (existingPatientRecord.registration_status || 'registered'),
        salutation: form.salutation,
        first_name: capitalizeFirstChar(form.first_name.trim()),
        last_name: capitalizeFirstChar(form.last_name.trim()),
        gender: form.gender,
        dob: form.dob,
        age: computedAge,
        age_unit: computedAgeUnit,
        blood_group: form.blood_group,
        emergency_contact_relation: form.emergency_contact_relation,
        mobile: formatIndianPhoneForStorage(form.mobile),
        phone1: formatIndianPhoneForStorage(form.mobile),
        phone2: formatIndianPhoneForStorage(form.phone2),
        email: form.email.trim(),
        street: form.street.trim(),
        address: form.street.trim(),
        address_line_2: form.address_line_2.trim(),
        area: form.address_line_2.trim(),
        taluk: (form.taluk || '').trim(),
        city: form.city.trim(),
        district_city: form.city.trim(),
        state: form.state,
        pincode: form.pincode.trim(),
        zip_code: form.pincode.trim(),
        country: 'India',
        referred_by: form.referral_doctor,
        family_doctor: form.referral_doctor,
        registration_date: form.registration_date,
        allergies: form.allergies.trim(),
        current_medicines: form.current_medicines.trim(),
        chronic_conditions: form.chronic_conditions.trim(),
        insurance_provider: form.insurance_provider.trim(),
        policy_number: form.policy_number.trim(),
        policy_start_date: form.policy_start_date,
        policy_expiry_date: form.policy_expiry_date,
        policy_validity: policyValidityStr,
        role: currentUser?.role,
        performed_by: currentUser?.name,
      }

      let savedPatient
      if (pendingPatientConversion?.targetPatientId && pendingPatientConversion?.payload) {
        // Combined fresh-appointment flow: register patient once right now upon acknowledgement, then create the visit below.
        const convertRes = await patientService.convertToPatientVisit(
          pendingPatientConversion.targetPatientId,
          pendingPatientConversion.payload
        )
        savedPatient = convertRes?.data
      } else if (selectedExistingId && existingPatientRecord) {
        // Existing patient: never overwrite saved patient record; only create a linked appointment.
        savedPatient = existingPatientRecord
      } else {
        const res = await patientService.createPatient(patientPayload)
        savedPatient = res?.data
      }

      if (!savedPatient?.id) {
        throw new Error('Unable to save patient record')
      }

      const patientRegState = getPatientRegistrationState(savedPatient)
      const resolvedPatientId = patientRegState.isRegistered ? patientRegState.displayId : ''
      if (resolvedPatientId) {
        setForm((prev) => ({ ...prev, patient_id: resolvedPatientId }))
      }

      const appointmentDateTime = `${form.appointment_date || form.visit_date}T${form.appointment_time || '09:00'}`
      const validScanTypes = Array.from(
        new Set((form.scan_types || []).filter((t) => enabledScanTypes.includes(t)))
      )
      const selectedScanTypes =
        validScanTypes.length > 0
          ? validScanTypes
          : [form.appointment_type === 'Doctor Consultation' ? 'Doctor Consultation' : 'Adult Echo']
      const echoScanTypes = selectedScanTypes.filter((t) => t !== 'Doctor Consultation')
      const determinedScanType = selectedScanTypes.join(', ')

      const visitNotes = [
        form.assigned_doctor ? `Consultant: ${form.assigned_doctor}` : '',
        form.notes?.trim() || '',
      ]
        .filter(Boolean)
        .join(' | ')

      const visitRes = await patientService.addVisit(savedPatient.id, {
        client_request_id: `${requestId}_visit`,
        s_no: form.s_no ? Number(form.s_no) : undefined,
        patient_id: savedPatient.id,
        patient_display_id: resolvedPatientId,
        patient_name: `${savedPatient.first_name || ''} ${savedPatient.last_name || ''}`.trim(),
        visit_date: appointmentDateTime,
        visit_type: determinedScanType,
        scan_type: determinedScanType,
        referral_doctor: form.referral_doctor || 'Self',
        notes: visitNotes,
        consultation_type: isConsultationDisabled ? '' : form.consultation_type,
        consultant_doctor: isConsultationDisabled ? '' : (form.consultant_doctor || form.assigned_doctor),
        appointment_type: form.appointment_type,
        appointment_status: isConversionMode ? 'Not Started' : (isDraft ? 'Draft' : 'Scheduled'),
        source_visit_id: isConversionMode ? conversionVisit.id : undefined,
        total_fee: form.total_fee !== '' ? Number(form.total_fee) : null,
        final_fee: form.final_fee !== '' ? Number(form.final_fee) : null,
        payment_method: form.payment_method,
        invoice_number: form.invoice_number.trim(),
        is_draft: isDraft ? 1 : 0,
      })

      const newVisit = visitRes?.data
      if (!isDraft && echoScanTypes.length > 0 && newVisit?.id) {
        await Promise.all(
          echoScanTypes.map((scanTypeItem) =>
            scanService
              .createScan({
                patient_id: savedPatient.id,
                patient_display_id: savedPatient.patient_id,
                visit_id: newVisit.id,
                scan_type: scanTypeItem,
                status: 'Scan not started',
                normal: 1,
              })
              .catch(() => { })
          )
        )
      }

      setSuccessMsg(
        isConversionMode
          ? `Converted appointment to visit for ${resolvedPatientId || '#'} — ${savedPatient.first_name} ${savedPatient.last_name}.`
          : isDraft
            ? `Draft saved for ${resolvedPatientId || '#'} — ${savedPatient.first_name} ${savedPatient.last_name}.`
            : `Appointment booked for ${resolvedPatientId || '#'} — ${savedPatient.first_name} ${savedPatient.last_name} (${determinedScanType}).`
      )
      if (isConversionMode) {
        onConverted?.({ patient: savedPatient, visit: newVisit })
      } else {
        onBooked?.({ patient: savedPatient, visit: newVisit, isDraft })
      }
      setTimeout(() => {
        onClose?.()
      }, 650)
    } catch (err) {
      setSubmitError(err?.response?.data?.detail || err?.message || 'Unable to book appointment')
    } finally {
      submittingRef.current = false
      setSaving(false)
    }
  }

  // Scenario A: PIN code -> State, City, Taluk, Area (when editable)
  useEffect(() => {
    if (!open || isConversionMode) return undefined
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
            const matchedState = findMatchingOption(getStatesForCountry('India'), result.data.state) || result.data.state
            next.state = matchedState
            autoFilled.state = true
          }
          if (result.data.district) {
            const cityOptions = getCitiesForState(next.state || prev.state, 'India')
            next.city = findMatchingOption(cityOptions, result.data.district) || result.data.district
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
        setPinLookupStatus('found')
        setPinLookupMessage('✓ Address details auto-filled')
      } catch (err) {
        if (err?.name === 'AbortError') return
        setPinLookupStatus('error')
        setPinLookupMessage('Unable to fetch PIN code details — please enter address manually')
      }
    }, 400)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, isConversionMode, form.pincode])

  // Scenario B: State + City + Taluk -> PIN code (when editable)
  useEffect(() => {
    if (!open || isConversionMode) return undefined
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
  }, [open, isConversionMode, form.state, form.city, form.taluk, form.pincode])

  const activeSection = visibleSections[activeSectionIdx] || visibleSections[0]
  const nextIdx = getNextSectionIdx(activeSectionIdx)
  const nextSection = nextIdx !== null ? visibleSections[nextIdx] : null

  const cardContent = (
    <div
      onClick={(e) => e.stopPropagation()}
      className={
        isPage
          ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]'
          : `flex h-[90vh] max-h-[820px] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border bg-white shadow-2xl transition-[border-color,box-shadow] duration-150 ${
              outsideAttemptFeedback
                ? 'modal-nudge-shake border-amber-400 ring-2 ring-amber-200/80'
                : 'border-slate-200'
            }`
      }
    >
        {/* Fixed Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e9f3f0] text-[#1f6b58] border border-[#d4e5df]">
              <CalendarCheck className="h-5 w-5" />
            </div>
            <div>
              {isPage ? (
                <h1 id="book-appointment-wizard-title" className="text-base font-bold text-slate-900">
                  Book an Appointment
                </h1>
              ) : (
                <h2 id="book-appointment-wizard-title" className="text-base font-bold text-slate-900">
                  Book an Appointment
                </h2>
              )}
              <p className="text-xs text-slate-500">
                Add new patient details, consultation and appointment information.
              </p>
            </div>
          </div>

          {isPage ? (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Appointments</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
              aria-label="Close modal"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Body: Left Vertical Navigation + Right Scrollable Form */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Left Vertical Navigation (hidden during initial unregistered booking) */}
          {!isNewUnregisteredBooking && (
          <aside className="flex md:w-56 shrink-0 flex-row md:flex-col gap-1 overflow-x-auto md:overflow-y-auto border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50/40 p-2.5 md:p-3 no-scrollbar">
            {visibleSections.map((sec, idx) => {
              const Icon = sec.icon
              const isDisabled = isSectionDisabled(sec.key)
              const isActive = idx === activeSectionIdx && !isDisabled
              return (
                <button
                  key={sec.key}
                  type="button"
                  disabled={isDisabled}
                  aria-disabled={isDisabled}
                  title={
                    isNewUnregisteredBooking && isDisabled
                      ? 'Unavailable during initial unregistered appointment booking'
                      : undefined
                  }
                  onClick={() => {
                    if (!isDisabled) setActiveSectionIdx(idx)
                  }}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs whitespace-nowrap transition text-left ${isDisabled
                    ? 'text-slate-300 bg-transparent cursor-not-allowed opacity-60 font-medium'
                    : isActive
                      ? 'bg-[#e9f3f0] text-[#1f6b58] font-semibold border border-[#cde3db] cursor-pointer'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium cursor-pointer'
                    }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${isDisabled ? 'text-slate-300' : isActive ? 'text-[#1f6b58]' : 'text-slate-500'
                      }`}
                  />
                  <span>{sec.label}</span>
                </button>
              )
            })}
            {isNewUnregisteredBooking && (
              <p className="hidden md:block mt-auto px-2.5 pt-3 text-[11px] leading-relaxed text-slate-400">
                Contact, Address, Medical &amp; Consultation details are unavailable during initial unregistered booking.
              </p>
            )}
          </aside>
          )}

          {/* Right Scrollable Form Content */}
          <div className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-white">
            {submitError && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {successMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* SECTION 1: PATIENT INFORMATION */}
            {activeSection.key === 'patient' && (
              <div className="space-y-4">
                {/* Compact Existing Patient Lookup Bar / Conversion Note */}
                {isConversionMode ? (
                  <div className="flex items-center gap-2 rounded-xl border border-[#cde3db] bg-[#e9f3f0]/60 px-3.5 py-2 text-xs font-medium text-[#1f6b58]">
                    <Info className="h-4 w-4 shrink-0" />
                    <span>Patient information cannot be edited here. Only appointment information can be updated.</span>
                  </div>
                ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-2.5">
                  <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 shrink-0">
                      <Users className="h-3.5 w-3.5 text-[#1f6b58]" />
                      <span>Existing Patient Lookup (optional)</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <SearchableSelect
                        options={patientOptions}
                        value={selectedExistingId}
                        onChange={(val) => {
                          if (!val) {
                            resetToNewPatient()
                          } else {
                            setErrors({})
                            setSubmitError('')
                            setSelectedExistingId(String(val))
                          }
                        }}
                        placeholder="Search by ID, name, or phone..."
                        searchPlaceholder="Type patient name, ID, or phone..."
                      />
                    </div>
                    {selectedExistingId ? (
                      <button
                        type="button"
                        onClick={resetToNewPatient}
                        className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0 cursor-pointer"
                      >
                        New Patient Instead
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-600 shrink-0 whitespace-nowrap">
                        <Info className="h-3.5 w-3.5 text-slate-400" />
                        <span>Leave blank to register new patient</span>
                      </div>
                    )}
                  </div>

                  {duplicateWarning && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      <span>
                        A patient with this contact number already exists:{' '}
                        <strong>
                          {duplicateWarning.patient_id} — {duplicateWarning.first_name} {duplicateWarning.last_name}
                        </strong>
                        .
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedExistingId(String(duplicateWarning.id))}
                        className="font-bold text-[#0b7a53] underline cursor-pointer"
                      >
                        Use Existing Patient
                      </button>
                    </div>
                  )}
                </div>
                )}

                {/* Patient Information Header */}
                <SectionHeader icon={User} title="Patient Information" />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <FormField label="Date of Registration">
                    <input
                      type="text"
                      readOnly
                      value={form.registration_display}
                      className={readOnlyInputClass}
                    />
                  </FormField>

                  <FormField label="S.No" required>
                    <input
                      type="text"
                      readOnly
                      placeholder="1"
                      value={form.s_no}
                      className={`${readOnlyInputClass} font-semibold text-slate-800`}
                    />
                  </FormField>

                  <FormField label="Patient ID">
                    <div className="relative">
                      <input
                        type="text"
                        readOnly
                        value={form.patient_id || PENDING_PATIENT_ID}
                        aria-label="Patient ID"
                        className={
                          form.patient_id
                            ? `${readOnlyInputClass} font-bold text-[#1f6b58]`
                            : 'w-full h-9 pl-3 pr-8 text-xs font-bold text-slate-900 bg-[#fefce8] border border-[#f0e0a0] rounded-lg outline-none cursor-not-allowed'
                        }
                      />
                      {!form.patient_id && (
                        <span
                          title="Patient ID will be generated automatically after registration"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-amber-700/75"
                        >
                          <Info className="h-4 w-4" />
                        </span>
                      )}
                    </div>
                  </FormField>

                  <FormField label="Salutation" required error={errors.salutation}>
                    <CustomSelect
                      value={form.salutation}
                      disabled={isExistingPatient}
                      error={errors.salutation}
                      onChange={(e) => {
                        const nextSalutation = e.target.value
                        updateField('salutation', nextSalutation)
                        const mappedGender = SALUTATION_GENDER_MAP[nextSalutation]
                        if (mappedGender) {
                          updateField('gender', mappedGender)
                        }
                      }}
                      className={isExistingPatient ? readOnlyInputClass : inputClass(errors.salutation)}
                    >
                      <option value="">Select Salutation</option>
                      {SALUTATIONS.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="First Name" required error={errors.first_name}>
                    <input
                      type="text"
                      placeholder="Enter first name"
                      value={form.first_name}
                      readOnly={isExistingPatient}
                      disabled={isExistingPatient}
                      tabIndex={isExistingPatient ? -1 : undefined}
                      onChange={(e) => {
                        const inputEl = e.currentTarget
                        const selStart = inputEl.selectionStart
                        const selEnd = inputEl.selectionEnd
                        updateField('first_name', capitalizeFirstChar(e.target.value))
                        if (selStart !== null && selEnd !== null) {
                          requestAnimationFrame(() => {
                            inputEl.setSelectionRange(selStart, selEnd)
                          })
                        }
                      }}
                      className={
                        isExistingPatient
                          ? readOnlyInputClass
                          : inputClass(errors.first_name)
                      }
                    />
                  </FormField>

                  <FormField label="Last Name" required error={errors.last_name}>
                    <input
                      type="text"
                      placeholder="Enter last name"
                      value={form.last_name}
                      readOnly={isExistingPatient}
                      disabled={isExistingPatient}
                      tabIndex={isExistingPatient ? -1 : undefined}
                      onChange={(e) => {
                        const inputEl = e.currentTarget
                        const selStart = inputEl.selectionStart
                        const selEnd = inputEl.selectionEnd
                        updateField('last_name', capitalizeFirstChar(e.target.value))
                        if (selStart !== null && selEnd !== null) {
                          requestAnimationFrame(() => {
                            inputEl.setSelectionRange(selStart, selEnd)
                          })
                        }
                      }}
                      className={isExistingPatient ? readOnlyInputClass : inputClass(errors.last_name)}
                    />
                  </FormField>
                </div>

                <div
                  className={`grid grid-cols-1 gap-3.5 ${isNewUnregisteredBooking ? 'sm:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4'
                    }`}
                >
                  <FormField label="Gender" required error={errors.gender}>
                    <CustomSelect
                      value={form.gender}
                      disabled={isExistingPatient}
                      error={errors.gender}
                      onChange={(e) => updateField('gender', e.target.value)}
                      className={isExistingPatient ? readOnlyInputClass : inputClass(errors.gender)}
                    >
                      <option value="">Select gender</option>
                      {GENDERS.map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  {!isNewUnregisteredBooking && (
                    <FormField label="Date of Birth" required error={errors.dob}>
                      <CustomDatePicker
                        max={getTodayDateStr()}
                        value={form.dob}
                        disabled={isExistingPatient}
                        error={errors.dob}
                        onChange={(e) => updateField('dob', e.target.value)}
                        className={isExistingPatient ? readOnlyInputClass : inputClass(errors.dob)}
                      />
                    </FormField>
                  )}

                  <FormField label="Age" error={errors.age}>
                    {isNewUnregisteredBooking ? (
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="Enter age"
                        value={form.age}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '').replace(/^0+/, '')
                          updateField('age', digits)
                        }}
                        className={inputClass(errors.age)}
                      />
                    ) : (
                      <input
                        type="text"
                        readOnly
                        disabled={isExistingPatient}
                        tabIndex={isExistingPatient ? -1 : undefined}
                        placeholder="Auto"
                        value={ageInfo.label || (existingPatientRecord ? formatPatientAge(existingPatientRecord) : '')}
                        className={readOnlyInputClass}
                      />
                    )}
                  </FormField>

                  {isNewUnregisteredBooking ? (
                    <FormField label="Phone Number" required error={errors.mobile}>
                      <div className={phoneWrapperClass(errors.mobile)}>
                        <span className="flex h-full items-center border-r border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-600 select-none">
                          +91
                        </span>
                        <input {...getPhoneInputProps('mobile', contactInputRef, '98765 43210')} />
                      </div>
                    </FormField>
                  ) : (
                    <FormField label="Blood Group">
                      <CustomSelect
                        value={form.blood_group}
                        disabled={isExistingPatient}
                        onChange={(e) => updateField('blood_group', e.target.value)}
                        className={isExistingPatient ? readOnlyInputClass : inputClass()}
                      >
                        <option value="">Select blood group</option>
                        {BLOOD_GROUPS.map((bg) => (
                          <option key={bg} value={bg}>{bg}</option>
                        ))}
                      </CustomSelect>
                    </FormField>
                  )}
                </div>

                {/* Appointment Information Sub-section */}
                <SectionHeader icon={Calendar} title="Appointment Information" />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <FormField label="Appointment Type" required error={errors.appointment_type}>
                    <CustomSelect
                      value={form.appointment_type}
                      error={errors.appointment_type}
                      placement="bottom"
                      onChange={(e) => handleAppointmentTypeChange(e.target.value)}
                      className={inputClass(errors.appointment_type)}
                    >
                      {APPOINTMENT_CATEGORIES.map((at) => (
                        <option key={at} value={at}>{at}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="Scan Type" required error={errors.scan_type}>
                    <div ref={scanTypeRef} className="relative">
                      {(() => {
                        const selectedForDisplay = SCAN_TYPES.filter(
                          (st) => (form.scan_types || []).includes(st) && enabledScanTypes.includes(st)
                        )
                        const displayText =
                          selectedForDisplay.length > 0
                            ? selectedForDisplay.join(', ')
                            : 'Select Scan Type'
                        return (
                          <button
                            type="button"
                            onClick={() => setScanTypeOpen((prev) => !prev)}
                            aria-haspopup="listbox"
                            aria-expanded={scanTypeOpen}
                            className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-xs outline-none transition cursor-pointer ${errors.scan_type
                              ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-100'
                              : scanTypeOpen
                                ? 'border-[#0b7a53] ring-2 ring-emerald-100'
                                : 'border-slate-200 hover:border-slate-300 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
                              }`}
                          >
                            <span
                              className={`truncate ${selectedForDisplay.length > 0 ? 'text-slate-900 font-medium' : 'text-slate-400'
                                }`}
                            >
                              {displayText}
                            </span>
                            <ChevronDown
                              className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${scanTypeOpen ? 'rotate-180 text-[#0b7a53]' : ''
                                }`}
                            />
                          </button>
                        )
                      })()}

                      {scanTypeOpen && (
                        <div
                          role="listbox"
                          aria-label="Scan Type options"
                          aria-multiselectable="true"
                          className="absolute left-0 right-0 top-full z-30 mt-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl space-y-1"
                        >
                          {SCAN_TYPES.map((st) => {
                            const isOptionEnabled = enabledScanTypes.includes(st)
                            const isChecked = (form.scan_types || []).includes(st) && isOptionEnabled
                            return (
                              <label
                                key={st}
                                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs transition select-none ${!isOptionEnabled
                                  ? 'text-slate-400 bg-slate-50/70 cursor-not-allowed opacity-65'
                                  : isChecked
                                    ? 'bg-[#e9f3f0] text-[#1f6b58] font-semibold cursor-pointer'
                                    : 'text-slate-700 hover:bg-slate-50 font-medium cursor-pointer'
                                  }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={!isOptionEnabled}
                                  onChange={() => handleToggleScanType(st)}
                                  className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0b7a53] disabled:cursor-not-allowed shrink-0"
                                />
                                <span className="truncate">{st}</span>
                              </label>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </FormField>

                  <FormField label="Appointment Date" required error={errors.appointment_date}>
                    <CustomDatePicker
                      min={getTodayDateStr()}
                      value={form.appointment_date}
                      error={errors.appointment_date}
                      onChange={(e) => {
                        const nextDate = e.target.value
                        updateField('appointment_date', nextDate)
                        if (!isConversionMode && nextDate) {
                          const dateBooked = allVisitsForSlots
                            .filter((v) => {
                              const status = String(v.appointment_status || '').trim().toLowerCase()
                              if (status === 'cancelled' || status === 'canceled') return false
                              return String(v.visit_date || '').slice(0, 10) === nextDate
                            })
                            .map((v) => {
                              const parts = String(v.visit_date || '').split('T')
                              return parts[1] ? parts[1].slice(0, 5) : ''
                            })
                            .filter(Boolean)
                          const { all: available } = getAvailableTimeSlots({
                            selectedDate: nextDate,
                            bookedSlots: dateBooked,
                            hidePastSlots: true,
                          })
                          const currentStillValid = available.some(
                            (slot) => slot.value === String(form.appointment_time || '').slice(0, 5)
                          )
                          if (!currentStillValid) {
                            updateField('appointment_time', available.length > 0 ? available[0].value : '')
                          }
                        }
                      }}
                      className={inputClass(errors.appointment_date)}
                    />
                  </FormField>

                  <FormField label="Appointment Time" required error={errors.appointment_time}>
                    <CustomTimePicker
                      value={form.appointment_time}
                      selectedDate={form.appointment_date}
                      bookedSlots={bookedSlotsForDate}
                      hidePastSlots={!isConversionMode}
                      error={errors.appointment_time}
                      onChange={(e) => updateField('appointment_time', e.target.value)}
                      className={inputClass(errors.appointment_time)}
                    />
                  </FormField>

                  <FormField label="Consultant Doctor" required error={errors.assigned_doctor}>
                    <CustomSelect
                      value={form.assigned_doctor}
                      error={errors.assigned_doctor}
                      onChange={(e) => updateField('assigned_doctor', e.target.value)}
                      className={inputClass(errors.assigned_doctor)}
                    >
                      {consultantDoctors.map((doc) => (
                        <option key={doc} value={doc}>{doc}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="Visit / Clinical Notes">
                    <input
                      type="text"
                      placeholder="Optional visit or scheduling notes"
                      value={form.notes}
                      onChange={(e) => updateField('notes', e.target.value)}
                      className={inputClass()}
                    />
                  </FormField>
                </div>
              </div>
            )}

            {/* SECTION 2: CONTACT DETAILS */}
            {activeSection.key === 'contact' && (
              <div className="space-y-4">
                <SectionHeader icon={Phone} title="Contact Details" />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <FormField label="Relationship">
                    <CustomSelect
                      disabled={isConversionMode}
                      value={form.emergency_contact_relation}
                      onChange={(e) => updateField('emergency_contact_relation', e.target.value)}
                      className={isConversionMode ? readOnlyInputClass : inputClass()}
                    >
                      {RELATIONSHIPS.map((rel) => (
                        <option key={rel} value={rel}>{rel}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="Contact Number" required error={errors.mobile}>
                    <div className={phoneWrapperClass(errors.mobile)}>
                      <span
                        aria-hidden="true"
                        className="flex h-full shrink-0 items-center border-r border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-600 select-none"
                      >
                        +91
                      </span>
                      <input {...getPhoneInputProps('mobile', contactInputRef, 'Enter contact number', isConversionMode)} />
                    </div>
                  </FormField>

                  <FormField label="Alternate Number" error={errors.phone2}>
                    <div className={phoneWrapperClass(errors.phone2)}>
                      <span
                        aria-hidden="true"
                        className="flex h-full shrink-0 items-center border-r border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-600 select-none"
                      >
                        +91
                      </span>
                      <input {...getPhoneInputProps('phone2', altInputRef, 'Enter alternate number', isConversionMode)} />
                    </div>
                  </FormField>

                  <FormField label="Email" error={errors.email} className="sm:col-span-3">
                    <input
                      type="email"
                      placeholder="Enter email address"
                      readOnly={isConversionMode}
                      disabled={isConversionMode}
                      tabIndex={isConversionMode ? -1 : undefined}
                      value={form.email}
                      onChange={(e) => updateField('email', e.target.value)}
                      className={isConversionMode ? readOnlyInputClass : inputClass(errors.email)}
                    />
                  </FormField>
                </div>
              </div>
            )}

            {/* SECTION 3: ADDRESS DETAILS */}
            {activeSection.key === 'address' && (
              <div className="space-y-4">
                <SectionHeader icon={MapPin} title="Address Details" />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <FormField label="Address Line 1" required error={errors.street}>
                    <input
                      type="text"
                      placeholder="Enter address line 1"
                      readOnly={isConversionMode}
                      disabled={isConversionMode}
                      tabIndex={isConversionMode ? -1 : undefined}
                      value={form.street}
                      onChange={(e) => updateField('street', e.target.value)}
                      className={isConversionMode ? readOnlyInputClass : inputClass(errors.street)}
                    />
                  </FormField>

                  <FormField label="Address Line 2">
                    <input
                      type="text"
                      placeholder="Enter address line 2"
                      readOnly={isConversionMode}
                      disabled={isConversionMode}
                      tabIndex={isConversionMode ? -1 : undefined}
                      value={form.address_line_2}
                      onChange={(e) => updateField('address_line_2', e.target.value)}
                      className={isConversionMode ? readOnlyInputClass : inputClass()}
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <FormField label="State" required error={errors.state}>
                    <CustomSelect
                      disabled={isConversionMode}
                      value={form.state}
                      error={errors.state}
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
                      }}
                      className={isConversionMode ? readOnlyInputClass : inputClass(errors.state)}
                    >
                      <option value="">Select state</option>
                      {INDIAN_STATES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="District/City" required error={errors.city}>
                    <input
                      type="text"
                      placeholder="Enter district / city"
                      readOnly={isConversionMode}
                      disabled={isConversionMode}
                      tabIndex={isConversionMode ? -1 : undefined}
                      value={form.city}
                      onChange={(e) => {
                        const nextCity = e.target.value
                        autoFilledAddressRef.current.city = false
                        autoFilledAddressRef.current.taluk = false
                        autoFilledAddressRef.current.pincode = false
                        setMultiplePincodes([])
                        setPinLookupStatus('')
                        setPinLookupMessage('')
                        setForm((prev) => ({ ...prev, city: nextCity, taluk: '', pincode: '' }))
                      }}
                      className={isConversionMode ? readOnlyInputClass : inputClass(errors.city)}
                    />
                  </FormField>

                  <FormField label="Taluk">
                    <input
                      type="text"
                      placeholder="Auto-filled by pincode"
                      readOnly={isConversionMode}
                      disabled={isConversionMode}
                      tabIndex={isConversionMode ? -1 : undefined}
                      value={form.taluk || ''}
                      onChange={(e) => {
                        autoFilledAddressRef.current.taluk = false
                        autoFilledAddressRef.current.pincode = false
                        setMultiplePincodes([])
                        updateField('taluk', e.target.value)
                      }}
                      className={isConversionMode ? readOnlyInputClass : inputClass()}
                    />
                  </FormField>

                  <FormField label="Pincode" required error={errors.pincode}>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="Enter pincode"
                      readOnly={isConversionMode}
                      disabled={isConversionMode}
                      tabIndex={isConversionMode ? -1 : undefined}
                      value={form.pincode}
                      onChange={(e) => {
                        autoFilledAddressRef.current.pincode = false
                        setMultiplePincodes([])
                        updateField('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))
                      }}
                      className={isConversionMode ? readOnlyInputClass : inputClass(errors.pincode)}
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
              </div>
            )}

            {/* SECTION 2: MEDICAL INFORMATION */}
            {activeSection.key === 'medical' && (
              <div className="space-y-4">
                <SectionHeader icon={HeartPulse} title="Medical Information" />

                <div className="space-y-3.5">
                  <FormField label="Allergies (comma-separated or one per line)">
                    <textarea
                      rows={3}
                      placeholder="e.g. Penicillin, Sulfa drugs, Latex (leave blank if none)"
                      readOnly={isConversionMode}
                      disabled={isConversionMode}
                      tabIndex={isConversionMode ? -1 : undefined}
                      value={form.allergies}
                      onChange={(e) => updateField('allergies', e.target.value)}
                      className={isConversionMode ? `${textareaClass} bg-slate-100 text-slate-600 cursor-not-allowed` : textareaClass}
                    />
                  </FormField>

                  <FormField label="Current Medicines">
                    <textarea
                      rows={3}
                      placeholder="e.g. Metformin 500 mg, Amlodipine 5 mg"
                      readOnly={isConversionMode}
                      disabled={isConversionMode}
                      tabIndex={isConversionMode ? -1 : undefined}
                      value={form.current_medicines}
                      onChange={(e) => updateField('current_medicines', e.target.value)}
                      className={isConversionMode ? `${textareaClass} bg-slate-100 text-slate-600 cursor-not-allowed` : textareaClass}
                    />
                  </FormField>

                  <FormField label="Chronic Conditions">
                    <textarea
                      rows={3}
                      placeholder="e.g. Hypertension, Type 2 Diabetes, Congenital Heart Disease"
                      readOnly={isConversionMode}
                      disabled={isConversionMode}
                      tabIndex={isConversionMode ? -1 : undefined}
                      value={form.chronic_conditions}
                      onChange={(e) => updateField('chronic_conditions', e.target.value)}
                      className={isConversionMode ? `${textareaClass} bg-slate-100 text-slate-600 cursor-not-allowed` : textareaClass}
                    />
                  </FormField>
                </div>
              </div>
            )}

            {/* SECTION 3: CONSULTATION DETAILS */}
            {activeSection.key === 'consultation' && (
              <div className="space-y-4">
                <SectionHeader icon={Stethoscope} title="Consultation Details" />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <FormField label="Referred By" required error={errors.referral_doctor}>
                    <div className="flex gap-1.5">
                      <div className="flex-1 min-w-0">
                        <CustomSelect
                          disabled={isConversionMode}
                          value={form.referral_doctor}
                          error={errors.referral_doctor}
                          onChange={(e) => updateField('referral_doctor', e.target.value)}
                          className={isConversionMode ? readOnlyInputClass : inputClass(errors.referral_doctor)}
                        >
                          <option value="">Select referral doctor</option>
                          {referralOptions.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </CustomSelect>
                      </div>
                      {!isConversionMode && (
                        <button
                          type="button"
                          onClick={onOpenReferralModal}
                          title="Add or manage referral doctors"
                          className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#1f6b58] cursor-pointer"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </FormField>

                  <FormField label="Date of Visit" required error={errors.visit_date}>
                    <CustomDatePicker
                      disabled={isConversionMode}
                      value={form.visit_date}
                      error={errors.visit_date}
                      onChange={(e) => updateField('visit_date', e.target.value)}
                      className={isConversionMode ? readOnlyInputClass : inputClass(errors.visit_date)}
                    />
                  </FormField>

                  <FormField label="Consultation Type" required error={errors.consultation_type}>
                    <CustomSelect
                      disabled={isConversionMode}
                      value={form.consultation_type}
                      error={errors.consultation_type}
                      onChange={(e) => {
                        const val = e.target.value
                        updateField('consultation_type', val)
                        if (val === 'Doctor Consultation') {
                          updateField('appointment_type', 'Doctor Consultation')
                          updateField('scan_type', 'Doctor Consultation')
                        } else if (val === 'Echo Scan' && form.scan_type === 'Doctor Consultation') {
                          updateField('appointment_type', 'Echo Scan')
                          updateField('scan_type', 'Adult Echo')
                        }
                      }}
                      className={isConversionMode ? readOnlyInputClass : inputClass(errors.consultation_type)}
                    >
                      {CONSULTATION_TYPES.map((ct) => (
                        <option key={ct} value={ct}>{ct}</option>
                      ))}
                    </CustomSelect>
                  </FormField>

                  <FormField label="Consultant / Doctor" required error={errors.consultant_doctor}>
                    <CustomSelect
                      disabled={isConversionMode}
                      value={form.consultant_doctor}
                      error={errors.consultant_doctor}
                      onChange={(e) => {
                        updateField('consultant_doctor', e.target.value)
                        updateField('assigned_doctor', e.target.value)
                      }}
                      className={isConversionMode ? readOnlyInputClass : inputClass(errors.consultant_doctor)}
                    >
                      {consultantDoctors.map((doc) => (
                        <option key={doc} value={doc}>{doc}</option>
                      ))}
                    </CustomSelect>
                  </FormField>
                </div>
              </div>
            )}

            {/* SECTION 4: BILLING & INSURANCE */}
            {activeSection.key === 'billing' && (
              <BillingInsuranceFields
                form={form}
                errors={errors}
                updateField={updateField}
                inputClass={inputClass}
                disabled={isConversionMode}
              />
            )}
          </div>
        </div>

        {/* Fixed Modal Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-5 py-3.5">
          <div className="flex items-center gap-2">
            {activeSectionIdx > 0 && (
              <button
                type="button"
                onClick={handlePrevious}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="flex items-center gap-2">
            {!isConversionMode && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSubmit(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#cde3db] bg-[#e9f3f0] px-3.5 py-2 text-xs font-semibold text-[#1f6b58] hover:bg-[#dceee8] disabled:opacity-50 transition cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Save Draft</span>
              </button>
            )}

            {!isConversionMode && nextSection ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b7a53] hover:bg-[#096444] px-4 py-2 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
              >
                <span>Next: {nextSection.label}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSubmit(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b7a53] hover:bg-[#096444] disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
              >
                <CalendarCheck className="h-3.5 w-3.5" />
                <span>
                  {isConversionMode
                    ? (saving ? 'Saving…' : 'Save & Proceed')
                    : (saving ? 'Booking…' : 'Book Appointment')}
                </span>
              </button>
            )}
          </div>
        </div>
    </div>
  )

  if (isPage) {
    return cardContent
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 !mt-0 flex items-center justify-center bg-slate-950/50 p-3 sm:p-5 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-appointment-wizard-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          e.stopPropagation()
          triggerOutsideClickFeedback()
        }
      }}
    >
      {cardContent}
    </div>,
    document.body
  )
}

export default function BookAppointmentModal(props) {
  if (!props.open) return null
  return <BookAppointmentForm {...props} isPage={false} />
}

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

const inputClass = (error) =>
  `w-full h-9 px-3 text-xs bg-white border rounded-lg outline-none transition ${error
    ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-100'
    : 'border-slate-200 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
  }`

const phoneWrapperClass = (error) =>
  `flex items-center w-full h-9 bg-white border rounded-lg overflow-hidden transition ${error
    ? 'border-red-400 focus-within:border-red-500 focus-within:ring-2 focus-within:ring-red-100'
    : 'border-slate-200 focus-within:border-[#0b7a53] focus-within:ring-2 focus-within:ring-emerald-100'
  }`

const readOnlyInputClass =
  'w-full h-9 px-3 text-xs bg-slate-100 border border-slate-200 rounded-lg text-slate-600 outline-none cursor-not-allowed'

const textareaClass =
  'w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100 transition resize-y'
