import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { patientService } from '../api/patientService'
import { referralDoctorService } from '../api/referralDoctorService'
import { getCurrentUser } from '../api/authService'
import { BookAppointmentForm } from '../components/BookAppointmentModal'
import ReferralDoctorModal from '../components/ReferralDoctorModal'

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

export default function BookAppointment() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [patients, setPatients] = useState([])
  const [allVisits, setAllVisits] = useState([])
  const [referralOptions, setReferralOptions] = useState(DEFAULT_REFERRAL_OPTIONS)
  const [referralOpen, setReferralOpen] = useState(false)

  const initialPatientId =
    searchParams.get('patient') ||
    searchParams.get('patientId') ||
    searchParams.get('patient_id') ||
    ''
  const initialCategory = searchParams.get('category') || 'Scan'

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
    Promise.all([
      patientService.getPatients().catch(() => ({ data: [] })),
      patientService.getAllVisits().catch(() => ({ data: [] })),
    ]).then(([patientRes, visitsRes]) => {
      setPatients(patientRes?.data || [])
      setAllVisits(visitsRes?.data || [])
    })
  }, [loadReferralDoctors])

  const visitCountsByPatient = useMemo(() => {
    const map = {}
    for (const v of allVisits) {
      const pid = String(v.patient_id)
      map[pid] = (map[pid] || 0) + 1
    }
    return map
  }, [allVisits])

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

  return (
    <div className="w-full min-h-0 flex-1 flex flex-col">
      <BookAppointmentForm
        isPage
        open
        onClose={() => navigate('/appointments')}
        patients={patients}
        patientOptions={patientOptions}
        initialPatientId={initialPatientId}
        initialCategory={initialCategory}
        referralOptions={referralOptions}
        consultantDoctors={CONSULTANT_DOCTORS}
        currentUser={currentUser}
        onOpenReferralModal={() => setReferralOpen(true)}
        onBooked={() => {
          window.dispatchEvent(new Event('echoai_visits_updated'))
          window.dispatchEvent(new Event('echoai_patients_updated'))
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
          if (docName) {
            setReferralOptions((prev) => (prev.includes(docName) ? prev : [docName, ...prev]))
          }
        }}
      />
    </div>
  )
}

