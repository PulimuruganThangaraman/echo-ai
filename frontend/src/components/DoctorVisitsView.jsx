import {
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileText,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { formatPatientAge } from '../data/locationData'
import { resolvePatientDisplayId } from '../utils/patientId'

/**
 * Previous Doctor / Clinical role Visits & Appointments view.
 * Kept separate from Front Desk Assistant's Appointments & Visits Directory.
 */
export default function DoctorVisitsView({
  patient,
  selectedPatient,
  selectPatient,
  allVisits,
  activeFilter,
  handleFilterClick,
  filterTabs,
  paginatedVisits,
  filteredVisits,
  currentPage,
  setCurrentPage,
  pageSize,
  totalPages,
  activeTabMeta,
  getScanBadge,
  onSchedulePatient,
  onOpenReport,
  onDeleteVisit,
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
  onClearStatus,
}) {
  return (
    <div className="space-y-4 w-full">
      {status && !selectedPatient && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 shadow-2xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{status}</span>
          </div>
          {onClearStatus && (
            <button
              type="button"
              onClick={onClearStatus}
              className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100 transition cursor-pointer"
              aria-label="Dismiss status message"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Patient Info Card & Inline Schedule Form (Shown when a patient is selected via Schedule) */}
      {selectedPatient && patient && (
        <>
          <section className="rounded-xl border border-teal-200 bg-white shadow-xs overflow-hidden">
            <div className="flex items-center justify-between border-b border-teal-100 px-4 py-2.5 bg-teal-50/50">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-teal-500 animate-pulse" />
                <span className="text-xs font-bold text-teal-900 uppercase tracking-wider">
                  Selected Patient Record
                </span>
              </div>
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

          {/* Schedule New Appointment Section for Selected Patient */}
          <section className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 bg-slate-50/70">
              <div className="flex items-center gap-2">
                <CalendarCheck className="h-4 w-4 text-teal-600" />
                <h3 className="font-semibold text-sm text-slate-800">
                  Schedule New Appointment for {patient.first_name} {patient.last_name}
                </h3>
              </div>
              {status && (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{status}</span>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => addVisit(e, !currentUser?.isClinician)}
              className="grid gap-3 p-4 xl:grid-cols-[180px_1fr_1fr_1.2fr_1fr_auto] md:grid-cols-2 lg:grid-cols-3 grid-cols-1 items-end"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Appointment date &amp; time *
                </label>
                <input
                  required
                  type="datetime-local"
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                  value={visitData.visit_date}
                  onChange={(e) => setVisitData({ ...visitData, visit_date: e.target.value })}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Scan type *
                </label>
                <select
                  required
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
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
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Report template
                </label>
                <select
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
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
                </select>
              </div>

              {/* Referral Doctor */}
              <div className="min-w-[190px]">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Referral Doctor / Hospital *
                </label>
                <div className="flex gap-1.5">
                  <select
                    required
                    className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                    value={visitData.referral_doctor}
                    onChange={(e) => setVisitData({ ...visitData, referral_doctor: e.target.value })}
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
                    onClick={onOpenReferralModal}
                    title="Add or Manage Referral Doctor / Institute"
                    className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs transition cursor-pointer"
                  >
                    <Plus className="h-4 w-4 text-teal-600" />
                  </button>
                </div>
              </div>

              {/* Notes */}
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

              {/* Action Buttons */}
              {currentUser?.isClinician ? (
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
        </>
      )}

      {/* Main Readable Visits & Appointments Directory */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden w-full">
        {/* Header & Controls */}
        <div className="border-b border-slate-200 p-4 bg-white">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <Calendar className="h-5 w-5 text-teal-600 shrink-0" />
              <h2 className="text-base font-bold text-slate-900 truncate">
                Visits &amp; Appointments
              </h2>
              {selectedPatient && (
                <button
                  type="button"
                  onClick={() => selectPatient('', true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold transition shrink-0 cursor-pointer"
                  title="Switch to view all clinic appointments across all patients"
                >
                  <Users className="h-3.5 w-3.5 text-teal-600" />
                  <span>View All ({allVisits.length})</span>
                </button>
              )}
            </div>

            {/* Compact Filter Dropdown */}
            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="visits-filter-select"
                className="text-xs font-medium text-slate-500 whitespace-nowrap"
              >
                Filter:
              </label>
              <select
                id="visits-filter-select"
                value={activeFilter}
                onChange={(e) => handleFilterClick(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 cursor-pointer"
              >
                {filterTabs.map((tab) => (
                  <option key={tab.key} value={tab.key}>
                    {tab.label} ({tab.count})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Readable Visits Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600 border-collapse">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
              <tr>
                <th className="py-3 px-3 w-12 text-center">#</th>
                <th className="py-3 px-4 min-w-[260px]">Patient Details</th>
                <th className="py-3 px-4 min-w-[200px]">Scan / Appointment Type</th>
                <th className="py-3 px-4 text-right min-w-[160px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedVisits.map((visit, index) => {
                const serialNum = (currentPage - 1) * pageSize + index + 1
                return (
                  <tr
                    key={visit.id || index}
                    className="hover:bg-teal-50/40 transition group"
                  >
                    {/* Index */}
                    <td className="py-3.5 px-3 text-center font-medium text-slate-400">
                      {serialNum}
                    </td>

                    {/* Patient Details */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 rounded-full bg-linear-to-br from-teal-500 to-emerald-600 text-white font-bold flex items-center justify-center text-xs shrink-0 shadow-2xs">
                          {visit.patientInitials}
                        </div>
                        <div>
                          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                            <span>{visit.patientName}</span>
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              {visit.patientDisplayId}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                            <span>
                              {visit.patientGender} • {visit.patientAge}
                            </span>
                            <span>•</span>
                            <span>{visit.patientMobile}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Scan / Appointment Type */}
                    <td className="py-3.5 px-4">
                      {getScanBadge(visit.scanType, visit.isConsultation)}
                    </td>

                    {/* Actions */}
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {!selectedPatient && (
                          <button
                            type="button"
                            onClick={() => onSchedulePatient(visit)}
                            title={`Schedule another appointment for ${visit.patientName}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 shadow-2xs transition cursor-pointer whitespace-nowrap"
                          >
                            <CalendarCheck className="h-3 w-3 text-emerald-700" />
                            <span>Schedule</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onOpenReport(visit)}
                          title="Open scan reporting study"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-[#0b7a53] hover:bg-[#096444] text-white shadow-2xs transition cursor-pointer whitespace-nowrap"
                        >
                          <FileText className="h-3 w-3" />
                          <span>Report</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteVisit(visit.id, visit.patient_id)}
                          className="rounded p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                          title="Delete visit record"
                          aria-label={`Delete visit for ${visit.patientName}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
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
                  ? `No visits recorded yet for ${patient.first_name || ''} ${patient.last_name || ''}`
                  : 'No appointments found'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {selectedPatient && patient
                  ? 'Use the "Schedule New Appointment" form above to book their first visit.'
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
                activeFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => handleFilterClick('all')}
                    className="mt-3 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold hover:bg-teal-100 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                    <span>Reset Filter</span>
                  </button>
                )
              )}
            </div>
          )}
        </div>

        {/* Pagination Bar */}
        {filteredVisits.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 bg-slate-50/70">
            <div className="flex items-center gap-1.5 text-xs text-slate-600">
              <span>Showing</span>
              <strong className="text-slate-900">{(currentPage - 1) * pageSize + 1}</strong>
              <span>to</span>
              <strong className="text-slate-900">
                {Math.min(currentPage * pageSize, filteredVisits.length)}
              </strong>
              <span>of</span>
              <strong className="text-slate-900">{filteredVisits.length}</strong>
              <span>appointments</span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Prev</span>
              </button>

              <div className="flex items-center gap-1 px-1">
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
                      className={`h-7 w-7 rounded-md text-xs font-semibold transition cursor-pointer ${
                        currentPage === pageNum
                          ? 'bg-[#0b7a53] text-white'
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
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
