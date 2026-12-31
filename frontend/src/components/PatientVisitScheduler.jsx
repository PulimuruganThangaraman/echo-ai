import { useEffect, useMemo, useState } from 'react'
import { CalendarCheck, CheckCircle2, Edit3, FileText, Plus } from 'lucide-react'
import { patientService } from '../api/patientService'
import { formatPatientAge } from '../data/locationData'
import { resolvePatientDisplayId } from '../utils/patientId'
import CustomSelect from './CustomSelect'
import CustomDatePicker from './CustomDatePicker'
import CustomTimePicker from './CustomTimePicker'
import { getDisabledPastTimeSlots, getISTCurrentTimeStr, getISTTodayDateStr } from '../utils/dateTime'

/**
 * Shared inline Selected Patient Record + Schedule New Appointment (Add Visit) section
 * used when scheduling a visit for an existing patient.
 */
export default function PatientVisitScheduler({
  patient,
  onEditPatient,
  visitData,
  setVisitData,
  defaultScanType,
  referralOptions,
  onOpenReferralModal,
  addVisit,
  saving,
  currentUser,
  status,
  showPatientRecord = true,
  showAddVisitForm = true,
  embedded = false,
  hideHeader = false,
}) {
  if (!patient) return null

  const visitDatePart = (visitData?.visit_date || '').split('T')[0] || getISTTodayDateStr()
  const visitTimePart = ((visitData?.visit_date || '').split('T')[1] || getISTCurrentTimeStr()).slice(0, 5)
  const disabledTimeSlots = getDisabledPastTimeSlots(visitDatePart)
  const [existingClinicVisits, setExistingClinicVisits] = useState([])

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

  const bookedSlotsForDate = useMemo(() => {
    const dateKey = String(visitDatePart || '').slice(0, 10)
    if (!dateKey) return []
    const slots = []
    existingClinicVisits.forEach((v) => {
      const status = String(v?.appointment_status || '').trim().toLowerCase()
      if (status === 'cancelled' || status === 'canceled') return
      const dtStr = String(v?.visit_date || '')
      if (dtStr.slice(0, 10) !== dateKey) return
      const tPart = dtStr.split('T')[1]
      if (tPart && tPart.length >= 5) slots.push(tPart.slice(0, 5))
    })
    return Array.from(new Set(slots))
  }, [existingClinicVisits, visitDatePart])

  return (
    <>
      {showPatientRecord && (
        <section className="rounded-xl border border-teal-200 bg-white shadow-xs overflow-hidden">
          {!currentUser?.isFrontDesk && onEditPatient && (
            <div className="flex items-center justify-end border-b border-teal-100 px-4 py-2.5 bg-teal-50/50">
              <button
                type="button"
                onClick={() => onEditPatient(patient.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-teal-300 bg-white hover:bg-teal-50 text-teal-800 text-xs font-semibold shadow-2xs transition cursor-pointer"
                title="Edit Patient Phone, Email & Address"
              >
                <Edit3 className="h-3.5 w-3.5 text-teal-600" />
                <span>Edit Contact &amp; Address</span>
              </button>
            </div>
          )}
        <div className="p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <PatientField label="Patient ID" value={resolvePatientDisplayId(patient)} />
            <PatientField label="First name" value={patient?.first_name} />
            <PatientField label="Last name" value={patient?.last_name} />
            <PatientField label="Aadhaar number" value={patient?.aadhaar_no || patient?.aadhar_number} />
            <PatientField
              label="Gender"
              value={patient?.gender === 'M' ? 'Male' : patient?.gender === 'F' ? 'Female' : patient?.gender}
            />
            <PatientField label="Age" value={formatPatientAge(patient)} />
            <PatientField label="Date of birth" value={patient?.dob} />
            <PatientField label="Ethnic origin" value={patient?.ethnic_origin} />
            <PatientField label="Street" value={patient?.street || patient?.address} wide />
            <PatientField label="Taluk" value={patient?.taluk} />
            <PatientField label="Area" value={patient?.area} />
            <PatientField label="Area (P.O.)" value={patient?.area_po} />
            <PatientField label="Zip code" value={patient?.zip_code || patient?.pincode} />
            <PatientField label="City" value={patient?.district_city || patient?.city} />
            <PatientField label="State" value={patient?.state} />
            <PatientField label="Country" value={patient?.country || 'India'} />
            <PatientField label="Phone #1" value={patient?.phone1} />
            <PatientField label="Phone #2" value={patient?.phone2} />
            <PatientField label="Mobile" value={patient?.mobile} />
            <PatientField label="Fax" value={patient?.fax} />
            <PatientField label="Email" value={patient?.email} wide />
            <PatientField label="Family doctor" value={patient?.family_doctor || patient?.referred_by} wide />
          </div>
        </div>
        </section>
      )}

      {showAddVisitForm && (
        <section className={embedded ? 'border-b border-slate-200/80 bg-white' : 'rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden'}>
        {!hideHeader && (
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 bg-slate-50/70">
            <div className="flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 text-teal-600" />
                <h3 className="font-semibold text-sm text-slate-800">
                  {currentUser?.isFrontDesk
                    ? `Add New Visit for ${patient.first_name} ${patient.last_name}`
                    : `Schedule New Appointment for ${patient.first_name} ${patient.last_name}`}
                </h3>
            </div>
            {status && (
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                <span>{status}</span>
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => addVisit(e, !currentUser?.isFrontDesk && !currentUser?.isClinician)}
          className="grid gap-3 px-5 py-4 xl:grid-cols-[360px_0.85fr_1.55fr_0.9fr_auto] md:grid-cols-2 lg:grid-cols-3 grid-cols-1 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {currentUser?.isFrontDesk ? 'Visit Date and Time *' : 'Appointment date & time *'}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <CustomDatePicker
                min={getISTTodayDateStr()}
                value={visitDatePart}
                onChange={(e) => {
                  const nextDate = e.target.value
                  setVisitData((prev) => ({
                    ...prev,
                    visit_date: nextDate ? `${nextDate}T${visitTimePart || '09:00'}` : '',
                  }))
                }}
                className="border-slate-200 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100"
              />
              <CustomTimePicker
                value={visitTimePart}
                selectedDate={visitDatePart}
                bookedSlots={bookedSlotsForDate}
                hidePastSlots
                disabledSlots={disabledTimeSlots}
                onChange={(e) => {
                  const nextTime = e.target.value
                  setVisitData((prev) => ({
                    ...prev,
                    visit_date: `${visitDatePart || getISTTodayDateStr()}T${nextTime}`,
                  }))
                }}
                className="border-slate-200 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Scan type *
            </label>
            <CustomSelect
              className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-lg"
              value={visitData.scan_type || defaultScanType}
              onChange={(e) => {
                const nextScanType = e.target.value
                setVisitData((prev) => ({
                  ...prev,
                  scan_type: nextScanType,
                }))
              }}
            >
              <option value="Adult Echo">Adult Echo</option>
              <option value="Fetal Echo">Fetal Echo</option>
              <option value="Pediatric Echo">Pediatric Echo</option>
            </CustomSelect>
          </div>

          {!currentUser?.isFrontDesk && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Report template
              </label>
              <CustomSelect
                className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-lg"
                value={visitData.report_template_id}
                onChange={(e) => {
                  setVisitData((prev) => ({
                    ...prev,
                    report_template_id: e.target.value,
                  }))
                }}
              >
                <option value="">Select template</option>
                <option value="Adult Echo">Adult Echo</option>
                <option value="Fetal Echo">Fetal Echo</option>
                <option value="Pediatric Echo">Pediatric Echo</option>
              </CustomSelect>
            </div>
          )}

          <div className="min-w-[220px]">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Referral Doctor / Hospital *
            </label>
            <div className="flex gap-1.5">
              <div className="flex-1 min-w-0">
                <CustomSelect
                  className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-lg"
                  value={visitData.referral_doctor}
                  onChange={(e) => setVisitData({ ...visitData, referral_doctor: e.target.value })}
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
                onClick={onOpenReferralModal}
                title="Add or Manage Referral Doctor / Institute"
                className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs transition cursor-pointer"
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
              value={visitData.notes}
              onChange={(e) => setVisitData({ ...visitData, notes: e.target.value })}
            />
          </div>

          {currentUser?.isFrontDesk ? (
            <button
              type="submit"
              disabled={saving || !visitData.visit_date}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-semibold text-white bg-[#0b7a53] hover:bg-[#096444] rounded-lg shadow-sm transition shrink-0 whitespace-nowrap cursor-pointer"
            >
              <CalendarCheck className="h-3.5 w-3.5" />
              <span>{saving ? 'Adding…' : 'Add Visit'}</span>
            </button>
          ) : currentUser?.isClinician ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => addVisit(e, false)}
                disabled={saving || !visitData.visit_date}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-300 hover:bg-teal-100 rounded-lg shadow-2xs transition shrink-0 whitespace-nowrap cursor-pointer"
              >
                <CalendarCheck className="h-3.5 w-3.5" />
                <span>Book Appointment</span>
              </button>
              <button
                type="button"
                onClick={(e) => addVisit(e, true)}
                disabled={saving || !visitData.visit_date}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-lg shadow-sm transition shrink-0 whitespace-nowrap cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Book &amp; Open Report</span>
              </button>
            </div>
          ) : (
            <button
              type="submit"
              disabled={saving || !visitData.visit_date}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-lg shadow-sm transition shrink-0 whitespace-nowrap cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>{saving ? 'Booking…' : 'Book & Open Report'}</span>
            </button>
          )}
        </form>
        </section>
      )}
    </>
  )
}

function PatientField({ label, value, wide }) {
  return (
    <label className={`field-label ${wide ? 'sm:col-span-2' : ''}`}>
      <span>{label}</span>
      <div className="field-control flex items-center bg-slate-50 text-slate-700">{value || '—'}</div>
    </label>
  )
}
