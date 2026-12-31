import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Lock,
  Save,
  Stethoscope,
  X,
} from 'lucide-react'
import { workspaceService } from '../api/workspaceService'
import { patientService } from '../api/patientService'

const EMPTY_CONSULTATION_FORM = {
  chiefComplaints: '',
  historyOfPresentIllness: '',
  clinicalFindings: '',
  diagnosis: '',
  prescription: '',
  adviceAndFollowUp: '',
  doctorNotes: '',
}

const PRIMARY_FIELDS = [
  { key: 'chiefComplaints', label: 'Chief Complaints', placeholder: 'Enter patient chief complaints…' },
  { key: 'historyOfPresentIllness', label: 'History of Present Illness', placeholder: 'Enter relevant medical history…' },
  { key: 'clinicalFindings', label: 'Clinical Examination & Findings', placeholder: 'Vitals, auscultation, physical examination…' },
  { key: 'diagnosis', label: 'Diagnosis / Assessment', placeholder: 'Primary & differential diagnosis…' },
]

const PLAN_FIELDS = [
  { key: 'prescription', label: 'Prescription / Treatment Plan', placeholder: 'Medications, dosage, duration…' },
  { key: 'adviceAndFollowUp', label: 'Advice & Follow-up', placeholder: 'Lifestyle advice, tests, next follow-up date…' },
]

function parseFindingsJson(raw) {
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      return JSON.parse(raw) || {}
    } catch {
      return {}
    }
  }
  return {}
}

/**
 * Integrated, independently persisted Doctor Consultation Report section
 * rendered inside the Echo reporting workspace for combined ("Both") visits.
 */
export default function ConsultationReportSection({
  patientId,
  visitId,
  consultantDoctor = '',
  currentUser = null,
  isDoctor = false,
  isOpen = false,
  onToggle,
  sectionRef,
}) {
  const [form, setForm] = useState(EMPTY_CONSULTATION_FORM)
  const [existingReportId, setExistingReportId] = useState(null)
  const [isFinalized, setIsFinalized] = useState(false)
  const [statusLabel, setStatusLabel] = useState('Not Started')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const showFeedback = (type, message) => {
    setFeedback({ type, message })
    if (type === 'success') {
      window.setTimeout(() => {
        setFeedback((curr) => (curr?.message === message ? null : curr))
      }, 3000)
    }
  }

  const loadConsultationReport = useCallback(async () => {
    if (!patientId) return
    setLoading(true)
    try {
      const res = await workspaceService.getReports({ patient_id: patientId }).catch(() => ({ data: [] }))
      const reports = Array.isArray(res?.data) ? res.data : []
      const match = reports.find((r) => {
        const typeMatch = String(r.scan_type || '').toLowerCase().includes('consultation')
        if (!typeMatch) return false
        const parsedR = parseFindingsJson(r.findings)
        const reportVisitId = r.visit_id ?? parsedR.visitId ?? null
        if (visitId && reportVisitId !== null && reportVisitId !== undefined && reportVisitId !== '') {
          return String(reportVisitId) === String(visitId)
        }
        return !visitId
      })

      if (match) {
        setExistingReportId(match.id)
        const parsed = {
          ...parseFindingsJson(match.findings),
          ...(match.data && typeof match.data === 'object' ? match.data : {}),
        }
        setForm({
          chiefComplaints: parsed.chiefComplaints || '',
          historyOfPresentIllness: parsed.historyOfPresentIllness || '',
          clinicalFindings: parsed.clinicalFindings || '',
          diagnosis: parsed.diagnosis || match.diagnosis || match.conclusion || '',
          prescription: parsed.prescription || '',
          adviceAndFollowUp: parsed.adviceAndFollowUp || '',
          doctorNotes: parsed.doctorNotes || '',
        })
        const finalized = Boolean(
          match.is_finalized === 1 ||
          match.is_finalized === true ||
          parsed.isFinalized === true ||
          parsed.finalized === true ||
          String(match.status || '').trim().toLowerCase() === 'report finalized'
        )
        setIsFinalized(finalized)
        setStatusLabel(
          finalized
            ? 'Finalized'
            : String(match.status || '').trim().toLowerCase() === 'report in progress'
              ? 'In Progress'
              : 'Draft Saved'
        )
      } else {
        setExistingReportId(null)
        setForm(EMPTY_CONSULTATION_FORM)
        setIsFinalized(false)
        setStatusLabel('Not Started')
      }
    } finally {
      setLoading(false)
    }
  }, [patientId, visitId])

  useEffect(() => {
    loadConsultationReport()
  }, [loadConsultationReport])

  const hasAnyContent = Object.values(form).some((v) => String(v || '').trim().length > 0)

  const updateField = (key, value) => {
    if (isFinalized) return
    setForm((prev) => ({ ...prev, [key]: value }))
    if (feedback?.type === 'error') setFeedback(null)
  }

  const persistConsultation = async (finalize = false) => {
    if (saving || isFinalized) return false
    if (finalize && !hasAnyContent) {
      showFeedback('error', 'Please enter consultation details before finalizing the consultation report.')
      return false
    }
    setSaving(true)
    setFeedback(null)
    try {
      const nextStatus = finalize ? 'Report finalized' : 'Report in progress'
      const resolvedVisitId = visitId ? Number(visitId) || visitId : null
      const payload = {
        patient_id: Number(patientId) || patientId,
        visit_id: resolvedVisitId,
        scan_type: 'Doctor Consultation',
        report_title: 'Doctor Consultation Report',
        status: nextStatus,
        diagnosis: form.diagnosis || '',
        conclusion: form.diagnosis || '',
        is_finalized: finalize ? 1 : 0,
        findings: JSON.stringify({
          ...form,
          visitId: resolvedVisitId,
          isFinalized: finalize,
          finalized: finalize,
          consultantDoctor: currentUser?.name || consultantDoctor || '',
          updatedAt: new Date().toISOString(),
        }),
      }

      if (existingReportId) {
        await workspaceService.updateReport(existingReportId, payload)
      } else {
        const res = await workspaceService.createReport(payload)
        if (res?.data?.id) setExistingReportId(res.data.id)
      }

      if (resolvedVisitId && patientId) {
        await patientService
          .updateVisit(patientId, resolvedVisitId, {
            appointment_status: finalize ? 'Report finalized' : 'Consultation In Progress',
          })
          .catch(() => {})
      }

      if (finalize) {
        setIsFinalized(true)
        setStatusLabel('Finalized')
        setConfirmOpen(false)
      } else {
        setStatusLabel('In Progress')
      }

      window.dispatchEvent(new Event('echoai_visits_updated'))
      window.dispatchEvent(new Event('echoai_reports_updated'))
      showFeedback(
        'success',
        finalize ? 'Consultation report finalized.' : 'Consultation report saved.'
      )
      return true
    } catch (err) {
      showFeedback('error', err?.response?.data?.detail || 'Could not save consultation report.')
      return false
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      ref={sectionRef}
      id="integrated-consultation-report"
      aria-label="Doctor Consultation Report"
      className="no-print mt-6 overflow-hidden rounded-2xl border border-[#cde3db] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] print:hidden"
    >
      {/* Collapsible Header */}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between gap-3 bg-[#eef6f3]/80 px-5 py-3.5 text-left transition hover:bg-[#e3f0eb]/90 cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0b7a53] text-white">
            <Stethoscope className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900">Doctor Consultation Report</h2>
            <p className="truncate text-[11px] text-slate-500">
              {consultantDoctor ? `Consultant: ${consultantDoctor}` : 'Independent consultation record for this visit'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              isFinalized
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : statusLabel === 'In Progress' || statusLabel === 'Draft Saved'
                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                  : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            {isFinalized && <Lock className="h-3 w-3" />}
            {statusLabel}
          </span>
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600">
            {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </div>
      </button>

      {/* Expandable Consultation Form */}
      {isOpen && (
        <div className="border-t border-[#cde3db] p-5 space-y-5">
          {loading ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Loading consultation report…
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {PRIMARY_FIELDS.map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <label
                      htmlFor={`consult-${field.key}`}
                      className="flex items-center gap-1.5 text-xs font-bold text-slate-700"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#0b7a53]" />
                      <span>{field.label}</span>
                    </label>
                    <textarea
                      id={`consult-${field.key}`}
                      rows={3}
                      disabled={isFinalized}
                      value={form[field.key]}
                      onChange={(e) => updateField(field.key, e.target.value)}
                      placeholder={field.placeholder}
                      className={`w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs leading-relaxed outline-none transition resize-y ${
                        isFinalized
                          ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                          : 'bg-white text-slate-900 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
                      }`}
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {PLAN_FIELDS.map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <label
                      htmlFor={`consult-${field.key}`}
                      className="block text-xs font-bold text-slate-700"
                    >
                      {field.label}
                    </label>
                    <textarea
                      id={`consult-${field.key}`}
                      rows={3}
                      disabled={isFinalized}
                      value={form[field.key]}
                      onChange={(e) => updateField(field.key, e.target.value)}
                      placeholder={field.placeholder}
                      className={`w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs leading-relaxed outline-none transition resize-y ${
                        isFinalized
                          ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                          : 'bg-white text-slate-900 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
                      }`}
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="consult-doctorNotes"
                  className="block text-xs font-bold text-slate-700"
                >
                  Additional Consultation Notes
                </label>
                <textarea
                  id="consult-doctorNotes"
                  rows={3}
                  disabled={isFinalized}
                  value={form.doctorNotes}
                  onChange={(e) => updateField('doctorNotes', e.target.value)}
                  placeholder="Any additional clinical observations or instructions…"
                  className={`w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs leading-relaxed outline-none transition resize-y ${
                    isFinalized
                      ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                      : 'bg-white text-slate-900 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
                  }`}
                />
              </div>

              {feedback && (
                <div
                  role={feedback.type === 'error' ? 'alert' : 'status'}
                  className={`rounded-lg border px-3.5 py-2 text-xs font-medium ${
                    feedback.type === 'error'
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {feedback.message}
                </div>
              )}

              {/* Independent Consultation Action Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <p className="text-[11px] text-slate-500">
                  {isFinalized
                    ? 'This consultation report is finalized and permanently read-only.'
                    : 'Saved and finalized independently of the Echo scan report.'}
                </p>

                {!isFinalized && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => persistConsultation(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#0b7a53] bg-white px-3.5 py-2 text-xs font-semibold text-[#0b7a53] hover:bg-[#e9f3f0] transition cursor-pointer disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{saving ? 'Saving…' : 'Save Consultation'}</span>
                    </button>
                    {isDoctor && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          if (!hasAnyContent) {
                            showFeedback(
                              'error',
                              'Please enter at least one consultation detail (e.g. Chief Complaints, Clinical Findings, or Diagnosis) before finalizing.'
                            )
                            return
                          }
                          setFeedback(null)
                          setConfirmOpen(true)
                        }}
                        title="Finalize this consultation report"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b7a53] hover:bg-[#096444] px-4 py-2 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Finalize Consultation Report</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Consultation Finalization Confirmation Modal */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finalize-consultation-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                  <Lock className="h-5 w-5" />
                </div>
                <h3 id="finalize-consultation-title" className="text-base font-bold text-slate-900">
                  Finalize Consultation Report
                </h3>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Are you sure you want to finalize this Doctor Consultation report? Once finalized, it will become permanently read-only. This does not change the Echo Scan report status.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmOpen(false)}
                className="secondary-button"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => persistConsultation(true)}
                className="primary-button disabled:opacity-50"
              >
                {saving ? 'Finalizing…' : 'Confirm Finalization'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
