import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, AlertCircle } from 'lucide-react'
import { patientService } from '../api/patientService'
import { referralDoctorService } from '../api/referralDoctorService'
import { getCurrentUser } from '../api/authService'
import { ConvertToPatientForm } from '../components/ConvertToPatientModal'
import BookAppointmentModal from '../components/BookAppointmentModal'

const DEFAULT_REFERRAL_OPTIONS = [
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
]

const CONSULTANT_DOCTORS = [
  'Dr. Shanthi (Pediatric Cardiologist & Fetal Specialist)',
  'Dr. Rajesh V. Varma (Senior Consultant Cardiologist)',
  'Dr. Shalini Reddy (Clinical Cardiologist)',
  'Dr. Anand Patel (Cardiology Specialist)',
  'Dr. Priya Sharma (Consultant)',
]

export default function ConvertToPatient() {
  const { appointmentId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [visitRecord, setVisitRecord] = useState(() => location.state?.visitRecord || null)
  const [loading, setLoading] = useState(!location.state?.visitRecord)
  const [loadError, setLoadError] = useState('')
  const [referralOptions, setReferralOptions] = useState(DEFAULT_REFERRAL_OPTIONS)
  const [pendingConversion, setPendingConversion] = useState(null)

  useEffect(() => {
    const handleUserUpdate = () => setCurrentUser(getCurrentUser())
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    return () => window.removeEventListener('echoai_user_updated', handleUserUpdate)
  }, [])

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
    } catch {
      // Preserve default referral options on fetch failure
    }
  }, [])

  useEffect(() => {
    loadReferralDoctors()
  }, [loadReferralDoctors])

  useEffect(() => {
    if (visitRecord && String(visitRecord.id) === String(appointmentId)) {
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    setLoadError('')

    Promise.all([
      patientService.getAllVisits().catch(() => ({ data: [] })),
      patientService.getPatients().catch(() => ({ data: [] })),
    ])
      .then(([visitsRes, patientsRes]) => {
        if (cancelled) return
        const allVisits = visitsRes?.data || []
        const allPatients = patientsRes?.data || []

        const matchedVisit = allVisits.find(
          (v) =>
            String(v.id) === String(appointmentId) ||
            (v.s_no !== null && v.s_no !== undefined && String(v.s_no) === String(appointmentId))
        )

        if (!matchedVisit) {
          setLoadError('Appointment record not found.')
          setLoading(false)
          return
        }

        const matchedPatient =
          allPatients.find((p) => String(p.id) === String(matchedVisit.patient_id)) || {}

        setVisitRecord({
          ...matchedVisit,
          patient: matchedPatient,
          patientMobile: matchedPatient.mobile || matchedPatient.phone1 || '',
        })
        setLoading(false)
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError('Unable to load appointment details.')
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [appointmentId, visitRecord])

  if (loading) {
    return (
      <div className="flex min-h-0 w-full flex-1 items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-8 text-sm font-medium text-slate-500">
        Loading appointment registration details…
      </div>
    )
  }

  if (loadError || !visitRecord) {
    return (
      <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-8 text-center">
        <AlertCircle className="h-8 w-8 text-red-500" />
        <p className="text-sm font-semibold text-slate-900">
          {loadError || 'Appointment record could not be loaded.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/appointments')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b7a53] hover:bg-[#096444] px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Appointments</span>
        </button>
      </div>
    )
  }

  return (
    <div className="w-full min-h-0 flex-1 flex flex-col">
      <ConvertToPatientForm
        isPage
        open
        visitRecord={visitRecord}
        referralOptions={referralOptions}
        consultantDoctors={CONSULTANT_DOCTORS}
        currentUser={currentUser}
        onClose={() => navigate('/appointments')}
        onBeforeConvert={(pendingData) => {
          setPendingConversion(pendingData)
        }}
        onConverted={(convertedPatient) => {
          const assignedId = convertedPatient?.patient_id || ''
          window.dispatchEvent(new Event('echoai_visits_updated'))
          window.dispatchEvent(new Event('echoai_patients_updated'))
          navigate('/appointments', {
            state: {
              statusMessage: assignedId
                ? `Converted to registered patient (${assignedId}) successfully.`
                : 'Converted to registered patient successfully.',
            },
          })
        }}
      />

      {pendingConversion && (
        <BookAppointmentModal
          open
          onClose={() => setPendingConversion(null)}
          conversionVisit={visitRecord}
          pendingPatientConversion={pendingConversion}
          referralOptions={referralOptions}
          consultantDoctors={CONSULTANT_DOCTORS}
          currentUser={currentUser}
          onConverted={({ patient: convertedPatient }) => {
            const assignedId = convertedPatient?.patient_id || ''
            setPendingConversion(null)
            window.dispatchEvent(new Event('echoai_visits_updated'))
            window.dispatchEvent(new Event('echoai_patients_updated'))
            window.dispatchEvent(new Event('echoai_scans_updated'))
            navigate('/appointments', {
              state: {
                statusMessage: assignedId
                  ? `Converted to registered patient (${assignedId}) and created visit successfully.`
                  : 'Converted to registered patient and created visit successfully.',
              },
            })
          }}
        />
      )}
    </div>
  )
}
