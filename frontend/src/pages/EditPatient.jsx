import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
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
  ArrowLeft,
  ArrowRight,
  Building,
  CheckCircle2,
  Lock,
  UserCheck,
  Stethoscope,
  FileText,
  AlertCircle,
  CalendarCheck,
  Edit2,
  Check,
  HeartPulse,
} from 'lucide-react'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { workspaceService } from '../api/workspaceService'
import { referralDoctorService } from '../api/referralDoctorService'
import AddableSelect from '../components/AddableSelect'
import ReferralDoctorModal from '../components/ReferralDoctorModal'
import { getCurrentUser } from '../api/authService'
import {
  getStatesForCountry,
  getCitiesForState,
  getDialCode,
  lookupPincode,
  calculateAge,
  calculateAgeWithUnit,
  calculateAgeForUnit,
  COUNTRY_DIAL_CODES,
} from '../data/locationData'

function EditPatient() {
  const navigate = useNavigate()
  const { id } = useParams()

  const [formData, setFormData] = useState({
    patient_id: '',
    salutation: '',
    first_name: '',
    last_name: '',
    middle_name: '',
    age: '',
    age_unit: 'Years',
    dob: '',
    gender: 'M',
    marital_status: '',
    ethnic_origin: '',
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
    area_po: '',
  })

  const [formErrors, setFormErrors] = useState({})
  const [visitFormError, setVisitFormError] = useState('')
  const [visits, setVisits] = useState([])
  const [templates, setTemplates] = useState([])
  const [existingScans, setExistingScans] = useState([])
  const [loading, setLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [isReferralModalOpen, setIsReferralModalOpen] = useState(false)
  const [zipLookupStatus, setZipLookupStatus] = useState('')
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [activePatientTab, setActivePatientTab] = useState('Patient Details')

  const isDoctor = !currentUser?.isFrontDesk && (
    currentUser?.role === 'Doctor' ||
    currentUser?.role === 'Founder' ||
    currentUser?.role === 'Clinical' ||
    String(currentUser?.role || '').toLowerCase().includes('doctor') ||
    String(currentUser?.role || '').toLowerCase().includes('clinical') ||
    String(currentUser?.role || '').toLowerCase().includes('founder')
  )

  const [isEditingFirstName, setIsEditingFirstName] = useState(false)
  const [newFirstName, setNewFirstName] = useState('')
  const [isSavingFirstName, setIsSavingFirstName] = useState(false)
  const [nameEditError, setNameEditError] = useState('')
  const [nameEditSuccess, setNameEditSuccess] = useState('')

  const handleSaveFirstName = async () => {
    const trimmed = (newFirstName || '').trim()
    if (!trimmed) {
      setNameEditError('First Name cannot be empty')
      return
    }
    setIsSavingFirstName(true)
    setNameEditError('')
    setNameEditSuccess('')
    try {
      const res = await patientService.updatePatientFirstName(id, trimmed, currentUser)
      setFormData((prev) => ({ ...prev, first_name: trimmed }))
      setIsEditingFirstName(false)
      setNameEditSuccess(res?.message || `Patient first name successfully updated to '${trimmed}'.`)
    } catch (err) {
      setNameEditError(err.message || 'Failed to update patient name. Please try again.')
    } finally {
      setIsSavingFirstName(false)
    }
  }

  const handleCancelFirstName = () => {
    setIsEditingFirstName(false)
    setNewFirstName(formData.first_name || '')
    setNameEditError('')
  }

  useEffect(() => {
    const handleUserUpdate = () => setCurrentUser(getCurrentUser())
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    return () => window.removeEventListener('echoai_user_updated', handleUserUpdate)
  }, [])

  const getInitialVisitDate = () => {
    const now = new Date()
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  }

  const [newVisitInput, setNewVisitInput] = useState({
    visit_date: getInitialVisitDate(),
    scan_type: 'Adult Echo',
    report_template_id: '',
    referral_doctor: '',
    notes: '',
  })

  const countries = Object.keys(COUNTRY_DIAL_CODES)
  const availableStates = getStatesForCountry(formData.country)
  const availableCities = getCitiesForState(formData.state)
  const ethnicOrigins = ['Indian', 'Asian', 'African', 'European', 'Other']
  const salutations = ['Mr.', 'Mrs.', 'Ms.', 'Dr.', 'Baby', 'Master']
  const maritalStatuses = ['Single', 'Married', 'Divorced', 'Widowed']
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

  // Fetch patient data, visits, and scans
  useEffect(() => {
    let isMounted = true
    setLoading(true)

    Promise.all([
      patientService.getPatient(id),
      patientService.getVisits(id).catch(() => ({ data: [] })),
      scanService.getScans().catch(() => ({ data: [] })),
      workspaceService.getTemplates().catch(() => ({ data: [] })),
    ])
      .then(([patientRes, visitsRes, scansRes, tmplRes]) => {
        if (!isMounted) return
        const tmplList = tmplRes?.data || []
        setTemplates(tmplList)
        setNewVisitInput((prev) => {
          if (!prev.report_template_id && prev.scan_type) {
            const matched = tmplList.find(
              (t) =>
                (t.scan_type && t.scan_type.toLowerCase() === prev.scan_type.toLowerCase()) ||
                (t.title && t.title.toLowerCase().includes(prev.scan_type.toLowerCase())) ||
                (t.name && t.name.toLowerCase().includes(prev.scan_type.toLowerCase()))
            )
            if (matched) {
              return { ...prev, report_template_id: String(matched.id) }
            }
          }
          return prev
        })
        if (patientRes?.success || patientRes?.data || patientRes?.patient_id) {
          const patientData = patientRes.data || patientRes
          setFormData((prev) => ({
            ...prev,
            ...patientData,
            age_unit: patientData.age_unit || 'Years',
            country: patientData.country || 'India',
          }))

          // Load visits
          const vList = visitsRes?.data || (Array.isArray(visitsRes) ? visitsRes : [])
          if (Array.isArray(vList) && vList.length > 0) {
            setVisits(vList)
          }

          // Pre-select patient's scans
          const allScans = scansRes?.data || (Array.isArray(scansRes) ? scansRes : [])
          const patientScans = allScans.filter(
            (s) =>
              String(s.patient_id) === String(id) ||
              String(s.patient_id) === String(patientData.patient_id),
          )
          setExistingScans(patientScans)
        }
      })
      .catch((error) => {
        console.error('Error fetching patient data:', error)
        if (isMounted) {
          setSubmitError('Error loading patient data. Please try again.')
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false)
      })

    return () => {
      isMounted = false
    }
  }, [id])

  const updateFormField = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
    if (formErrors[field]) {
      setFormErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
    if (visitFormError) setVisitFormError('')
  }

  const clearFieldError = (field) => {
    if (formErrors[field]) {
      setFormErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
    if (visitFormError) setVisitFormError('')
  }

  const validatePatientInfo = () => {
    const errors = {}
    if (!formData.patient_id?.trim()) {
      errors.patient_id = 'Patient ID is required'
    } else {
      const pid = formData.patient_id.trim()
      const isAlphanumeric = /^[a-zA-Z0-9]+$/.test(pid)
      const hasDigit = /\d/.test(pid)
      if (!isAlphanumeric) {
        errors.patient_id = 'Patient ID must be strictly alphanumeric (letters and numbers only, no special characters)'
      } else if (!hasDigit) {
        errors.patient_id = 'Patient ID cannot be alphabets only. It must contain numbers (e.g. 1001234 or PAT1001234)'
      }
    }
    if (!formData.first_name?.trim()) errors.first_name = 'First Name is required'
    if (!formData.last_name?.trim()) errors.last_name = 'Parent / Spouse Name is required'
    if (!formData.dob?.trim()) errors.dob = 'Date of Birth is required'
    if (!formData.gender?.trim()) errors.gender = 'Gender is required'
    if (!formData.street?.trim()) errors.street = 'Street Address is required'
    if (!formData.country?.trim()) errors.country = 'Country is required'
    if (!formData.state?.trim()) errors.state = 'State is required'
    if (!formData.mobile?.trim() && !formData.phone1?.trim()) {
      errors.mobile = 'Mobile number (Primary phone) is required'
    }

    setFormErrors(errors)
    return errors
  }

  const handleDobChange = useCallback((dob) => {
    const calculated = calculateAgeWithUnit(dob)
    setFormData((prev) => ({
      ...prev,
      dob,
      age: calculated.age,
      age_unit: calculated.unit || prev.age_unit || 'Years'
    }))
    clearFieldError('dob')
  }, [])

  const handleCountryChange = useCallback((country) => {
    setFormData((prev) => ({
      ...prev,
      country,
      state: '',
      district_city: '',
    }))
    setZipLookupStatus('')
    clearFieldError('country')
  }, [])

  const handleStateChange = useCallback((state) => {
    setFormData((prev) => ({ ...prev, state, district_city: '' }))
    clearFieldError('state')
  }, [])

  const handleZipChange = useCallback((zip) => {
    setFormData((prev) => ({ ...prev, zip_code: zip }))
    if (zip.trim().length === 6) {
      const info = lookupPincode(zip.trim())
      if (info) {
        setFormData((prev) => ({
          ...prev,
          zip_code: zip,
          taluk: info.taluk,
          area_po: info.post,
          district_city: info.district || prev.district_city,
        }))
        setZipLookupStatus('found')
      } else {
        setZipLookupStatus('notfound')
      }
    } else {
      setZipLookupStatus('')
    }
  }, [])

  const handleAddVisitDirect = () => {
    const errors = validatePatientInfo()
    if (Object.keys(errors).length > 0) {
      setVisitFormError('Please fill in all mandatory patient information before adding a visit.')
      const firstField = Object.keys(errors)[0]
      const el = document.getElementById(`field-${firstField}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.focus?.()
      }
      return
    }
    setVisitFormError('')
    if (!newVisitInput.visit_date) return
    const selectedTmpl = templates.find((t) => String(t.id) === String(newVisitInput.report_template_id))
    const entryScanType = newVisitInput.scan_type || selectedTmpl?.scan_type || selectedScans[0] || 'Adult Echo'
    const entryReferralDoctor = newVisitInput.referral_doctor || formData.family_doctor || ''
    if (!entryReferralDoctor.trim()) {
      setVisitFormError('Referral Doctor / Institute is required')
      return
    }
    const newEntry = {
      id: Date.now(),
      visit_date: newVisitInput.visit_date,
      scan_type: entryScanType,
      report_template_id: newVisitInput.report_template_id,
      referral_doctor: entryReferralDoctor,
      notes: newVisitInput.notes || '',
      image_count: 0,
      avi: 0,
      pregnancy: 0,
      ob: '',
      isNew: true,
    }
    setVisits((prev) => [...prev, newEntry])
    if (entryReferralDoctor) {
      setFormData((prev) => ({ ...prev, family_doctor: entryReferralDoctor }))
    }
    if (entryScanType && !selectedScans.includes(entryScanType)) {
      setSelectedScans((prev) => [...prev, entryScanType])
    }
    setNewVisitInput((prev) => ({
      ...prev,
      notes: '',
    }))
  }

  const handleAddVisit = () => {
    handleAddVisitDirect()
  }

  const handleUpdateVisit = (visitId, field, value) => {
    setVisits(visits.map((v) => (v.id === visitId ? { ...v, [field]: value } : v)))
  }

  const handleDeleteVisit = (visitId) => {
    setVisits(visits.filter((v) => v.id !== visitId))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const errors = validatePatientInfo()
    if (Object.keys(errors).length > 0) {
      setSubmitError('Please fill in all mandatory patient fields before updating.')
      const firstField = Object.keys(errors)[0]
      const el = document.getElementById(`field-${firstField}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.focus?.()
      }
      return
    }
    setSubmitError('')
    setIsSubmitting(true)

    try {
      const payload = {
        ...formData,
        role: currentUser?.role || 'Doctor',
        performed_by: currentUser?.name || 'Doctor',
        aadhar_number: formData.aadhaar_no,
        abha_number: formData.abha_no,
      }
      await patientService.updatePatient(id, payload)

      // Save any newly added visits
      const createdVisits = []
      for (const visit of visits.filter((v) => v.visit_date)) {
        if (visit.isNew || typeof visit.id === 'number') {
          const { id: _vid, isNew, ...visitPayload } = visit
          const res = await patientService.addVisit(id, visitPayload).catch(() => null)
          if (res?.data) createdVisits.push(res.data)
        }
      }

      // Collect scan types from visits or existing scans or default to Adult Echo
      const visitScanTypes = Array.from(new Set(visits.map((v) => v.scan_type).filter(Boolean)))
      const effectiveScans = visitScanTypes.length > 0 ? visitScanTypes : (existingScans.length > 0 ? existingScans.map((s) => s.scan_type) : ['Adult Echo'])

      // Ensure any newly added scan types are created
      for (const scanType of effectiveScans) {
        const alreadyHasScan = existingScans.some((s) => s.scan_type === scanType)
        if (!alreadyHasScan) {
          await scanService.createScan({
            patient_id: id,
            patient_display_id: formData.patient_id,
            visit_id: visits[0]?.id || createdVisits[0]?.id || '',
            scan_type: scanType,
            status: 'draft',
          }).catch(() => {})
        }
      }

      // Check if user clicked "Save & Report" or "Save & Schedule Appointment"
      const shouldGoToScan = e.nativeEvent?.submitter?.value === 'reporting'
      const shouldSchedule = e.nativeEvent?.submitter?.value === 'schedule'
      if (shouldGoToScan) {
        const targetType = effectiveScans[0] || 'Adult Echo'
        const targetVisitId = visits[0]?.id || createdVisits[0]?.id || ''
        navigate(`/echo-studies?type=${encodeURIComponent(targetType)}&patient=${id}&visit=${targetVisitId}`)
      } else if (shouldSchedule) {
        navigate(`/visits?patient=${id}`)
      } else {
        navigate('/patients')
      }
    } catch (error) {
      console.error('Error updating patient:', error)
      setSubmitError(
        error.response?.data?.detail ||
          'Unable to update the patient. Please verify the required fields.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const inputClass =
    'w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition text-xs sm:text-sm text-slate-800 bg-white'
  const selectClass =
    'w-full px-3 py-2 pr-8 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition appearance-none bg-white text-xs sm:text-sm text-slate-800'
  const lockedInputClass =
    'w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-100 text-slate-600 text-xs sm:text-sm cursor-not-allowed select-none opacity-80'
  const labelClass = 'block text-xs font-semibold text-slate-700 mb-1.5'
  const dialCode = getDialCode(formData.country)
  const fullName = `${formData.salutation || ''} ${formData.first_name || ''} ${formData.last_name || ''}`.trim() || 'Patient'

  const getInputClass = (field) =>
    formErrors[field]
      ? 'w-full px-3 py-2 border border-red-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-500 transition ring-1 ring-red-500 bg-red-50/10 text-xs sm:text-sm text-slate-800'
      : inputClass

  const getSelectClass = (field) =>
    formErrors[field]
      ? 'w-full px-3 py-2 pr-8 border border-red-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-500 transition appearance-none bg-white ring-1 ring-red-500 text-xs sm:text-sm text-slate-800'
      : selectClass

  if (loading) {
    return (
      <div className="flex h-64 w-full items-center justify-center">
        <div className="flex flex-col items-center gap-2">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
          <span className="text-xs font-medium text-slate-500">Loading patient record...</span>
        </div>
      </div>
    )
  }

  return (
    <>
      <form
        onSubmit={handleSubmit}
        className="h-full overflow-auto bg-gradient-to-br from-slate-50 to-slate-100 p-2 lg:p-3"
      >
        <div className="w-full space-y-6">
          {/* Top Page Header Bar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigate('/patients')}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-2xs hover:bg-slate-50 transition"
                title="Back to Patients"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
                  <span
                    onClick={() => navigate('/patients')}
                    className="cursor-pointer hover:text-slate-700 transition"
                  >
                    Patients
                  </span>
                  <span>/</span>
                  <span className="font-mono text-emerald-700 font-semibold">
                    {formData.patient_id || id}
                  </span>
                  <span>/</span>
                  <span className="text-slate-600 font-semibold">Edit Patient Details</span>
                </div>
                <h1 className="text-lg font-bold text-slate-900 tracking-tight mt-0.5">
                  Update Patient Information · {fullName}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Existing Patient Record</span>
              </span>
            </div>
          </div>

          {/* Patient Details vs Measurements Tab Toggle */}
          <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 rounded-xl shadow-2xs">
            <button
              type="button"
              onClick={() => setActivePatientTab('Patient Details')}
              className={`px-4 py-3 text-xs sm:text-sm font-bold border-b-2 transition flex items-center gap-2 cursor-pointer ${
                activePatientTab === 'Patient Details'
                  ? 'border-teal-600 text-teal-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <User className="h-4 w-4" />
              Patient Details
            </button>
            <button
              type="button"
              onClick={() => setActivePatientTab('Measurements')}
              className={`px-4 py-3 text-xs sm:text-sm font-bold border-b-2 transition flex items-center gap-2 cursor-pointer ${
                activePatientTab === 'Measurements'
                  ? 'border-teal-600 text-teal-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Activity className="h-4 w-4" />
              Measurements &amp; History
            </button>
          </div>

          {activePatientTab === 'Measurements' ? (
            <PatientMeasurementsView
              id={id}
              formData={formData}
              visits={visits}
              existingScans={existingScans}
              navigate={navigate}
            />
          ) : (
            <>
              {/* Basic Information Card */}
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-gradient-to-r from-teal-50 to-white">
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <User className="w-4 h-4 text-teal-600" /> Basic Information
                  </h2>
                </div>
                <div className="p-4">
                  <div className="flex items-center gap-2 mb-4 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
                    <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>Core patient demographic details are locked after initial registration. Phone numbers, email, and address details remain fully editable below.</span>
                  </div>

                  {/* Doctor-Only Name Edit Feedback Alerts */}
                  {nameEditSuccess && (
                    <div className="mb-4 flex items-center justify-between p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{nameEditSuccess}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setNameEditSuccess('')}
                        className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
                        title="Dismiss"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {nameEditError && !isEditingFirstName && (
                    <div className="mb-4 flex items-center justify-between p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>{nameEditError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setNameEditError('')}
                        className="text-rose-700 hover:text-rose-900 cursor-pointer"
                        title="Dismiss"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <label className={labelClass}>Patient ID (Locked)</label>
                      <input
                        id="field-patient_id"
                        type="text"
                        disabled
                        className={lockedInputClass}
                        value={formData.patient_id}
                        placeholder="e.g., TM00100"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Salutation (Locked)</label>
                      <AddableSelect
                        field="patient_salutation"
                        disabled
                        className={selectClass}
                        options={salutations}
                        value={formData.salutation}
                        onChange={(value) => updateFormField('salutation', value)}
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-semibold text-slate-700">
                          First Name {isDoctor && isEditingFirstName ? '*' : '(Locked)'}
                        </label>
                        {isDoctor && !isEditingFirstName && (
                          <button
                            type="button"
                            id="btn-edit-patient-name"
                            onClick={() => {
                              setIsEditingFirstName(true)
                              setNewFirstName(formData.first_name || '')
                              setNameEditError('')
                              setNameEditSuccess('')
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600 hover:text-teal-700 hover:underline transition cursor-pointer"
                            title="Edit Patient Name (Doctor Only)"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            <span>Edit Patient Name</span>
                          </button>
                        )}
                      </div>

                      {isDoctor && isEditingFirstName ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            <input
                              id="field-first_name"
                              type="text"
                              className="w-full px-3 py-2 border-2 border-teal-500 rounded-lg bg-white text-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 transition shadow-xs"
                              value={newFirstName}
                              onChange={(e) => {
                                setNewFirstName(e.target.value)
                                if (nameEditError) setNameEditError('')
                              }}
                              placeholder="Enter updated first name"
                              autoFocus
                              disabled={isSavingFirstName}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  handleSaveFirstName()
                                } else if (e.key === 'Escape') {
                                  e.preventDefault()
                                  handleCancelFirstName()
                                }
                              }}
                            />
                            <button
                              type="button"
                              id="btn-save-patient-name"
                              onClick={handleSaveFirstName}
                              disabled={isSavingFirstName || !newFirstName.trim()}
                              className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white text-xs font-semibold shadow-xs transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                              title="Save updated name"
                            >
                              {isSavingFirstName ? (
                                <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                              <span>Save</span>
                            </button>
                            <button
                              type="button"
                              id="btn-cancel-patient-name"
                              onClick={handleCancelFirstName}
                              disabled={isSavingFirstName}
                              className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-xs transition cursor-pointer shrink-0"
                              title="Cancel editing"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Cancel</span>
                            </button>
                          </div>
                          {nameEditError && (
                            <p className="text-xs text-rose-600 flex items-center gap-1">
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              <span>{nameEditError}</span>
                            </p>
                          )}
                        </div>
                      ) : (
                        <input
                          id="field-first_name"
                          type="text"
                          disabled
                          className={lockedInputClass}
                          value={formData.first_name}
                        />
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Parent / Spouse Name (Locked)</label>
                      <input
                        id="field-last_name"
                        type="text"
                        disabled
                        className={lockedInputClass}
                        value={formData.last_name}
                        placeholder="Parent / Spouse Name"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Middle Name (Locked)</label>
                      <input
                        type="text"
                        disabled
                        className={lockedInputClass}
                        value={formData.middle_name}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Date of Birth (Locked)</label>
                      <div className="relative">
                        <input
                          id="field-dob"
                          type="date"
                          disabled
                          className={`${lockedInputClass} pr-10`}
                          value={formData.dob}
                        />
                        <Calendar className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={labelClass}>Age (Locked)</label>
                        <input
                          type="number"
                          disabled
                          className={lockedInputClass}
                          value={formData.age}
                          placeholder="Age"
                        />
                      </div>
                      <div>
                        <label className={labelClass}>Unit (Locked)</label>
                        <select
                          disabled
                          className={`${selectClass} bg-slate-100 text-slate-500 cursor-not-allowed`}
                          value={formData.age_unit || 'Years'}
                        >
                          <option value="Years">Years</option>
                          <option value="Months">Months</option>
                          <option value="Days">Days</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className={labelClass}>Gender (Locked)</label>
                      <div
                        id="field-gender"
                        className="flex items-center gap-3 mt-1.5 p-1.5 opacity-80"
                      >
                        {['M', 'F', 'UA'].map((g) => (
                          <label key={g} className="flex items-center gap-1.5 cursor-not-allowed">
                            <input
                              type="radio"
                              name="gender"
                              value={g}
                              disabled
                              checked={formData.gender === g}
                              className="w-4 h-4 text-slate-400 cursor-not-allowed"
                            />
                            <span className="text-sm text-slate-600 font-medium">{g}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className={labelClass}>Marital Status (Locked)</label>
                      <AddableSelect
                        field="patient_marital_status"
                        disabled
                        className={selectClass}
                        options={maritalStatuses}
                        value={formData.marital_status}
                        onChange={(value) => updateFormField('marital_status', value)}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Ethnic Origin (Locked)</label>
                      <AddableSelect
                        field="patient_ethnic_origin"
                        disabled
                        className={selectClass}
                        options={ethnicOrigins}
                        value={formData.ethnic_origin}
                        onChange={(value) => updateFormField('ethnic_origin', value)}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Address Information Card */}
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-gradient-to-r from-teal-50 to-white">
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-teal-600" /> Address Information
                  </h2>
                </div>
                <div className="p-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="lg:col-span-2">
                      <label className={labelClass}>Street Address *</label>
                      <input
                        id="field-street"
                        type="text"
                        className={getInputClass('street')}
                        value={formData.street}
                        onChange={(e) => updateFormField('street', e.target.value)}
                        placeholder="House / Flat No., Street Name"
                      />
                      {formErrors.street && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.street}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Taluk</label>
                      <input
                        type="text"
                        className={inputClass}
                        value={formData.taluk}
                        onChange={(e) => updateFormField('taluk', e.target.value)}
                        placeholder="Auto-filled by zip code"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Area</label>
                      <input
                        type="text"
                        className={inputClass}
                        value={formData.area}
                        onChange={(e) => updateFormField('area', e.target.value)}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Area (P.O.)</label>
                      <input
                        type="text"
                        className={inputClass}
                        value={formData.area_po}
                        onChange={(e) => updateFormField('area_po', e.target.value)}
                        placeholder="Auto-filled by zip code"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Zip Code</label>
                      <input
                        type="text"
                        className={inputClass}
                        value={formData.zip_code}
                        onChange={(e) => handleZipChange(e.target.value)}
                        maxLength={10}
                        placeholder="Enter zip / pincode"
                      />
                      {zipLookupStatus === 'found' && (
                        <p className="mt-1 text-xs text-teal-600 font-medium">
                          Taluk and Post auto-filled
                        </p>
                      )}
                      {zipLookupStatus === 'notfound' && (
                        <p className="mt-1 text-xs text-amber-500 font-medium">
                          Pincode not in database - fill manually
                        </p>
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
                        />
                      </div>
                      {formErrors.country && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.country}</p>
                      )}
                      {dialCode && (
                        <p className="mt-1 text-xs text-slate-500">
                          Dial code:{' '}
                          <span className="font-semibold text-slate-700">{dialCode}</span>
                        </p>
                      )}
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
                        />
                      </div>
                      {formErrors.state && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.state}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>District/City</label>
                      <AddableSelect
                        field="patient_district_city"
                        className={selectClass}
                        options={availableCities}
                        value={formData.district_city}
                        onChange={(value) => updateFormField('district_city', value)}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Contact Information Card */}
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-gradient-to-r from-teal-50 to-white">
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <Phone className="w-4 h-4 text-teal-600" /> Contact Information
                  </h2>
                </div>
                <div className="p-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className={labelClass}>Mobile * <span className="text-xs text-slate-500 font-normal">(Primary phone)</span></label>
                      <div className="flex gap-1" id="field-mobile">
                        {dialCode && (
                          <span className="flex items-center px-2.5 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap select-none">
                            {dialCode}
                          </span>
                        )}
                        <input
                          type="tel"
                          className={`${getInputClass('mobile')} flex-1`}
                          value={formData.mobile}
                          onChange={(e) => updateFormField('mobile', e.target.value)}
                          placeholder="Mobile number"
                        />
                      </div>
                      {formErrors.mobile && (
                        <p className="mt-1 text-xs text-red-600 font-medium">{formErrors.mobile}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Phone 1</label>
                      <input
                        type="tel"
                        className={inputClass}
                        value={formData.phone1}
                        onChange={(e) => updateFormField('phone1', e.target.value)}
                        placeholder="Phone 1"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Phone 2</label>
                      <input
                        type="tel"
                        className={inputClass}
                        value={formData.phone2}
                        onChange={(e) => updateFormField('phone2', e.target.value)}
                        placeholder="Phone 2"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Fax</label>
                      <input
                        type="text"
                        className={inputClass}
                        value={formData.fax}
                        onChange={(e) => setFormData({ ...formData, fax: e.target.value })}
                        placeholder="Fax"
                      />
                    </div>
                    <div className="lg:col-span-2">
                      <label className={labelClass}>Email</label>
                      <input
                        type="email"
                        className={inputClass}
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        placeholder="patient@example.com"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Additional Information Card */}
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-gradient-to-r from-teal-50 to-white">
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <Building className="w-4 h-4 text-teal-600" /> Additional Information
                  </h2>
                </div>
                <div className="p-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className={labelClass}>Aadhaar No (Locked)</label>
                      <input
                        type="text"
                        disabled
                        className={lockedInputClass}
                        value={formData.aadhaar_no}
                        placeholder="XXXX XXXX XXXX"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>ABHA No (Locked)</label>
                      <input
                        type="text"
                        disabled
                        className={lockedInputClass}
                        value={formData.abha_no}
                        placeholder="14-digit ABHA Number"
                      />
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

                {/* Banner: Linked patient */}
                <div className="flex items-center gap-3 border-b border-teal-200/70 bg-teal-50/70 px-4 py-2.5 text-sm text-teal-900">
                  <UserCheck className="h-4 w-4 text-teal-600 shrink-0" />
                  <span>
                    New visits will be linked to{' '}
                    <strong>
                      {formData.patient_id || 'PATIENT'} — {formData.first_name || ''} {formData.last_name || ''}
                    </strong>
                  </span>
                </div>

                {/* Error Banner: Missing mandatory patient info */}
                {visitFormError && (
                  <div className="mx-4 mt-3 p-3 bg-red-50 border border-red-300 rounded-lg text-sm text-red-700 flex items-center justify-between gap-3 shadow-xs">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
                      <span className="font-semibold">{visitFormError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setVisitFormError('')}
                      className="text-red-500 hover:text-red-700 p-0.5 rounded"
                      title="Dismiss"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Form Row: Visit date and time, Scan type, Report template, Referral Doctor / Institute, Visit notes, Add visit button */}
                <div className="grid gap-3 border-b border-slate-200 bg-slate-50 p-4 xl:grid-cols-[180px_140px_1fr_1.3fr_1fr_auto] md:grid-cols-2 lg:grid-cols-3 grid-cols-1 items-end">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Visit date and time *
                    </label>
                    <input
                      type="datetime-local"
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                      value={newVisitInput.visit_date}
                      onChange={(e) => setNewVisitInput({ ...newVisitInput, visit_date: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Scan type
                    </label>
                    <select
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                      value={newVisitInput.scan_type}
                      onChange={(e) => {
                        const nextScanType = e.target.value
                        const matchingTmpl = templates.find(
                          (t) =>
                            (t.scan_type && t.scan_type.toLowerCase() === nextScanType.toLowerCase()) ||
                            (t.title && t.title.toLowerCase().includes(nextScanType.toLowerCase())) ||
                            (t.name && t.name.toLowerCase().includes(nextScanType.toLowerCase()))
                        )
                        setNewVisitInput((prev) => ({
                          ...prev,
                          scan_type: nextScanType,
                          report_template_id: matchingTmpl ? String(matchingTmpl.id) : prev.report_template_id,
                        }))
                      }}
                    >
                      <option value="Adult Echo">Adult Echo</option>
                      <option value="Fetal Echo">Fetal Echo</option>
                      <option value="Pediatric Echo">Pediatric Echo</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Report template
                    </label>
                    <select
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                      value={newVisitInput.report_template_id}
                      onChange={(e) => {
                        const tmplId = e.target.value
                        const tmpl = templates.find((t) => String(t.id) === String(tmplId))
                        setNewVisitInput((prev) => ({
                          ...prev,
                          report_template_id: tmplId,
                          scan_type: tmpl?.scan_type || prev.scan_type,
                        }))
                      }}
                    >
                      <option value="">Select template</option>
                      {templates.map((template) => (
                        <option key={template.id} value={template.id}>
                          {template.title || template.name || template.scan_type}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-[220px]">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-medium text-slate-600">
                        Referral Doctor / Institute *
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsReferralModalOpen(true)}
                        className="text-[11px] font-semibold text-teal-600 hover:text-teal-800 hover:underline"
                        title="Open Referral Doctors & Hospitals manager"
                      >
                        Manage
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      <select
                        className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 transition"
                        value={newVisitInput.referral_doctor}
                        onChange={(e) => {
                          const val = e.target.value
                          setNewVisitInput((prev) => ({ ...prev, referral_doctor: val }))
                          setFormData((prev) => ({ ...prev, family_doctor: val }))
                        }}
                      >
                        <option value="">Select</option>
                        {referralOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setIsReferralModalOpen(true)}
                        title="Add or Manage Referral Doctor / Institute"
                        className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 shadow-xs transition"
                      >
                        <Plus className="h-4 w-4 text-teal-600" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Visit notes
                    </label>
                    <input
                      type="text"
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 placeholder:text-slate-400"
                      placeholder="Visit notes"
                      value={newVisitInput.notes}
                      onChange={(e) => setNewVisitInput({ ...newVisitInput, notes: e.target.value })}
                    />
                  </div>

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
                            No visits recorded. Use the form above to add a visit.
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
                                  {visit.scan_type || visit.visit_type || 'Adult Echo'}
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

          {/* Bottom Action Buttons Bar */}
          <div className="mt-6 bg-white rounded-xl shadow-sm border border-slate-200/90 p-3.5 sm:px-6 sm:py-4">
            {submitError && (
              <p
                role="alert"
                className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 flex items-center gap-2"
              >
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
                <span>Save</span>
              </button>

              {currentUser.isFrontDesk ? (
                <button
                  id="btn-edit-schedule"
                  type="submit"
                  value="schedule"
                  disabled={isSubmitting}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white text-sm font-semibold shadow-xs hover:shadow transition-all disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-1 cursor-pointer"
                  title="Save patient details and schedule appointment"
                >
                  {isSubmitting ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <CalendarCheck className="w-4 h-4 text-white" />
                  )}
                  <span>Save & Schedule Appointment</span>
                  <ArrowRight className="w-4 h-4 text-white" />
                </button>
              ) : (
                <button
                  id="btn-edit-reporting"
                  type="submit"
                  value="reporting"
                  disabled={isSubmitting}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white text-sm font-semibold shadow-xs hover:shadow transition-all disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-1 cursor-pointer"
                >
                  {isSubmitting ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Save className="w-4 h-4 text-white" />
                  )}
                  <span>Save & Report</span>
                  <ArrowRight className="w-4 h-4 text-white" />
                </button>
              )}
            </div>
          </div>
            </>
          )}
        </div>
      </form>

      {/* Referral Doctor Modal */}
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
          setFormData((prev) => ({
            ...prev,
            family_doctor: docName,
          }))
          setNewVisitInput((prev) => ({
            ...prev,
            referral_doctor: docName,
          }))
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

function PatientMeasurementsView({ id, formData, visits, existingScans, navigate }) {
  return (
    <div className="space-y-6">
      {/* Patient Clinical History & Visited Scans */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Activity className="h-5 w-5 text-teal-600" />
              Patient Echocardiographic History &amp; Visits
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Associated clinical visits, scan recordings, and longitudinal measurements for {formData.first_name} {formData.last_name}.
            </p>
          </div>
        </div>

        {visits.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-sm">
            No clinical visits recorded yet for this patient.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 font-bold uppercase text-[11px]">
                  <th className="py-2.5 px-3">Visit Date</th>
                  <th className="py-2.5 px-3">Study / Scan Type</th>
                  <th className="py-2.5 px-3">Referring Doctor</th>
                  <th className="py-2.5 px-3">Clinical Indication / Notes</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visits.map((v, idx) => (
                  <tr key={v.id || idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                    <td className="py-2.5 px-3 font-semibold text-slate-800">
                      {v.visit_date ? new Date(v.visit_date).toLocaleString() : `Visit #${v.id}`}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="inline-block px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 font-semibold border border-teal-200">
                        {v.scan_type || 'Fetal Echo'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{v.referral_doctor || formData.family_doctor || 'Self'}</td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate">{v.notes || '—'}</td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => navigate(`/echo-studies?type=${encodeURIComponent(v.scan_type || 'Fetal Echo')}&patient=${id}&visit=${v.id}`)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-700 transition cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Open Reporting
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recorded Scans & Findings Overview */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
          <HeartPulse className="h-4 w-4 text-teal-600" />
          Associated Scan Records ({existingScans.length})
        </h3>
        {existingScans.length === 0 ? (
          <div className="py-6 text-center text-slate-500 text-xs">
            No echocardiography scans uploaded yet.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {existingScans.map((scan) => (
              <div key={scan.id} className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs text-slate-900">{scan.scan_type || 'Echocardiogram'}</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200 text-slate-700 uppercase">
                    {scan.status || 'Draft'}
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  <span>Created: {scan.created_at ? new Date(scan.created_at).toLocaleDateString() : '—'}</span>
                </div>
                {scan.findings && (
                  <div className="text-[11px] text-slate-500 line-clamp-2">
                    {scan.findings}
                  </div>
                )}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => navigate(`/echo-studies?type=${encodeURIComponent(scan.scan_type || 'Fetal Echo')}&patient=${id}&visit=${scan.visit_id || ''}`)}
                    className="text-xs text-teal-700 font-bold hover:underline inline-flex items-center gap-1"
                  >
                    View in Clinical Workspace →
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default EditPatient
