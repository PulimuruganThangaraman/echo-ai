import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import {
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Edit3,
  FileText,
  Plus,
  Save,
  Trash2,
  UserCheck,
  Users,
  UserPlus,
  X,
  Stethoscope,
  Activity,
  Heart,
  Baby,
  Smile,
  Search,
  Filter,
  Eye,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Clock,
  MoreVertical,
  Printer,
  Receipt,
  CalendarPlus,
  Undo2,
  XCircle,
} from 'lucide-react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { patientService } from '../api/patientService'
import { formatPatientAge } from '../data/locationData'
import { suggestScanTypeFromPatient } from '../utils/scanTypeSuggestion'
import {
  formatISTDateTime,
  getISTCurrentTimeStr,
  getISTDateParts,
  getISTTodayDateStr,
  resolveRegistrationTimestamp,
} from '../utils/dateTime'
import { getPatientRegistrationState, resolvePatientDisplayId } from '../utils/patientId'
import { referralDoctorService } from '../api/referralDoctorService'
import { scanService } from '../api/scanService'
import { workspaceService } from '../api/workspaceService'
import { getCurrentUser } from '../api/authService'
import {
  getNormalizedScanStatus,
  getScanStatusOptionsForUser,
  getScanStatusMeta,
} from '../utils/scanStatus'
import ReferralDoctorModal from '../components/ReferralDoctorModal'
import PatientDetailsModal from '../components/PatientDetailsModal'
import BookAppointmentModal from '../components/BookAppointmentModal'
import ConvertToPatientModal from '../components/ConvertToPatientModal'
import DoctorVisitsView from '../components/DoctorVisitsView'
import PatientVisitScheduler from '../components/PatientVisitScheduler'
import SearchableSelect from '../components/SearchableSelect'

const getLocalISOString = () => `${getISTTodayDateStr()}T${getISTCurrentTimeStr()}`

const parseVisitDate = (raw) => getISTDateParts(raw)

export default function Visits() {
  const navigate = useNavigate()
  const location = useLocation()
  const { id: routePatientId } = useParams()
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [searchParams, setSearchParams] = useSearchParams()
  const patientParam =
    routePatientId || searchParams.get('patient') || searchParams.get('patientId') || searchParams.get('patient_id') || ''
  const addVisitMode = searchParams.get('addVisit') === '1'
  const [patients, setPatients] = useState([])
  const [selectedPatient, setSelectedPatient] = useState('')
  const [activePatientRecord, setActivePatientRecord] = useState(null)
  const [visits, setVisits] = useState([])
  const [allVisits, setAllVisits] = useState([])
  const [scans, setScans] = useState([])
  const [allClinicScans, setAllClinicScans] = useState([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const addingVisitRef = useRef(false)
  const [status, setStatus] = useState('')
  const [statusUpdatingId, setStatusUpdatingId] = useState(null)

  useEffect(() => {
    const incomingMsg = location.state?.statusMessage
    if (incomingMsg) {
      setStatus(incomingMsg)
      navigate(`${location.pathname}${location.search}`, { replace: true, state: {} })
    }
  }, [location.state, location.pathname, location.search, navigate])
  const [templates, setTemplates] = useState([])
  const [referralOpen, setReferralOpen] = useState(false)
  const [bookingModalOpen, setBookingModalOpen] = useState(false)
  const [schedulePatientId, setSchedulePatientId] = useState('')
  const [patientDetailsState, setPatientDetailsState] = useState({
    open: false,
    visit: null,
    initialTab: 'overview',
  })
  const [contextMenuState, setContextMenuState] = useState(null)
  const [convertConfirmVisit, setConvertConfirmVisit] = useState(null)
  const [convertModalVisit, setConvertModalVisit] = useState(null)
  const [convertingPatient, setConvertingPatient] = useState(false)
  const [convertError, setConvertError] = useState('')
  const [revertConfirmVisit, setRevertConfirmVisit] = useState(null)
  const [revertingPatient, setRevertingPatient] = useState(false)
  const [revertError, setRevertError] = useState('')
  const [priorityUpdating, setPriorityUpdating] = useState(null)
  const [cancelConfirmVisit, setCancelConfirmVisit] = useState(null)
  const [cancellingVisit, setCancellingVisit] = useState(false)
  const [cancelError, setCancelError] = useState('')
  const [deleteConfirmVisit, setDeleteConfirmVisit] = useState(null)
  const [deletingVisit, setDeletingVisit] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [convertToVisitConfirm, setConvertToVisitConfirm] = useState(null)
  const [convertingToVisitRecord, setConvertingToVisitRecord] = useState(null)
  const [editingVisitRecord, setEditingVisitRecord] = useState(null)
  const [appointmentCategory, setAppointmentCategory] = useState('Scan') // 'Scan' | 'Doctor'
  const [consultantDoctor, setConsultantDoctor] = useState('Dr. Shanthi (Pediatric Cardiologist & Fetal Specialist)')

  const defaultFilterKey = 'all'
  const filterParam =
    searchParams.get('filter') || searchParams.get('scanType') || searchParams.get('type') || defaultFilterKey
  const [activeFilter, setActiveFilter] = useState(filterParam)
  const [tableSearchQuery, setTableSearchQuery] = useState('')
  const [visitTypeOpen, setVisitTypeOpen] = useState(false)
  const visitTypeRef = useRef(null)
  const [currentPage, setCurrentPage] = useState(1)
  const pageSize = 10

  useEffect(() => {
    if (!bookingModalOpen || referralOpen) return
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setBookingModalOpen(false)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [bookingModalOpen, referralOpen])

  useEffect(() => {
    if (!visitTypeOpen) return
    const handleClickOutside = (event) => {
      if (visitTypeRef.current && !visitTypeRef.current.contains(event.target)) {
        setVisitTypeOpen(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setVisitTypeOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [visitTypeOpen])

  useEffect(() => {
    if (!contextMenuState) return
    const closeMenu = () => setContextMenuState(null)
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') closeMenu()
    }
    document.addEventListener('click', closeMenu)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', closeMenu, true)
    return () => {
      document.removeEventListener('click', closeMenu)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', closeMenu, true)
    }
  }, [contextMenuState])

  // Keep activeFilter in sync with URL filter param
  useEffect(() => {
    const f = searchParams.get('filter') || searchParams.get('scanType') || searchParams.get('type')
    setActiveFilter(f || (patientParam ? 'all' : defaultFilterKey))
    setCurrentPage(1)
  }, [searchParams, defaultFilterKey, patientParam])

  const handleFilterClick = (filterKey) => {
    setActiveFilter(filterKey)
    setCurrentPage(1)
    const newParams = new URLSearchParams(searchParams)
    if (filterKey === defaultFilterKey) {
      newParams.delete('filter')
      newParams.delete('scanType')
      newParams.delete('type')
    } else {
      newParams.set('filter', filterKey)
      newParams.delete('scanType')
      newParams.delete('type')
    }
    setSearchParams(newParams, { replace: true })
  }

  const consultantDoctors = [
    'Dr. Shanthi (Pediatric Cardiologist & Fetal Specialist)',
    'Dr. Rajesh V. Varma (Senior Consultant Cardiologist)',
    'Dr. Shalini Reddy (Clinical Cardiologist)',
    'Dr. Anand Patel (Cardiology Specialist)',
    'Dr. Priya Sharma (Consultant)',
  ]

  const [visitData, setVisitData] = useState({
    visit_date: getLocalISOString(),
    scan_type: 'Adult Echo',
    referral_doctor: 'Self',
    report_template_id: '',
    notes: '',
  })

  useEffect(() => {
    const handleUserUpdate = () => setCurrentUser(getCurrentUser())
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    return () => window.removeEventListener('echoai_user_updated', handleUserUpdate)
  }, [])

  const [referralOptions, setReferralOptions] = useState([
    'Self',
    'Dr. Rajesh V. Varma',
    'Dr. Shalini Reddy',
    'Dr. Anand Patel',
    'Dr. Priya Sharma',
    'Apollo Hospitals',
    'Fortis Healthcare',
    'Manipal Hospital',
    'Max Super Speciality Hospital',
    'Narayana Health',
    'AIIMS',
    'Christian Medical College (CMC)',
    'Tata Memorial Hospital',
    'KIMS Hospitals',
    'Ruby Hall Clinic',
    'Sir Ganga Ram Hospital',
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
    } catch { }
  }, [])

  useEffect(() => {
    loadReferralDoctors()
  }, [loadReferralDoctors])

  const convertedVisitStatusBySourceId = useMemo(() => {
    const scansByVisitId = new Map()
    allClinicScans.forEach((s) => {
      if (s.visit_id !== undefined && s.visit_id !== null) {
        const k = String(s.visit_id)
        if (!scansByVisitId.has(k)) scansByVisitId.set(k, [])
        scansByVisitId.get(k).push(s)
      }
    })
    const map = new Map()
    allVisits.forEach((v) => {
      if (v.source_visit_id !== null && v.source_visit_id !== undefined && v.source_visit_id !== '') {
        const linkedScans = scansByVisitId.get(String(v.id)) || []
        const scanStatus = linkedScans.length > 0 ? getNormalizedScanStatus(linkedScans[0]) : ''
        map.set(String(v.source_visit_id), scanStatus || v.appointment_status || 'Not Started')
      }
    })
    return map
  }, [allVisits, allClinicScans])

  // Map visit count for every patient across the entire system
  const visitCountsByPatient = useMemo(() => {
    const map = {}
    for (const v of allVisits) {
      const pid = String(v.patient_id)
      map[pid] = (map[pid] || 0) + 1
    }
    return map
  }, [allVisits])

  // Patient options for SearchableSelect with real-time visit count badges
  const patientOptions = useMemo(() => {
    return patients.map((item) => {
      const countFromId = visitCountsByPatient[String(item.id)] || 0
      const countFromPatientId = visitCountsByPatient[String(item.patient_id)] || 0
      const vCount = item.visit_count || countFromId || countFromPatientId || 0
      const visitLabel = vCount === 1 ? '1 visit' : `${vCount} visits`
      return {
        value: item.id,
        label: `${item.patient_id || ''} — ${item.first_name || ''} ${item.last_name || ''}`.trim(),
        badge: visitLabel,
        visitCount: vCount,
        phone: item.mobile || item.phone1 || item.phone2 || '',
        aadhaar: item.aadhar_number || item.aadhaar_no || '',
      }
    })
  }, [patients, visitCountsByPatient])

  const refreshDirectoryData = useCallback(async () => {
    patientService
      .getPatients()
      .then((res) => {
        if (Array.isArray(res?.data)) setPatients(res.data)
      })
      .catch(() => {})
    patientService
      .getAllVisits()
      .then((res) => {
        if (Array.isArray(res?.data)) setAllVisits(res.data)
      })
      .catch(() => {})
    scanService
      .getScans()
      .then((res) => {
        const rawScans = res?.data || (Array.isArray(res) ? res : [])
        setAllClinicScans(rawScans)
      })
      .catch(() => {})
    workspaceService
      .getTemplates()
      .then((res) => {
        if (Array.isArray(res?.data)) setTemplates(res.data)
      })
      .catch(() => {})
  }, [])

  // Initial data fetch & automatic sync on window focus
  useEffect(() => {
    refreshDirectoryData()
    const handleFocus = () => refreshDirectoryData()
    window.addEventListener('focus', handleFocus)
    window.addEventListener('echoai_visits_updated', handleFocus)
    window.addEventListener('echoai_patients_updated', handleFocus)
    return () => {
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('echoai_visits_updated', handleFocus)
      window.removeEventListener('echoai_patients_updated', handleFocus)
    }
  }, [refreshDirectoryData])

  // Sync selected patient when URL patientParam or patientList changes
  useEffect(() => {
    if (!patientParam) {
      if (selectedPatient) {
        setSelectedPatient('')
        setActivePatientRecord(null)
      }
      return
    }

    // First try finding in current patients list
    if (patients.length > 0) {
      const found = patients.find(
        (p) => String(p.id) === String(patientParam) || String(p.patient_id) === String(patientParam)
      )
      if (found) {
        setActivePatientRecord(found)
        if (String(found.id) !== String(selectedPatient)) {
          selectPatient(found.id, false)
        }
        return
      }
    }

    // Direct fetch by ID or PAT ID so direct URL /visits?patient=107 works immediately
    let isCancelled = false
    patientService
      .getPatient(patientParam)
      .then((res) => {
        if (isCancelled) return
        const pData = res?.data || res
        if (pData && (pData.id || pData.patient_id)) {
          setActivePatientRecord(pData)
          setSelectedPatient(pData.id)
          setPatients((prev) => {
            if (prev.some((p) => String(p.id) === String(pData.id))) return prev
            return [pData, ...prev]
          })
          selectPatient(pData.id, false)
        }
      })
      .catch(() => { })

    return () => {
      isCancelled = true
    }
  }, [patientParam, patients])

  const selectPatient = async (patientId, syncUrl = true) => {
    setSelectedPatient(patientId)
    setStatus('')

    // Immediately keep browser URL query parameter in sync
    if (syncUrl) {
      if (routePatientId) {
        if (!patientId) {
          navigate('/visits', { replace: true })
        } else if (String(patientId) !== String(routePatientId)) {
          navigate(`/patients/${patientId}${addVisitMode ? '?addVisit=1' : ''}`, { replace: true })
        }
      } else if (patientId) {
        setSearchParams({ patient: String(patientId) }, { replace: true })
      } else {
        setSearchParams({}, { replace: true })
      }
    }

    if (!patientId) {
      setActivePatientRecord(null)
      setVisits([])
      setScans([])
      return
    }

    const patientRecord =
      activePatientRecord && String(activePatientRecord.id) === String(patientId)
        ? activePatientRecord
        : patients.find((p) => String(p.id) === String(patientId))
    if (patientRecord) {
      setActivePatientRecord(patientRecord)
      const docName = patientRecord.family_doctor || patientRecord.referral_doctor || patientRecord.referred_by || ''
      setVisitData({
        visit_date: getLocalISOString(),
        scan_type: '',
        referral_doctor: docName || 'Self',
        report_template_id: '',
        notes: '',
      })
      if (docName) {
        setReferralOptions((prev) => (prev.includes(docName) ? prev : [docName, ...prev]))
      }
    }

    setLoading(true)
    try {
      const [patientRes, visitResult, scanResult] = await Promise.all([
        patientService.getPatient(patientId).catch(() => null),
        patientService.getVisits(patientId).catch(() => ({ data: [] })),
        scanService.getScansByPatient(patientId).catch(() => ({ data: [] })),
      ])
      if (patientRes?.data) {
        setActivePatientRecord(patientRes.data)
        setPatients((prev) => {
          if (prev.some((p) => String(p.id) === String(patientRes.data.id))) {
            return prev.map((p) => (String(p.id) === String(patientRes.data.id) ? { ...p, ...patientRes.data } : p))
          }
          return [patientRes.data, ...prev]
        })
      }
      setVisits(visitResult.data || [])
      setScans(scanResult.data || [])
    } catch {
      setVisits([])
      setScans([])
    } finally {
      setLoading(false)
    }
  }

  const suggestedScanTypeForPatient = useMemo(() => {
    const patientRecord = patients.find((p) => String(p.id) === String(selectedPatient))
    if (!patientRecord) return null
    return suggestScanTypeFromPatient({
      dob: patientRecord.dob,
      age: patientRecord.age,
      unit: patientRecord.age_unit,
    })
  }, [patients, selectedPatient])

  // Determine intelligent default scan type for current patient
  const defaultScanType = useMemo(() => {
    if (scans.length > 0 && scans[0].scan_type) return scans[0].scan_type
    return suggestedScanTypeForPatient || 'Adult Echo'
  }, [scans, suggestedScanTypeForPatient])

  // Determine which scan types a visit belongs to
  const getVisitScanTypes = useCallback(
    (visit) => {
      const types = new Set()
      if (!visit) return []

      // 1. Direct match via scans table visit_id
      for (const s of scans) {
        if (s.scan_type && String(s.visit_id) === String(visit.id)) {
          types.add(s.scan_type)
        }
      }

      // 2. Match via chosen template
      if (visit.report_template_id) {
        if (['Adult Echo', 'Fetal Echo', 'Pediatric Echo'].includes(visit.report_template_id)) {
          types.add(visit.report_template_id)
        } else {
          const tmpl = templates.find((t) => String(t.id) === String(visit.report_template_id))
          if (tmpl?.scan_type) types.add(tmpl.scan_type)
        }
      }

      // 3. Match via visit_type, notes, diagnosis, or ob text
      const visitType = (visit.visit_type || '').toLowerCase()
      if (visitType.includes('fetal') || visitType.includes('routine fetal scan')) types.add('Fetal Echo')
      if (visitType.includes('pediatric')) types.add('Pediatric Echo')
      if (visitType.includes('adult')) types.add('Adult Echo')

      const text = `${visit.notes || ''} ${visit.diagnosis || ''} ${visit.ob || ''}`.toLowerCase()
      if (text.includes('adult echo') || text.includes('adult')) types.add('Adult Echo')
      if (text.includes('fetal echo') || text.includes('fetal')) types.add('Fetal Echo')
      if (text.includes('pediatric echo') || text.includes('pediatric')) types.add('Pediatric Echo')

      // 4. Fallback: If visit still has no explicit scan type, inherit from patient's scans or age
      if (types.size === 0) {
        if (scans.length > 0) {
          const uniquePatientScanTypes = Array.from(new Set(scans.map((s) => s.scan_type).filter(Boolean)))
          if (uniquePatientScanTypes.length === 1) {
            types.add(uniquePatientScanTypes[0])
          } else {
            for (const s of scans) {
              if (s.scan_type && (!s.visit_id || String(s.visit_id) === String(visit.id))) {
                types.add(s.scan_type)
              }
            }
          }
        } else {
          const patientRecord = patients.find((p) => String(p.id) === String(selectedPatient))
          if (patientRecord?.age !== undefined && patientRecord?.age !== null && Number(patientRecord.age) < 18) {
            types.add('Pediatric Echo')
          } else {
            types.add('Adult Echo')
          }
        }
      }

      return Array.from(types)
    },
    [scans, templates, patients, selectedPatient],
  )

  const addVisit = async (event, shouldOpenReport = false) => {
    if (event?.preventDefault) event.preventDefault()
    if (addingVisitRef.current || saving) return
    if (!selectedPatient) {
      alert('Please select a patient before scheduling an appointment')
      return
    }
    const selectedPatientRecord = patients.find((item) => String(item.id) === String(selectedPatient))
    if (!selectedPatientRecord) {
      alert('The selected patient record could not be found')
      return
    }
    if (!visitData.referral_doctor || !String(visitData.referral_doctor).trim()) {
      alert('Referral Doctor / Institute is required')
      return
    }
    addingVisitRef.current = true
    setSaving(true)
    setStatus('')
    try {
      const selectedTmpl = templates.find((t) => String(t.id) === String(visitData.report_template_id))
      const isDoctorConsult = appointmentCategory === 'Doctor'
      const determinedScanType = isDoctorConsult
        ? 'Doctor Consultation'
        : (visitData.scan_type || selectedTmpl?.scan_type || defaultScanType || 'Adult Echo')

      const combinedNotes = isDoctorConsult
        ? `Consultant: ${consultantDoctor}. ${visitData.notes || ''}`.trim()
        : (visitData.notes || '')

      const result = await patientService.addVisit(selectedPatient, {
        ...visitData,
        patient_id: selectedPatient,
        patient_display_id: selectedPatientRecord.patient_id,
        patient_name: `${selectedPatientRecord.first_name || ''} ${selectedPatientRecord.last_name || ''}`.trim(),
        visit_type: determinedScanType,
        referral_doctor: visitData.referral_doctor || 'Self',
        notes: combinedNotes,
      })
      const newVisit = result.data

      // Create scan record in scans table if it is an echo scan
      if (!isDoctorConsult) {
        try {
          const scanResult = await scanService.createScan({
            patient_id: selectedPatient,
            patient_display_id: selectedPatientRecord.patient_id,
            visit_id: newVisit.id,
            scan_type: determinedScanType,
            status: 'Scan not started',
            normal: 1,
          })
          if (scanResult?.data) {
            setScans((prev) => [scanResult.data, ...prev])
          }
        } catch (err) {
          console.warn('Scan auto-create note:', err)
        }
      }

      setVisits([newVisit, ...visits])
      setAllVisits([newVisit, ...allVisits])
      setVisitData({
        visit_date: getLocalISOString(),
        scan_type: isDoctorConsult ? 'Adult Echo' : determinedScanType,
        referral_doctor: visitData.referral_doctor || 'Self',
        report_template_id: visitData.report_template_id || '',
        notes: '',
      })
      setStatus(
        currentUser?.isFrontDesk
          ? `Visit added successfully for ${selectedPatientRecord.patient_id || '#'} — ${selectedPatientRecord.first_name || ''} ${selectedPatientRecord.last_name || ''} (${determinedScanType})!`
          : `Appointment scheduled successfully for ${selectedPatientRecord.patient_id || '#'} — ${selectedPatientRecord.first_name || ''} ${selectedPatientRecord.last_name || ''} (${determinedScanType})!`
      )
      refreshDirectoryData()

      // Only navigate to clinical reporting workspace if requested and user is a Doctor/Clinical user
      if (shouldOpenReport && !currentUser.isFrontDesk && !isDoctorConsult) {
        navigate(
          `/echo-studies?patient=${selectedPatient}&visit=${newVisit.id}&type=${encodeURIComponent(
            determinedScanType
          )}`
        )
      }
    } catch (error) {
      alert(error.response?.data?.detail || 'Unable to schedule appointment')
    } finally {
      addingVisitRef.current = false
      setSaving(false)
    }
  }

  const handleUpdateRowStatus = async (visit, targetStatus) => {
    if (!visit || statusUpdatingId === visit.id) return
    const currentStatus =
      visit.matchedScanStatus ||
      getNormalizedScanStatus({
        isConsultation: visit.isConsultation,
        status: visit.appointment_status,
      })
    if (currentStatus === targetStatus) return
    setStatusUpdatingId(visit.id)
    try {
      if (visit.matchedScan?.id) {
        await scanService.updateScanStatus(visit.matchedScan.id, targetStatus, currentUser?.role)
      } else if (visit.patient_id && visit.id) {
        await patientService.updateVisit(visit.patient_id, visit.id, {
          appointment_status: targetStatus,
        })
      }
      setStatus(`Status updated to ${targetStatus}.`)
      window.dispatchEvent(new Event('echoai_scans_updated'))
      window.dispatchEvent(new Event('echoai_visits_updated'))
      refreshDirectoryData()
    } catch (err) {
      setStatus(err?.response?.data?.detail || 'Could not update status.')
    } finally {
      setStatusUpdatingId(null)
    }
  }

  const getAllowedStatusOptionsForRow = (visit, currentStatus) => {
    const isConsult = Boolean(visit.isConsultation && !visit.matchedScan?.id)
    const allOpts = getScanStatusOptionsForUser(currentUser, isConsult)
    const currentIdx = allOpts.findIndex((o) => o.value === currentStatus)
    if (currentIdx < 0) return allOpts.slice(0, 2)
    return allOpts.filter((opt, idx) => {
      if (idx >= currentIdx - 1 && idx <= currentIdx + 1) return true
      if (
        (currentStatus === 'Scan In Progress' || currentStatus === 'Scan pending') &&
        opt.value === 'Scan completed'
      ) {
        return true
      }
      return false
    })
  }

  const deleteVisit = async (visitId, patientId) => {
    const pid = patientId || selectedPatient
    if (!pid || !visitId) return
    try {
      await patientService.deleteVisit(pid, visitId)
      setVisits((prev) => prev.filter((visit) => visit.id !== visitId))
      setAllVisits((prev) => prev.filter((visit) => visit.id !== visitId))
      setScans((prev) => prev.filter((scan) => String(scan.visit_id) !== String(visitId)))
      setStatus('Appointment removed successfully')
      refreshDirectoryData()
    } catch {
      setStatus('Unable to remove visit')
    }
  }

  const patient =
    activePatientRecord &&
      (String(activePatientRecord.id) === String(selectedPatient) ||
        String(activePatientRecord.patient_id) === String(selectedPatient))
      ? activePatientRecord
      : patients.find(
        (item) => String(item.id) === String(selectedPatient) || String(item.patient_id) === String(selectedPatient)
      ) || activePatientRecord

  const getScanBadgeClass = (scanType) => {
    if (scanType === 'Adult Echo') return 'text-sky-700'
    if (scanType === 'Fetal Echo') return 'text-purple-700'
    return 'text-amber-700'
  }

  // When a patient is selected (e.g. from Patients Directory or search dropdown),
  // display ONLY that patient's visits. When no patient is selected, display all clinic visits.
  const sourceVisits = useMemo(() => {
    if (selectedPatient) {
      const patientVisitsMap = new Map()
      // Include any visits fetched for this specific patient
      visits.forEach((v) => {
        if (v && v.id) patientVisitsMap.set(String(v.id), v)
      })

      // Also match from allVisits for this patient id or PAT code
      const pIdStr = String(selectedPatient)
      const pCodeStr = patient?.patient_id ? String(patient.patient_id) : ''
      const pDbIdStr = patient?.id ? String(patient.id) : ''

      allVisits.forEach((v) => {
        if (!v) return
        const vPid = String(v.patient_id)
        const vDispId = String(v.patient_display_id || '')
        if (
          vPid === pIdStr ||
          vPid === pDbIdStr ||
          (pCodeStr && (vPid === pCodeStr || vDispId === pCodeStr))
        ) {
          if (!patientVisitsMap.has(String(v.id))) {
            patientVisitsMap.set(String(v.id), v)
          }
        }
      })

      const list = Array.from(patientVisitsMap.values())
      const convertedParentIds = new Set(
        list
          .filter((v) => v.source_visit_id !== null && v.source_visit_id !== undefined && v.source_visit_id !== '')
          .map((v) => String(v.source_visit_id))
      )
      return list.filter((v) => !convertedParentIds.has(String(v.id)))
    }

    const uniqueVisitsMap = new Map()
    allVisits.forEach((v) => {
      if (!v || v.id === undefined || v.id === null) return
      if (v.source_visit_id !== null && v.source_visit_id !== undefined && v.source_visit_id !== '') {
        return
      }
      const key = String(v.id)
      if (!uniqueVisitsMap.has(key)) {
        uniqueVisitsMap.set(key, v)
      }
    })
    const uniqueVisits = Array.from(uniqueVisitsMap.values())

    const visitedPatientIds = new Set()
    uniqueVisits.forEach((v) => {
      if (v.patient_id !== undefined && v.patient_id !== null) {
        visitedPatientIds.add(String(v.patient_id))
      }
      if (v.patient_display_id) {
        visitedPatientIds.add(String(v.patient_display_id))
      }
    })

    const seenPatientOnlyIds = new Set()
    const patientOnlyEntries = []
    patients.forEach((p) => {
      if (!p || p.id === undefined || p.id === null) return
      const pidStr = String(p.id)
      if (seenPatientOnlyIds.has(pidStr)) return
      const regState = getPatientRegistrationState(p)
      if (!regState.isRegistered) return
      const codeStr = p.patient_id ? String(p.patient_id) : ''
      if (visitedPatientIds.has(pidStr) || (codeStr && visitedPatientIds.has(codeStr))) {
        return
      }
      seenPatientOnlyIds.add(pidStr)
      patientOnlyEntries.push({
        id: `patient-only-${p.id}`,
        patient_id: p.id,
        patient_display_id: regState.displayId,
        s_no: null,
        visit_date: '',
        visit_type: '',
        scan_type: '',
        created_at: p.created_at || p.registration_date || '',
        isPatientOnly: true,
      })
    })

    const getSortTimestamp = (entry) => {
      const raw = entry.created_at || entry.updated_at || entry.visit_date || ''
      const ms = raw ? new Date(raw).getTime() : 0
      return Number.isNaN(ms) ? 0 : ms
    }

    return [...uniqueVisits, ...patientOnlyEntries].sort((a, b) => {
      const timeDiff = getSortTimestamp(b) - getSortTimestamp(a)
      if (timeDiff !== 0) return timeDiff
      const aId = typeof a.id === 'number' ? a.id : 0
      const bId = typeof b.id === 'number' ? b.id : 0
      return bId - aId
    })
  }, [selectedPatient, patient, visits, allVisits, patients])

  // Map enriched visits
  const enrichedVisits = useMemo(() => {
    const patientMap = new Map()
    patients.forEach((p) => {
      patientMap.set(String(p.id), p)
      patientMap.set(String(p.patient_id), p)
    })

    const scansByVisitId = new Map()
    allClinicScans.forEach((s) => {
      if (s.visit_id !== undefined && s.visit_id !== null) {
        const k = String(s.visit_id)
        if (!scansByVisitId.has(k)) scansByVisitId.set(k, [])
        scansByVisitId.get(k).push(s)
      }
    })

    const convertedVisitBySourceId = new Map()
    allVisits.forEach((av) => {
      if (av.source_visit_id !== null && av.source_visit_id !== undefined && av.source_visit_id !== '') {
        convertedVisitBySourceId.set(String(av.source_visit_id), av)
      }
    })

    return sourceVisits.map((v) => {
      const p = patientMap.get(String(v.patient_id))
      const dateInfo = parseVisitDate(v.visit_date)
      const convertedVisit = convertedVisitBySourceId.get(String(v.id))
      const ownScans = scansByVisitId.get(String(v.id)) || []
      const effectiveScans =
        ownScans.length > 0
          ? ownScans
          : (convertedVisit ? scansByVisitId.get(String(convertedVisit.id)) || [] : [])
      const matchedScan = effectiveScans[0] || null

      // Combine all selected scan/appointment types without discarding secondary selections
      const typeSet = new Set()
      const addTypeTokens = (raw) => {
        String(raw || '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
          .forEach((t) => {
            if (t.toLowerCase() === 'consultation') typeSet.add('Doctor Consultation')
            else typeSet.add(t)
          })
      }
      addTypeTokens(v.scan_type)
      addTypeTokens(v.visit_type)
      effectiveScans.forEach((s) => addTypeTokens(s.scan_type))
      if (String(v.appointment_type || '').trim().toLowerCase() === 'both') {
        typeSet.add('Doctor Consultation')
      }

      let rawScanType = Array.from(typeSet).join(' / ')
      if (!rawScanType && !v.isPatientOnly) {
        const vt = (v.visit_type || '').toLowerCase()
        if (vt.includes('fetal')) rawScanType = 'Fetal Echo'
        else if (vt.includes('pediatric')) rawScanType = 'Pediatric Echo'
        else if (vt.includes('adult')) rawScanType = 'Adult Echo'
        else if (v.pregnancy || (v.ob && v.ob.toLowerCase().includes('lmp'))) rawScanType = 'Fetal Echo'
        else if (p?.age && Number(p.age) < 18) rawScanType = 'Pediatric Echo'
        else rawScanType = 'Adult Echo'
      }

      const isConsultation =
        !v.isPatientOnly &&
        typeSet.size <= 1 &&
        (typeSet.has('Doctor Consultation') ||
          String(v.visit_type || '').toLowerCase() === 'consultation' ||
          String(v.visit_type || '').toLowerCase().includes('consult')) &&
        effectiveScans.length === 0

      const scanType = v.isPatientOnly
        ? 'Not Scheduled'
        : isConsultation
          ? 'Doctor Consultation'
          : rawScanType

      const matchedScanStatus = matchedScan ? getNormalizedScanStatus(matchedScan) : ''

      const patientName = p
        ? `${p.salutation || ''} ${p.first_name || ''} ${p.last_name || ''}`.trim()
        : v.patient_name || `Patient #${v.patient_id}`

      const regState = getPatientRegistrationState(p, v)
      const patientDisplayId = regState.displayId
      const patientInitials = (p?.first_name || patientName || 'P')
        .split(' ')
        .filter(Boolean)
        .map((s) => s[0].toUpperCase())
        .slice(0, 2)
        .join('')

      const regRaw =
        !v.isPatientOnly && (v.created_at || v.updated_at)
          ? v.created_at || v.updated_at
          : resolveRegistrationTimestamp(p, v)

      return {
        ...v,
        scan: matchedScan || null,
        scanId: matchedScan?.id || null,
        priority: matchedScan?.priority || '',
        priority_set_by: matchedScan?.priority_set_by || '',
        abnormal: Boolean(matchedScan?.abnormal),
        patient: p,
        patientName,
        patientDisplayId,
        isRegisteredPatient: regState.isRegistered,
        patientInitials: patientInitials || 'PT',
        patientAge: formatPatientAge(p, v.visit_date) || '—',
        patientGender: p?.gender === 'M' ? 'Male' : p?.gender === 'F' ? 'Female' : p?.gender || '—',
        patientMobile: p?.mobile || p?.phone1 || p?.phone2 || '—',
        patientCity: p?.district_city || p?.city || '—',
        registrationDateText: formatISTDateTime(regRaw),
        scanType,
        isConsultation,
        matchedScan,
        matchedScanStatus,
        scanId: matchedScan?.id || null,
        dateInfo,
      }
    })
  }, [sourceVisits, patients, patient, allClinicScans, allVisits])

  const filterCounts = useMemo(() => {
    let today = 0
    let upcoming = 0
    let adult = 0
    let fetal = 0
    let pediatric = 0
    let consult = 0
    let scansCount = 0
    let cancelled = 0

    enrichedVisits.forEach((v) => {
      if (v.isPatientOnly) return
      const isCancelled = ['cancelled', 'canceled'].includes(
        String(v.appointment_status || '').trim().toLowerCase()
      )
      if (isCancelled) cancelled++
      if (v.dateInfo.isToday && !isCancelled) today++
      if (v.dateInfo.isUpcoming && !isCancelled) upcoming++
      if (v.scanType === 'Adult Echo') adult++
      if (v.scanType === 'Fetal Echo') fetal++
      if (v.scanType === 'Pediatric Echo') pediatric++
      if (v.isConsultation) consult++
      if (!v.isConsultation) scansCount++
    })

    return {
      all: enrichedVisits.length,
      today,
      upcoming,
      adult,
      fetal,
      pediatric,
      consult,
      scans: scansCount,
      cancelled,
    }
  }, [enrichedVisits])

  const filterTabs = [
    { key: 'all', label: 'All Visits', count: filterCounts.all, icon: CalendarCheck, color: 'text-purple-600' },
    { key: 'today', label: "Today's Appointments", count: filterCounts.today, icon: Clock, color: 'text-emerald-600' },
    { key: 'upcoming', label: 'Upcoming', count: filterCounts.upcoming, icon: Calendar, color: 'text-blue-600' },
    { key: 'pending-scan', label: 'Pending Scan', count: enrichedVisits.filter((v) => !['cancelled', 'canceled'].includes(String(v.appointment_status || '').toLowerCase()) && ['scan not started', 'scan in progress', 'scan pending', 'scheduled', 'not started', ''].includes(String(v.matchedScanStatus || v.appointment_status || '').toLowerCase())).length, icon: Clock, color: 'text-amber-600' },
    { key: 'waiting-signature', label: 'Report Waiting for Signature', count: enrichedVisits.filter((v) => String(v.matchedScanStatus || '').toLowerCase().includes('sign') || String(v.matchedScanStatus || '').toLowerCase().includes('waiting')).length, icon: FileText, color: 'text-indigo-600' },
    { key: 'unfinished-report', label: 'Report to be Completed', count: enrichedVisits.filter((v) => { const sl = String(v.matchedScanStatus || '').toLowerCase(); return sl.includes('scan completed') || sl.includes('report in progress') || sl === 'draft' }).length, icon: FileText, color: 'text-teal-600' },
    { key: 'Adult Echo', label: 'Adult Echo', count: filterCounts.adult, icon: Heart, color: 'text-sky-600' },
    { key: 'Fetal Echo', label: 'Fetal Echo', count: filterCounts.fetal, icon: Baby, color: 'text-purple-600' },
    { key: 'Pediatric Echo', label: 'Pediatric Echo', count: filterCounts.pediatric, icon: Smile, color: 'text-amber-600' },
    { key: 'consultation', label: 'Doctor Consultations', count: filterCounts.consult, icon: Stethoscope, color: 'text-teal-600' },
    { key: 'cancelled', label: 'Cancelled', count: filterCounts.cancelled, icon: XCircle, color: 'text-slate-500' },
  ]

  const activeTabMeta =
    filterTabs.find((t) => t.key.toLowerCase() === activeFilter.toLowerCase()) ||
    (activeFilter.toLowerCase() === 'scans'
      ? { label: 'All Scans', count: filterCounts.scans }
      : { label: activeFilter, count: 0 })

  const filteredVisits = useMemo(() => {
    return enrichedVisits.filter((v) => {
      // 1. Dashboard card / pill filter
      const af = activeFilter.toLowerCase().trim()
      const isCancelled = ['cancelled', 'canceled'].includes(
        String(v.appointment_status || '').trim().toLowerCase()
      )
      if (af === 'today') {
        if (!v.dateInfo.isToday || isCancelled) return false
      } else if (af === 'upcoming') {
        if (!v.dateInfo.isUpcoming || isCancelled) return false
      } else if (af === 'adult echo' || af === 'adult') {
        if (v.scanType !== 'Adult Echo') return false
      } else if (af === 'fetal echo' || af === 'fetal') {
        if (v.scanType !== 'Fetal Echo') return false
      } else if (af === 'pediatric echo' || af === 'pediatric') {
        if (v.scanType !== 'Pediatric Echo') return false
      } else if (af === 'consultation' || af === 'doctor') {
        if (!v.isConsultation) return false
      } else if (af === 'scans') {
        if (v.isConsultation) return false
      } else if (af === 'pending-scan') {
        const sl = String(v.matchedScanStatus || v.appointment_status || '').toLowerCase()
        if (isCancelled || !['scan not started', 'scan in progress', 'scan pending', 'scheduled', 'not started', ''].includes(sl)) return false
        if (searchParams.get('scope') === 'today' && !v.isToday) return false
      } else if (af === 'waiting-signature') {
        const sl = String(v.matchedScanStatus || '').toLowerCase()
        if (!sl.includes('sign') && !sl.includes('waiting')) return false
      } else if (af === 'unfinished-report') {
        const sl = String(v.matchedScanStatus || '').toLowerCase()
        if (!sl.includes('scan completed') && !sl.includes('report in progress') && sl !== 'draft') return false
      } else if (af === 'cancelled') {
        if (String(v.appointment_status || '').trim().toLowerCase() !== 'cancelled') return false
      }

      // 2. Table search query
      if (tableSearchQuery.trim()) {
        const q = tableSearchQuery.toLowerCase().trim()
        const matchName = v.patientName.toLowerCase().includes(q)
        const matchId = v.patientDisplayId.toLowerCase().includes(q)
        const matchMobile = String(v.patientMobile).toLowerCase().includes(q)
        const matchDoc = String(v.referral_doctor || '').toLowerCase().includes(q)
        const matchNotes = String(v.notes || '').toLowerCase().includes(q)
        const matchType = v.scanType.toLowerCase().includes(q)
        const matchDate = v.dateInfo.full.toLowerCase().includes(q)
        const matchSNo = String(v.s_no || v.id || '').toLowerCase().includes(q)

        if (!matchName && !matchId && !matchMobile && !matchDoc && !matchNotes && !matchType && !matchDate && !matchSNo) {
          return false
        }
      }

      return true
    }).sort((a, b) => {
      const aUrgent = String(a.scanPriority || '').toLowerCase() === 'urgent' || a.scanAbnormal ? 1 : 0
      const bUrgent = String(b.scanPriority || '').toLowerCase() === 'urgent' || b.scanAbnormal ? 1 : 0
      if (bUrgent !== aUrgent) return bUrgent - aUrgent
      return 0
    })
  }, [enrichedVisits, activeFilter, tableSearchQuery])

  const totalPages = Math.ceil(filteredVisits.length / pageSize) || 1
  const paginatedVisits = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return filteredVisits.slice(start, start + pageSize)
  }, [filteredVisits, currentPage, pageSize])

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages)
    }
  }, [currentPage, totalPages])

  const getScanBadge = (scanType, isConsultation, withIcon = false) => {
    if (scanType === 'Not Scheduled') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
          <span>Not Scheduled</span>
        </span>
      )
    }
    if (isConsultation) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
          {withIcon && <Stethoscope className="h-3.5 w-3.5 text-emerald-600 shrink-0" />}
          <span>Doctor Consultation</span>
        </span>
      )
    }
    if (scanType === 'Adult Echo') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700">
          {withIcon && <Heart className="h-3.5 w-3.5 text-sky-600 shrink-0" />}
          <span>Adult Echo</span>
        </span>
      )
    }
    if (scanType === 'Fetal Echo') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-purple-700">
          {withIcon && <Baby className="h-3.5 w-3.5 text-purple-600 shrink-0" />}
          <span>Fetal Echo</span>
        </span>
      )
    }
    if (scanType === 'Pediatric Echo') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
          {withIcon && <Smile className="h-3.5 w-3.5 text-amber-600 shrink-0" />}
          <span>Pediatric Echo</span>
        </span>
      )
    }
    return (
      <span
        title={scanType || 'Echo Scan'}
        aria-label={scanType || 'Echo Scan'}
        className="inline-flex max-w-[190px] items-center gap-1.5 text-xs font-semibold text-slate-700"
      >
        {withIcon && <Activity className="h-3.5 w-3.5 text-slate-600 shrink-0" />}
        <span className="truncate">{scanType || 'Echo Scan'}</span>
      </span>
    )
  }

  const getTimingBadge = (dateInfo) => {
    if (dateInfo.isToday) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
          <Clock className="h-3 w-3 text-emerald-700" />
          Today
        </span>
      )
    }
    if (dateInfo.isUpcoming) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
          <Calendar className="h-3 w-3 text-blue-600" />
          Upcoming
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
        <CheckCircle2 className="h-3 w-3 text-slate-400" />
        Completed
      </span>
    )
  }

  const getVisitPriority = (visit) => {
    if (visit.isConsultation || visit.isPatientOnly || !visit.scanId) {
      return { value: 'normal', byAi: false, editable: false }
    }
    const manual = String(visit.priority || '').toLowerCase()
    const value = manual === 'urgent' || manual === 'normal' ? manual : visit.abnormal ? 'urgent' : 'normal'
    const byAi = manual !== 'urgent' && manual !== 'normal' && Boolean(visit.abnormal)
    const editable = currentUser?.isFrontDesk ? visit.priority_set_by !== 'doctor' : true
    return { value, byAi, editable }
  }

  const handleTogglePriority = async (visit) => {
    const { value, editable } = getVisitPriority(visit)
    const trackingKey = visit.scanId || `visit-${visit.id}`
    if (!editable || visit.isConsultation || visit.isPatientOnly || priorityUpdating === trackingKey) return
    const next = value === 'urgent' ? 'normal' : 'urgent'
    const setBy = currentUser?.isFrontDesk ? 'frontdesk' : 'doctor'
    const previous = { priority: visit.priority, priority_set_by: visit.priority_set_by }
    const apply = (patch) => {
      if (visit.scanId) {
        setAllClinicScans((list) => list.map((s) => (s.id === visit.scanId ? { ...s, ...patch } : s)))
      }
    }

    apply({ priority: next, priority_set_by: setBy })
    setPriorityUpdating(trackingKey)
    try {
      const res = visit.scanId
        ? await scanService.updateScanPriority(visit.scanId, next, currentUser?.role)
        : await scanService.updateVisitPriority(visit.id, next, currentUser?.role)
      if (res?.data) {
        setAllClinicScans((list) => {
          const exists = list.some((s) => s.id === res.data.id)
          if (exists) {
            return list.map((s) => (s.id === res.data.id ? { ...s, ...res.data } : s))
          }
          return [res.data, ...list]
        })
      }
    } catch (err) {
      apply(previous)
      const detail = err?.response?.data?.detail
      const msg = typeof detail === 'string'
        ? detail
        : Array.isArray(detail)
          ? detail.map((d) => (typeof d === 'string' ? d : d?.msg || d?.message || JSON.stringify(d))).filter(Boolean).join('; ')
          : detail && typeof detail === 'object'
            ? (detail.msg || detail.message || JSON.stringify(detail))
            : (err?.message || 'Could not update priority. Please try again.')
      window.alert(msg || 'Could not update priority. Please try again.')
    } finally {
      setPriorityUpdating(null)
    }
  }

  useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(''), 4000)
    return () => window.clearTimeout(timer)
  }, [status])

  if (!currentUser.isFrontDesk && selectedPatient) {
    return (
      <div className="w-full flex-1 flex flex-col">
        <DoctorVisitsView
          patient={patient}
          selectedPatient={selectedPatient}
          selectPatient={selectPatient}
          allVisits={allVisits}
          activeFilter={activeFilter}
          handleFilterClick={handleFilterClick}
          filterTabs={filterTabs}
          paginatedVisits={paginatedVisits}
          filteredVisits={filteredVisits}
          currentPage={currentPage}
          setCurrentPage={setCurrentPage}
          pageSize={pageSize}
          totalPages={totalPages}
          activeTabMeta={activeTabMeta}
          getScanBadge={(scanType, isConsultation) => getScanBadge(scanType, isConsultation, true)}
          status={status}
          onClearStatus={() => setStatus('')}
          onSchedulePatient={(visit) => {
            setSchedulePatientId(String(visit.patient_id || ''))
            setAppointmentCategory('Scan')
            setBookingModalOpen(true)
          }}
          onOpenReport={(visit) => {
            navigate(
              `/echo-studies?patient=${visit.patient_id}&visit=${visit.id || ''}&type=${encodeURIComponent(
                visit.scanType || 'Adult Echo'
              )}`
            )
          }}
          onDeleteVisit={deleteVisit}
          onViewPatientDetails={(visit) => {
            setPatientDetailsState({
              open: true,
              visit,
              initialTab: 'overview',
            })
          }}
          onEditPatient={(pid) => navigate(`/patients/${pid}/edit`)}
          visitData={visitData}
          setVisitData={setVisitData}
          defaultScanType={defaultScanType}
          referralOptions={referralOptions}
          onOpenReferralModal={() => setReferralOpen(true)}
          addVisit={addVisit}
          saving={saving}
          currentUser={currentUser}
        />

        <PatientDetailsModal
          open={patientDetailsState.open}
          initialTab={patientDetailsState.initialTab}
          visitRecord={patientDetailsState.visit}
          isFrontDesk={currentUser.isFrontDesk}
          onClose={() => setPatientDetailsState({ open: false, visit: null, initialTab: 'overview' })}
          onEditPatient={(pid) => {
            setPatientDetailsState({ open: false, visit: null, initialTab: 'overview' })
            navigate(`/patients/${pid}/edit`)
          }}
          onOpenReport={(v) => {
            setPatientDetailsState({ open: false, visit: null, initialTab: 'overview' })
            const isCompleted =
              String(v.matchedScan?.status || v.status || '').trim().toLowerCase() === 'completed'
            navigate(
              `/echo-studies?patient=${v.patient_id}&visit=${v.id || ''}&type=${encodeURIComponent(
                v.scanType || v.scan_type || 'Adult Echo'
              )}${isCompleted ? '&tab=Preview' : ''}`
            )
          }}
        />

        <BookAppointmentModal
          open={bookingModalOpen}
          onClose={() => {
            setBookingModalOpen(false)
            setSchedulePatientId('')
          }}
          patients={patients}
          patientOptions={patientOptions}
          initialPatientId={schedulePatientId || selectedPatient || patientParam}
          initialCategory={appointmentCategory}
          referralOptions={referralOptions}
          consultantDoctors={consultantDoctors}
          currentUser={currentUser}
          onOpenReferralModal={() => setReferralOpen(true)}
          onBooked={() => {
            refreshDirectoryData()
            setStatus('Appointment scheduled successfully!')
          }}
        />

        <ConvertToPatientModal
          open={Boolean(convertModalVisit)}
          visitRecord={convertModalVisit}
          referralOptions={referralOptions}
          currentUser={currentUser}
          onClose={() => setConvertModalVisit(null)}
          onConverted={async (convertedPatient) => {
            const assignedId = convertedPatient?.patient_id || ''
            await refreshDirectoryData()
            setStatus(
              assignedId
                ? `Converted to registered patient (${assignedId}) successfully.`
                : 'Converted to registered patient successfully.'
            )
          }}
        />

        <ReferralDoctorModal
          open={referralOpen}
          onClose={() => setReferralOpen(false)}
          onSaved={loadReferralDoctors}
          onSelect={(record) => {
            const docName =
              record.doctor_type === 'hospital'
                ? record.institution_name
                : `${record.first_name || ''} ${record.last_name || ''}`.trim()
            setVisitData((prev) => ({
              ...prev,
              referral_doctor: docName,
            }))
            if (docName) {
              setReferralOptions((prev) => (prev.includes(docName) ? prev : [docName, ...prev]))
            }
          }}
        />
      </div>
    )
  }

  const isPatientVisitsPage = Boolean(addVisitMode && selectedPatient && patient)

  return (
    <div className="w-full flex-1 flex flex-col space-y-4">
      {/* Main White Unified Patient Visits / Appointments Directory Container */}
      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] w-full flex-1 flex flex-col overflow-hidden">
        {isPatientVisitsPage ? (
          <>
            {/* Unified Top Header Row: Left = Add New Visit for [Name], Right = Search + Visit Type */}
            <div className="px-5 py-3.5 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Left: Add New Visit Title + Status */}
              <div className="flex items-center gap-2.5 min-w-0">
                <CalendarCheck className="h-4 w-4 text-[#0b7a53] shrink-0" />
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 truncate">
                  {`Add New Visit for ${patient.first_name || ''} ${patient.last_name || ''}`.trim()}
                </h1>
                {status && (
                  <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800 shrink-0">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span>{status}</span>
                  </div>
                )}
              </div>

              {/* Right: Search Input (1st) + Visit Type Dropdown (2nd) */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
                <div className="relative w-full sm:w-64 lg:w-72">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search patient, ID, doctor, scan..."
                    value={tableSearchQuery}
                    onChange={(e) => {
                      setTableSearchQuery(e.target.value)
                      setCurrentPage(1)
                    }}
                    className="w-full h-9 pl-9 pr-8 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100 transition"
                  />
                  {tableSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setTableSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="relative shrink-0" ref={visitTypeRef}>
                  {(() => {
                    const currentTab =
                      filterTabs.find((t) => t.key.toLowerCase() === activeFilter.toLowerCase()) || filterTabs[0]
                    const ActiveIcon = currentTab.icon
                    return (
                      <button
                        type="button"
                        onClick={() => setVisitTypeOpen((prev) => !prev)}
                        aria-haspopup="listbox"
                        aria-expanded={visitTypeOpen}
                        className="h-9 min-w-[200px] w-full sm:w-auto px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-between gap-2.5 text-xs font-semibold text-slate-800 shadow-2xs transition cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2 truncate">
                          <ActiveIcon className={`h-3.5 w-3.5 shrink-0 ${currentTab.key === 'all' ? 'text-[#1f6b58]' : currentTab.color}`} />
                          <span className="truncate">
                            {currentTab.label} ({currentTab.count})
                          </span>
                        </span>
                        <ChevronDown
                          className={`h-4 w-4 text-slate-500 shrink-0 transition-transform duration-150 ${visitTypeOpen ? 'rotate-180' : ''}`}
                        />
                      </button>
                    )
                  })()}

                  {visitTypeOpen && (
                    <div
                      role="listbox"
                      aria-label="Visit Type filter"
                      className="absolute right-0 top-full mt-1.5 z-30 w-64 rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl"
                    >
                      {filterTabs.map((tab) => {
                        const Icon = tab.icon
                        const isSelected = activeFilter.toLowerCase() === tab.key.toLowerCase()
                        return (
                          <button
                            key={tab.key}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              handleFilterClick(tab.key)
                              setVisitTypeOpen(false)
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-xs transition cursor-pointer ${isSelected
                              ? 'bg-[#e9f3f0] text-[#1f6b58] font-semibold'
                              : 'text-slate-700 hover:bg-slate-50 font-medium'
                              }`}
                          >
                            <span className="inline-flex items-center gap-2 truncate">
                              <Icon className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-[#1f6b58]' : tab.color}`} />
                              <span className="truncate">{tab.label}</span>
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${isSelected
                                ? 'bg-[#0b7a53] text-white'
                                : 'bg-slate-100 text-slate-600'
                                }`}
                            >
                              {tab.count}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Add New Visit Form directly below the unified header row */}
            {addVisitMode && (
              <PatientVisitScheduler
                patient={patient}
                visitData={visitData}
                setVisitData={setVisitData}
                defaultScanType={defaultScanType}
                referralOptions={referralOptions}
                onOpenReferralModal={() => setReferralOpen(true)}
                addVisit={addVisit}
                saving={saving}
                currentUser={currentUser}
                status={status}
                showPatientRecord={false}
                showAddVisitForm={true}
                embedded={true}
                hideHeader={true}
              />
            )}
          </>
        ) : (
        /* Heading + Book an Appointment + Filter & Search Controls */
        <div className="px-5 pt-5 pb-4 space-y-4">
          {/* Row 1: Main Heading + Book an Appointment Button */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              {addVisitMode && selectedPatient && patient ? (
                <h2 className="text-base font-bold tracking-tight text-slate-900 truncate">
                  Visits
                </h2>
              ) : (
                <h1 className="text-xl font-bold tracking-tight text-slate-900 truncate">
                  {selectedPatient && patient
                    ? `Visits for ${patient.first_name || ''} ${patient.last_name || ''}`.trim()
                    : 'Appointments'}
                </h1>
              )}
              {selectedPatient && (
                <button
                  type="button"
                  onClick={() => selectPatient('', true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold transition shrink-0 cursor-pointer"
                  title="Switch to view all clinic appointments across all patients"
                >
                  <Users className="h-3.5 w-3.5 text-teal-600" />
                  {/* <span>View All ({allVisits.length})</span> */}
                </button>
              )}
            </div>

            {!addVisitMode && (
              <button
                type="button"
                onClick={() => setBookingModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 self-start sm:self-auto rounded-xl bg-[#0b7a53] hover:bg-[#096444] active:bg-[#075237] px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-xs transition shrink-0 cursor-pointer"
              >
                <CalendarCheck className="h-4 w-4 shrink-0" />
                <span>Book an Appointment</span>
              </button>
            )}
          </div>

          {/* Row 2: Search Input (Left) + Visit Type Dropdown (Right) */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            {/* Search Input */}
            <div className="relative w-full sm:w-72 md:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search patient, ID, doctor, scan..."
                value={tableSearchQuery}
                onChange={(e) => {
                  setTableSearchQuery(e.target.value)
                  setCurrentPage(1)
                }}
                className="w-full h-9 pl-9 pr-8 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100 transition"
              />
              {tableSearchQuery && (
                <button
                  type="button"
                  onClick={() => setTableSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Visit Type Dropdown (Right) */}
            <div className="relative shrink-0" ref={visitTypeRef}>
              <label className="block text-[11px] font-medium text-slate-500 mb-1 leading-none">
                Visit Type
              </label>
              {(() => {
                const currentTab =
                  filterTabs.find((t) => t.key.toLowerCase() === activeFilter.toLowerCase()) || filterTabs[0]
                const ActiveIcon = currentTab.icon
                return (
                  <button
                    type="button"
                    onClick={() => setVisitTypeOpen((prev) => !prev)}
                    aria-haspopup="listbox"
                    aria-expanded={visitTypeOpen}
                    className="h-9 min-w-[230px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-between gap-2.5 text-xs font-semibold text-slate-800 shadow-2xs transition cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <ActiveIcon className={`h-3.5 w-3.5 shrink-0 ${currentTab.key === 'all' ? 'text-[#1f6b58]' : currentTab.color}`} />
                      <span className="truncate">
                        {currentTab.label} ({currentTab.count})
                      </span>
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-slate-500 shrink-0 transition-transform duration-150 ${visitTypeOpen ? 'rotate-180' : ''
                        }`}
                    />
                  </button>
                )
              })()}

              {visitTypeOpen && (
                <div
                  role="listbox"
                  aria-label="Visit Type filter"
                  className="absolute right-0 top-full mt-1.5 z-30 w-64 rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl"
                >
                  {filterTabs.map((tab) => {
                    const Icon = tab.icon
                    const isSelected = activeFilter.toLowerCase() === tab.key.toLowerCase()
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          handleFilterClick(tab.key)
                          setVisitTypeOpen(false)
                        }}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-xs transition cursor-pointer ${isSelected
                          ? 'bg-[#e9f3f0] text-[#1f6b58] font-semibold'
                          : 'text-slate-700 hover:bg-slate-50 font-medium'
                          }`}
                      >
                        <span className="inline-flex items-center gap-2 truncate">
                          <Icon className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-[#1f6b58]' : tab.color}`} />
                          <span className="truncate">{tab.label}</span>
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${isSelected
                            ? 'bg-[#0b7a53] text-white'
                            : 'bg-slate-100 text-slate-600'
                            }`}
                        >
                          {tab.count}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
        )}

        {/* Compact Appointments & Visits Table */}
        <div
          className={
            isPatientVisitsPage
              ? 'max-h-[184px] overflow-y-auto overflow-x-auto border-t border-slate-100'
              : 'flex-1 overflow-x-auto border-t border-slate-100'
          }
        >
          <table className="w-full text-left text-xs text-slate-600 border-collapse">
            <thead
              className={
                isPatientVisitsPage
                  ? 'sticky top-0 z-10 bg-slate-50 text-[11px] font-bold tracking-wide text-slate-700 border-b border-slate-200'
                  : 'bg-slate-50/60 text-[11px] font-bold tracking-wide text-slate-700 border-b border-slate-200'
              }
            >
              <tr>
                <th className="py-3 px-4 text-center whitespace-nowrap">
                  {isPatientVisitsPage ? 'V.No' : 'A.No'}
                </th>
                <th className="py-3 px-4 whitespace-nowrap">ID</th>
                <th className="py-3 px-4 whitespace-nowrap">
                  {isPatientVisitsPage ? 'Visit Date & Time' : 'Appointment Registration'}
                </th>
                {!isPatientVisitsPage && (
                  <th className="py-3 px-4 whitespace-nowrap">Visit Date</th>
                )}
                <th className="py-3 px-4 min-w-[170px] whitespace-nowrap">Name</th>
                <th className="py-3 px-4 whitespace-nowrap">Gender</th>
                <th className="py-3 px-4 whitespace-nowrap">Contact Details</th>
                <th className="py-3 px-4 whitespace-nowrap">Scan / Appointment Type</th>
                <th className="py-3 px-4 whitespace-nowrap">Priority</th>
                {isPatientVisitsPage ? (
                  <th className="py-3 px-4 text-center whitespace-nowrap">Status</th>
                ) : (
                  <th className="py-3 px-4 text-center whitespace-nowrap">Conversion</th>
                )}
                <th className="py-3 px-5 text-center whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedVisits.map((visit, index) => {
                const genderLower = String(visit.patientGender || '').toLowerCase()
                const genderTextClass =
                  genderLower === 'female'
                    ? 'text-rose-600'
                    : genderLower === 'male'
                      ? 'text-sky-600'
                      : 'text-slate-600'
                const genderSymbol =
                  genderLower === 'female' ? '♀' : genderLower === 'male' ? '♂' : ''

                const isRegistered = Boolean(
                  visit.isRegisteredPatient ?? getPatientRegistrationState(visit.patient, visit).isRegistered
                )
                const isCancelled = ['cancelled', 'canceled'].includes(
                  String(visit.appointment_status || '').trim().toLowerCase()
                )
                const handleRowAction = () => {
                  if (isRegistered && !isCancelled) {
                    setSchedulePatientId(String(visit.patient?.id || visit.patient_id || ''))
                    setEditingVisitRecord(visit)
                    setAppointmentCategory('Scan')
                    setBookingModalOpen(true)
                    return
                  }
                  setPatientDetailsState({
                    open: true,
                    visit,
                    initialTab: 'overview',
                  })
                }

                return (
                  <tr
                    key={visit.id || index}
                    tabIndex={0}
                    role="button"
                    aria-label={
                      isRegistered
                        ? `Book appointment for ${visit.patientName}`
                        : `View details for ${visit.patientName}`
                    }
                    onClick={handleRowAction}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget && e.target.closest('button, a, input, select')) {
                        return
                      }
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleRowAction()
                      }
                    }}
                    className={`cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0b7a53] transition group ${
                      isCancelled ? 'bg-rose-50/45 hover:bg-rose-50/75' : 'hover:bg-[#eef7f4]'
                    }`}
                  >
                    {/* 1. V.No (Patient-specific sequential) / A.No (Appointments Directory) */}
                    <td className={`py-3 px-4 text-center font-semibold text-slate-700 whitespace-nowrap ${isCancelled ? 'border-l-[3px] border-l-rose-400' : ''}`}>
                      {isPatientVisitsPage
                        ? (visit.isPatientOnly
                            ? 'N/A'
                            : (visit.visit_number ?? Math.max(1, filteredVisits.length - ((currentPage - 1) * pageSize + index))))
                        : (activeFilter.toLowerCase() === 'all'
                            ? Math.max(1, filteredVisits.length - ((currentPage - 1) * pageSize + index))
                            : (currentPage - 1) * pageSize + index + 1)}
                    </td>

                    {/* 2. ID (Actual unique Patient ID) */}
                    <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                      {visit.patientDisplayId}
                    </td>

                    {/* 3. Date of Registration / Visit Date & Time */}
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {isPatientVisitsPage
                        ? (visit.dateInfo?.full && visit.dateInfo.full !== '—' ? visit.dateInfo.full : visit.registrationDateText)
                        : visit.registrationDateText}
                    </td>

                    {/* 3b. Visit Date (Appointments Directory) */}
                    {!isPatientVisitsPage && (
                      <td className="py-3 px-4 text-slate-700 font-medium whitespace-nowrap">
                        {visit.dateInfo?.full && visit.dateInfo.full !== '—'
                          ? visit.dateInfo.full
                          : '—'}
                      </td>
                    )}

                    {/* 3. Name (Combined First Name + Last Name) */}
                    <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {visit.patientName}
                    </td>

                    {/* 4. Gender (Colored text with bold symbol, no background) */}
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${genderTextClass}`}
                      >
                        {genderSymbol && <span className="font-bold text-[13px] leading-none" aria-hidden="true">{genderSymbol}</span>}
                        <span>{visit.patientGender}</span>
                      </span>
                    </td>

                    {/* 5. Contact Details (Plain text, no phone icon) */}
                    <td className="py-3 px-4 text-slate-700 font-medium whitespace-nowrap">
                      {visit.patientMobile}
                    </td>

                    {/* 6. Scan / Appointment Type */}
                    <td className="py-3 px-4 whitespace-nowrap">
                      {getScanBadge(visit.scanType, visit.isConsultation)}
                    </td>

                    {/* 7. Priority */}
                    <td
                      className="py-3 px-4 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {visit.isConsultation || visit.isPatientOnly ? (
                        <span className="inline-flex items-center rounded-full border border-transparent bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">
                          Normal
                        </span>
                      ) : (() => {
                        const { value: priority, byAi, editable } = getVisitPriority(visit)
                        const isUrgent = priority === 'urgent'
                        const trackingKey = visit.scanId || `visit-${visit.id}`
                        return (
                          <button
                            type="button"
                            onClick={() => handleTogglePriority(visit)}
                            disabled={!editable || priorityUpdating === trackingKey}
                            title={
                              editable
                                ? `Click to mark as ${isUrgent ? 'Normal' : 'Urgent'}`
                                : 'Priority set by doctor; front desk cannot change it'
                            }
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs transition ${
                              isUrgent
                                ? 'border-rose-200/70 bg-rose-50 font-semibold text-rose-700'
                                : 'border-transparent bg-slate-100 font-medium text-slate-600'
                            } ${
                              editable
                                ? isUrgent
                                  ? 'cursor-pointer hover:bg-rose-100'
                                  : 'cursor-pointer hover:bg-slate-200'
                                : 'cursor-not-allowed opacity-70'
                            }`}
                          >
                            {isUrgent ? (byAi ? 'Urgent by AI' : 'Urgent') : 'Normal'}
                          </button>
                        )
                      })()}
                    </td>

                    {/* 8. Status (Patient Visits page) / Conversion (Appointments Directory Front Desk) */}
                    {isPatientVisitsPage ? (
                      <td
                        className="py-3 px-4 text-center whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(() => {
                          const rawStatus = String(visit.appointment_status || '').trim()
                          const isCancelledOrDraft = ['cancelled', 'canceled', 'draft'].includes(rawStatus.toLowerCase())
                          const normalizedStatus = isCancelledOrDraft
                            ? rawStatus
                            : (visit.matchedScanStatus ||
                              (!rawStatus || rawStatus.toLowerCase() === 'scheduled'
                                ? 'Not Started'
                                : rawStatus))
                          const lower = normalizedStatus.toLowerCase()
                          if (lower === 'cancelled' || lower === 'canceled') {
                            return (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-rose-700">
                                <XCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                                <span>CANCELLED</span>
                              </span>
                            )
                          }
                          const badgeClass =
                            ['completed', 'scan completed', 'report completed', 'report finalized', 'report dispatch'].includes(lower)
                              ? 'bg-[#e9f3f0] text-[#1f6b58] border-[#cde3db]'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          return (
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badgeClass}`}
                            >
                              {normalizedStatus}
                            </span>
                          )
                        })()}
                      </td>
                    ) : (
                      <td
                        className="py-3 px-4 text-center whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isCancelled ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-rose-700">
                            <XCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                            <span>CANCELLED</span>
                          </span>
                        ) : !isRegistered ? (
                          <button
                            type="button"
                            onClick={() => {
                              navigate(`/appointments/${encodeURIComponent(String(visit.id))}/convert-to-patient`, {
                                state: { visitRecord: visit },
                              })
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0b7a53] bg-[#e9f3f0]/60 hover:bg-[#e9f3f0] px-2.5 py-1 text-[11px] font-semibold text-[#0b7a53] transition cursor-pointer whitespace-nowrap"
                          >
                            <UserPlus className="h-3.5 w-3.5 shrink-0" />
                            <span>Convert to Patient &amp; Visit</span>
                          </button>
                        ) : (() => {
                          const linkedStatus = convertedVisitStatusBySourceId.get(String(visit.id))
                          const ownStatus = String(visit.appointment_status || '').trim()
                          const ownLower = ownStatus.toLowerCase()
                          const scanStatus = visit.matchedScanStatus || ''
                          const resolvedSyncedStatus =
                            linkedStatus ||
                            (ownStatus && !['scheduled', 'draft', 'cancelled', 'canceled'].includes(ownLower)
                              ? (scanStatus || ownStatus)
                              : '')

                          if (resolvedSyncedStatus) {
                            const statusLower = resolvedSyncedStatus.toLowerCase()
                            if (statusLower === 'cancelled' || statusLower === 'canceled') {
                              return (
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-rose-700">
                                  <XCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                                  <span>CANCELLED</span>
                                </span>
                              )
                            }
                            const isConsultOnly = Boolean(visit.isConsultation && !visit.matchedScan?.id)
                            const normalizedRowStatus = isConsultOnly
                              ? (String(resolvedSyncedStatus).toLowerCase().includes('in progress')
                                  ? 'Consultation In Progress'
                                  : String(resolvedSyncedStatus).toLowerCase().includes('completed')
                                    ? 'Consultation Completed'
                                    : 'Consultation Not Started')
                              : (visit.matchedScanStatus || getNormalizedScanStatus({ status: resolvedSyncedStatus }))
                            const allowedOpts = getAllowedStatusOptionsForRow(visit, normalizedRowStatus)
                            const statusMeta = getScanStatusMeta(normalizedRowStatus)
                            const canEditRow = Boolean(visit.matchedScan?.id || isConsultOnly) && allowedOpts.length > 0
                            if (!canEditRow) {
                              const badgeClass =
                                statusLower === 'completed' || statusLower === 'scan completed' || statusLower === 'report completed' || statusLower === 'report finalized' || statusLower === 'report dispatch'
                                  ? 'text-[#1f6b58]'
                                  : 'text-slate-700'
                              return (
                                <span
                                  className={`inline-flex items-center text-[11px] font-semibold ${badgeClass}`}
                                >
                                  {resolvedSyncedStatus}
                                </span>
                              )
                            }
                            return (
                              <select
                                value={normalizedRowStatus}
                                disabled={statusUpdatingId === visit.id}
                                onChange={(e) => handleUpdateRowStatus(visit, e.target.value)}
                                className={`echo-status-badge echo-status-tone-${statusMeta.tone} rounded-full px-2.5 py-1 text-[11px] font-semibold outline-none cursor-pointer disabled:opacity-60`}
                              >
                                {allowedOpts.map((opt) => (
                                  <option key={opt.value} value={opt.value} className="bg-white text-slate-800">
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            )
                          }

                          return (
                            <button
                              type="button"
                              onClick={() => setConvertToVisitConfirm(visit)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#0b7a53] hover:bg-[#e9f3f0]/50 hover:text-[#1f6b58] px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition cursor-pointer whitespace-nowrap"
                            >
                              <CalendarPlus className="h-3.5 w-3.5 shrink-0" />
                              <span>Convert to Visit</span>
                            </button>
                          )
                        })()}
                      </td>
                    )}

                    {/* 8. Actions */}
                    <td
                      className="py-3 px-5 text-center whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          const rect = e.currentTarget.getBoundingClientRect()
                          const menuHeight = 232
                          const openUp = rect.bottom + menuHeight > window.innerHeight - 12
                          setContextMenuState((prev) =>
                            prev?.visit?.id === visit.id
                              ? null
                              : {
                                visit,
                                top: openUp ? Math.max(12, rect.top - menuHeight - 6) : rect.bottom + 6,
                                right: Math.max(12, window.innerWidth - rect.right),
                              }
                          )
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition cursor-pointer"
                        title="More actions"
                        aria-label={`More actions for ${visit.patientName}`}
                      >
                        <MoreVertical className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          {/* Empty state */}
          {paginatedVisits.length === 0 && (
            <div className="py-12 text-center bg-white">
              <Calendar className="h-10 w-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">
                {selectedPatient && patient
                  ? addVisitMode
                    ? 'No visits recorded yet for this patient'
                    : `No visits recorded yet for ${patient.first_name || ''} ${patient.last_name || ''}`
                  : 'No appointments found'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {selectedPatient && patient
                  ? addVisitMode
                    ? 'Use the "Add Visit" form above to record their first visit.'
                    : 'Click "Book an Appointment" above to schedule their first visit.'
                  : tableSearchQuery
                    ? `No appointments match your search "${tableSearchQuery}".`
                    : `No appointments match the filter "${activeTabMeta.label}".`}
              </p>
              {selectedPatient ? (
                <button
                  type="button"
                  onClick={() => selectPatient('', true)}
                  className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold hover:bg-teal-100 cursor-pointer"
                >
                  <Users className="h-3.5 w-3.5 text-teal-600" />
                  <span>View All Clinic Appointments ({allVisits.length})</span>
                </button>
              ) : (
                (tableSearchQuery || activeFilter !== defaultFilterKey) && (
                  <button
                    type="button"
                    onClick={() => {
                      setTableSearchQuery('')
                      handleFilterClick(defaultFilterKey)
                    }}
                    className="mt-3 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold hover:bg-teal-100 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                    <span>Reset All Filters</span>
                  </button>
                )
              )}
            </div>
          )}
        </div>

        {/* Pagination Bar (10 records per page) */}
        {filteredVisits.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5 bg-white rounded-b-2xl">
            <div className="flex items-center gap-1.5 text-xs text-slate-600">
              <span>Showing</span>
              <strong className="text-slate-900">{(currentPage - 1) * pageSize + 1}</strong>
              <span>to</span>
              <strong className="text-slate-900">{Math.min(currentPage * pageSize, filteredVisits.length)}</strong>
              <span>of</span>
              <strong className="text-slate-900">{filteredVisits.length}</strong>
              <span>appointments</span>
            </div>

            <div className="flex items-center gap-1.5">
              {currentPage > 1 && (
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Prev</span>
                </button>
              )}

              <div className="flex items-center gap-1">
                {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
                  let pageNum = i + 1
                  if (totalPages > 7 && currentPage > 4) {
                    pageNum = currentPage - 4 + i
                    if (pageNum > totalPages) pageNum = totalPages - (6 - i)
                  }
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setCurrentPage(pageNum)}
                      className={`h-8 w-8 rounded-lg text-xs font-semibold transition cursor-pointer ${currentPage === pageNum
                        ? 'bg-[#0b7a53] text-white shadow-2xs'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                    >
                      {pageNum}
                    </button>
                  )
                })}
              </div>

              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {addVisitMode && selectedPatient && patient && (
        <PatientVisitScheduler
          patient={patient}
          visitData={visitData}
          setVisitData={setVisitData}
          defaultScanType={defaultScanType}
          referralOptions={referralOptions}
          onOpenReferralModal={() => setReferralOpen(true)}
          addVisit={addVisit}
          saving={saving}
          currentUser={currentUser}
          status={status}
          showPatientRecord={true}
          showAddVisitForm={false}
        />
      )}

      {/* 5-Section Book an Appointment Modal */}
      <BookAppointmentModal
        open={bookingModalOpen}
        onClose={() => {
          setBookingModalOpen(false)
          setSchedulePatientId('')
          setConvertingToVisitRecord(null)
          setEditingVisitRecord(null)
        }}
        patients={patients}
        patientOptions={patientOptions}
        initialPatientId={schedulePatientId || selectedPatient || patientParam}
        initialCategory={appointmentCategory}
        conversionVisit={convertingToVisitRecord}
        editVisit={editingVisitRecord}
        referralOptions={referralOptions}
        consultantDoctors={consultantDoctors}
        currentUser={currentUser}
        onOpenReferralModal={() => setReferralOpen(true)}
        onBooked={() => {
          setCurrentPage(1)
          refreshDirectoryData()
        }}
        onConverted={({ patient: savedPatient }) => {
          const targetPid =
            savedPatient?.id ||
            convertingToVisitRecord?.patient?.id ||
            convertingToVisitRecord?.patient_id
          setBookingModalOpen(false)
          setConvertingToVisitRecord(null)
          refreshDirectoryData()
          if (targetPid) {
            const basePath = currentUser.isFrontDesk ? '/appointments' : '/visits'
            navigate(`${basePath}?patient=${encodeURIComponent(String(targetPid))}&addVisit=1`)
          }
        }}
      />

      {/* Convert to Visit Acknowledgement Modal */}
      {convertToVisitConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="convert-to-visit-ack-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConvertToVisitConfirm(null)
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#e9f3f0] text-[#1f6b58] border border-[#cde3db]">
                  <CalendarPlus className="h-4 w-4" />
                </div>
                <h2 id="convert-to-visit-ack-title" className="text-sm font-bold text-slate-900">
                  Convert to Visit
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setConvertToVisitConfirm(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600">
              <p className="leading-relaxed">
                You are about to convert this appointment into a Visit. Please verify the details and proceed.
              </p>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Patient Name</span>
                  <span className="font-bold text-slate-900">{convertToVisitConfirm.patientName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Patient ID</span>
                  <span className="font-semibold text-[#1f6b58]">{convertToVisitConfirm.patientDisplayId}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Appointment ID / A.No</span>
                  <span className="font-semibold text-slate-800">{convertToVisitConfirm.s_no ?? convertToVisitConfirm.id}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Appointment Date &amp; Time</span>
                  <span className="font-medium text-slate-700">
                    {convertToVisitConfirm.dateInfo?.full && convertToVisitConfirm.dateInfo.full !== '—'
                      ? convertToVisitConfirm.dateInfo.full
                      : convertToVisitConfirm.registrationDateText}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Scan Type</span>
                  <span className="font-semibold text-slate-800">{convertToVisitConfirm.scanType}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Priority</span>
                  <span className="font-semibold text-slate-800">
                    {String(convertToVisitConfirm.scanPriority || '').toLowerCase() === 'urgent' || convertToVisitConfirm.scanAbnormal
                      ? 'Urgent'
                      : 'Normal'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 bg-white">
              <button
                type="button"
                onClick={() => setConvertToVisitConfirm(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetVisit = convertToVisitConfirm
                  setConvertToVisitConfirm(null)
                  setConvertingToVisitRecord(targetVisit)
                  setBookingModalOpen(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b7a53] hover:bg-[#096444] px-4 py-2 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
              >
                <CalendarCheck className="h-3.5 w-3.5" />
                <span>Proceed</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Row Actions Context Menu */}
      {contextMenuState && contextMenuState.visit && (() => {
        const menuVisit = contextMenuState.visit
        const isCancelled =
          String(menuVisit.appointment_status || '').trim().toLowerCase() === 'cancelled'
        const isPendingRegistration = getPatientRegistrationState(menuVisit.patient, menuVisit).isPending
        const canRevertConversion = !isPendingRegistration
        return (
          <div
            style={{ top: `${contextMenuState.top}px`, right: `${contextMenuState.right}px` }}
            className="fixed z-40 w-52 rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl text-xs text-slate-700"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                const v = contextMenuState.visit
                setContextMenuState(null)
                setPatientDetailsState({ open: true, visit: v, initialTab: 'overview' })
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 hover:bg-[#e9f3f0] hover:text-[#1f6b58] font-medium transition cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5 text-slate-500" />
              <span>View Details</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const v = contextMenuState.visit
                setContextMenuState(null)
                navigate(`/patients/${v.patient_id}/edit`)
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 hover:bg-[#e9f3f0] hover:text-[#1f6b58] font-medium transition cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5 text-slate-500" />
              <span>Edit Patient</span>
            </button>

            {!isCancelled && (
              <button
                type="button"
                onClick={() => {
                  const v = contextMenuState.visit
                  setContextMenuState(null)
                  setSchedulePatientId(String(v.patient_id || ''))
                  setAppointmentCategory('Doctor')
                  setBookingModalOpen(true)
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 hover:bg-[#e9f3f0] hover:text-[#1f6b58] font-medium transition cursor-pointer"
              >
                <CalendarPlus className="h-3.5 w-3.5 text-slate-500" />
                <span>Add Consultation</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const v = contextMenuState.visit
                setContextMenuState(null)
                setPatientDetailsState({ open: true, visit: v, initialTab: 'invoices' })
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 hover:bg-[#e9f3f0] hover:text-[#1f6b58] font-medium transition cursor-pointer"
            >
              <Receipt className="h-3.5 w-3.5 text-slate-500" />
              <span>View Invoices</span>
            </button>

            {!currentUser.isFrontDesk && (
              <button
                type="button"
                onClick={() => {
                  const v = contextMenuState.visit
                  setContextMenuState(null)
                  navigate(
                    `/echo-studies?patient=${v.patient_id}&visit=${v.id || ''}&type=${encodeURIComponent(
                      v.scanType || 'Adult Echo'
                    )}`
                  )
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 hover:bg-[#e9f3f0] hover:text-[#1f6b58] font-medium transition cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5 text-slate-500" />
                <span>Open Report</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const v = contextMenuState.visit
                setContextMenuState(null)
                setPatientDetailsState({ open: true, visit: v, initialTab: 'overview' })
                setTimeout(() => window.print(), 250)
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 hover:bg-[#e9f3f0] hover:text-[#1f6b58] font-medium transition cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-slate-500" />
              <span>Print</span>
            </button>

            {isPendingRegistration && !isCancelled && (
              <button
                type="button"
                onClick={() => {
                  const v = contextMenuState.visit
                  setContextMenuState(null)
                  if (currentUser.isFrontDesk) {
                    navigate(`/appointments/${encodeURIComponent(String(v.id))}/convert-to-patient`, {
                      state: { visitRecord: v },
                    })
                    return
                  }
                  setConvertError('')
                  setConvertConfirmVisit(v)
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 bg-[#e9f3f0] text-[#1f6b58] hover:bg-[#dceee8] font-semibold transition cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5 text-[#1f6b58] shrink-0" />
                <span>Convert to Patient/Visit</span>
              </button>
            )}

            {!menuVisit.isPatientOnly && (
              <>
                <div className="my-1 border-t border-slate-100" />

                {!isCancelled && (
                  <button
                    type="button"
                    onClick={() => {
                      const v = contextMenuState.visit
                      setContextMenuState(null)
                      setCancelError('')
                      setCancelConfirmVisit(v)
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-red-600 hover:bg-red-50 font-semibold transition cursor-pointer"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>Cancel Appointment</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const v = contextMenuState.visit
                    setContextMenuState(null)
                    setDeleteError('')
                    setDeleteConfirmVisit(v)
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-red-600 hover:bg-red-50 font-semibold transition cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </>
            )}
          </div>
        )
      })()}

      {/* Cancel Appointment Confirmation Modal */}
      {cancelConfirmVisit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-appointment-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !cancellingVisit) {
              setCancelConfirmVisit(null)
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-600 border border-red-200">
                  <XCircle className="h-4 w-4" />
                </div>
                <h2 id="cancel-appointment-modal-title" className="text-sm font-bold text-slate-900">
                  Cancel Appointment?
                </h2>
              </div>
              <button
                type="button"
                disabled={cancellingVisit}
                onClick={() => setCancelConfirmVisit(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600">
              <p className="leading-relaxed">
                Are you sure you want to cancel this appointment? The appointment record will remain available in the directory.
              </p>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Patient Name</span>
                  <span className="font-bold text-slate-900">{cancelConfirmVisit.patientName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">A.No</span>
                  <span className="font-semibold text-slate-800">{cancelConfirmVisit.s_no ?? cancelConfirmVisit.id}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Scan / Type</span>
                  <span className="font-semibold text-slate-800">{cancelConfirmVisit.scanType}</span>
                </div>
              </div>

              {cancelError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700 font-medium">
                  {cancelError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 bg-white">
              <button
                type="button"
                disabled={cancellingVisit}
                onClick={() => setCancelConfirmVisit(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                Keep Appointment
              </button>
              <button
                type="button"
                disabled={cancellingVisit}
                onClick={async () => {
                  if (cancellingVisit) return
                  setCancelError('')
                  setCancellingVisit(true)
                  try {
                    await patientService.cancelVisit(cancelConfirmVisit.id)
                    setCancelConfirmVisit(null)
                    await refreshDirectoryData()
                    setStatus('Appointment cancelled. The record remains available in the directory.')
                  } catch (err) {
                    setCancelError(err?.response?.data?.detail || err?.message || 'Failed to cancel appointment')
                  } finally {
                    setCancellingVisit(false)
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>{cancellingVisit ? 'Cancelling…' : 'Confirm Cancellation'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Appointment Confirmation Modal */}
      {deleteConfirmVisit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-appointment-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingVisit) {
              setDeleteConfirmVisit(null)
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-600 border border-red-200">
                  <Trash2 className="h-4 w-4" />
                </div>
                <h2 id="delete-appointment-modal-title" className="text-sm font-bold text-slate-900">
                  Delete Appointment?
                </h2>
              </div>
              <button
                type="button"
                disabled={deletingVisit}
                onClick={() => setDeleteConfirmVisit(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600">
              <p className="leading-relaxed">
                Are you sure you want to permanently delete this appointment? This action cannot be undone and will remove the appointment record from the database.
              </p>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Patient Name</span>
                  <span className="font-bold text-slate-900">{deleteConfirmVisit.patientName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Appointment ID</span>
                  <span className="font-semibold text-slate-800">{deleteConfirmVisit.id}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Scan / Type</span>
                  <span className="font-semibold text-slate-800">{deleteConfirmVisit.scanType}</span>
                </div>
              </div>

              {deleteError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700 font-medium">
                  {deleteError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 bg-white">
              <button
                type="button"
                disabled={deletingVisit}
                onClick={() => setDeleteConfirmVisit(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                Keep Appointment
              </button>
              <button
                type="button"
                disabled={deletingVisit}
                onClick={async () => {
                  if (deletingVisit) return
                  setDeleteError('')
                  setDeletingVisit(true)
                  try {
                    await patientService.deleteVisit(deleteConfirmVisit.patient_id, deleteConfirmVisit.id)
                    setDeleteConfirmVisit(null)
                    await refreshDirectoryData()
                    setStatus('Appointment deleted permanently.')
                  } catch (err) {
                    setDeleteError(err?.response?.data?.detail || err?.message || 'Failed to delete appointment')
                  } finally {
                    setDeletingVisit(false)
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{deletingVisit ? 'Deleting…' : 'Confirm Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Convert to Patient/Visit Confirmation Modal */}
      {convertConfirmVisit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="convert-patient-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !convertingPatient) {
              setConvertConfirmVisit(null)
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e9f3f0] text-[#1f6b58]">
                  <UserPlus className="h-4.5 w-4.5" />
                </div>
                <h3 id="convert-patient-modal-title" className="text-sm font-bold text-slate-900">
                  Convert to Patient / Visit
                </h3>
              </div>
              <button
                type="button"
                disabled={convertingPatient}
                onClick={() => setConvertConfirmVisit(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer"
                aria-label="Close confirmation dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                This appointment will be converted into a registered patient record. A unique Patient ID will be generated automatically while preserving all patient, medical, consultation, billing, and S.No details.
              </p>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Patient Name</span>
                  <span className="font-bold text-slate-900">{convertConfirmVisit.patientName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">S.No</span>
                  <span className="font-semibold text-slate-800">{convertConfirmVisit.s_no ?? convertConfirmVisit.id}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Scan / Appointment Type</span>
                  <span className="font-semibold text-slate-800">{convertConfirmVisit.scanType}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Date of Registration</span>
                  <span className="font-medium text-slate-700">{convertConfirmVisit.registrationDateText}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Contact Details</span>
                  <span className="font-medium text-slate-700">{convertConfirmVisit.patientMobile}</span>
                </div>
              </div>

              {convertError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {convertError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/50 px-5 py-3">
              <button
                type="button"
                disabled={convertingPatient}
                onClick={() => setConvertConfirmVisit(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={convertingPatient}
                onClick={async () => {
                  setConvertingPatient(true)
                  setConvertError('')
                  try {
                    const targetPid = convertConfirmVisit.patient?.id || convertConfirmVisit.patient_id
                    const res = await patientService.convertToPatientVisit(targetPid)
                    const assignedId = res?.data?.patient_id || ''
                    await refreshDirectoryData()
                    setStatus(
                      assignedId
                        ? `Converted to registered patient (${assignedId}) successfully.`
                        : 'Converted to registered patient successfully.'
                    )
                    setConvertConfirmVisit(null)
                  } catch (err) {
                    setConvertError(err?.response?.data?.detail || 'Unable to convert patient record')
                  } finally {
                    setConvertingPatient(false)
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b7a53] hover:bg-[#096444] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{convertingPatient ? 'Converting…' : 'Confirm Conversion'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Revert to Unregistered Confirmation Modal */}
      {revertConfirmVisit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="revert-patient-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !revertingPatient) {
              setRevertConfirmVisit(null)
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e9f3f0] text-[#1f6b58] border border-[#cde3db]">
                  <Undo2 className="h-4.5 w-4.5" />
                </div>
                <h3 id="revert-patient-modal-title" className="text-sm font-bold text-slate-900">
                  Revert Patient Registration?
                </h3>
              </div>
              <button
                type="button"
                disabled={revertingPatient}
                onClick={() => setRevertConfirmVisit(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer"
                aria-label="Close confirmation dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Are you sure you want to revert this patient to an unregistered record? Their Patient ID will be changed back to <strong>#</strong>. Existing appointment and patient information will be preserved.
              </p>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Patient Name</span>
                  <span className="font-bold text-slate-900">{revertConfirmVisit.patientName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Current Patient ID</span>
                  <span className="font-bold text-[#1f6b58]">{revertConfirmVisit.patientDisplayId}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">S.No</span>
                  <span className="font-semibold text-slate-800">{revertConfirmVisit.s_no ?? revertConfirmVisit.id}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Scan / Appointment Type</span>
                  <span className="font-semibold text-slate-800">{revertConfirmVisit.scanType}</span>
                </div>
              </div>

              {revertError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {revertError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/50 px-5 py-3">
              <button
                type="button"
                disabled={revertingPatient}
                onClick={() => setRevertConfirmVisit(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={revertingPatient}
                onClick={async () => {
                  setRevertingPatient(true)
                  setRevertError('')
                  try {
                    const targetPid = revertConfirmVisit.patient?.id || revertConfirmVisit.patient_id
                    await patientService.revertToUnregistered(targetPid, {
                      role: currentUser?.role,
                      name: currentUser?.name,
                    })
                    await refreshDirectoryData()
                    setStatus('Patient registration reverted to unregistered (#).')
                    setRevertConfirmVisit(null)
                  } catch (err) {
                    setRevertError(err?.response?.data?.detail || 'Unable to revert patient registration')
                  } finally {
                    setRevertingPatient(false)
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b7a53] hover:bg-[#096444] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>{revertingPatient ? 'Reverting…' : 'Confirm'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Complete Patient Details Modal */}
      <PatientDetailsModal
        open={patientDetailsState.open}
        initialTab={patientDetailsState.initialTab}
        visitRecord={patientDetailsState.visit}
        isFrontDesk={currentUser.isFrontDesk}
        onClose={() => setPatientDetailsState({ open: false, visit: null, initialTab: 'overview' })}
        onEditPatient={(pid) => {
          setPatientDetailsState({ open: false, visit: null, initialTab: 'overview' })
          navigate(`/patients/${pid}/edit`)
        }}
        onScheduleAppointment={(pid) => {
          setPatientDetailsState({ open: false, visit: null, initialTab: 'overview' })
          selectPatient(pid, true)
          setBookingModalOpen(true)
        }}
        onOpenReport={(v) => {
          setPatientDetailsState({ open: false, visit: null, initialTab: 'overview' })
          navigate(
            `/echo-studies?patient=${v.patient_id}&visit=${v.id || ''}&type=${encodeURIComponent(
              v.scanType || v.scan_type || 'Adult Echo'
            )}`
          )
        }}
      />

      <ConvertToPatientModal
        open={Boolean(convertModalVisit)}
        visitRecord={convertModalVisit}
        referralOptions={referralOptions}
        currentUser={currentUser}
        onClose={() => setConvertModalVisit(null)}
        onConverted={async (convertedPatient) => {
          const assignedId = convertedPatient?.patient_id || ''
          await refreshDirectoryData()
          setStatus(
            assignedId
              ? `Converted to registered patient (${assignedId}) successfully.`
              : 'Converted to registered patient successfully.'
          )
        }}
      />

      <ReferralDoctorModal
        open={referralOpen}
        onClose={() => setReferralOpen(false)}
        onSaved={loadReferralDoctors}
        onSelect={(record) => {
          const docName =
            record.doctor_type === 'hospital'
              ? record.institution_name
              : `${record.first_name || ''} ${record.last_name || ''}`.trim()
          setVisitData((prev) => ({
            ...prev,
            referral_doctor: docName,
          }))
          if (docName) {
            setReferralOptions((prev) => (prev.includes(docName) ? prev : [docName, ...prev]))
          }
        }}
      />
    </div>
  )
}


