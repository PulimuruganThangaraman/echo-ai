import { useEffect, useState } from 'react'
import {
  Calendar,
  CalendarCheck,
  CreditCard,
  Edit3,
  FileText,
  FolderOpen,
  HeartPulse,
  History,
  MapPin,
  Printer,
  Receipt,
  ShieldCheck,
  StickyNote,
  Stethoscope,
  User,
  X,
} from 'lucide-react'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { formatPatientAge } from '../data/locationData'
import { formatISTDate, formatISTDateTime, resolveRegistrationTimestamp } from '../utils/dateTime'
import { resolvePatientDisplayId } from '../utils/patientId'

function formatDisplayDateTime(raw) {
  return formatISTDateTime(raw)
}

function formatDisplayDate(raw) {
  return formatISTDate(raw)
}

function formatGenderLabel(gender) {
  if (!gender) return '—'
  const g = String(gender).trim().toLowerCase()
  if (g === 'm' || g === 'male') return 'Male'
  if (g === 'f' || g === 'female') return 'Female'
  return gender
}

function formatCurrency(val) {
  if (val === null || val === undefined || val === '') return '—'
  const num = Number(val)
  if (isNaN(num)) return String(val)
  return `₹ ${num.toLocaleString('en-IN')}`
}

function extractConsultantName(visit) {
  if (!visit) return '—'
  if (visit.consultant_doctor) return visit.consultant_doctor
  if (visit.doctor_name) return visit.doctor_name
  const notes = String(visit.notes || '')
  const match = notes.match(/Consultant:\s*([^|]+)/i)
  if (match && match[1]) return match[1].trim()
  return '—'
}

const NAV_TABS = [
  { key: 'overview', label: 'Overview', icon: User },
  { key: 'consultations', label: 'Consultation History', icon: History },
  { key: 'invoices', label: 'Invoices & Payments', icon: Receipt },
  { key: 'documents', label: 'Documents', icon: FolderOpen },
  { key: 'notes', label: 'Notes', icon: StickyNote },
]

export default function PatientDetailsModal({
  open,
  initialTab = 'overview',
  visitRecord = null,
  onClose,
  onEditPatient,
  onScheduleAppointment,
  onOpenReport,
  isFrontDesk = true,
}) {
  const [activeTab, setActiveTab] = useState(initialTab || 'overview')
  const [patientDetail, setPatientDetail] = useState(visitRecord?.patient || null)
  const [patientVisits, setPatientVisits] = useState([])
  const [patientScans, setPatientScans] = useState([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab || 'overview')
    }
  }, [open, initialTab])

  useEffect(() => {
    if (!open || !visitRecord?.patient_id) return
    let cancelled = false
    setPatientDetail(visitRecord.patient || null)
    setLoading(true)

    const pid = visitRecord.patient?.id || visitRecord.patient_id
    Promise.all([
      patientService.getPatient(pid).catch(() => null),
      patientService.getVisits(pid).catch(() => ({ data: [] })),
      scanService.getScansByPatient(pid).catch(() => ({ data: [] })),
    ])
      .then(([pRes, vRes, sRes]) => {
        if (cancelled) return
        if (pRes?.data) setPatientDetail(pRes.data)
        const vList = Array.isArray(vRes?.data) ? vRes.data : Array.isArray(vRes) ? vRes : []
        setPatientVisits(vList)
        const sList = Array.isArray(sRes?.data) ? sRes.data : Array.isArray(sRes) ? sRes : []
        setPatientScans(sList)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [open, visitRecord])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open || !visitRecord) return null

  const p = patientDetail || visitRecord.patient || {}
  const patientIdCode = resolvePatientDisplayId(p, visitRecord)
  const fullName =
    `${p.salutation ? p.salutation + ' ' : ''}${p.first_name || ''} ${p.last_name || ''}`.trim() ||
    visitRecord.patientName ||
    '—'
  const registrationRaw = resolveRegistrationTimestamp(p, visitRecord)
  const genderLabel = formatGenderLabel(p.gender || visitRecord.patientGender)
  const dynamicAge = formatPatientAge(p, visitRecord.visit_date) || visitRecord.patientAge || '—'
  const primaryContact = p.mobile || p.phone1 || visitRecord.patientMobile || '—'
  const rawAlternate = p.phone2 || p.alternate_number || ''
  const alternateContact = rawAlternate && rawAlternate !== primaryContact ? rawAlternate : '—'

  const policyStart = p.policy_start_date ? formatDisplayDate(p.policy_start_date) : ''
  const policyEnd = p.policy_expiry_date ? formatDisplayDate(p.policy_expiry_date) : ''
  const policyValidity =
    p.policy_validity || (policyStart && policyEnd ? `${policyStart} – ${policyEnd}` : policyStart || policyEnd || '—')

  // Active visit for Consultation & Billing cards (keep visit-specific data separate from profile)
  const activeVisit =
    patientVisits.find((v) => String(v.id) === String(visitRecord.id)) || visitRecord

  const allConsultations = patientVisits.length > 0 ? patientVisits : [visitRecord]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 sm:p-5 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="patient-details-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      <div className="flex h-[90vh] max-h-[820px] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e9f3f0] text-[#1f6b58] border border-[#d4e5df]">
              <User className="h-5 w-5" />
            </div>
            <div>
              <h2 id="patient-details-modal-title" className="text-base font-bold text-slate-900">
                Patient Details
              </h2>
              <p className="text-xs text-slate-500">
                Complete patient, medical, consultation and billing information
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              title="Print patient details"
            >
              <Printer className="h-3.5 w-3.5 text-slate-500" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
              aria-label="Close patient details"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body: Left Sidebar + Main Scrollable Area */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Left Navigation Rail */}
          <aside className="flex md:w-52 shrink-0 flex-row md:flex-col gap-1 overflow-x-auto md:overflow-y-auto border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50/50 p-2.5 md:p-3 no-scrollbar">
            {NAV_TABS.map((tab) => {
              const Icon = tab.icon
              const isActive = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                    isActive
                      ? 'bg-[#e9f3f0] text-[#1f6b58] font-semibold border border-[#cde3db]'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#1f6b58]' : 'text-slate-500'}`} />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </aside>

          {/* Main Content */}
          <div className="min-w-0 flex-1 overflow-y-auto bg-[#f8fafb] p-4 sm:p-5 space-y-4">
            {/* Patient Summary Banner */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#e9f3f0] text-[#1f6b58] border border-[#cde3db]">
                    <User className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">{fullName}</h3>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                          genderLabel === 'Female'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : genderLabel === 'Male'
                              ? 'bg-sky-50 text-sky-700 border-sky-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {genderLabel}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        {dynamicAge}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-[11px] font-semibold text-red-700">
                        {p.blood_group || 'Blood: —'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Patient ID: <strong className="text-slate-800">{patientIdCode}</strong>
                      <span className="mx-2 text-slate-300">|</span>
                      Registered: <strong className="text-slate-700">{formatDisplayDateTime(registrationRaw)}</strong>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onEditPatient?.(p.id || visitRecord.patient_id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-slate-500" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onScheduleAppointment?.(p.id || visitRecord.patient_id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b7a53] hover:bg-[#096444] px-4 py-2 text-xs font-semibold text-white shadow-2xs transition cursor-pointer"
                  >
                    <CalendarCheck className="h-3.5 w-3.5" />
                    <span>Schedule Appointment</span>
                  </button>
                </div>
              </div>
            </div>

            {loading && (
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-500">
                Refreshing latest patient, consultation, and billing records…
              </div>
            )}

            {/* TAB: OVERVIEW */}
            {activeTab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {/* A. Registration & Personal Information */}
                  <DetailCard
                    title="Registration & Personal Information"
                    icon={Calendar}
                  >
                    <DetailRow label="Date of Registration" value={formatDisplayDateTime(registrationRaw)} />
                    <DetailRow label="Patient ID" value={patientIdCode} bold />
                    <DetailRow label="First Name" value={p.first_name || '—'} />
                    <DetailRow label="Last Name" value={p.last_name || '—'} />
                    <DetailRow label="Gender" value={genderLabel} />
                    <DetailRow label="Date of Birth" value={formatDisplayDate(p.dob)} />
                    <DetailRow label="Age" value={dynamicAge} />
                    <DetailRow label="Blood Group" value={p.blood_group || '—'} />
                  </DetailCard>

                  {/* B. Contact & Address */}
                  <DetailCard
                    title="Contact & Address"
                    icon={MapPin}
                  >
                    <DetailRow label="Contact Number" value={primaryContact} />
                    <DetailRow label="Alternate Number" value={alternateContact} />
                    <DetailRow label="Email" value={p.email || '—'} />
                    <DetailRow label="Relationship" value={p.emergency_contact_relation || p.relationship_to_patient || '—'} />
                    <DetailRow label="Address" value={p.street || p.address || '—'} />
                    <DetailRow label="City" value={p.district_city || p.city || '—'} />
                    <DetailRow label="State" value={p.state || '—'} />
                    <DetailRow label="Pincode" value={p.zip_code || p.pincode || '—'} />
                  </DetailCard>

                  {/* C & D Stacked: Medical History + Insurance Details */}
                  <div className="space-y-4 md:col-span-2 xl:col-span-1">
                    <DetailCard
                      title="Medical History"
                      icon={HeartPulse}
                    >
                      <DetailRow label="Allergies" value={p.allergies || '—'} />
                      <DetailRow label="Current Medicines" value={p.current_medicines || p.medications || '—'} />
                      <DetailRow label="Chronic Conditions" value={p.chronic_conditions || '—'} />
                    </DetailCard>

                    <DetailCard
                      title="Insurance Details"
                      icon={ShieldCheck}
                    >
                      <DetailRow label="Insurance Provider" value={p.insurance_provider || '—'} />
                      <DetailRow label="Policy Number" value={p.policy_number || '—'} />
                      <DetailRow label="Policy Validity" value={policyValidity} />
                    </DetailCard>
                  </div>
                </div>

                {/* E & F: Consultation Details + Billing & Payment */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <DetailCard
                    title="Consultation Details"
                    icon={Stethoscope}
                  >
                    <DetailRow
                      label="Referred By"
                      value={activeVisit?.referral_doctor || p.referred_by || p.family_doctor || '—'}
                    />
                    <DetailRow label="Date of Visit" value={formatDisplayDateTime(activeVisit?.visit_date)} />
                    <DetailRow label="Consultant" value={extractConsultantName(activeVisit)} />
                  </DetailCard>

                  <DetailCard
                    title="Billing & Payment"
                    icon={CreditCard}
                  >
                    <DetailRow label="Total Fee" value={formatCurrency(activeVisit?.total_fee)} />
                    <DetailRow label="Final Fee" value={formatCurrency(activeVisit?.final_fee)} bold />
                    <DetailRow label="Payment Method" value={activeVisit?.payment_method || '—'} />
                    <DetailRow label="Consultant Invoice No." value={activeVisit?.invoice_number || '—'} />
                  </DetailCard>
                </div>
              </div>
            )}

            {/* TAB: CONSULTATION HISTORY */}
            {activeTab === 'consultations' && (
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Consultation &amp; Visit History</h4>
                    <p className="text-xs text-slate-500">
                      All {allConsultations.length} recorded visits and consultations for {fullName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onScheduleAppointment?.(p.id || visitRecord.patient_id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b7a53] hover:bg-[#096444] px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                  >
                    <CalendarCheck className="h-3.5 w-3.5" />
                    <span>Add Consultation</span>
                  </button>
                </div>

                <div className="divide-y divide-slate-100">
                  {allConsultations.map((v, idx) => (
                    <div key={v.id || idx} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-900">
                            {v.scan_type || v.visit_type || 'Consultation'}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {formatDisplayDateTime(v.visit_date)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">
                          Referred By: <strong className="text-slate-800">{v.referral_doctor || 'Self'}</strong>
                          <span className="mx-2 text-slate-300">•</span>
                          Consultant: <strong className="text-slate-800">{extractConsultantName(v)}</strong>
                        </p>
                        {v.notes && <p className="text-xs text-slate-500">Notes: {v.notes}</p>}
                      </div>

                      {!isFrontDesk && onOpenReport && (
                        <button
                          type="button"
                          onClick={() => onOpenReport(v)}
                          className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg bg-[#0b7a53] hover:bg-[#096444] px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>Open Report</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB: INVOICES & PAYMENTS */}
            {activeTab === 'invoices' && (
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 px-4 py-3">
                  <h4 className="text-sm font-bold text-slate-900">Invoices &amp; Payments</h4>
                  <p className="text-xs text-slate-500">
                    Billing records associated with each visit for {fullName}
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-600">
                    <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4">Date of Visit</th>
                        <th className="py-2.5 px-4">Service</th>
                        <th className="py-2.5 px-4">Invoice No.</th>
                        <th className="py-2.5 px-4">Total Fee</th>
                        <th className="py-2.5 px-4">Final Fee</th>
                        <th className="py-2.5 px-4">Payment Method</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {allConsultations.map((v, idx) => (
                        <tr key={v.id || idx} className="hover:bg-slate-50/60">
                          <td className="py-3 px-4 whitespace-nowrap">{formatDisplayDateTime(v.visit_date)}</td>
                          <td className="py-3 px-4 font-medium text-slate-800">
                            {v.scan_type || v.visit_type || 'Consultation'}
                          </td>
                          <td className="py-3 px-4">{v.invoice_number || '—'}</td>
                          <td className="py-3 px-4">{formatCurrency(v.total_fee)}</td>
                          <td className="py-3 px-4 font-semibold text-slate-900">{formatCurrency(v.final_fee)}</td>
                          <td className="py-3 px-4">{v.payment_method || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB: DOCUMENTS */}
            {activeTab === 'documents' && (
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 px-4 py-3">
                  <h4 className="text-sm font-bold text-slate-900">Scans &amp; Documents</h4>
                  <p className="text-xs text-slate-500">
                    Echo scan records linked to {fullName}
                  </p>
                </div>

                {patientScans.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No echo scan documents recorded yet for this patient.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {patientScans.map((scan, idx) => (
                      <div key={scan.id || idx} className="p-4 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-slate-900">{scan.scan_type || 'Echo Scan'}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Status: <span className="capitalize font-medium text-slate-700">{scan.status || 'draft'}</span>
                            <span className="mx-2 text-slate-300">•</span>
                            Created: {formatDisplayDateTime(scan.created_at)}
                          </p>
                        </div>
                        {!isFrontDesk && onOpenReport && (
                          <button
                            type="button"
                            onClick={() => onOpenReport({ ...visitRecord, id: scan.visit_id || visitRecord.id, scanType: scan.scan_type })}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0b7a53] hover:bg-[#096444] px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>View Report</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB: NOTES */}
            {activeTab === 'notes' && (
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 px-4 py-3">
                  <h4 className="text-sm font-bold text-slate-900">Clinical &amp; Visit Notes</h4>
                  <p className="text-xs text-slate-500">
                    Notes recorded across appointments for {fullName}
                  </p>
                </div>

                <div className="divide-y divide-slate-100">
                  {allConsultations.filter((v) => v.notes || v.diagnosis).length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No notes recorded yet for this patient.
                    </div>
                  ) : (
                    allConsultations
                      .filter((v) => v.notes || v.diagnosis)
                      .map((v, idx) => (
                        <div key={v.id || idx} className="p-4 space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-800">{v.scan_type || v.visit_type || 'Visit'}</span>
                            <span className="text-slate-400">{formatDisplayDateTime(v.visit_date)}</span>
                          </div>
                          {v.notes && <p className="text-xs text-slate-600">{v.notes}</p>}
                          {v.diagnosis && <p className="text-xs text-slate-600">Diagnosis: {v.diagnosis}</p>}
                        </div>
                      ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function DetailCard({ title, icon: Icon, children }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
      <div className="flex items-center gap-2 pb-2.5 mb-2.5 border-b border-slate-100">
        <Icon className="h-4 w-4 text-[#1f6b58] shrink-0" />
        <h4 className="text-xs font-bold text-slate-900 tracking-tight">{title}</h4>
      </div>
      <dl className="space-y-2">{children}</dl>
    </section>
  )
}

function DetailRow({ label, value, bold = false }) {
  return (
    <div className="grid grid-cols-[128px_1fr] items-start gap-2 text-xs">
      <dt className="text-slate-500 font-medium">{label}</dt>
      <dd className={`text-slate-800 break-words ${bold ? 'font-bold text-slate-900' : 'font-medium'}`}>
        <span className="mr-1.5 text-slate-400 font-normal">:</span>
        {value || '—'}
      </dd>
    </div>
  )
}
