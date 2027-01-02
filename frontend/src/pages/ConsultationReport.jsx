import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  Lock,
  Printer,
  Save,
  Stethoscope,
  X,
} from 'lucide-react'
import { patientService } from '../api/patientService'
import { workspaceService } from '../api/workspaceService'
import { getCurrentUser } from '../api/authService'
import { formatPatientAge } from '../data/locationData'
import { formatISTDateTime } from '../utils/dateTime'

const EMPTY_REPORT = {
  chiefComplaints: '',
  historyOfPresentIllness: '',
  clinicalFindings: '',
  diagnosis: '',
  prescription: '',
  adviceAndFollowUp: '',
  doctorNotes: '',
}

export default function ConsultationReport() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const patientId = searchParams.get('patient') || ''
  const visitId = searchParams.get('visit') || ''
  const autoPrint = searchParams.get('print') === '1'
  const currentUser = getCurrentUser()
  const isFrontDeskViewer = Boolean(currentUser?.isFrontDesk)

  const [patient, setPatient] = useState(null)
  const [visit, setVisit] = useState(null)
  const [patientVisitNumber, setPatientVisitNumber] = useState(1)
  const [existingReportId, setExistingReportId] = useState(null)
  const [form, setForm] = useState(EMPTY_REPORT)
  const [consultantInfo, setConsultantInfo] = useState({
    name: !isFrontDeskViewer ? currentUser?.name || 'Consultant Doctor' : 'Consultant Doctor',
    role: !isFrontDeskViewer ? currentUser?.roleLabel || currentUser?.role || 'Consultant Doctor' : 'Consultant Doctor',
  })
  const [isFinalized, setIsFinalized] = useState(false)
  const isReadOnly = isFinalized || isFrontDeskViewer
  const [finalizeModalOpen, setFinalizeModalOpen] = useState(false)
  const [isFinalizing, setIsFinalizing] = useState(false)
  const [finalizeError, setFinalizeError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)

  const showToast = (type, message) => {
    setToast({ type, message })
    window.setTimeout(() => setToast(null), 3000)
  }

  const loadData = useCallback(async () => {
    if (!patientId) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const [patientRes, visitsRes, reportsRes] = await Promise.all([
        patientService.getPatient(patientId).catch(() => ({ data: null })),
        patientService.getVisits(patientId).catch(() => ({ data: [] })),
        workspaceService.getReports({ patient_id: patientId }).catch(() => ({ data: [] })),
      ])
      setPatient(patientRes?.data || null)
      const visits = Array.isArray(visitsRes?.data) ? visitsRes.data : []
      const supersededIds = new Set(
        visits
          .map((v) => v.source_visit_id)
          .filter((id) => id !== null && id !== undefined && id !== '')
          .map(String)
      )
      const activeVisits = visits
        .filter((v) => !supersededIds.has(String(v.id)))
        .sort((a, b) => new Date(a.visit_date || a.created_at || 0).getTime() - new Date(b.visit_date || b.created_at || 0).getTime())
      const matchedVisit = visitId
        ? visits.find((v) => String(v.id) === String(visitId)) || null
        : activeVisits[0] || visits[0] || null
      setVisit(matchedVisit)
      const matchedIdx = matchedVisit
        ? activeVisits.findIndex((v) => String(v.id) === String(matchedVisit.id))
        : -1
      setPatientVisitNumber(matchedIdx >= 0 ? matchedIdx + 1 : 1)

      const reports = Array.isArray(reportsRes?.data) ? reportsRes.data : []
      const parseFindingsObj = (r) => {
        if (typeof r?.findings === 'string' && r.findings.trim().startsWith('{')) {
          try {
            return JSON.parse(r.findings) || {}
          } catch {}
        }
        return {}
      }
      const matchedReport = reports.find((r) => {
        const typeMatch = String(r.scan_type || '').toLowerCase().includes('consultation')
        if (!typeMatch) return false
        const parsedR = parseFindingsObj(r)
        const reportVisitId = r.visit_id ?? parsedR.visitId ?? null
        if (visitId && reportVisitId !== null && reportVisitId !== undefined && reportVisitId !== '') {
          return String(reportVisitId) === String(visitId)
        }
        return !visitId
      })
      if (matchedVisit?.consultant_doctor && !matchedReport) {
        setConsultantInfo({
          name: matchedVisit.consultant_doctor,
          role: 'Consultant Doctor',
        })
      }
      if (matchedReport) {
        setExistingReportId(matchedReport.id)
        let parsed = {}
        if (typeof matchedReport.findings === 'string' && matchedReport.findings.trim().startsWith('{')) {
          try {
            parsed = JSON.parse(matchedReport.findings)
          } catch {}
        }
        if (matchedReport.data && typeof matchedReport.data === 'object') {
          parsed = { ...parsed, ...matchedReport.data }
        }
        const savedDoctorName = String(
          parsed.consultantDoctor || matchedVisit?.consultant_doctor || ''
        ).trim()
        const savedDoctorRole = String(
          parsed.consultantDoctorRole || 'Consultant Doctor'
        ).trim()
        setConsultantInfo({
          name: savedDoctorName || (!isFrontDeskViewer ? currentUser?.name : '') || 'Consultant Doctor',
          role: savedDoctorRole || (!isFrontDeskViewer ? currentUser?.roleLabel || currentUser?.role : '') || 'Consultant Doctor',
        })
        setForm({
          chiefComplaints: parsed.chiefComplaints || '',
          historyOfPresentIllness: parsed.historyOfPresentIllness || '',
          clinicalFindings: parsed.clinicalFindings || '',
          diagnosis: parsed.diagnosis || matchedReport.diagnosis || '',
          prescription: parsed.prescription || '',
          adviceAndFollowUp: parsed.adviceAndFollowUp || '',
          doctorNotes: parsed.doctorNotes || '',
        })
        setIsFinalized(
          Boolean(
            matchedReport.is_finalized ||
            parsed.isFinalized ||
            String(matchedReport.status || '').toLowerCase() === 'completed' ||
            String(matchedReport.status || '').toLowerCase() === 'report finalized'
          )
        )
      }
    } finally {
      setLoading(false)
    }
  }, [patientId, visitId])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    if (!loading && autoPrint && patient) {
      const timer = window.setTimeout(() => {
        window.print()
      }, 250)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [loading, autoPrint, patient])

  const updateField = (key, value) => {
    if (isReadOnly) return
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const hasAnyContent = Object.values(form).some((v) => String(v || '').trim().length > 0)

  const handleSave = async (finalize = false) => {
    if (saving || isFinalized) return false
    if (finalize && !hasAnyContent) {
      const msg = 'Please enter consultation details before finalizing the consultation report.'
      setFinalizeError(msg)
      showToast('error', msg)
      return false
    }
    setSaving(true)
    if (finalize) setIsFinalizing(true)
    setFinalizeError('')
    try {
      const status = finalize ? 'Report finalized' : 'Report in progress'
      const payload = {
        patient_id: Number(patientId) || patientId,
        visit_id: visitId ? Number(visitId) || visitId : null,
        scan_type: 'Doctor Consultation',
        report_title: 'Doctor Consultation Report',
        status,
        diagnosis: form.diagnosis || '',
        conclusion: form.diagnosis || '',
        is_finalized: finalize ? 1 : 0,
        findings: JSON.stringify({
          ...form,
          visitId: visitId ? Number(visitId) || visitId : null,
          isFinalized: finalize,
          finalized: finalize,
          consultantDoctor: !isFrontDeskViewer
            ? currentUser?.name || consultantInfo.name || visit?.consultant_doctor || 'Consultant Doctor'
            : consultantInfo.name || visit?.consultant_doctor || 'Consultant Doctor',
          consultantDoctorRole: !isFrontDeskViewer
            ? currentUser?.roleLabel || currentUser?.role || consultantInfo.role || 'Consultant Doctor'
            : consultantInfo.role || 'Consultant Doctor',
          updatedAt: new Date().toISOString(),
        }),
      }
      if (existingReportId) {
        await workspaceService.updateReport(existingReportId, payload)
      } else {
        const res = await workspaceService.createReport(payload)
        if (res?.data?.id) setExistingReportId(res.data.id)
      }
      if (visitId && patientId) {
        await patientService
          .updateVisit(patientId, visitId, {
            appointment_status: finalize ? 'Report finalized' : 'Consultation In Progress',
          })
          .catch(() => {})
      }
      if (finalize) {
        setIsFinalized(true)
        setFinalizeModalOpen(false)
      }
      window.dispatchEvent(new Event('echoai_scans_updated'))
      window.dispatchEvent(new Event('echoai_visits_updated'))
      window.dispatchEvent(new Event('echoai_reports_updated'))
      showToast('success', finalize ? 'Consultation report finalized.' : 'Consultation report saved.')
      if (finalize) {
        window.setTimeout(() => navigate('/reports'), 600)
      }
      return true
    } catch (err) {
      const msg = err?.response?.data?.detail || 'Could not save consultation report.'
      if (finalize) setFinalizeError(msg)
      showToast('error', msg)
      return false
    } finally {
      setSaving(false)
      if (finalize) setIsFinalizing(false)
    }
  }

  const fullName = patient
    ? [patient.salutation, patient.first_name, patient.middle_name, patient.last_name]
        .filter(Boolean)
        .join(' ')
        .trim()
    : 'Patient'

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm text-slate-500">
        Loading consultation report…
      </div>
    )
  }

  return (
    <div className="w-full space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition cursor-pointer"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Stethoscope className="h-4 w-4 text-[#0b7a53]" />
              <span>Doctor Consultation Report</span>
            </h1>
            <p className="text-xs text-slate-500">
              {fullName} {patient?.patient_id ? `· ${patient.patient_id}` : ''}
              {patient ? ` · ${formatPatientAge(patient) || '—'} · ${patient.gender || '—'}` : ''}
              {visit?.visit_date ? ` · ${formatISTDateTime(visit.visit_date)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isFinalized ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Consultation Completed &amp; Finalized
            </span>
          ) : hasAnyContent ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 border border-blue-200">
              Consultation In Progress
            </span>
          ) : null}
          <button
            type="button"
            disabled={!isFinalized || !hasAnyContent}
            onClick={() => {
              if (!isFinalized || !hasAnyContent) return
              window.print()
            }}
            title={
              !hasAnyContent
                ? 'Save consultation details before printing'
                : !isFinalized
                  ? 'Finalize consultation report before printing'
                  : 'Print finalized consultation report'
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print</span>
          </button>
          {!isFinalized && !isFrontDeskViewer && (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0b7a53] bg-white px-3.5 py-2 text-xs font-semibold text-[#0b7a53] hover:bg-[#e9f3f0] transition cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving && !isFinalizing ? 'Saving…' : 'Save Draft'}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (!hasAnyContent) {
                    const msg = 'Please enter at least one consultation detail (e.g. Chief Complaints, Clinical Findings, or Diagnosis) before finalizing.'
                    setFinalizeError(msg)
                    showToast('error', msg)
                    return
                  }
                  setFinalizeError('')
                  setFinalizeModalOpen(true)
                }}
                title="Finalize consultation report"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b7a53] hover:bg-[#096444] px-4 py-2 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Finalize Report</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Screen-only Editor Card */}
      <div className="print:hidden rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            { key: 'chiefComplaints', label: 'Chief Complaints', placeholder: 'Enter patient chief complaints…' },
            { key: 'historyOfPresentIllness', label: 'History of Present Illness', placeholder: 'Enter relevant medical history…' },
            { key: 'clinicalFindings', label: 'Clinical Examination & Findings', placeholder: 'Vitals, auscultation, physical examination…' },
            { key: 'diagnosis', label: 'Diagnosis / Assessment', placeholder: 'Primary & differential diagnosis…' },
          ].map((field) => (
            <div key={field.key} className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <FileText className="h-3.5 w-3.5 text-[#0b7a53]" />
                <span>{field.label}</span>
              </label>
              <textarea
                rows={4}
                disabled={isReadOnly}
                readOnly={isReadOnly}
                value={form[field.key]}
                onChange={(e) => updateField(field.key, e.target.value)}
                placeholder={field.placeholder}
                className={`w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs leading-relaxed outline-none transition resize-y ${
                  isReadOnly
                    ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                    : 'bg-white text-slate-900 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
                }`}
              />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            { key: 'prescription', label: 'Prescription / Treatment Plan', placeholder: 'Medications, dosage, duration…' },
            { key: 'adviceAndFollowUp', label: 'Advice & Follow-up', placeholder: 'Lifestyle advice, tests, next follow-up date…' },
          ].map((field) => (
            <div key={field.key} className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">{field.label}</label>
              <textarea
                rows={4}
                disabled={isReadOnly}
                readOnly={isReadOnly}
                value={form[field.key]}
                onChange={(e) => updateField(field.key, e.target.value)}
                placeholder={field.placeholder}
                className={`w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs leading-relaxed outline-none transition resize-y ${
                  isReadOnly
                    ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                    : 'bg-white text-slate-900 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
                }`}
              />
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-700">Additional Consultation Notes</label>
          <textarea
            rows={3}
            disabled={isReadOnly}
            readOnly={isReadOnly}
            value={form.doctorNotes}
            onChange={(e) => updateField('doctorNotes', e.target.value)}
            placeholder="Any additional remarks or doctor notes…"
            className={`w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs leading-relaxed outline-none transition resize-y ${
              isReadOnly
                ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                : 'bg-white text-slate-900 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
            }`}
          />
        </div>

        <div className="flex justify-end pt-4 border-t border-slate-100">
          <div className="text-right text-xs text-slate-600">
            <p className="font-bold text-slate-900">{consultantInfo.name || 'Consultant Doctor'}</p>
            <p className="text-[11px] text-slate-500">{consultantInfo.role || 'Consultant Doctor'}</p>
          </div>
        </div>
      </div>

      {/* Print-Only Professional Medical Consultation Template (Single A4 Sheet with proper margins) */}
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          body * { visibility: hidden !important; }
          #consultation-print-sheet,
          #consultation-print-sheet * { visibility: visible !important; }
          #consultation-print-sheet {
            position: fixed !important;
            inset: 0 !important;
            width: 100% !important;
            box-sizing: border-box !important;
            background: #ffffff !important;
            padding: 12mm 15mm !important;
            margin: 0 !important;
            z-index: 99999 !important;
          }
        }
      `}</style>
      <div id="consultation-print-sheet" className="hidden print:block text-slate-900 bg-white">
        {/* Letterhead */}
        <div className="flex items-start justify-between border-b-2 border-[#0b7a53] pb-3.5 mb-5">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-[#0b7a53]">EchoAI Cardiology Clinic</h1>
            <p className="text-[11px] text-slate-500 mt-0.5">Echocardiography &amp; Clinical Consultation Report</p>
          </div>
          <div className="text-right text-[11px] text-slate-600">
            <p className="font-bold text-slate-900 uppercase tracking-wider">Doctor Consultation</p>
            <p className="mt-0.5">Date: {visit?.visit_date ? formatISTDateTime(visit.visit_date) : formatISTDateTime(new Date())}</p>
            {isFinalized && <p className="font-semibold text-emerald-700 mt-0.5">Finalized Report</p>}
          </div>
        </div>

        {/* Patient Identification Grid */}
        <div className="grid grid-cols-2 gap-x-8 gap-y-1.5 rounded-lg border border-slate-300 bg-slate-50/70 px-4 py-3 mb-5 text-xs">
          <div className="flex gap-2">
            <span className="w-28 text-slate-500 font-medium">Patient Name:</span>
            <span className="font-bold text-slate-900 uppercase">{fullName}</span>
          </div>
          <div className="flex gap-2">
            <span className="w-28 text-slate-500 font-medium">Patient ID:</span>
            <span className="font-bold text-slate-900">{patient?.patient_id || '#'}</span>
          </div>
          <div className="flex gap-2">
            <span className="w-28 text-slate-500 font-medium">Age / Gender:</span>
            <span className="font-semibold text-slate-800">{formatPatientAge(patient) || '—'} / {patient?.gender || '—'}</span>
          </div>
          <div className="flex gap-2">
            <span className="w-28 text-slate-500 font-medium">Contact:</span>
            <span className="font-semibold text-slate-800">{patient?.mobile || patient?.phone1 || '—'}</span>
          </div>
          <div className="flex gap-2">
            <span className="w-28 text-slate-500 font-medium">Consultant:</span>
            <span className="font-semibold text-slate-800">{consultantInfo.name || 'Consultant Doctor'}</span>
          </div>
          <div className="flex gap-2">
            <span className="w-28 text-slate-500 font-medium">Consultation #:</span>
            <span className="font-semibold text-slate-800">{patientVisitNumber}</span>
          </div>
        </div>

        {/* Clinical Report Body */}
        <div className="space-y-3.5 text-xs">
          {[
            { label: 'Chief Complaints', value: form.chiefComplaints },
            { label: 'History of Present Illness', value: form.historyOfPresentIllness },
            { label: 'Clinical Examination & Findings', value: form.clinicalFindings },
            { label: 'Diagnosis / Assessment', value: form.diagnosis, highlight: true },
            { label: 'Prescription / Treatment Plan (Rx)', value: form.prescription, rx: true },
            { label: 'Advice & Follow-up', value: form.adviceAndFollowUp },
            { label: 'Additional Consultation Notes', value: form.doctorNotes },
          ]
            .filter((sec) => String(sec.value || '').trim().length > 0)
            .map((sec) => (
              <div
                key={sec.label}
                className={`rounded-md border px-4 py-2.5 ${
                  sec.highlight
                    ? 'border-[#0b7a53]/40 bg-emerald-50/40'
                    : sec.rx
                      ? 'border-slate-300 bg-slate-50/40'
                      : 'border-slate-200'
                }`}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#0b7a53] mb-1">
                  {sec.label}
                </div>
                <div className="text-xs text-slate-900 leading-relaxed whitespace-pre-line">
                  {String(sec.value).trim()}
                </div>
              </div>
            ))}
        </div>

        {/* Signature Footer */}
        <div className="mt-10 flex items-end justify-between border-t border-slate-300 pt-4 text-[11px] text-slate-500">
          <div>
            <p>Generated via EchoAI Clinical Reporting Platform</p>
            <p className="mt-0.5">Printed on {formatISTDateTime(new Date())}</p>
          </div>
          <div className="text-right">
            <div className="h-8" />
            <p className="border-t border-slate-400 pt-1 px-4 font-bold text-slate-900 text-xs">
              {consultantInfo.name || 'Consultant Doctor'}
            </p>
            <p className="text-[10px] text-slate-500">{consultantInfo.role || 'Consultant Doctor'}</p>
          </div>
        </div>
      </div>

      {finalizeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finalize-consultation-report-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                  <Lock className="h-5 w-5" />
                </div>
                <h3 id="finalize-consultation-report-title" className="text-base font-bold text-slate-900">
                  Finalize Consultation Report
                </h3>
              </div>
              <button
                type="button"
                disabled={isFinalizing}
                onClick={() => setFinalizeModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Are you sure you want to finalize this consultation report? Once finalized, this report will become permanently read-only. You will no longer be able to edit any consultation details.
            </p>
            {finalizeError && (
              <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {finalizeError}
              </div>
            )}
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isFinalizing}
                onClick={() => setFinalizeModalOpen(false)}
                className="secondary-button"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isFinalizing}
                onClick={() => handleSave(true)}
                className="primary-button disabled:opacity-50"
              >
                {isFinalizing ? 'Finalizing…' : 'Confirm Finalization'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg ${
            toast.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  )
}
