import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  Save,
  X,
  Calendar,
  MapPin,
  Phone,
  Mail,
  User,
  Plus,
  Trash2,
  Printer,
  Activity,
  Building,
  ArrowRight,
  Stethoscope,
  FileText,
  UserCheck,
  AlertCircle,
  CalendarCheck,
  ChevronDown,
} from 'lucide-react'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { referralDoctorService } from '../api/referralDoctorService'
import AddableSelect from '../components/AddableSelect'
import CustomSelect from '../components/CustomSelect'
import CustomDatePicker from '../components/CustomDatePicker'
import CustomTimePicker from '../components/CustomTimePicker'
import { getDisabledPastTimeSlots, getISTCurrentTimeStr, getISTTodayDateStr } from '../utils/dateTime'
import { findDuplicatePatients } from '../utils/duplicatePatient'
import ReferralDoctorModal from '../components/ReferralDoctorModal'
import { workspaceService } from '../api/workspaceService'
import { getCurrentUser } from '../api/authService'
import {
  getAllCountries,
  getStatesForCountry,
  fetchStatesForCountry,
  getCitiesForState,
  getDialCode,
  getPhoneRuleForCountry,
  sanitizePhoneDigits,
  validatePhoneForCountry,
  calculateAge,
  calculateAgeWithUnit,
  calculateAgeForUnit,
  computeAgeParts,
} from '../data/locationData'
import {
  findMatchingOption,
  lookupPostalCode,
  lookupPostalCodesByLocation,
  validatePostalCodeFormat,
} from '../utils/postalCodeLookup'
import { getEligibleScanTypes, suggestScanTypeFromPatient } from '../utils/scanTypeSuggestion'

function NewPatient() {
  const navigate = useNavigate()
  const [formData, setFormData] = useState({
    patient_id: '',
    salutation: '',
    first_name: '',
    last_name: '',
    parent_spouse_name: '',
    age: '',
    age_unit: 'Years',
    dob: '',
    gender: '',
    marital_status: '',
    blood_group: '',
    ethnic_origin: 'Indian',
    street: '',
    zip_code: '',
    country: 'India',
    state: '',
    district_city: '',
    email: '',
    phone1: '',
    phone2: '',
    mobile: '',
    fax: '',
    aadhaar_no: '',
    abha_no: '',
    family_doctor: '',
    taluk: '',
    area: '',
  })

  const [formErrors, setFormErrors] = useState({})
  const [hasSubmitted, setHasSubmitted] = useState(false)
  const [visitAddAttempted, setVisitAddAttempted] = useState(false)
  const [phoneFocused, setPhoneFocused] = useState({ mobile: false, phone1: false })
  const [visitFormError, setVisitFormError] = useState('')
  const [visits, setVisits] = useState([])
  const [existingClinicVisits, setExistingClinicVisits] = useState([])
  const [templates, setTemplates] = useState([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [isReferralModalOpen, setIsReferralModalOpen] = useState(false)
  const [zipLookupStatus, setZipLookupStatus] = useState('')
  const [zipLookupMessage, setZipLookupMessage] = useState('')
  const [multiplePincodes, setMultiplePincodes] = useState([])
  const autoFilledAddressRef = useRef({
    taluk: false,
    area: false,
    district_city: false,
    state: false,
    zip_code: false,
  })
  const skipNextForwardLookupRef = useRef(false)
  const skipNextReverseLookupRef = useRef(false)
  const forwardLookupSeqRef = useRef(0)
  const reverseLookupSeqRef = useRef(0)
  const [showVisitLinkedMsg, setShowVisitLinkedMsg] = useState(false)
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [patientIdConfig, setPatientIdConfig] = useState({ idMode: 'Increase Serial No. one by one', prefix: 'TM' })
  const visitLinkedMsgTimerRef = useRef(null)

  useEffect(() => {
    workspaceService.getSettings()
      .then((res) => {
        const s = res?.data || {}
        const idMode = s.id_mode || s.idMode || 'Increase Serial No. one by one'
        const rawPrefix = s.prefix !== undefined && s.prefix !== null ? String(s.prefix).trim() : ''
        const prefix = (idMode === 'Manual ID' ? (rawPrefix || 'TM') : rawPrefix).toUpperCase()
        setPatientIdConfig({ idMode, prefix: prefix || 'TM' })
        if (currentUser?.isFrontDesk || idMode !== 'Manual ID') {
          workspaceService.getNextPatientId()
            .then((nextRes) => {
              const generatedId = nextRes?.data?.patient_id
              if (generatedId) {
                setFormData((prev) => (prev.patient_id ? prev : { ...prev, patient_id: generatedId }))
              }
            })
            .catch(() => {})
        }
      })
      .catch(() => {
        if (currentUser?.isFrontDesk) {
          workspaceService.getNextPatientId()
            .then((nextRes) => {
              const generatedId = nextRes?.data?.patient_id
              if (generatedId) {
                setFormData((prev) => (prev.patient_id ? prev : { ...prev, patient_id: generatedId }))
              }
            })
            .catch(() => {})
        }
      })
  }, [currentUser?.isFrontDesk])

  useEffect(() => {
    const handleUserUpdate = () => setCurrentUser(getCurrentUser())
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    return () => window.removeEventListener('echoai_user_updated', handleUserUpdate)
  }, [])

  useEffect(() => {
    return () => {
      if (visitLinkedMsgTimerRef.current) {
        clearTimeout(visitLinkedMsgTimerRef.current)
      }
    }
  }, [])

  const getInitialVisitDate = () => {
    const todayStr = getISTTodayDateStr()
    const nowStr = getISTCurrentTimeStr()
    const [hStr, mStr] = nowStr.split(':')
    const totalMins = Number(hStr) * 60 + Number(mStr)
    const nextSlotMins = Math.ceil((totalMins + 1) / 15) * 15
    if (nextSlotMins >= 8 * 60 && nextSlotMins <= 17 * 60 + 45) {
      const sh = String(Math.floor(nextSlotMins / 60)).padStart(2, '0')
      const sm = String(nextSlotMins % 60).padStart(2, '0')
      return `${todayStr}T${sh}:${sm}`
    }
    return `${todayStr}T${nowStr}`
  }

  const [newVisitInput, setNewVisitInput] = useState({
    visit_date: getInitialVisitDate(),
    scan_type: 'Adult Echo',
    report_template_id: '',
    referral_doctor: '',
    notes: '',
  })
  const [scanTypeManuallySelected, setScanTypeManuallySelected] = useState(false)

  const visitDatePart = (newVisitInput.visit_date || '').split('T')[0] || getISTTodayDateStr()
  const visitTimePart = ((newVisitInput.visit_date || '').split('T')[1] || getISTCurrentTimeStr()).slice(0, 5)

  const disabledVisitTimeSlots = useMemo(() => getDisabledPastTimeSlots(visitDatePart), [visitDatePart])

  const isVisitDateTimeInPast = (dtStr) => {
    if (!dtStr || !dtStr.includes('T')) return false
    const [dPart, tPart] = dtStr.split('T')
    const todayStr = getISTTodayDateStr()
    if (dPart < todayStr) return true
    if (dPart === todayStr && (tPart || '').slice(0, 5) < getISTCurrentTimeStr()) return true
    return false
  }

  const applyAgeBasedScanTypeSuggestion = useCallback(({ dob = '', age = '', unit = 'Years' }) => {
    const suggested = suggestScanTypeFromPatient({ dob, age, unit })
    if (!suggested) return
    setScanTypeManuallySelected(false)
    setNewVisitInput((prev) => {
      if (prev.scan_type === suggested) return prev
      return {
        ...prev,
        scan_type: suggested,
        report_template_id: '',
      }
    })
  }, [])

  const countries = getAllCountries()
  const [remoteStates, setRemoteStates] = useState([])
  useEffect(() => {
    let active = true
    const local = getStatesForCountry(formData.country)
    if (local.length > 0 || !formData.country) {
      setRemoteStates([])
      return () => { active = false }
    }
    fetchStatesForCountry(formData.country).then((list) => {
      if (active) setRemoteStates(list)
    })
    return () => { active = false }
  }, [formData.country])

  const localStates = getStatesForCountry(formData.country)
  const availableStates = localStates.length > 0 ? localStates : remoteStates
  const availableCities = getCitiesForState(formData.state, formData.country)
  const ethnicOrigins = ['Indian', 'Asian', 'African', 'European']
  const [scanTypeMenuOpen, setScanTypeMenuOpen] = useState(false)
  const [scanTypeMenuStyle, setScanTypeMenuStyle] = useState(null)
  const scanTypeMenuRef = useRef(null)
  const scanTypePortalRef = useRef(null)
  const updateScanTypeMenuPosition = useCallback(() => {
    const trigger = scanTypeMenuRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const margin = 12
    const gap = 4
    const width = Math.max(rect.width, 210)
    const left = Math.max(margin, Math.min(rect.left, vw - width - margin))
    const estimatedHeight = 168
    const spaceBelow = Math.max(0, vh - rect.bottom - gap - margin)
    const spaceAbove = Math.max(0, rect.top - gap - margin)
    const openUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow
    setScanTypeMenuStyle({
      position: 'fixed',
      left: `${Math.round(left)}px`,
      width: `${Math.round(width)}px`,
      zIndex: 9999,
      ...(openUp
        ? { bottom: `${Math.round(vh - rect.top + gap)}px`, top: undefined }
        : { top: `${Math.round(rect.bottom + gap)}px`, bottom: undefined }),
    })
  }, [])
  useEffect(() => {
    if (!scanTypeMenuOpen) return
    updateScanTypeMenuPosition()
    const handleOutside = (e) => {
      const inTrigger = scanTypeMenuRef.current && scanTypeMenuRef.current.contains(e.target)
      const inPortal = scanTypePortalRef.current && scanTypePortalRef.current.contains(e.target)
      if (!inTrigger && !inPortal) {
        setScanTypeMenuOpen(false)
      }
    }
    const handleReposition = () => updateScanTypeMenuPosition()
    document.addEventListener('mousedown', handleOutside)
    window.addEventListener('resize', handleReposition)
    window.addEventListener('scroll', handleReposition, true)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('resize', handleReposition)
      window.removeEventListener('scroll', handleReposition, true)
    }
  }, [scanTypeMenuOpen, updateScanTypeMenuPosition])
  const salutations = ['Mr.', 'Mrs.', 'Ms.', 'Dr.', 'Baby', 'Master']
  const maritalStatuses = ['Single', 'Married', 'Divorced', 'Widowed', 'Separated']
  const [referralOptions, setReferralOptions] = useState([
    'Self',
    'Dr. Arvind Swamy',
    'Dr. Sunita Kulkarni',
    'Dr. Rajesh V. Varma',
    'Dr. Meenakshi Sundaram',
    'Dr. Suresh Hegde',
    'Dr. Anil Kumar Mehta',
    'Dr. Preeti Deshmukh',
    'Dr. Vikramaditya Singh',
    'Dr. Farhan Ahmed',
    'Dr. Shalini Reddy',
    'Dr. Sanjay Joshi',
    'Dr. Gayatri Nair',
    'Dr. Harish Chandra',
    'Dr. Radhika Agarwal',
    'Dr. Pradeep Rao',
    'Fortis Heart Institute',
    'Motherhood Hospital',
    "Rainbow Children's Hospital",
    'Apollo Hospitals',
    'Max Super Speciality Hospital',
    'Manipal Hospital',
    'AIIMS Cardiology Center',
    'Lilavati Hospital & Research Centre',
    'Narayana Health City',
    'Cloudnine Hospital',
    'Sahyadri Hospital',
    'Aster Medcity',
    'Columbia Asia Hospital',
    'Medanta The Medicity',
    'Care Hospitals',
  ])

  useEffect(() => {
    const loadClinicVisits = () => {
      patientService
        .getAllVisits()
        .then((res) => setExistingClinicVisits(Array.isArray(res?.data) ? res.data : []))
        .catch(() => {})
    }
    loadClinicVisits()
    window.addEventListener('echoai_visits_updated', loadClinicVisits)
    return () => window.removeEventListener('echoai_visits_updated', loadClinicVisits)
  }, [])

  const bookedVisitSlotsForDate = useMemo(() => {
    const dateKey = String((newVisitInput?.visit_date || '').split('T')[0] || '').slice(0, 10)
    if (!dateKey) return []
    const booked = []
    existingClinicVisits.forEach((v) => {
      const status = String(v?.appointment_status || '').trim().toLowerCase()
      if (status === 'cancelled' || status === 'canceled') return
      const dtStr = String(v?.visit_date || '')
      if (dtStr.slice(0, 10) !== dateKey) return
      const tPart = dtStr.split('T')[1]
      if (tPart && tPart.length >= 5) booked.push(tPart.slice(0, 5))
    })
    // Also include staged visits added on this form before saving
    visits.forEach((v) => {
      const dtStr = String(v?.visit_date || '')
      if (dtStr.slice(0, 10) !== dateKey) return
      const tPart = dtStr.split('T')[1]
      if (tPart && tPart.length >= 5) booked.push(tPart.slice(0, 5))
    })
    return Array.from(new Set(booked))
  }, [existingClinicVisits, visits, newVisitInput?.visit_date])

  const loadReferralDoctors = useCallback(async () => {
    try {
      const res = await referralDoctorService.getReferralDoctors()
      const docs = res.data || []
      const list = []
      docs.forEach((d) => {
        if (d.name && !list.includes(d.name)) list.push(d.name)
        if (d.hospital && !list.includes(d.hospital)) list.push(d.hospital)
        if (d.institution_name && !list.includes(d.institution_name)) list.push(d.institution_name)
        const fullName = `${d.first_name || ''} ${d.last_name || ''}`.trim()
        if (fullName && !list.includes(fullName)) list.push(fullName)
      })
      if (list.length > 0) {
        setReferralOptions((prev) => Array.from(new Set(['Self', ...prev, ...list])))
      }
    } catch {}
  }, [])

  useEffect(() => {
    loadReferralDoctors()
  }, [loadReferralDoctors])

  // Patient ID is entered manually by user; do NOT auto-fill or auto-increment.
  // Load templates for the visit section and auto-select matching template for scan type.
  useEffect(() => {
    workspaceService.getTemplates()
      .then((res) => {
        setTemplates(res.data || [])
      })
      .catch(() => setTemplates([]))
  }, [])

  const requiredFieldMessages = {
    patient_id: 'Patient ID is required',
    salutation: 'Salutation is required',
    first_name: 'First Name is required',
    last_name: 'Last Name is required',
    dob: 'Date of Birth is required',
    gender: 'Gender is required',
    street: 'Street Address is required',
    country: 'Country is required',
    state: 'State is required',
  }

  const syncFieldError = useCallback((field, value, submitted) => {
    const hasValue = String(value ?? '').trim().length > 0
    setFormErrors((prev) => {
      if (hasValue) {
        if (!prev[field]) return prev
        const next = { ...prev }
        delete next[field]
        return next
      }
      if (submitted && requiredFieldMessages[field]) {
        if (prev[field] === requiredFieldMessages[field]) return prev
        return { ...prev, [field]: requiredFieldMessages[field] }
      }
      return prev
    })
  }, [])

  const updateFormField = (field, value) => {
    if (field === 'taluk' || field === 'area' || field === 'district_city') {
      autoFilledAddressRef.current[field] = false
    }
    let nextValue = value
    if ((field === 'first_name' || field === 'last_name') && typeof value === 'string' && value.length > 0) {
      nextValue = value.charAt(0).toUpperCase() + value.slice(1)
    }
    setFormData((prev) => ({ ...prev, [field]: nextValue }))
    syncFieldError(field, nextValue, hasSubmitted)
    if (field === 'age') {
      applyAgeBasedScanTypeSuggestion({ dob: formData.dob, age: nextValue, unit: formData.age_unit })
    }
  }

  const clearFieldError = useCallback((field) => {
    setFormErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
    if (field === 'referral_doctor') {
      setVisitFormError('')
    }
  }, [])

  const computeValidationErrors = useCallback(() => {
    const errors = {}
    if (!formData.salutation?.trim()) errors.salutation = 'Salutation is required'
    const isAutoIdMode = currentUser.isFrontDesk || patientIdConfig.idMode !== 'Manual ID'
    if (!formData.patient_id?.trim()) {
      errors.patient_id = 'Patient ID is required'
    } else {
      const pid = formData.patient_id.trim()
      const isAlphanumeric = /^[a-zA-Z0-9]+$/.test(pid)
      const hasDigit = /\d/.test(pid)
      const manualPrefix = (patientIdConfig.prefix || 'TM').toUpperCase()
      if (!isAlphanumeric) {
        errors.patient_id = 'Patient ID must be strictly alphanumeric (letters and numbers only, no special characters)'
      } else if (!isAutoIdMode && !pid.toUpperCase().startsWith(manualPrefix)) {
        errors.patient_id = `Patient ID must start with "${manualPrefix}" (e.g. ${manualPrefix}1001234)`
      } else if (!hasDigit) {
        errors.patient_id = `Patient ID cannot be alphabets only. It must contain numbers (e.g. ${manualPrefix}1001234)`
      }
    }
    if (!formData.first_name?.trim()) {
      errors.first_name = 'First Name is required'
    } else if (!/^[A-Za-z][A-Za-z\s.'-]*$/.test(formData.first_name.trim())) {
      errors.first_name = 'First Name must contain letters only'
    }
    if (!formData.last_name?.trim()) {
      errors.last_name = 'Last Name is required'
    } else if (!/^[A-Za-z][A-Za-z\s.'-]*$/.test(formData.last_name.trim())) {
      errors.last_name = 'Last Name must contain letters only'
    }
    if (!formData.dob?.trim()) errors.dob = 'Date of Birth is required'
    if (!formData.gender?.trim()) errors.gender = 'Gender is required'
    if (!formData.street?.trim()) errors.street = 'Street Address is required'
    if (!formData.country?.trim()) errors.country = 'Country is required'
    if (!formData.state?.trim()) errors.state = 'State is required'
    if (String(formData.country || 'India').trim().toLowerCase() === 'india') {
      const zipDigits = String(formData.zip_code || '').trim()
      if (zipDigits && !/^\d{6}$/.test(zipDigits)) {
        errors.zip_code = 'Enter a valid 6-digit Indian pincode'
      }
    }
    const currentDialCode = getDialCode(formData.country)
    const primaryPhoneErr = validatePhoneForCountry(formData.mobile, formData.country, currentDialCode, {
      required: true,
      fieldLabel: 'Primary Number',
    })
    if (primaryPhoneErr) {
      errors.mobile = primaryPhoneErr
    }
    const altPhoneErr = validatePhoneForCountry(formData.phone1, formData.country, currentDialCode, {
      required: false,
      fieldLabel: 'Alternate Number',
    })
    if (altPhoneErr) {
      errors.phone1 = altPhoneErr
    }
    if (visits.length === 0 && !newVisitInput.referral_doctor?.trim() && !formData.family_doctor?.trim()) {
      errors.referral_doctor = 'Referral Doctor / Institute is required'
    }
    return errors
  }, [
    currentUser.isFrontDesk,
    formData,
    newVisitInput.referral_doctor,
    patientIdConfig.idMode,
    patientIdConfig.prefix,
    visits.length,
  ])

  const validatePatientInfo = () => {
    setHasSubmitted(true)
    const errors = computeValidationErrors()
    setFormErrors(errors)
    setSubmitError(Object.keys(errors).length > 0 ? 'Please fill in all mandatory patient fields before saving.' : '')
    return errors
  }

  useEffect(() => {
    if (!hasSubmitted) return
    const errors = computeValidationErrors()
    if (phoneFocused.mobile && formData.mobile) {
      delete errors.mobile
    }
    if (phoneFocused.phone1 && formData.phone1) {
      delete errors.phone1
    }
    setFormErrors(errors)
    setSubmitError(Object.keys(errors).length > 0 ? 'Please fill in all mandatory patient fields before saving.' : '')
  }, [hasSubmitted, computeValidationErrors, phoneFocused.mobile, phoneFocused.phone1, formData.mobile, formData.phone1])

  const handleDobChange = useCallback((dob) => {
    const calculated = calculateAgeWithUnit(dob)
    const nextUnit = calculated.unit || formData.age_unit || 'Years'
    setFormData(prev => ({
      ...prev,
      dob,
      age: calculated.age,
      age_unit: calculated.unit || prev.age_unit || 'Years'
    }))
    applyAgeBasedScanTypeSuggestion({ dob, age: calculated.age, unit: nextUnit })
    syncFieldError('dob', dob, hasSubmitted)
  }, [applyAgeBasedScanTypeSuggestion, formData.age_unit, hasSubmitted, syncFieldError])

  const handleCountryChange = useCallback((country) => {
    const nextDialCode = getDialCode(country)
    autoFilledAddressRef.current.state = false
    autoFilledAddressRef.current.district_city = false
    setFormData(prev => ({ ...prev, country, state: '', district_city: '' }))
    setZipLookupStatus('')
    setZipLookupMessage('')
    syncFieldError('country', country, hasSubmitted)
    syncFieldError('state', '', hasSubmitted)
    setFormErrors((prev) => {
      const next = { ...prev }
      if (hasSubmitted || formData.mobile) {
        const err = validatePhoneForCountry(formData.mobile, country, nextDialCode, {
          required: hasSubmitted,
          fieldLabel: 'Primary Number',
        })
        if (err) next.mobile = err
        else delete next.mobile
      }
      if (formData.phone1) {
        const altErr = validatePhoneForCountry(formData.phone1, country, nextDialCode, {
          required: false,
          fieldLabel: 'Alternate Number',
        })
        if (altErr) next.phone1 = altErr
        else delete next.phone1
      }
      return next
    })
  }, [formData.mobile, formData.phone1, hasSubmitted, syncFieldError])

  const handleStateChange = useCallback((state) => {
    autoFilledAddressRef.current.state = false
    autoFilledAddressRef.current.district_city = false
    autoFilledAddressRef.current.taluk = false
    autoFilledAddressRef.current.zip_code = false
    setMultiplePincodes([])
    setZipLookupStatus('')
    setZipLookupMessage('')
    setFormData(prev => ({ ...prev, state, district_city: '', taluk: '', zip_code: '' }))
    syncFieldError('state', state, hasSubmitted)
  }, [hasSubmitted, syncFieldError])

  const handleDistrictChange = useCallback((district_city) => {
    autoFilledAddressRef.current.district_city = false
    autoFilledAddressRef.current.taluk = false
    autoFilledAddressRef.current.zip_code = false
    setMultiplePincodes([])
    setZipLookupStatus('')
    setZipLookupMessage('')
    setFormData(prev => ({ ...prev, district_city, taluk: '', zip_code: '' }))
  }, [])

  const handleTalukChange = useCallback((taluk) => {
    autoFilledAddressRef.current.taluk = false
    autoFilledAddressRef.current.zip_code = false
    setMultiplePincodes([])
    setFormData(prev => ({ ...prev, taluk }))
  }, [])

  const handleZipChange = useCallback((zip) => {
    autoFilledAddressRef.current.zip_code = false
    setMultiplePincodes([])
    setFormData(prev => ({ ...prev, zip_code: zip }))
    if (!String(zip || '').trim()) {
      setZipLookupStatus('')
      setZipLookupMessage('')
    }
  }, [])

  // Scenario A: Forward lookup (PIN / Postal code -> State, District/City, Taluk, Area)
  useEffect(() => {
    if (skipNextForwardLookupRef.current) {
      skipNextForwardLookupRef.current = false
      return undefined
    }
    const formatCheck = validatePostalCodeFormat(formData.zip_code, formData.country)
    if (!formatCheck.supported || !formatCheck.valid) {
      setZipLookupStatus('')
      setZipLookupMessage('')
      return undefined
    }

    const reqSeq = ++forwardLookupSeqRef.current
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setZipLookupStatus('loading')
      setZipLookupMessage('')
      setMultiplePincodes([])
      try {
        const result = await lookupPostalCode({
          postalCode: formData.zip_code,
          country: formData.country,
          signal: controller.signal,
        })
        if (controller.signal.aborted || reqSeq !== forwardLookupSeqRef.current) return

        if (result.status === 'not_found' || result.status === 'invalid_format') {
          setZipLookupStatus('not_found')
          setZipLookupMessage('Invalid or unavailable PIN code — please check or enter address manually')
          return
        }

        if (result.status === 'error') {
          setZipLookupStatus('error')
          setZipLookupMessage('Unable to auto-fill postal code — please enter address manually')
          return
        }

        const autoFilled = autoFilledAddressRef.current
        skipNextReverseLookupRef.current = true
        setFormData((prev) => {
          const next = { ...prev }

          if (result.data.state) {
            const matchedState = findMatchingOption(
              getStatesForCountry(prev.country),
              result.data.state,
            ) || result.data.state
            next.state = matchedState
            autoFilled.state = true
            syncFieldError('state', matchedState, hasSubmitted)
          }

          if (result.data.district) {
            const stateForCities = next.state || prev.state
            const cityOptions = getCitiesForState(stateForCities, prev.country)
            const matchedCity =
              findMatchingOption(cityOptions, result.data.district) || result.data.district
            next.district_city = matchedCity
            autoFilled.district_city = true
          }

          next.taluk = result.data.taluk || ''
          autoFilled.taluk = Boolean(result.data.taluk)

          if (result.data.area && (!prev.area || autoFilled.area)) {
            next.area = result.data.area
            autoFilled.area = true
          }

          return next
        })

        setZipLookupStatus('found')
        setZipLookupMessage('✓ Address details auto-filled')
      } catch (err) {
        if (err?.name === 'AbortError') return
        setZipLookupStatus('error')
        setZipLookupMessage('Unable to auto-fill postal code — please enter address manually')
      }
    }, 400)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [formData.zip_code, formData.country, hasSubmitted, syncFieldError])

  // Scenario B: Reverse lookup (State + District/City + Taluk -> PIN code)
  useEffect(() => {
    if (skipNextReverseLookupRef.current) {
      skipNextReverseLookupRef.current = false
      return undefined
    }
    const countryNorm = String(formData.country || 'India').trim().toLowerCase()
    if (countryNorm !== 'india') return undefined
    if (!formData.state || (!formData.district_city && !formData.taluk)) return undefined
    const currentZip = String(formData.zip_code || '').trim()
    if (currentZip && !autoFilledAddressRef.current.zip_code) return undefined

    const reqSeq = ++reverseLookupSeqRef.current
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setZipLookupStatus('loading')
      setZipLookupMessage('')
      setMultiplePincodes([])
      try {
        const res = await lookupPostalCodesByLocation({
          state: formData.state,
          district: formData.district_city,
          taluk: formData.taluk,
          signal: controller.signal,
        })
        if (controller.signal.aborted || reqSeq !== reverseLookupSeqRef.current) return

        if (res.status === 'unique' && res.pincode) {
          skipNextForwardLookupRef.current = true
          autoFilledAddressRef.current.zip_code = true
          setFormData((prev) => ({ ...prev, zip_code: res.pincode }))
          setZipLookupStatus('found')
          setZipLookupMessage('✓ PIN code auto-detected')
        } else if (res.status === 'multiple' && res.pincodes.length > 1) {
          setMultiplePincodes(res.pincodes)
          setZipLookupStatus('multiple')
          setZipLookupMessage('Multiple PIN codes match this location — please select one:')
        } else {
          setZipLookupStatus('')
          setZipLookupMessage('')
        }
      } catch (err) {
        if (err?.name === 'AbortError') return
        setZipLookupStatus('')
        setZipLookupMessage('')
      }
    }, 450)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [formData.country, formData.state, formData.district_city, formData.taluk, formData.zip_code])

  const [confirmModalOpen, setConfirmModalOpen] = useState(false)
  const [pendingSubmitMode, setPendingSubmitMode] = useState('save')
  const [duplicateMatches, setDuplicateMatches] = useState([])

  const executeSave = async () => {
    if (isSubmitting) return
    const activeUser = getCurrentUser()
    const isFrontDeskUser = Boolean(activeUser?.isFrontDesk)
    const shouldGoToReport = !isFrontDeskUser && (pendingSubmitMode === 'reporting' || pendingSubmitMode === 'save')
    const shouldSchedule = pendingSubmitMode === 'schedule'
    setSubmitError('')
    setIsSubmitting(true)
    try {
      const payload = {
        ...formData,
        aadhar_number: formData.aadhaar_no,
        abha_number: formData.abha_no,
        auto_generate_id: isFrontDeskUser || patientIdConfig.idMode !== 'Manual ID',
      }
      const patientResult = await patientService.createPatient(payload)
      const patient = patientResult.data

      const visitsToCreate = visits.filter((item) => item.visit_date)
      if (visitsToCreate.length === 0 && newVisitInput.visit_date) {
        visitsToCreate.push({
          ...newVisitInput,
          referral_doctor: newVisitInput.referral_doctor || formData.family_doctor || '',
        })
      }

      const createdVisits = []
      for (const visit of visitsToCreate) {
        const { id, ...visitPayload } = visit
        const vType = String(visitPayload.scan_type || visitPayload.visit_type || '').toLowerCase()
        const isConsultOnly = vType === 'doctor consultation'
        // Patients created directly from New Patient are already registered and converted to a Visit immediately
        const result = await patientService.addVisit(patient.id, {
          ...visitPayload,
          appointment_status: isConsultOnly ? 'Consultation Not Started' : 'Not Started',
        })
        createdVisits.push(result.data)
      }

      // Collect Echo scan types from added/staged visits (skip creating scan row for Doctor Consultation-only visits)
      const visitScanTypes = Array.from(
        new Set(
          visitsToCreate
            .map((v) => v.report_template_id || v.scan_type)
            .filter(Boolean)
        )
      )
      const echoScanTypes = visitScanTypes.filter(
        (st) => String(st).trim().toLowerCase() !== 'doctor consultation'
      )
      const effectiveScans =
        visitScanTypes.length > 0 ? echoScanTypes : ['Adult Echo']

      for (const scanType of effectiveScans) {
        await scanService.createScan({
          patient_id: patient.id,
          patient_display_id: patient.patient_id,
          visit_id: createdVisits[0]?.id || '',
          scan_type: scanType,
          status: 'Scan not started',
          normal: 1,
        })
      }

      window.dispatchEvent(new Event('echoai_patients_updated'))
      window.dispatchEvent(new Event('echoai_visits_updated'))
      window.dispatchEvent(new Event('echoai_scans_updated'))

      setConfirmModalOpen(false)
      if (shouldGoToReport) {
        const firstType = visitScanTypes[0] || effectiveScans[0] || 'Adult Echo'
        if (String(firstType).trim().toLowerCase() === 'doctor consultation') {
          navigate(`/consultation-report?patient=${patient.id}&visit=${createdVisits[0]?.id || ''}`)
        } else {
          navigate(`/echo-studies?patient=${patient.id}&visit=${createdVisits[0]?.id || ''}&type=${encodeURIComponent(firstType)}`)
        }
      } else if (shouldSchedule) {
        navigate(`/visits?patient=${patient.id}`)
      } else {
        navigate('/patients')
      }
    } catch (error) {
      console.error('Error creating patient:', error)
      setSubmitError(error.response?.data?.detail || 'Unable to create the patient. Please check the required fields and try again.')
      setConfirmModalOpen(false)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const errors = validatePatientInfo()
    if (Object.keys(errors).length > 0) {
      setSubmitError('Please fill in all mandatory patient fields before saving.')
      const firstField = Object.keys(errors)[0]
      const el = document.getElementById(`field-${firstField}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.focus?.()
      }
      return
    }
    if (visits.length === 0 && newVisitInput.visit_date && isVisitDateTimeInPast(newVisitInput.visit_date)) {
      setVisitFormError('Appointment date and time cannot be in the past.')
      setSubmitError('Appointment date and time cannot be in the past.')
      const el = document.getElementById('visit-date-input')
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.focus?.()
      }
      return
    }
    const mode = e.nativeEvent.submitter?.value === 'reporting'
      ? 'reporting'
      : e.nativeEvent.submitter?.value === 'schedule'
        ? 'schedule'
        : 'save'
    setSubmitError('')
    setPendingSubmitMode(mode)
    try {
      const allRes = await patientService.getPatients()
      const matches = findDuplicatePatients(allRes?.data || [], {
        patient_id: formData.patient_id,
        first_name: formData.first_name,
        last_name: formData.last_name,
        gender: formData.gender,
        dob: formData.dob,
        mobile: formData.mobile || formData.phone1,
        street: formData.street || formData.address,
        city: formData.district_city || formData.city,
        state: formData.state,
        pincode: formData.zip_code || formData.pincode,
      })
      setDuplicateMatches(matches)
    } catch {
      setDuplicateMatches([])
    }
    setConfirmModalOpen(true)
  }

  const handleAddVisitDirect = () => {
    const errors = validatePatientInfo()
    if (Object.keys(errors).length > 0) {
      const firstField = Object.keys(errors)[0]
      const el = document.getElementById(`field-${firstField}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.focus?.()
      }
      return
    }
    setVisitFormError('')

    const visitDate = newVisitInput.visit_date || getInitialVisitDate()
    if (isVisitDateTimeInPast(visitDate)) {
      setVisitFormError('Appointment date and time cannot be in the past.')
      return
    }
    const selectedTmpl = templates.find((t) => String(t.id) === String(newVisitInput.report_template_id))
    const entryScanType = newVisitInput.scan_type || selectedTmpl?.scan_type || 'Adult Echo'
    const entryReferralDoctor = newVisitInput.referral_doctor || formData.family_doctor || ''
    if (!entryReferralDoctor.trim()) {
      setVisitAddAttempted(true)
      setFormErrors((prev) => ({ ...prev, referral_doctor: 'Referral Doctor / Institute is required' }))
      setVisitFormError('Referral Doctor / Institute is required')
      const el = document.getElementById('field-referral_doctor')
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.focus?.()
      }
      return
    }
    setVisitAddAttempted(false)
    clearFieldError('referral_doctor')
    const newEntry = {
      id: Date.now(),
      visit_date: visitDate,
      scan_type: entryScanType,
      report_template_id: newVisitInput.report_template_id,
      referral_doctor: entryReferralDoctor,
      notes: newVisitInput.notes || '',
      image_count: 0,
      avi: 0,
      pregnancy: 0,
      ob: '',
    }
    setVisits((prev) => [...prev, newEntry])
    if (entryReferralDoctor) {
      setFormData((prev) => ({ ...prev, family_doctor: entryReferralDoctor }))
    }
    setNewVisitInput((prev) => ({
      ...prev,
      notes: '',
    }))

    // Show confirmation message for 3.5s only when a visit is added
    if (visitLinkedMsgTimerRef.current) {
      clearTimeout(visitLinkedMsgTimerRef.current)
    }
    setShowVisitLinkedMsg(true)
    visitLinkedMsgTimerRef.current = setTimeout(() => {
      setShowVisitLinkedMsg(false)
    }, 3500)
  }

  const handleAddVisit = () => {
    handleAddVisitDirect()
  }

  const handleUpdateVisit = (id, field, value) => setVisits(visits.map(v => v.id === id ? { ...v, [field]: value } : v))
  const handleDeleteVisit = (id) => setVisits(visits.filter(v => v.id !== id))

  const inputClass = "w-full px-3 py-2 border border-slate-300 rounded-lg bg-white hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 transition"
  const selectClass = "w-full px-3 py-2 pr-8 border border-slate-300 rounded-lg bg-white hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 transition appearance-none"
  const labelClass = "block text-xs font-medium text-slate-700 mb-1.5"
  const dialCode = getDialCode(formData.country)
  const phoneRule = getPhoneRuleForCountry(formData.country)

  const getGenderForSalutation = (salutationValue) => {
    const normalized = String(salutationValue || '').trim().replace(/\.+$/, '').toLowerCase()
    if (['ms', 'mrs', 'miss'].includes(normalized)) return 'F'
    if (['mr', 'master'].includes(normalized)) return 'M'
    return null
  }

  const getInputClass = (field) =>
    formErrors[field]
      ? "w-full px-3 py-2 border border-red-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-500 transition ring-1 ring-red-500 bg-red-50/10"
      : inputClass

  const getSelectClass = (field) =>
    formErrors[field]
      ? "w-full px-3 py-2 pr-8 border border-red-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-500 transition appearance-none bg-white ring-1 ring-red-500"
      : selectClass

  const formatReviewDob = (dob) => {
    if (!dob) return '—'
    const match = String(dob).trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (match) return `${match[3]}-${match[2]}-${match[1]}`
    return dob
  }

  const formatReviewAge = () => {
    if (formData.dob) {
      const parts = computeAgeParts(formData.dob)
      if (parts) {
        if (parts.years >= 1) {
          const yLabel = parts.years === 1 ? 'Year' : 'Years'
          const mLabel = parts.months === 1 ? 'Month' : 'Months'
          return parts.months > 0 ? `${parts.years} ${yLabel} ${parts.months} ${mLabel}` : `${parts.years} ${yLabel}`
        }
        return `${parts.months} ${parts.months === 1 ? 'Month' : 'Months'}`
      }
    }
    if (formData.age !== '' && formData.age !== undefined) {
      const numAge = Number(formData.age)
      const unit = formData.age_unit || 'Years'
      if (unit === 'Months' && Number.isFinite(numAge) && numAge >= 12) {
        const yrs = Math.floor(numAge / 12)
        const mos = Math.floor(numAge % 12)
        const yLabel = yrs === 1 ? 'Year' : 'Years'
        const mLabel = mos === 1 ? 'Month' : 'Months'
        return mos > 0 ? `${yrs} ${yLabel} ${mos} ${mLabel}` : `${yrs} ${yLabel}`
      }
      return `${formData.age} ${unit}`
    }
    return '—'
  }

  const formatReviewVisitDateTime = (val) => {
    if (!val) return '—'
    const match = String(val).trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}:\d{2}(?::\d{2})?))?/)
    if (match) {
      const datePart = `${match[3]}-${match[2]}-${match[1]}`
      return match[4] ? `${datePart} ${match[4]}` : datePart
    }
    return String(val).replace('T', ' ')
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="h-full overflow-auto bg-white">
        <div className="w-full space-y-6">
          {/* Basic Information */}
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/50">
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <User className="w-4 h-4 text-teal-600" /> Basic Information
                  </h2>
                </div>
                <div className="p-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <label className={labelClass}>Patient ID *</label>
                      <input
                        id="field-patient_id"
                        type="text"
                        autoComplete="off"
                        className={getInputClass('patient_id')}
                        value={formData.patient_id}
                        onChange={(e) => {
                          let sanitized = e.target.value.replace(/[^a-zA-Z0-9]/g, '')
                          const manualPrefix = (patientIdConfig.prefix || 'TM').toUpperCase()
                          if (
                            patientIdConfig.idMode === 'Manual ID' &&
                            sanitized.toUpperCase().startsWith(manualPrefix)
                          ) {
                            sanitized = manualPrefix + sanitized.slice(manualPrefix.length)
                          }
                          updateFormField('patient_id', sanitized)
                        }}
                        placeholder={`e.g. ${(patientIdConfig.prefix || 'TM').toUpperCase()}1001234`}
                      />
                      {formErrors.patient_id && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.patient_id}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Salutation *</label>
                      <AddableSelect
                        field="patient_salutation"
                        className={getSelectClass('salutation')}
                        options={salutations}
                        value={formData.salutation}
                        onChange={(value) => {
                          const mappedGender = getGenderForSalutation(value)
                          setFormData((prev) => ({
                            ...prev,
                            salutation: value,
                            ...(mappedGender ? { gender: mappedGender } : {}),
                          }))
                          syncFieldError('salutation', value, hasSubmitted)
                          clearFieldError('salutation')
                          if (mappedGender) {
                            clearFieldError('gender')
                          }
                        }}
                      />
                      {formErrors.salutation && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.salutation}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>First Name *</label>
                      <input
                        id="field-first_name"
                        type="text"
                        className={getInputClass('first_name')}
                        value={formData.first_name}
                        onChange={(e) => updateFormField('first_name', e.target.value)}
                      />
                      {formErrors.first_name && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.first_name}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Last Name *</label>
                      <input
                        id="field-last_name"
                        type="text"
                        className={getInputClass('last_name')}
                        value={formData.last_name}
                        onChange={(e) => updateFormField('last_name', e.target.value)}
                        placeholder="Last Name"
                      />
                      {formErrors.last_name && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.last_name}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Parent / Spouse Name</label>
                      <input
                        id="field-parent_spouse_name"
                        type="text"
                        className={inputClass}
                        value={formData.parent_spouse_name}
                        onChange={(e) => updateFormField('parent_spouse_name', e.target.value)}
                        placeholder="Parent / Spouse Name"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Date of Birth *</label>
                      <CustomDatePicker
                        id="field-dob"
                        max={getISTTodayDateStr()}
                        error={formErrors.dob}
                        className={`h-10 ${getInputClass('dob')}`}
                        value={formData.dob}
                        onChange={(e) => handleDobChange(e.target.value)}
                      />
                      {formErrors.dob && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.dob}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Age (from DOB)</label>
                      <input
                        type="text"
                        readOnly
                        className={`${inputClass} bg-slate-100 text-slate-700 cursor-not-allowed`}
                        value={(() => {
                          if (!formData.dob) return ''
                          const birth = new Date(`${String(formData.dob).slice(0, 10)}T00:00:00`)
                          if (Number.isNaN(birth.getTime())) return ''
                          const today = new Date()
                          today.setHours(0, 0, 0, 0)
                          if (birth > today) return ''
                          let years = today.getFullYear() - birth.getFullYear()
                          let months = today.getMonth() - birth.getMonth()
                          let days = today.getDate() - birth.getDate()
                          if (days < 0) {
                            months -= 1
                            const prevMonth = new Date(today.getFullYear(), today.getMonth(), 0)
                            days += prevMonth.getDate()
                          }
                          if (months < 0) {
                            years -= 1
                            months += 12
                          }
                          const yLabel = `${years} ${years === 1 ? 'year' : 'years'}`
                          const mLabel = `${months} ${months === 1 ? 'month' : 'months'}`
                          const dLabel = `${days} ${days === 1 ? 'day' : 'days'}`
                          return `${yLabel} ${mLabel} - ${dLabel}`
                        })()}
                        placeholder="Select Date of Birth"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Gender *</label>
                      <div
                        id="field-gender"
                        className={`flex items-center gap-3 mt-1.5 transition ${
                          formErrors.gender ? 'p-1.5 rounded-lg border border-red-500 ring-1 ring-red-500 bg-red-50/40' : 'p-1.5'
                        }`}
                      >
                        {['M', 'F', 'UA'].map(g => (
                          <label key={g} className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name="gender"
                              value={g}
                              checked={formData.gender === g}
                              onChange={(e) => updateFormField('gender', e.target.value)}
                              className="w-4 h-4 text-teal-600 focus:ring-teal-500"
                            />
                            <span className="text-sm font-medium text-slate-700">{g}</span>
                          </label>
                        ))}
                      </div>
                      {formErrors.gender && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.gender}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Marital Status</label>
                      <CustomSelect
                        className={selectClass}
                        value={formData.marital_status}
                        onChange={(e) => updateFormField('marital_status', e.target.value)}
                      >
                        <option value="">Select</option>
                        {maritalStatuses.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                        {formData.marital_status && !maritalStatuses.includes(formData.marital_status) && (
                          <option value={formData.marital_status}>{formData.marital_status}</option>
                        )}
                      </CustomSelect>
                    </div>
                    <div>
                      <label className={labelClass}>Blood Group</label>
                      <CustomSelect
                        className={selectClass}
                        value={formData.blood_group}
                        onChange={(e) => updateFormField('blood_group', e.target.value)}
                      >
                        <option value="">Select blood group</option>
                        {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                          <option key={bg} value={bg}>
                            {bg}
                          </option>
                        ))}
                      </CustomSelect>
                    </div>
                    <div>
                      <label className={labelClass}>Ethnic Origin</label>
                      <CustomSelect
                        className={selectClass}
                        value={formData.ethnic_origin || 'Indian'}
                        onChange={(e) => updateFormField('ethnic_origin', e.target.value)}
                      >
                        {ethnicOrigins.map((origin) => (
                          <option key={origin} value={origin}>
                            {origin}
                          </option>
                        ))}
                      </CustomSelect>
                    </div>
                  </div>
                </div>
              </div>

              {/* Address Information */}
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/50">
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-teal-600" /> Address Information
                  </h2>
                </div>
                <div className="p-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="lg:col-span-2">
                      <label className={labelClass}>Street Address *</label>
                      <input
                        id="field-street"
                        type="text"
                        className={getInputClass('street')}
                        value={formData.street}
                        onChange={(e) => updateFormField('street', e.target.value)}
                        placeholder="Street Address"
                      />
                      {formErrors.street && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.street}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Taluk</label>
                      <input type="text" className={inputClass} value={formData.taluk} onChange={(e) => handleTalukChange(e.target.value)} placeholder="Auto-filled by zip code" />
                    </div>
                    <div className="lg:col-span-2">
                      <label className={labelClass}>Area</label>
                      <input type="text" className={inputClass} value={formData.area} onChange={(e) => updateFormField('area', e.target.value)} />
                    </div>
                    <div>
                      <label className={labelClass}>Zip Code</label>
                      <input
                        type="text"
                        className={inputClass}
                        value={formData.zip_code}
                        onChange={(e) => handleZipChange(e.target.value)}
                        maxLength={12}
                        placeholder="Enter zip / pincode"
                      />
                      {zipLookupStatus === 'loading' && (
                        <p className="mt-1 text-xs text-slate-500 font-medium">Looking up postal code...</p>
                      )}
                      {zipLookupStatus === 'found' && zipLookupMessage && (
                        <p className="mt-1 text-xs text-teal-600 font-medium">{zipLookupMessage}</p>
                      )}
                      {zipLookupStatus === 'not_found' && zipLookupMessage && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{zipLookupMessage}</p>
                      )}
                      {zipLookupStatus === 'multiple' && zipLookupMessage && (
                        <div className="mt-1.5 space-y-1">
                          <p className="text-xs text-amber-700 font-medium">{zipLookupMessage}</p>
                          <div className="flex flex-wrap gap-1">
                            {multiplePincodes.map((pin) => (
                              <button
                                key={pin}
                                type="button"
                                onClick={() => {
                                  skipNextForwardLookupRef.current = true
                                  autoFilledAddressRef.current.zip_code = false
                                  setMultiplePincodes([])
                                  setZipLookupStatus('found')
                                  setZipLookupMessage('✓ PIN code selected')
                                  setFormData((prev) => ({ ...prev, zip_code: pin }))
                                }}
                                className="rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                              >
                                {pin}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {zipLookupStatus === 'error' && zipLookupMessage && (
                        <p className="mt-1 text-xs text-slate-500 font-medium">{zipLookupMessage}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Country *</label>
                      <div id="field-country">
                        <AddableSelect
                          field="patient_country"
                          className={getSelectClass('country')}
                          options={countries}
                          value={formData.country}
                          onChange={handleCountryChange}
                          searchable
                          searchPlaceholder="Search country..."
                          includeCustomOptions={false}
                        />
                      </div>
                      {formErrors.country && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.country}</p>
                      )}
                      {/* {dialCode && <p className="mt-1 text-xs text-slate-500">Dial code: <span className="font-semibold text-slate-700">{dialCode}</span></p>} */}
                    </div>
                    <div>
                      <label className={labelClass}>State *</label>
                      <div id="field-state">
                        <AddableSelect
                          field="patient_state"
                          className={getSelectClass('state')}
                          options={availableStates}
                          value={formData.state}
                          onChange={handleStateChange}
                          searchable
                          searchPlaceholder="Search state / province..."
                          includeCustomOptions={false}
                        />
                      </div>
                      {formErrors.state && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.state}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>District/City</label>
                      <AddableSelect field="patient_district_city" className={selectClass} options={availableCities} value={formData.district_city} onChange={handleDistrictChange} />
                    </div>
                  </div>
                </div>
              </div>

              {/* Contact Information */}
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/50">
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <Phone className="w-4 h-4 text-teal-600" /> Contact Information
                  </h2>
                </div>
                <div className="p-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className={labelClass}>Primary Number *</label>
                      <div className="flex gap-1" id="field-mobile">
                        {dialCode && <span className="flex items-center px-2.5 py-2 rounded-lg border border-slate-300 bg-slate-50 text-sm font-semibold text-slate-700 whitespace-nowrap select-none">{dialCode}</span>}
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={phoneRule.max || 15}
                          className={`${getInputClass('mobile')} flex-1`}
                          value={formData.mobile}
                          onFocus={() => setPhoneFocused((prev) => ({ ...prev, mobile: true }))}
                          onChange={(e) => {
                            const sanitized = sanitizePhoneDigits(e.target.value, formData.country)
                            setFormData((prev) => ({ ...prev, mobile: sanitized }))
                            if (visitFormError) setVisitFormError('')
                            const err = validatePhoneForCountry(sanitized, formData.country, dialCode, {
                              required: hasSubmitted,
                              fieldLabel: 'Primary Number',
                            })
                            setFormErrors((prev) => {
                              const next = { ...prev }
                              if (!err) {
                                delete next.mobile
                              } else if (sanitized.length > 0 && prev.mobile === 'Primary Number is required') {
                                delete next.mobile
                              }
                              return next
                            })
                          }}
                          onBlur={() => {
                            setPhoneFocused((prev) => ({ ...prev, mobile: false }))
                            const err = validatePhoneForCountry(formData.mobile, formData.country, dialCode, {
                              required: hasSubmitted,
                              fieldLabel: 'Primary Number',
                            })
                            setFormErrors((prev) => {
                              const next = { ...prev }
                              if (err && (formData.mobile.trim().length > 0 || hasSubmitted)) next.mobile = err
                              else delete next.mobile
                              return next
                            })
                          }}
                          placeholder={phoneRule.min === phoneRule.max ? `${phoneRule.min}-digit number` : 'Primary number'}
                        />
                      </div>
                      {formErrors.mobile && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.mobile}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Alternate Number</label>
                      <div className="flex gap-1" id="field-phone1">
                        {dialCode && <span className="flex items-center px-2.5 py-2 rounded-lg border border-slate-300 bg-slate-50 text-sm font-semibold text-slate-700 whitespace-nowrap select-none">{dialCode}</span>}
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={phoneRule.max || 15}
                          className={`${getInputClass('phone1')} flex-1`}
                          value={formData.phone1}
                          onFocus={() => setPhoneFocused((prev) => ({ ...prev, phone1: true }))}
                          onChange={(e) => {
                            const sanitized = sanitizePhoneDigits(e.target.value, formData.country)
                            setFormData((prev) => ({ ...prev, phone1: sanitized }))
                            const err = validatePhoneForCountry(sanitized, formData.country, dialCode, {
                              required: false,
                              fieldLabel: 'Alternate Number',
                            })
                            if (!err) {
                              setFormErrors((prev) => {
                                if (!prev.phone1) return prev
                                const next = { ...prev }
                                delete next.phone1
                                return next
                              })
                            }
                          }}
                          onBlur={() => {
                            setPhoneFocused((prev) => ({ ...prev, phone1: false }))
                            const err = validatePhoneForCountry(formData.phone1, formData.country, dialCode, {
                              required: false,
                              fieldLabel: 'Alternate Number',
                            })
                            setFormErrors((prev) => {
                              const next = { ...prev }
                              if (err) next.phone1 = err
                              else delete next.phone1
                              return next
                            })
                          }}
                          placeholder="Alternate number"
                        />
                      </div>
                      {formErrors.phone1 && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.phone1}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Email</label>
                      <div className="relative">
                        <input type="email" className={`${inputClass} pl-10`} value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} placeholder="Email address" />
                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Visits Section - Exactly as mockup */}
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                  <div>
                    <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-teal-600" />
                      <span>Visits ({visits.length})</span>
                    </h2>
                    <p className="text-xs text-slate-500">Add and review clinical visits for the selected patient.</p>
                  </div>
                </div>

                {/* Banner: Linked patient (shown only for 2-5 sec when a visit is added) */}
                {showVisitLinkedMsg && (
                  <div className="flex items-center gap-3 border-b border-teal-200/70 bg-teal-50/70 px-4 py-2.5 text-sm text-teal-900 transition-all">
                    <UserCheck className="h-4 w-4 text-teal-600 shrink-0" />
                    <span>
                      New visit linked to{' '}
                      <strong>
                        {formData.patient_id || 'PATIENT'}
                        {(formData.first_name || formData.last_name)
                          ? ` — ${[formData.first_name, formData.last_name].filter(Boolean).join(' ')}`
                          : ' — sample patient'}
                      </strong>
                    </span>
                  </div>
                )}

                {/* Form Row: Visit date and time, Scan type, Report template (non-FrontDesk), Referral Doctor / Institute, Visit notes, Add visit button */}
                <div className={`grid gap-3 border-b border-slate-200 bg-slate-50 p-4 ${currentUser.isFrontDesk ? 'xl:grid-cols-[360px_160px_1.3fr_1fr_auto]' : 'xl:grid-cols-[340px_140px_1fr_1.2fr_1fr_auto]'} md:grid-cols-2 lg:grid-cols-3 grid-cols-1 items-start`}>
                  <div>
                    <div className="mb-1 flex min-h-[20px] items-center">
                      <label className="block text-xs font-medium text-slate-600">
                        Visit date and time *
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <CustomDatePicker
                        id="visit-date-input"
                        min={getISTTodayDateStr()}
                        value={visitDatePart}
                        onChange={(e) => {
                          const nextDate = e.target.value
                          setVisitFormError('')
                          setNewVisitInput((prev) => ({
                            ...prev,
                            visit_date: nextDate ? `${nextDate}T${visitTimePart || '09:00'}` : '',
                          }))
                        }}
                        className="border-slate-200 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100"
                      />
                      <CustomTimePicker
                        id="visit-time-input"
                        value={visitTimePart}
                        selectedDate={visitDatePart}
                        bookedSlots={bookedVisitSlotsForDate}
                        hidePastSlots
                        disabledSlots={disabledVisitTimeSlots}
                        onChange={(e) => {
                          const nextTime = e.target.value
                          setVisitFormError('')
                          setNewVisitInput((prev) => ({
                            ...prev,
                            visit_date: `${visitDatePart || getISTTodayDateStr()}T${nextTime}`,
                          }))
                        }}
                        className="border-slate-200 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100"
                      />
                    </div>
                  </div>

                  <div ref={scanTypeMenuRef} className="relative">
                    <div className="mb-1 flex min-h-[20px] items-center justify-between gap-2">
                      <label className="block text-xs font-medium text-slate-600 whitespace-nowrap">
                        Scan type
                      </label>
                    </div>
                    {(() => {
                      const VISIT_SCAN_OPTIONS = getEligibleScanTypes({
                        gender: formData.gender,
                        dob: formData.dob,
                        age: formData.age,
                        unit: formData.age_unit,
                        includeConsultation: true,
                      })
                      const selectedTypes = String(newVisitInput.scan_type || '')
                        .split(',')
                        .map((s) => s.trim())
                        .filter((s) => s && VISIT_SCAN_OPTIONS.includes(s))
                      const effectiveSelected =
                        selectedTypes.length > 0 ? selectedTypes : [VISIT_SCAN_OPTIONS[0]]
                      const toggleType = (opt) => {
                        let next
                        if (effectiveSelected.includes(opt)) {
                          next = effectiveSelected.filter((item) => item !== opt)
                          if (next.length === 0) next = [opt]
                        } else {
                          next = [...effectiveSelected, opt]
                        }
                        setScanTypeManuallySelected(true)
                        setNewVisitInput((prev) => ({
                          ...prev,
                          scan_type: next.join(', '),
                          report_template_id: '',
                        }))
                      }
                      const displayText =
                        effectiveSelected.length > 0 ? effectiveSelected.join(', ') : 'Select scan type'
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() => setScanTypeMenuOpen((open) => !open)}
                            className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left text-sm text-slate-800 transition hover:border-slate-300 focus:border-[#0b7a53] focus:outline-none focus:ring-2 focus:ring-emerald-100 cursor-pointer"
                          >
                            <span className="truncate">{displayText}</span>
                            <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${scanTypeMenuOpen ? 'rotate-180' : ''}`} />
                          </button>
                          {scanTypeMenuOpen && scanTypeMenuStyle && createPortal(
                            <div
                              ref={scanTypePortalRef}
                              style={scanTypeMenuStyle}
                              className="rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                            >
                              {VISIT_SCAN_OPTIONS.map((opt) => {
                                const checked = effectiveSelected.includes(opt)
                                return (
                                  <label
                                    key={opt}
                                    className={`flex cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                                      checked
                                        ? 'bg-emerald-50 text-[#0b7a53]'
                                        : 'text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleType(opt)}
                                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-[#0b7a53] cursor-pointer"
                                    />
                                    <span>{opt}</span>
                                  </label>
                                )
                              })}
                            </div>,
                            document.body
                          )}
                        </>
                      )
                    })()}
                  </div>

                  {!currentUser.isFrontDesk && (
                    <div>
                      <div className="mb-1 flex min-h-[20px] items-center">
                        <label className="block text-xs font-medium text-slate-600">
                          Report template
                        </label>
                      </div>
                      <CustomSelect
                        className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg"
                        value={newVisitInput.report_template_id}
                        onChange={(e) => {
                          setNewVisitInput((prev) => ({
                            ...prev,
                            report_template_id: e.target.value,
                          }))
                        }}
                      >
                        <option value="">Select template</option>
                        <option value="Adult Echo">Adult Echo</option>
                        <option value="Fetal Echo">Fetal Echo</option>
                        <option value="Pediatric Echo">Pediatric Echo</option>
                        <option value="Doctor Consultation">Doctor Consultation</option>
                      </CustomSelect>
                    </div>
                  )}

                  <div className="min-w-[220px]">
                    <div className="mb-1 flex min-h-[20px] items-center justify-between">
                      <label className="block text-xs font-medium text-slate-600">
                        Referral Doctor / Institute *
                      </label>
                      {/* <button
                        type="button"
                        onClick={() => setIsReferralModalOpen(true)}
                        className="text-[11px] font-semibold text-teal-600 hover:text-teal-800 hover:underline"
                        title="Open Referral Doctors & Hospitals manager"
                      >
                        Manage
                      </button> */}
                    </div>
                    <div className="flex gap-1.5">
                      <div className="flex-1 min-w-0">
                        <CustomSelect
                          id="field-referral_doctor"
                          error={formErrors.referral_doctor}
                          className={`w-full h-10 px-3 text-sm rounded-lg ${
                            formErrors.referral_doctor
                              ? 'border border-red-500 ring-1 ring-red-500 bg-red-50/10'
                              : 'bg-white border border-slate-200'
                          }`}
                          value={newVisitInput.referral_doctor}
                          onChange={(e) => {
                            const val = e.target.value
                            setNewVisitInput((prev) => ({ ...prev, referral_doctor: val }))
                            setFormData((prev) => ({ ...prev, family_doctor: val }))
                            if (val.trim()) {
                              clearFieldError('referral_doctor')
                            } else if (hasSubmitted || visitAddAttempted) {
                              setFormErrors((prev) => ({ ...prev, referral_doctor: 'Referral Doctor / Institute is required' }))
                            }
                          }}
                        >
                          <option value="">Select</option>
                          {referralOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </CustomSelect>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsReferralModalOpen(true)}
                        title="Add or Manage Referral Doctor / Institute"
                        className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 shadow-xs transition"
                      >
                        <Plus className="h-4 w-4 text-teal-600" />
                      </button>
                    </div>
                    {formErrors.referral_doctor && (
                      <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.referral_doctor}</p>
                    )}
                  </div>

                  <div>
                    <div className="mb-1 flex min-h-[20px] items-center">
                      <label className="block text-xs font-medium text-slate-600">
                        Visit notes
                      </label>
                    </div>
                    <input
                      type="text"
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 placeholder:text-slate-400"
                      placeholder="Visit notes"
                      value={newVisitInput.notes}
                      onChange={(e) => setNewVisitInput({ ...newVisitInput, notes: e.target.value })}
                    />
                  </div>

                  <div>
                    <div className="mb-1 hidden min-h-[20px] md:block" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={handleAddVisitDirect}
                      disabled={!newVisitInput.visit_date}
                      className="h-10 px-4 rounded-lg bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white font-medium text-sm transition flex items-center justify-center gap-2 shadow-xs disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      <Save className="h-4 w-4" />
                      <span>Add visit</span>
                    </button>
                  </div>
                </div>

                {/* Visits Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-slate-200">
                        <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">No.</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Patient</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Visit date</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Scan type</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Referral doctor</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Notes</th>
                        <th className="px-4 py-3 text-center text-xs font-semibold text-slate-500 uppercase tracking-wider">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visits.length === 0 ? (
                        <tr>
                          <td colSpan="7" className="px-4 py-8 text-center text-sm text-slate-500">
                            No visits recorded. Click &quot;Add visit&quot; to create one.
                          </td>
                        </tr>
                      ) : (
                        visits.map((visit, index) => {
                          const displayDate = visit.visit_date
                            ? new Date(visit.visit_date).toLocaleString('en-US', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: 'numeric',
                                minute: '2-digit',
                                second: '2-digit',
                                hour12: true,
                              })
                            : '—'
                          return (
                            <tr key={visit.id || index} className="hover:bg-slate-50/80 transition">
                              <td className="px-4 py-3 text-slate-700">{index + 1}</td>
                              <td className="px-4 py-3">
                                <div className="font-semibold text-slate-900">{formData.patient_id || '—'}</div>
                                <div className="text-xs text-slate-500">
                                  {formData.first_name} {formData.last_name}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-slate-700">{displayDate}</td>
                              <td className="px-4 py-3">
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-purple-50 text-purple-700 border border-purple-200">
                                  {visit.scan_type || 'Adult Echo'}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-slate-700">
                                {visit.referral_doctor || formData.family_doctor || '—'}
                              </td>
                              <td className="px-4 py-3 text-slate-500">{visit.notes || '—'}</td>
                              <td className="px-4 py-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteVisit(visit.id)}
                                  className="text-red-500 hover:text-red-700 p-1 rounded transition hover:bg-red-50"
                                  title="Delete visit"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

          {/* Bottom Action Buttons */}
          <div className="pt-2 pb-6 px-1">
            {submitError && (
              <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
                {submitError}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => navigate('/patients')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium shadow-xs hover:bg-slate-50 hover:border-slate-400 hover:text-slate-900 active:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-400/30 cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-500" />
                <span>Cancel</span>
              </button>

              {!currentUser.isFrontDesk && (
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-teal-600 bg-teal-50/70 text-teal-800 text-sm font-semibold shadow-xs hover:bg-teal-100 hover:border-teal-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
                >
                  {isSubmitting ? (
                    <div className="w-4 h-4 border-2 border-teal-600/30 border-t-teal-600 rounded-full animate-spin" />
                  ) : (
                    <Save className="w-4 h-4 text-teal-700" />
                  )}
                  <span>Save Patient</span>
                </button>
              )}

              {currentUser.isFrontDesk && (
                <button
                  id="btn-submit-schedule"
                  type="submit"
                  value="schedule"
                  disabled={isSubmitting}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white text-sm font-semibold shadow-xs hover:shadow transition-all disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-1 cursor-pointer"
                  title="Save patient intake and proceed directly to appointment scheduling"
                >
                  {isSubmitting ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <CalendarCheck className="w-4 h-4 text-white" />
                  )}
                  <span>Save & Schedule Appointment</span>
                  <ArrowRight className="w-4 h-4 text-white" />
                </button>
              )}
            </div>
          </div>
        </div>
      </form>
      {confirmModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Review Patient Details</h3>
                <p className="text-xs text-slate-500">Please verify all patient and visit information before saving.</p>
              </div>
              <button
                type="button"
                onClick={() => !isSubmitting && setConfirmModalOpen(false)}
                disabled={isSubmitting}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-50"
                aria-label="Close review modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-sm">
              {duplicateMatches.length > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-900">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-xs font-bold">
                        Possible Duplicate Patient Detected ({duplicateMatches.length})
                      </p>
                      <p className="text-[11px] text-amber-800">
                        An existing registered patient matches all mandatory details (Patient ID, name, gender, DOB, mobile number, and address). Please verify before creating a new record.
                      </p>
                      <div className="mt-1.5 space-y-1">
                        {duplicateMatches.slice(0, 3).map((m) => (
                          <div
                            key={m.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white/80 px-2.5 py-1.5 text-[11px]"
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
                  </div>
                </div>
              )}
              {/* Basic Information */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-4">
                <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-800">
                  <User className="h-3.5 w-3.5" />
                  Basic Information
                </h4>
                <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2 md:grid-cols-3">
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Patient ID</span>
                    <span className="font-semibold text-slate-900">{formData.patient_id || 'Auto-generated'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Salutation</span>
                    <span className="font-medium text-slate-800">{formData.salutation || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">First Name</span>
                    <span className="font-semibold text-slate-900">{formData.first_name || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Last Name</span>
                    <span className="font-medium text-slate-800">{formData.last_name || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Parent / Spouse Name</span>
                    <span className="font-medium text-slate-800">{formData.parent_spouse_name || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Date of Birth</span>
                    <span className="font-medium text-slate-800">{formatReviewDob(formData.dob)}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Age</span>
                    <span className="font-medium text-slate-800">{formatReviewAge()}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Gender</span>
                    <span className="font-medium text-slate-800">{formData.gender || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Marital Status</span>
                    <span className="font-medium text-slate-800">{formData.marital_status || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Blood Group</span>
                    <span className="font-medium text-slate-800">{formData.blood_group || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Ethnic Origin</span>
                    <span className="font-medium text-slate-800">{formData.ethnic_origin || '—'}</span>
                  </div>
                </div>
              </div>

              {/* Address Information */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-4">
                <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-800">
                  <MapPin className="h-3.5 w-3.5" />
                  Address Information
                </h4>
                <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2 md:grid-cols-3">
                  <div className="sm:col-span-2">
                    <span className="block text-[11px] font-medium text-slate-500">Street Address</span>
                    <span className="font-medium text-slate-800">{formData.street || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Area</span>
                    <span className="font-medium text-slate-800">{formData.area || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Taluk</span>
                    <span className="font-medium text-slate-800">{formData.taluk || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Zip Code</span>
                    <span className="font-medium text-slate-800">{formData.zip_code || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Country</span>
                    <span className="font-medium text-slate-800">{formData.country || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">State</span>
                    <span className="font-medium text-slate-800">{formData.state || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">District / City</span>
                    <span className="font-medium text-slate-800">{formData.district_city || '—'}</span>
                  </div>
                </div>
              </div>

              {/* Contact Information */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-4">
                <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-800">
                  <Phone className="h-3.5 w-3.5" />
                  Contact Information
                </h4>
                <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-3">
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Primary Number</span>
                    <span className="font-semibold text-slate-900">
                      {formData.mobile ? `${dialCode ? `${dialCode} ` : ''}${formData.mobile}` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Alternate Number</span>
                    <span className="font-medium text-slate-800">
                      {formData.phone1 ? `${dialCode ? `${dialCode} ` : ''}${formData.phone1}` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Email</span>
                    <span className="font-medium text-slate-800 break-all">{formData.email || '—'}</span>
                  </div>
                </div>
              </div>

              {/* Visit Information */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-4">
                <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-800">
                  <Calendar className="h-3.5 w-3.5" />
                  Visit Information
                </h4>
                {visits.length > 0 ? (
                  <div className="space-y-3">
                    {visits.map((visit, idx) => (
                      <div key={visit.id || idx} className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-md border border-slate-200 bg-white p-3 sm:grid-cols-2 md:grid-cols-3">
                        <div>
                          <span className="block text-[11px] font-medium text-slate-500">Visit Date & Time</span>
                          <span className="font-medium text-slate-800">{formatReviewVisitDateTime(visit.visit_date)}</span>
                        </div>
                        <div>
                          <span className="block text-[11px] font-medium text-slate-500">Scan Type</span>
                          <span className="font-semibold text-teal-800">{visit.scan_type || '—'}</span>
                        </div>
                        <div>
                          <span className="block text-[11px] font-medium text-slate-500">Report Template</span>
                          <span className="font-medium text-slate-800">{visit.report_template_id || '—'}</span>
                        </div>
                        <div>
                          <span className="block text-[11px] font-medium text-slate-500">Referral Doctor / Institute</span>
                          <span className="font-medium text-slate-800">{visit.referral_doctor || '—'}</span>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="block text-[11px] font-medium text-slate-500">Visit Notes</span>
                          <span className="font-medium text-slate-800">{visit.notes || '—'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2 md:grid-cols-3">
                    <div>
                      <span className="block text-[11px] font-medium text-slate-500">Visit Date & Time</span>
                      <span className="font-medium text-slate-800">{formatReviewVisitDateTime(newVisitInput.visit_date)}</span>
                    </div>
                    <div>
                      <span className="block text-[11px] font-medium text-slate-500">Scan Type</span>
                      <span className="font-semibold text-teal-800">{newVisitInput.scan_type || '—'}</span>
                    </div>
                    <div>
                      <span className="block text-[11px] font-medium text-slate-500">Report Template</span>
                      <span className="font-medium text-slate-800">{newVisitInput.report_template_id || '—'}</span>
                    </div>
                    <div>
                      <span className="block text-[11px] font-medium text-slate-500">Referral Doctor / Institute</span>
                      <span className="font-medium text-slate-800">{newVisitInput.referral_doctor || '—'}</span>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="block text-[11px] font-medium text-slate-500">Visit Notes</span>
                      <span className="font-medium text-slate-800">{newVisitInput.notes || '—'}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setConfirmModalOpen(false)}
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                Back to Edit
              </button>
              <button
                type="button"
                onClick={executeSave}
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    <span>Confirm & Save</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      <ReferralDoctorModal
        open={isReferralModalOpen}
        onClose={() => setIsReferralModalOpen(false)}
        onSelect={(record) => {
          const docName =
            record.name ||
            (record.doctor_type === 'hospital'
              ? record.institution_name
              : `${record.first_name || ''} ${record.last_name || ''}`.trim()) ||
            record.hospital ||
            ''
          setFormData((prev) => ({ ...prev, family_doctor: docName }))
          setNewVisitInput((prev) => ({ ...prev, referral_doctor: docName }))
          if (docName) clearFieldError('referral_doctor')
          const itemsToAdd = [docName, record.name, record.hospital, record.institution_name].filter(Boolean)
          if (itemsToAdd.length > 0) {
            setReferralOptions((prev) => Array.from(new Set([...prev, ...itemsToAdd])))
          }
        }}
        onSaved={loadReferralDoctors}
      />
    </>
  )
}

export default NewPatient
