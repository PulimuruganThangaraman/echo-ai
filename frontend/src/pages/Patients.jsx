import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  Baby,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Edit,
  Filter,
  Heart,
  Search,
  Smile,
  Stethoscope,
  Trash2,
  UserPlus,
} from 'lucide-react'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { getCurrentUser } from '../api/authService'
import { resolvePatientDisplayId } from '../utils/patientId'
import { formatPatientAge } from '../data/locationData'
import CustomSelect from '../components/CustomSelect'

const PAGE_SIZE = 10
const standardDisciplines = ['Adult Echo', 'Fetal Echo', 'Pediatric Echo']

const normalizeId = (value) => String(value ?? '').trim()
const normalizeDiscipline = (value) => String(value ?? '').trim()

function patientDisciplines(patient, disciplineMap) {
  const disciplines = new Set()
  ;[patient.id, patient.patient_id].forEach((id) => {
    const matches = disciplineMap.get(normalizeId(id))
    matches?.forEach((discipline) => disciplines.add(discipline))
  })
  return [...disciplines]
}

function getPatientDiscipline(patient, disciplineMap) {
  const directDiscipline = normalizeDiscipline(patient.discipline || patient.scan_type)
  if (directDiscipline) return directDiscipline
  const disciplines = patientDisciplines(patient, disciplineMap)
  return disciplines[0] || ''
}

const PATIENT_AVATAR_CLASS = 'bg-[#1f6b58] text-white border-[#1f6b58]'

const DISCIPLINE_CONFIG = {
  'Adult Echo': { icon: Heart, colorClass: 'text-purple-700' },
  'Fetal Echo': { icon: Baby, colorClass: 'text-pink-700' },
  'Pediatric Echo': { icon: Smile, colorClass: 'text-[#0f5449]' },
  'Doctor Consultation': { icon: Stethoscope, colorClass: 'text-emerald-700' },
}

function renderDisciplineLabel(discipline) {
  if (!discipline) {
    return <span className="text-xs font-medium text-slate-400">—</span>
  }
  const { icon: Icon, colorClass } = DISCIPLINE_CONFIG[discipline] || {
    icon: Activity,
    colorClass: 'text-purple-700',
  }
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${colorClass}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{discipline}</span>
    </span>
  )
}

export default function Patients() {
  const navigate = useNavigate()
  const [patients, setPatients] = useState([])
  const [scans, setScans] = useState([])
  const [visits, setVisits] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [discipline, setDiscipline] = useState('All disciplines')
  const [page, setPage] = useState(1)

  const [currentUser, setCurrentUser] = useState(getCurrentUser())

  const useUnregisteredPatientsOnly = !currentUser?.isClinician

  useEffect(() => {
    fetchPatients(!currentUser?.isClinician)
    const handleSync = () => fetchPatients(!getCurrentUser().isClinician)
    window.addEventListener('echoai_patients_updated', handleSync)
    window.addEventListener('echoai_visits_updated', handleSync)
    return () => {
      window.removeEventListener('echoai_patients_updated', handleSync)
      window.removeEventListener('echoai_visits_updated', handleSync)
    }
  }, [currentUser?.isFrontDesk, currentUser?.isClinician])

  useEffect(() => {
    const handleUserUpdate = () => setCurrentUser(getCurrentUser())
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    return () => window.removeEventListener('echoai_user_updated', handleUserUpdate)
  }, [])

  useEffect(() => {
    setPage(1)
  }, [searchTerm, discipline])

  const fetchPatients = async (registeredOnly = !currentUser?.isClinician) => {
    try {
      const patientParams = registeredOnly ? { registered_only: true } : {}
      const [patientResult, scanResult, visitResult] = await Promise.allSettled([
        patientService.getPatients(patientParams),
        scanService.getScans(),
        patientService.getAllVisits(patientParams),
      ])

      if (patientResult.status === 'fulfilled' && patientResult.value.success) {
        setPatients(patientResult.value.data)
      }
      if (scanResult.status === 'fulfilled' && scanResult.value.success) {
        setScans(scanResult.value.data)
      }
      if (visitResult.status === 'fulfilled' && Array.isArray(visitResult.value?.data)) {
        setVisits(visitResult.value.data)
      }
    } catch (error) {
      console.error('Error fetching patients:', error)
    } finally {
      setLoading(false)
    }
  }

  const disciplineMap = useMemo(() => {
    const map = new Map()
    const addType = (ids, typeStr) => {
      String(typeStr || '')
        .split(',')
        .map((t) => normalizeDiscipline(t))
        .filter(Boolean)
        .forEach((cleanType) => {
          ids.forEach((id) => {
            const key = normalizeId(id)
            if (!key) return
            if (!map.has(key)) map.set(key, new Set())
            map.get(key).add(cleanType)
          })
        })
    }

    scans.forEach((scan) => {
      addType([scan.patient_id, scan.patient_display_id], scan.scan_type)
    })

    const supersededIds = new Set(
      visits
        .map((v) => v?.source_visit_id)
        .filter((id) => id !== null && id !== undefined && id !== '')
        .map(String)
    )
    visits.forEach((v) => {
      if (!v || supersededIds.has(String(v.id))) return
      const vType = String(v.visit_type || v.appointment_type || '').toLowerCase()
      const scanTypeStr = String(v.scan_type || '').trim()
      if (scanTypeStr) {
        addType([v.patient_id, v.patient_display_id], scanTypeStr)
      }
      if (vType.includes('consult') || vType.includes('both')) {
        addType([v.patient_id, v.patient_display_id], 'Doctor Consultation')
      }
    })

    return map
  }, [scans, visits])

  const completedPatientIds = useMemo(() => {
    const completedSet = new Set([
      'completed',
      'report completed',
      'report finalized',
      'report dispatch',
      'report dispatched',
    ])
    const ids = new Set()
    scans.forEach((scan) => {
      const st = String(scan?.status || '').trim().toLowerCase()
      if (!completedSet.has(st)) return
      if (scan.patient_id !== undefined && scan.patient_id !== null) ids.add(String(scan.patient_id))
      if (scan.patient_display_id) ids.add(String(scan.patient_display_id))
    })
    return ids
  }, [scans])

  const disciplineOptions = useMemo(() => {
    const found = new Set([...standardDisciplines, 'Doctor Consultation'])
    scans.forEach((scan) => {
      const scanType = normalizeDiscipline(scan.scan_type)
      if (scanType) found.add(scanType)
    })
    return ['All disciplines', ...found]
  }, [scans])

  const filteredPatients = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    const selectedDiscipline = normalizeDiscipline(discipline).toLowerCase()

    return patients.filter((patient) => {
      const matchesSearch = !term || [
        patient.first_name,
        patient.last_name,
        patient.patient_id,
        patient.mobile,
        patient.phone1,
        patient.email,
      ].some((value) => String(value ?? '').toLowerCase().includes(term))

      const patientDiscipline = getPatientDiscipline(patient, disciplineMap)
      const matchesDiscipline =
        discipline === 'All disciplines' ||
        patientDiscipline.toLowerCase() === selectedDiscipline

      return matchesSearch && matchesDiscipline
    })
  }, [patients, searchTerm, discipline, disciplineMap])

  const pageCount = Math.max(1, Math.ceil(filteredPatients.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageStart = (currentPage - 1) * PAGE_SIZE
  const paginatedPatients = filteredPatients.slice(pageStart, pageStart + PAGE_SIZE)

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this patient?')) return

    try {
      await patientService.deletePatient(id)
      setPatients((current) => current.filter((patient) => patient.id !== id))
    } catch (error) {
      console.error('Error deleting patient:', error)
      window.alert('Error deleting patient')
    }
  }

  const getInitials = (p) => {
    const first = p.first_name ? p.first_name.charAt(0).toUpperCase() : ''
    const last = p.last_name ? p.last_name.charAt(0).toUpperCase() : ''
    return (first + last) || 'P'
  }

  const formatFullName = (p) => {
    return [p.salutation, p.first_name, p.middle_name, p.last_name].filter(Boolean).join(' ').trim() || 'Unknown Patient'
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="text-slate-500 font-medium">Loading patients directory...</div>
      </div>
    )
  }

  return (
    <div className="space-y-4 select-none font-sans">
      {/* Search & Discipline Filter Bar */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search patients by ID, Name, Phone, or Email..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs font-medium text-slate-800 placeholder-slate-400 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10"
            />
          </div>

          <div className="flex items-center gap-2.5">
            {/* Discipline Select */}
            <div className="relative">
              <Filter className="pointer-events-none absolute left-3 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <CustomSelect
                aria-label="Discipline filter"
                value={discipline}
                onChange={(e) => setDiscipline(e.target.value)}
                minWidth={170}
                className="h-9 min-w-[165px] rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs font-semibold text-slate-700"
              >
                {disciplineOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </CustomSelect>
            </div>

            {/* New Patient Intake Shortcut Button */}
            <button
              type="button"
              onClick={() => navigate('/patients/new')}
              className="h-9 px-3.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs inline-flex items-center gap-1.5 shadow-xs transition shrink-0 cursor-pointer"
              title="Register a new patient and assign new patient ID"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>New Patient Intake</span>
            </button>
          </div>
        </div>

        {/* Data Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/50 text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                {useUnregisteredPatientsOnly && (
                  <th className="py-3 px-4 text-center w-16 whitespace-nowrap">S.NO</th>
                )}
                <th className="py-3 px-4">PATIENT ID</th>
                <th className="py-3 px-4">NAME</th>
                <th className="py-3 px-4">DISCIPLINE</th>
                <th className="py-3 px-4">GENDER</th>
                <th className="py-3 px-4">AGE</th>
                <th className="py-3 px-4">PHONE</th>
                <th className="py-3 px-4 text-center">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {paginatedPatients.map((patient, idx) => {
                const mainDiscipline = getPatientDiscipline(patient, disciplineMap)
                const displayId = resolvePatientDisplayId(patient)

                return (
                  <tr
                    key={patient.id}
                    onClick={() =>
                      navigate(
                        currentUser.isFrontDesk
                          ? `/patients/${patient.id}?addVisit=1`
                          : `/patients/${patient.id}`
                      )
                    }
                    className="group cursor-pointer transition hover:bg-slate-50/80"
                  >
                    {useUnregisteredPatientsOnly && (
                      <td className="py-3.5 px-4 text-center font-medium text-slate-700 whitespace-nowrap">
                        {String(pageStart + idx + 1).padStart(2, '0')}
                      </td>
                    )}
                    {/* Patient ID */}
                    <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {displayId === '#' ? (
                        '#'
                      ) : (
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${PATIENT_AVATAR_CLASS}`}
                          >
                            {getInitials(patient)}
                          </div>
                          <span>{displayId}</span>
                        </div>
                      )}
                    </td>

                    {/* Full Name */}
                    <td className="py-3.5 px-4 font-medium text-slate-900 group-hover:text-emerald-700 transition">
                      {formatFullName(patient)}
                    </td>

                    {/* Discipline */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {renderDisciplineLabel(mainDiscipline)}
                    </td>

                    {/* Gender */}
                    <td className="py-3.5 px-4 whitespace-nowrap font-semibold">
                      {patient.gender === 'F' || String(patient.gender).toLowerCase().startsWith('f') ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600">
                          <span className="font-bold text-[13px] leading-none" aria-hidden="true">♀</span>
                          <span>Female</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600">
                          <span className="font-bold text-[13px] leading-none" aria-hidden="true">♂</span>
                          <span>Male</span>
                        </span>
                      )}
                    </td>

                    {/* Age */}
                    <td className="py-3.5 px-4 font-medium text-slate-700 whitespace-nowrap">
                      {formatPatientAge(patient) || '—'}
                    </td>

                    {/* Phone */}
                    <td className="py-3.5 px-4 font-medium text-slate-600 whitespace-nowrap">
                      {patient.mobile || patient.phone1 || '+91 98765 43210'}
                    </td>

                    {/* Actions */}
                    <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              currentUser.isFrontDesk
                                ? `/patients/${patient.id}?addVisit=1`
                                : `/patients/${patient.id}`
                            )
                          }
                          className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50 hover:text-[#1f6b58] transition cursor-pointer"
                          title="Schedule / View Visits"
                          aria-label={`Schedule or view visits for ${formatFullName(patient)}`}
                        >
                          <Calendar className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/patients/${patient.id}/edit`)}
                          className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50 hover:text-[#1f6b58] transition cursor-pointer"
                          title="Edit Phone, Email & Address"
                          aria-label={`Edit ${formatFullName(patient)}`}
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </button>
                        {!currentUser.isFrontDesk &&
                          !completedPatientIds.has(String(patient.id)) &&
                          !completedPatientIds.has(String(patient.patient_id)) && (
                          <button
                            type="button"
                            onClick={() => handleDelete(patient.id)}
                            className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition cursor-pointer"
                            title="Delete Patient"
                            aria-label={`Delete ${formatFullName(patient)}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}

              {paginatedPatients.length === 0 && (
                <tr>
                  <td colSpan={useUnregisteredPatientsOnly ? 8 : 7} className="py-10 text-center text-slate-500 font-medium">
                    No patient records found matching your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer & Pagination matching design mockup */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 mt-2 sm:flex-row sm:items-center sm:justify-between text-xs text-slate-500">
          <div>
            Showing <span className="font-semibold text-slate-800">{pageStart + 1}</span> to{' '}
            <span className="font-semibold text-slate-800">
              {Math.min(pageStart + PAGE_SIZE, filteredPatients.length)}
            </span>{' '}
            of <span className="font-semibold text-slate-800">{filteredPatients.length}</span> patients
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>

            {(() => {
              const items = []
              if (pageCount <= 6) {
                for (let i = 1; i <= pageCount; i++) items.push(i)
              } else if (currentPage <= 3) {
                items.push(1, 2, 3, 4, 'ellipsis-end', pageCount)
              } else if (currentPage >= pageCount - 2) {
                items.push(1, 'ellipsis-start', pageCount - 3, pageCount - 2, pageCount - 1, pageCount)
              } else {
                items.push(1, 'ellipsis-start', currentPage - 1, currentPage, currentPage + 1, 'ellipsis-end', pageCount)
              }

              return items.map((item) =>
                typeof item === 'string' ? (
                  <span
                    key={item}
                    className="flex h-8 min-w-6 items-center justify-center px-1 text-xs font-semibold text-slate-400 select-none"
                    aria-hidden="true"
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setPage(item)}
                    className={`flex h-8 min-w-8 items-center justify-center rounded-xl px-2 text-xs font-bold transition cursor-pointer ${
                      item === currentPage
                        ? 'bg-[#0f5449] text-white shadow-2xs'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {item}
                  </button>
                )
              )
            })()}

            <button
              type="button"
              disabled={currentPage === pageCount}
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
