import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import PatientVisitScheduler from './PatientVisitScheduler'
import CustomSelect from './CustomSelect'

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
  onViewPatientDetails,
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
    <div className="space-y-4 w-full flex-1 flex flex-col">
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

      {/* First: Schedule New Appointment (Shown when a patient is selected) */}
      {selectedPatient && patient && (
        <PatientVisitScheduler
          patient={patient}
          onEditPatient={onEditPatient}
          visitData={visitData}
          setVisitData={setVisitData}
          defaultScanType={defaultScanType}
          referralOptions={referralOptions}
          onOpenReferralModal={onOpenReferralModal}
          addVisit={addVisit}
          saving={saving}
          currentUser={currentUser}
          status={status}
          showPatientRecord={false}
          showAddVisitForm={true}
        />
      )}

      {/* Second: Main Readable Visits & Appointments Directory */}
      <section className={`rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden w-full ${selectedPatient && patient ? '' : 'flex-1 flex flex-col'}`}>
        {/* Header & Controls */}
        <div className="border-b border-slate-200 p-4 bg-white">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <Calendar className="h-5 w-5 text-teal-600 shrink-0" />
              <h2 className="text-base font-bold text-slate-900 truncate">
                Visits
              </h2>
              {/* {selectedPatient && (
                <button
                  type="button"
                  onClick={() => selectPatient('', true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold transition shrink-0 cursor-pointer"
                  title="Switch to view all clinic appointments across all patients"
                >
                  <Users className="h-3.5 w-3.5 text-teal-600" />
                  <span>View All ({allVisits.length})</span>
                </button>
              )} */}
            </div>

            {/* Compact Filter Dropdown */}
            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="visits-filter-select"
                className="text-xs font-medium text-slate-500 whitespace-nowrap"
              >
                Filter:
              </label>
              <CustomSelect
                id="visits-filter-select"
                value={activeFilter}
                onChange={(e) => handleFilterClick(e.target.value)}
                minWidth={210}
                className="h-9 min-w-[200px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
              >
                {filterTabs.map((tab) => (
                  <option key={tab.key} value={tab.key}>
                    {tab.label} ({tab.count})
                  </option>
                ))}
              </CustomSelect>
            </div>
          </div>
        </div>

        {/* Readable Visits Table */}
        <div className="flex-1 overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600 border-collapse">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
              <tr>
                <th className="py-3 px-3 w-16 text-center whitespace-nowrap">V.No</th>
                <th className="py-3 px-4 min-w-[150px] whitespace-nowrap">Visit Date</th>
                <th className="py-3 px-4 min-w-[260px]">Patient Details</th>
                <th className="py-3 px-4 min-w-[200px]">Scan / Appointment Type</th>
                <th className="py-3 px-4 text-right min-w-[160px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedVisits.map((visit, index) => {
                const serialNum = (currentPage - 1) * pageSize + index + 1
                const visitDateLabel =
                  visit.dateInfo?.full && visit.dateInfo.full !== '—'
                    ? visit.dateInfo.full
                    : visit.registrationDateText || '—'
                return (
                  <tr
                    key={visit.id || index}
                    tabIndex={0}
                    role="button"
                    aria-label={`View details for ${visit.patientName}`}
                    onClick={() => onViewPatientDetails?.(visit)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget && e.target.closest('button, a, input, select')) {
                        return
                      }
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onViewPatientDetails?.(visit)
                      }
                    }}
                    className="cursor-pointer hover:bg-teal-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0b7a53] transition group"
                  >
                    {/* V.No (Per-patient sequential starting from 1) */}
                    <td className="py-3.5 px-3 text-center font-semibold text-slate-600 whitespace-nowrap">
                      {serialNum}
                    </td>

                    {/* Visit Date */}
                    <td className="py-3.5 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                      {visitDateLabel}
                    </td>

                    {/* Patient Details */}
                    <td className="py-3.5 px-4">
                      <div>
                        <div className="font-semibold text-slate-900 group-hover:text-[#0b7a53] transition flex items-center gap-1.5">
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
                    </td>

                    {/* Scan / Appointment Type */}
                    <td className="py-3.5 px-4">
                      {getScanBadge(visit.scanType, visit.isConsultation)}
                    </td>

                    {/* Actions */}
                    <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onOpenReport(visit)
                          }}
                          title="Open scan reporting study"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-[#0b7a53] hover:bg-[#096444] text-white shadow-2xs transition cursor-pointer whitespace-nowrap"
                        >
                          <FileText className="h-3 w-3" />
                          <span>Report</span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeleteVisit(visit.id, visit.patient_id)
                          }}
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

      {/* Third: Patient Record Details (Shown when a patient is selected) */}
      {selectedPatient && patient && (
        <PatientVisitScheduler
          patient={patient}
          onEditPatient={onEditPatient}
          visitData={visitData}
          setVisitData={setVisitData}
          defaultScanType={defaultScanType}
          referralOptions={referralOptions}
          onOpenReferralModal={onOpenReferralModal}
          addVisit={addVisit}
          saving={saving}
          currentUser={currentUser}
          status={status}
          showPatientRecord={true}
          showAddVisitForm={false}
        />
      )}
    </div>
  )
}
