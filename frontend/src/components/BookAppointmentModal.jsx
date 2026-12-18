import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  FileText,
  HeartPulse,
  Info,
  MapPin,
  Plus,
  Save,
  Stethoscope,
  User,
  Users,
  X,
} from 'lucide-react'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { COUNTRY_STATES, formatPatientAge } from '../data/locationData'
import { suggestScanTypeFromPatient } from '../utils/scanTypeSuggestion'
import {
  formatISTDateTime,
  getISTCurrentTimeStr,
  getISTTodayDateStr,
  resolveRegistrationTimestamp,
} from '../utils/dateTime'
import SearchableSelect from './SearchableSelect'
import { getPatientRegistrationState, PENDING_PATIENT_ID } from '../utils/patientId'

const SECTIONS = [
  { key: 'patient', label: 'Patient Information', icon: User },
  { key: 'medical', label: 'Medical Information', icon: HeartPulse },
  { key: 'consultation', label: 'Consultation Details', icon: Stethoscope },
  { key: 'appointment', label: 'Appointment Details', icon: Calendar },
  { key: 'billing', label: 'Billing & Insurance', icon: FileText },
]

const SALUTATIONS = ['Mr.', 'Mrs.', 'Ms.', 'Dr.']
const GENDERS = ['Male', 'Female', 'Other']
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
const RELATIONSHIPS = ['Self', 'Father', 'Mother', 'Spouse', 'Son', 'Daughter', 'Guardian', 'Other']
const CONSULTATION_TYPES = ['Echo Scan', 'Doctor Consultation', 'Follow-up Visit']
const APPOINTMENT_CATEGORIES = ['Echo Scan', 'Doctor Consultation']
const SCAN_TYPES = ['Adult Echo', 'Fetal Echo', 'Pediatric Echo', 'Doctor Consultation']
const APPOINTMENT_STATUSES = ['Scheduled', 'Confirmed', 'Pending', 'Completed']
const PAYMENT_METHODS = ['Cash', 'Card', 'UPI', 'Bank Transfer', 'Insurance']
const INDIAN_STATES = COUNTRY_STATES.India || []

const getTodayDateStr = () => getISTTodayDateStr()
const getCurrentTimeStr = () => getISTCurrentTimeStr()
const formatNowDateTimeLabel = () => formatISTDateTime(new Date())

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
  blood_group: '',
  emergency_contact_relation: 'Self',
  mobile: '',
  phone2: '',
  email: '',
  street: '',
  address_line_2: '',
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
  scan_type: 'Adult Echo',
  appointment_date: getTodayDateStr(),
  appointment_time: getCurrentTimeStr(),
  assigned_doctor: defaultDoctor,
  appointment_status: 'Scheduled',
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

export default function BookAppointmentModal({
  open,
  onClose,
  patients = [],
  patientOptions = [],
  initialPatientId = '',
  initialCategory = 'Scan',
  referralOptions = ['Self'],
  consultantDoctors = [],
  currentUser,
  onOpenReferralModal,
  onBooked,
}) {
  const defaultDoctor = consultantDoctors[0] || 'Dr. Shanthi (Pediatric Cardiologist & Fetal Specialist)'
  const [activeSectionIdx, setActiveSectionIdx] = useState(0)
  const [selectedExistingId, setSelectedExistingId] = useState('')
  const [form, setForm] = useState(() => createInitialFormState(defaultDoctor))
  const [errors, setErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [saving, setSaving] = useState(false)
  const [successMsg, setSuccessMsg] = useState('')

  // Reset / initialize when modal opens
  useEffect(() => {
    if (!open) return
    setActiveSectionIdx(0)
    setErrors({})
    setSubmitError('')
    setSuccessMsg('')

    const base = createInitialFormState(defaultDoctor)
    if (initialCategory === 'Doctor') {
      base.consultation_type = 'Doctor Consultation'
      base.appointment_type = 'Doctor Consultation'
      base.scan_type = 'Doctor Consultation'
    }
    setForm(base)
    setSelectedExistingId(initialPatientId ? String(initialPatientId) : '')

    patientService
      .getNextVisitSerial()
      .then((res) => {
        const nextSNo = res?.data?.next_s_no
        if (nextSNo) {
          setForm((prev) => ({ ...prev, s_no: String(nextSNo) }))
        }
      })
      .catch(() => {})
  }, [open, initialPatientId, initialCategory, defaultDoctor])

  // Populate form when an existing patient is selected
  useEffect(() => {
    if (!open || !selectedExistingId) return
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
        first_name: p.first_name || '',
        last_name: p.last_name || '',
        gender: genderNormalized,
        dob: p.dob || '',
        blood_group: p.blood_group || '',
        emergency_contact_relation: p.emergency_contact_relation || 'Self',
        mobile: p.mobile || p.phone1 || '',
        phone2: p.phone2 || '',
        email: p.email || '',
        street: p.street || p.address || '',
        address_line_2: p.address_line_2 || p.area || '',
        city: p.district_city || p.city || '',
        state: p.state || '',
        pincode: p.zip_code || p.pincode || '',
        allergies: p.allergies || '',
        current_medicines: p.current_medicines || '',
        chronic_conditions: p.chronic_conditions || '',
        referral_doctor: p.family_doctor || p.referred_by || prev.referral_doctor || 'Self',
        scan_type: initialCategory === 'Doctor' ? 'Doctor Consultation' : suggestedScan,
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
      .catch(() => {})
  }, [open, selectedExistingId, patients, initialCategory])

  useEffect(() => {
    if (!open) return
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  const ageInfo = useMemo(() => computeAgeFromDob(form.dob), [form.dob])
  const existingPatientRecord = useMemo(
    () => patients.find((p) => String(p.id) === String(selectedExistingId)) || null,
    [patients, selectedExistingId],
  )

  const duplicateWarning = useMemo(() => {
    if (selectedExistingId) return null
    const cleanPhone = String(form.mobile || '').replace(/\D/g, '')
    if (cleanPhone.length < 10) return null
    const match = patients.find((p) => {
      const pPhone = String(p.mobile || p.phone1 || '').replace(/\D/g, '')
      return pPhone && pPhone === cleanPhone
    })
    return match || null
  }, [selectedExistingId, form.mobile, patients])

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

  const validateSection = (idx) => {
    const nextErrors = {}
    if (idx === 0) {
      if (!form.salutation) nextErrors.salutation = 'Salutation is required'
      if (!form.first_name.trim()) nextErrors.first_name = 'First name is required'
      if (!form.last_name.trim()) nextErrors.last_name = 'Last name is required'
      if (!form.gender) nextErrors.gender = 'Gender is required'
      if (!form.dob) nextErrors.dob = 'Date of birth is required'
      const phoneDigits = String(form.mobile || '').replace(/\D/g, '')
      if (!phoneDigits || phoneDigits.length < 10 || phoneDigits.length > 15) {
        nextErrors.mobile = 'Enter a valid 10-digit contact number'
      }
      if (form.phone2) {
        const altDigits = String(form.phone2).replace(/\D/g, '')
        if (altDigits.length < 10 || altDigits.length > 15) {
          nextErrors.phone2 = 'Enter a valid alternate number'
        }
      }
      if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
        nextErrors.email = 'Enter a valid email address'
      }
      if (!form.street.trim()) nextErrors.street = 'Address Line 1 is required'
      if (!form.city.trim()) nextErrors.city = 'City is required'
      if (!form.state) nextErrors.state = 'State is required'
      if (!/^\d{6}$/.test(String(form.pincode || '').trim())) {
        nextErrors.pincode = 'Enter a valid 6-digit pincode'
      }
    } else if (idx === 2) {
      if (!String(form.referral_doctor || '').trim()) nextErrors.referral_doctor = 'Referred By is required'
      if (!form.visit_date) nextErrors.visit_date = 'Date of visit is required'
      if (!form.consultation_type) nextErrors.consultation_type = 'Consultation type is required'
      if (!form.consultant_doctor) nextErrors.consultant_doctor = 'Consultant is required'
    } else if (idx === 3) {
      if (!form.appointment_type) nextErrors.appointment_type = 'Appointment type is required'
      if (!form.scan_type) nextErrors.scan_type = 'Scan type is required'
      if (!form.appointment_date) nextErrors.appointment_date = 'Appointment date is required'
      if (!form.appointment_time) nextErrors.appointment_time = 'Appointment time is required'
      if (!form.assigned_doctor) nextErrors.assigned_doctor = 'Assigned doctor is required'
    } else if (idx === 4) {
      if (form.total_fee !== '' && Number(form.total_fee) < 0) nextErrors.total_fee = 'Fee cannot be negative'
      if (form.final_fee !== '' && Number(form.final_fee) < 0) nextErrors.final_fee = 'Fee cannot be negative'
    }
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const handleNext = () => {
    if (!validateSection(activeSectionIdx)) return
    setActiveSectionIdx((prev) => Math.min(prev + 1, SECTIONS.length - 1))
  }

  const handlePrevious = () => {
    setErrors({})
    setActiveSectionIdx((prev) => Math.max(prev - 1, 0))
  }

  const handleSubmit = async (isDraft = false) => {
    setSubmitError('')
    if (!isDraft) {
      for (const idx of [0, 2, 3, 4]) {
        if (!validateSection(idx)) {
          setActiveSectionIdx(idx)
          return
        }
      }
    } else if (!form.first_name.trim() || !form.mobile.trim()) {
      setActiveSectionIdx(0)
      setSubmitError('Please enter at least First Name and Contact Number to save a draft.')
      return
    }

    setSaving(true)
    try {
      const computedAge = ageInfo.age !== '' ? ageInfo.age : existingPatientRecord?.age || null
      const computedAgeUnit = ageInfo.unit || existingPatientRecord?.age_unit || 'Years'
      const policyValidityStr =
        form.policy_start_date && form.policy_expiry_date
          ? `${form.policy_start_date} to ${form.policy_expiry_date}`
          : form.policy_start_date || form.policy_expiry_date || ''

      const isNewPendingPatient = !(selectedExistingId && existingPatientRecord)
      const patientPayload = {
        patient_id: isNewPendingPatient ? '' : existingPatientRecord.patient_id,
        auto_generate_id: false,
        pending_registration: isNewPendingPatient,
        registration_status: isNewPendingPatient ? 'pending' : (existingPatientRecord.registration_status || 'registered'),
        salutation: form.salutation,
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        gender: form.gender,
        dob: form.dob,
        age: computedAge,
        age_unit: computedAgeUnit,
        blood_group: form.blood_group,
        emergency_contact_relation: form.emergency_contact_relation,
        mobile: form.mobile.trim(),
        phone1: form.mobile.trim(),
        phone2: form.phone2.trim(),
        email: form.email.trim(),
        street: form.street.trim(),
        address: form.street.trim(),
        address_line_2: form.address_line_2.trim(),
        area: form.address_line_2.trim(),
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
      if (selectedExistingId && existingPatientRecord) {
        // Respect Front Desk RBAC: do not send altered first_name if user lacks clinical access
        if (currentUser?.isFrontDesk) {
          patientPayload.first_name = existingPatientRecord.first_name
        }
        const res = await patientService.updatePatient(existingPatientRecord.id, patientPayload)
        savedPatient = res?.data || existingPatientRecord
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
      const determinedScanType =
        form.appointment_type === 'Doctor Consultation'
          ? 'Doctor Consultation'
          : form.scan_type || 'Adult Echo'

      const visitNotes = [
        form.assigned_doctor ? `Consultant: ${form.assigned_doctor}` : '',
        form.notes?.trim() || '',
      ]
        .filter(Boolean)
        .join(' | ')

      const visitRes = await patientService.addVisit(savedPatient.id, {
        s_no: form.s_no ? Number(form.s_no) : undefined,
        patient_id: savedPatient.id,
        patient_display_id: resolvedPatientId,
        patient_name: `${savedPatient.first_name || ''} ${savedPatient.last_name || ''}`.trim(),
        visit_date: appointmentDateTime,
        visit_type: determinedScanType,
        scan_type: determinedScanType,
        referral_doctor: form.referral_doctor || 'Self',
        notes: visitNotes,
        consultation_type: form.consultation_type,
        consultant_doctor: form.consultant_doctor || form.assigned_doctor,
        appointment_type: form.appointment_type,
        appointment_status: isDraft ? 'Draft' : form.appointment_status || 'Scheduled',
        total_fee: form.total_fee !== '' ? Number(form.total_fee) : null,
        final_fee: form.final_fee !== '' ? Number(form.final_fee) : null,
        payment_method: form.payment_method,
        invoice_number: form.invoice_number.trim(),
        is_draft: isDraft ? 1 : 0,
      })

      const newVisit = visitRes?.data
      if (!isDraft && determinedScanType !== 'Doctor Consultation' && newVisit?.id) {
        await scanService
          .createScan({
            patient_id: savedPatient.id,
            patient_display_id: savedPatient.patient_id,
            visit_id: newVisit.id,
            scan_type: determinedScanType,
            status: 'draft',
            normal: 1,
          })
          .catch(() => {})
      }

      setSuccessMsg(
        isDraft
          ? `Draft saved for ${resolvedPatientId || '#'} — ${savedPatient.first_name} ${savedPatient.last_name}.`
          : `Appointment booked for ${resolvedPatientId || '#'} — ${savedPatient.first_name} ${savedPatient.last_name} (${determinedScanType}).`
      )
      onBooked?.({ patient: savedPatient, visit: newVisit, isDraft })
      setTimeout(() => {
        onClose?.()
      }, 650)
    } catch (err) {
      setSubmitError(err?.response?.data?.detail || err?.message || 'Unable to book appointment')
    } finally {
      setSaving(false)
    }
  }

  const activeSection = SECTIONS[activeSectionIdx]
  const nextSection = SECTIONS[activeSectionIdx + 1]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-5 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-appointment-wizard-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      <div className="flex h-[90vh] max-h-[820px] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Fixed Modal Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e9f3f0] text-[#1f6b58] border border-[#d4e5df]">
              <CalendarCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 id="book-appointment-wizard-title" className="text-base font-bold text-slate-900">
                Book an Appointment
              </h2>
              <p className="text-xs text-slate-500">
                Add new patient details, consultation and appointment information.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body: Left Vertical Navigation + Right Scrollable Form */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Left Vertical Navigation */}
          <aside className="flex md:w-56 shrink-0 flex-row md:flex-col gap-1 overflow-x-auto md:overflow-y-auto border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50/40 p-2.5 md:p-3 no-scrollbar">
            {SECTIONS.map((sec, idx) => {
              const Icon = sec.icon
              const isActive = idx === activeSectionIdx
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => setActiveSectionIdx(idx)}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs whitespace-nowrap transition cursor-pointer text-left ${
                    isActive
                      ? 'bg-[#e9f3f0] text-[#1f6b58] font-semibold border border-[#cde3db]'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#1f6b58]' : 'text-slate-500'}`} />
                  <span>{sec.label}</span>
                </button>
              )
            })}
          </aside>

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
                {/* Existing Patient Lookup / New Patient Toggle */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
                    <div className="flex-1 min-w-0">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-[#1f6b58]" />
                        <span>Existing Patient Lookup (optional — leave blank to register new patient)</span>
                      </label>
                      <SearchableSelect
                        options={patientOptions}
                        value={selectedExistingId}
                        onChange={(val) => setSelectedExistingId(val ? String(val) : '')}
                        placeholder="Search existing patient by ID, name, or phone..."
                        searchPlaceholder="Type patient name, ID, or phone..."
                      />
                    </div>
                    {selectedExistingId && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExistingId('')
                          const fresh = createInitialFormState(defaultDoctor)
                          fresh.s_no = form.s_no
                          setForm(fresh)
                        }}
                        className="h-10 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0 cursor-pointer"
                      >
                        New Patient Instead
                      </button>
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

                {/* Patient Information Header */}
                <SectionHeader icon={User} title="Patient Information" />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <FormField label="Date of Registration" className="sm:col-span-3">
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
                    <select
                      value={form.salutation}
                      onChange={(e) => updateField('salutation', e.target.value)}
                      className={inputClass(errors.salutation)}
                    >
                      <option value="">Select Salutation</option>
                      {SALUTATIONS.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="First Name" required error={errors.first_name}>
                    <input
                      type="text"
                      placeholder="Enter first name"
                      value={form.first_name}
                      readOnly={Boolean(selectedExistingId && currentUser?.isFrontDesk)}
                      onChange={(e) => updateField('first_name', e.target.value)}
                      className={
                        selectedExistingId && currentUser?.isFrontDesk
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
                      onChange={(e) => updateField('last_name', e.target.value)}
                      className={inputClass(errors.last_name)}
                    />
                  </FormField>

                  <FormField label="Gender" required error={errors.gender}>
                    <select
                      value={form.gender}
                      onChange={(e) => updateField('gender', e.target.value)}
                      className={inputClass(errors.gender)}
                    >
                      <option value="">Select gender</option>
                      {GENDERS.map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="Date of Birth" required error={errors.dob}>
                    <input
                      type="date"
                      max={getTodayDateStr()}
                      value={form.dob}
                      onChange={(e) => updateField('dob', e.target.value)}
                      className={inputClass(errors.dob)}
                    />
                  </FormField>

                  <FormField label="Age">
                    <input
                      type="text"
                      readOnly
                      placeholder="Auto"
                      value={ageInfo.label || (existingPatientRecord ? formatPatientAge(existingPatientRecord) : '')}
                      className={readOnlyInputClass}
                    />
                  </FormField>

                  <FormField label="Blood Group">
                    <select
                      value={form.blood_group}
                      onChange={(e) => updateField('blood_group', e.target.value)}
                      className={inputClass()}
                    >
                      <option value="">Select blood group</option>
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>{bg}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="Relationship">
                    <select
                      value={form.emergency_contact_relation}
                      onChange={(e) => updateField('emergency_contact_relation', e.target.value)}
                      className={inputClass()}
                    >
                      {RELATIONSHIPS.map((rel) => (
                        <option key={rel} value={rel}>{rel}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="Contact Number" required error={errors.mobile}>
                    <input
                      type="tel"
                      placeholder="Enter contact number"
                      value={form.mobile}
                      onChange={(e) => updateField('mobile', e.target.value)}
                      className={inputClass(errors.mobile)}
                    />
                  </FormField>

                  <FormField label="Alternate Number" error={errors.phone2}>
                    <input
                      type="tel"
                      placeholder="Enter alternate number"
                      value={form.phone2}
                      onChange={(e) => updateField('phone2', e.target.value)}
                      className={inputClass(errors.phone2)}
                    />
                  </FormField>

                  <FormField label="Email" error={errors.email} className="sm:col-span-3">
                    <input
                      type="email"
                      placeholder="Enter email address"
                      value={form.email}
                      onChange={(e) => updateField('email', e.target.value)}
                      className={inputClass(errors.email)}
                    />
                  </FormField>
                </div>

                {/* Address Details Sub-section */}
                <SectionHeader icon={MapPin} title="Address Details" />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <FormField label="Address Line 1" required error={errors.street}>
                    <input
                      type="text"
                      placeholder="Enter address line 1"
                      value={form.street}
                      onChange={(e) => updateField('street', e.target.value)}
                      className={inputClass(errors.street)}
                    />
                  </FormField>

                  <FormField label="Address Line 2">
                    <input
                      type="text"
                      placeholder="Enter address line 2"
                      value={form.address_line_2}
                      onChange={(e) => updateField('address_line_2', e.target.value)}
                      className={inputClass()}
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <FormField label="City" required error={errors.city}>
                    <input
                      type="text"
                      placeholder="Enter city"
                      value={form.city}
                      onChange={(e) => updateField('city', e.target.value)}
                      className={inputClass(errors.city)}
                    />
                  </FormField>

                  <FormField label="State" required error={errors.state}>
                    <select
                      value={form.state}
                      onChange={(e) => updateField('state', e.target.value)}
                      className={inputClass(errors.state)}
                    >
                      <option value="">Select state</option>
                      {INDIAN_STATES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="Pincode" required error={errors.pincode}>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="Enter pincode"
                      value={form.pincode}
                      onChange={(e) => updateField('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className={inputClass(errors.pincode)}
                    />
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
                      value={form.allergies}
                      onChange={(e) => updateField('allergies', e.target.value)}
                      className={textareaClass}
                    />
                  </FormField>

                  <FormField label="Current Medicines">
                    <textarea
                      rows={3}
                      placeholder="e.g. Metformin 500 mg, Amlodipine 5 mg"
                      value={form.current_medicines}
                      onChange={(e) => updateField('current_medicines', e.target.value)}
                      className={textareaClass}
                    />
                  </FormField>

                  <FormField label="Chronic Conditions">
                    <textarea
                      rows={3}
                      placeholder="e.g. Hypertension, Type 2 Diabetes, Congenital Heart Disease"
                      value={form.chronic_conditions}
                      onChange={(e) => updateField('chronic_conditions', e.target.value)}
                      className={textareaClass}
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
                      <select
                        value={form.referral_doctor}
                        onChange={(e) => updateField('referral_doctor', e.target.value)}
                        className={inputClass(errors.referral_doctor)}
                      >
                        <option value="">Select referral doctor</option>
                        {referralOptions.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={onOpenReferralModal}
                        title="Add or manage referral doctors"
                        className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#1f6b58] cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </FormField>

                  <FormField label="Date of Visit" required error={errors.visit_date}>
                    <input
                      type="date"
                      value={form.visit_date}
                      onChange={(e) => updateField('visit_date', e.target.value)}
                      className={inputClass(errors.visit_date)}
                    />
                  </FormField>

                  <FormField label="Consultation Type" required error={errors.consultation_type}>
                    <select
                      value={form.consultation_type}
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
                      className={inputClass(errors.consultation_type)}
                    >
                      {CONSULTATION_TYPES.map((ct) => (
                        <option key={ct} value={ct}>{ct}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="Consultant / Doctor" required error={errors.consultant_doctor}>
                    <select
                      value={form.consultant_doctor}
                      onChange={(e) => {
                        updateField('consultant_doctor', e.target.value)
                        updateField('assigned_doctor', e.target.value)
                      }}
                      className={inputClass(errors.consultant_doctor)}
                    >
                      {consultantDoctors.map((doc) => (
                        <option key={doc} value={doc}>{doc}</option>
                      ))}
                    </select>
                  </FormField>
                </div>
              </div>
            )}

            {/* SECTION 4: APPOINTMENT DETAILS */}
            {activeSection.key === 'appointment' && (
              <div className="space-y-4">
                <SectionHeader icon={Calendar} title="Appointment Details" />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <FormField label="Appointment Type" required error={errors.appointment_type}>
                    <select
                      value={form.appointment_type}
                      onChange={(e) => {
                        const val = e.target.value
                        updateField('appointment_type', val)
                        if (val === 'Doctor Consultation') {
                          updateField('scan_type', 'Doctor Consultation')
                        } else if (form.scan_type === 'Doctor Consultation') {
                          updateField('scan_type', 'Adult Echo')
                        }
                      }}
                      className={inputClass(errors.appointment_type)}
                    >
                      {APPOINTMENT_CATEGORIES.map((at) => (
                        <option key={at} value={at}>{at}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="Scan Type" required error={errors.scan_type}>
                    <select
                      value={form.scan_type}
                      onChange={(e) => {
                        const val = e.target.value
                        updateField('scan_type', val)
                        updateField(
                          'appointment_type',
                          val === 'Doctor Consultation' ? 'Doctor Consultation' : 'Echo Scan'
                        )
                      }}
                      className={inputClass(errors.scan_type)}
                    >
                      {SCAN_TYPES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="Appointment Date" required error={errors.appointment_date}>
                    <input
                      type="date"
                      value={form.appointment_date}
                      onChange={(e) => updateField('appointment_date', e.target.value)}
                      className={inputClass(errors.appointment_date)}
                    />
                  </FormField>

                  <FormField label="Appointment Time" required error={errors.appointment_time}>
                    <input
                      type="time"
                      value={form.appointment_time}
                      onChange={(e) => updateField('appointment_time', e.target.value)}
                      className={inputClass(errors.appointment_time)}
                    />
                  </FormField>

                  <FormField label="Assigned Doctor" required error={errors.assigned_doctor}>
                    <select
                      value={form.assigned_doctor}
                      onChange={(e) => updateField('assigned_doctor', e.target.value)}
                      className={inputClass(errors.assigned_doctor)}
                    >
                      {consultantDoctors.map((doc) => (
                        <option key={doc} value={doc}>{doc}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="Appointment Status">
                    <select
                      value={form.appointment_status}
                      onChange={(e) => updateField('appointment_status', e.target.value)}
                      className={inputClass()}
                    >
                      {APPOINTMENT_STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="Visit / Clinical Notes" className="sm:col-span-2">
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

            {/* SECTION 5: BILLING & INSURANCE */}
            {activeSection.key === 'billing' && (
              <div className="space-y-4">
                <SectionHeader icon={FileText} title="Billing Details" />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <FormField label="Total Fee (₹)" error={errors.total_fee}>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      placeholder="e.g. 5000"
                      value={form.total_fee}
                      onChange={(e) => {
                        const val = e.target.value
                        updateField('total_fee', val)
                        if (form.final_fee === '' || form.final_fee === form.total_fee) {
                          updateField('final_fee', val)
                        }
                      }}
                      className={inputClass(errors.total_fee)}
                    />
                  </FormField>

                  <FormField label="Final Fee (₹)" error={errors.final_fee}>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      placeholder="e.g. 4500"
                      value={form.final_fee}
                      onChange={(e) => updateField('final_fee', e.target.value)}
                      className={inputClass(errors.final_fee)}
                    />
                  </FormField>

                  <FormField label="Payment Method">
                    <select
                      value={form.payment_method}
                      onChange={(e) => updateField('payment_method', e.target.value)}
                      className={inputClass()}
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>{pm}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="Consultant Invoice Number">
                    <input
                      type="text"
                      placeholder="Auto-generated if left blank"
                      value={form.invoice_number}
                      onChange={(e) => updateField('invoice_number', e.target.value)}
                      className={inputClass()}
                    />
                  </FormField>
                </div>

                <SectionHeader icon={HeartPulse} title="Insurance Details" />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <FormField label="Insurance Provider">
                    <input
                      type="text"
                      placeholder="e.g. Star Health, HDFC ERGO"
                      value={form.insurance_provider}
                      onChange={(e) => updateField('insurance_provider', e.target.value)}
                      className={inputClass()}
                    />
                  </FormField>

                  <FormField label="Policy Number">
                    <input
                      type="text"
                      placeholder="Enter policy number"
                      value={form.policy_number}
                      onChange={(e) => updateField('policy_number', e.target.value)}
                      className={inputClass()}
                    />
                  </FormField>

                  <FormField label="Policy Start Date">
                    <input
                      type="date"
                      value={form.policy_start_date}
                      onChange={(e) => updateField('policy_start_date', e.target.value)}
                      className={inputClass()}
                    />
                  </FormField>

                  <FormField label="Policy Expiry Date">
                    <input
                      type="date"
                      value={form.policy_expiry_date}
                      onChange={(e) => updateField('policy_expiry_date', e.target.value)}
                      className={inputClass()}
                    />
                  </FormField>
                </div>
              </div>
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
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSubmit(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#cde3db] bg-[#e9f3f0] px-3.5 py-2 text-xs font-semibold text-[#1f6b58] hover:bg-[#dceee8] disabled:opacity-50 transition cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Draft</span>
            </button>

            {nextSection ? (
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
                <span>{saving ? 'Booking…' : 'Book Appointment'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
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
  `w-full h-9 px-3 text-xs bg-white border rounded-lg outline-none transition ${
    error
      ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-100'
      : 'border-slate-200 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
  }`

const readOnlyInputClass =
  'w-full h-9 px-3 text-xs bg-slate-100 border border-slate-200 rounded-lg text-slate-600 outline-none cursor-not-allowed'

const textareaClass =
  'w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100 transition resize-y'
