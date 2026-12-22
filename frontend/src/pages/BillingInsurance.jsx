import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, Receipt, Save, Users } from 'lucide-react'
import { patientService } from '../api/patientService'
import { getCurrentUser } from '../api/authService'
import SearchableSelect from '../components/SearchableSelect'
import BillingInsuranceFields, { validateBillingInsurance } from '../components/BillingInsuranceFields'
import { formatISTDateTime } from '../utils/dateTime'
import { resolvePatientDisplayId } from '../utils/patientId'

const EMPTY_FORM = {
  total_fee: '',
  final_fee: '',
  payment_method: 'Cash',
  invoice_number: '',
  insurance_provider: '',
  policy_number: '',
  policy_start_date: '',
  policy_expiry_date: '',
}

export default function BillingInsurance() {
  const [currentUser] = useState(getCurrentUser)
  const [patients, setPatients] = useState([])
  const [visits, setVisits] = useState([])
  const [selectedPatientId, setSelectedPatientId] = useState('')
  const [selectedVisitId, setSelectedVisitId] = useState('')
  const [form, setForm] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  const loadData = async () => {
    try {
      const [pRes, vRes] = await Promise.all([
        patientService.getPatients(),
        patientService.getAllVisits().catch(() => ({ data: [] })),
      ])
      setPatients(pRes?.data || [])
      setVisits(vRes?.data || [])
    } catch {
      setPatients([])
      setVisits([])
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const patientOptions = useMemo(() => {
    return patients.map((p) => ({
      value: p.id,
      label: `${resolvePatientDisplayId(p)} — ${p.salutation || ''} ${p.first_name || ''} ${p.last_name || ''}`.trim(),
      phone: p.mobile || p.phone1 || '',
    }))
  }, [patients])

  const selectedPatient = useMemo(
    () => patients.find((p) => String(p.id) === String(selectedPatientId)) || null,
    [patients, selectedPatientId]
  )

  const patientVisits = useMemo(() => {
    if (!selectedPatientId) return []
    return visits.filter((v) => String(v.patient_id) === String(selectedPatientId))
  }, [visits, selectedPatientId])

  useEffect(() => {
    if (!selectedPatient) {
      setSelectedVisitId('')
      setForm(EMPTY_FORM)
      return
    }
    const latestVisit = patientVisits[0] || null
    setSelectedVisitId(latestVisit ? String(latestVisit.id) : '')
    setForm({
      total_fee: latestVisit?.total_fee ?? '',
      final_fee: latestVisit?.final_fee ?? '',
      payment_method: latestVisit?.payment_method || 'Cash',
      invoice_number: latestVisit?.invoice_number || '',
      insurance_provider: selectedPatient.insurance_provider || '',
      policy_number: selectedPatient.policy_number || '',
      policy_start_date: selectedPatient.policy_start_date || '',
      policy_expiry_date: selectedPatient.policy_expiry_date || '',
    })
    setErrors({})
    setStatusMsg('')
    setErrorMsg('')
  }, [selectedPatientId])

  const handleVisitChange = (visitId) => {
    setSelectedVisitId(visitId)
    const matched = patientVisits.find((v) => String(v.id) === String(visitId))
    if (matched) {
      setForm((prev) => ({
        ...prev,
        total_fee: matched.total_fee ?? '',
        final_fee: matched.final_fee ?? '',
        payment_method: matched.payment_method || 'Cash',
        invoice_number: matched.invoice_number || '',
      }))
    }
  }

  const updateField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setStatusMsg('')
    setErrorMsg('')

    if (!selectedPatient) {
      setErrorMsg('Please select a patient first.')
      return
    }

    const nextErrors = validateBillingInsurance(form)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setSaving(true)
    try {
      const policyValidityStr =
        form.policy_start_date && form.policy_expiry_date
          ? `${form.policy_start_date} to ${form.policy_expiry_date}`
          : form.policy_start_date || form.policy_expiry_date || ''

      await patientService.updatePatient(selectedPatient.id, {
        ...selectedPatient,
        insurance_provider: form.insurance_provider.trim(),
        policy_number: form.policy_number.trim(),
        policy_start_date: form.policy_start_date,
        policy_expiry_date: form.policy_expiry_date,
        policy_validity: policyValidityStr,
        role: currentUser?.role,
        performed_by: currentUser?.name,
      })

      if (selectedVisitId) {
        const matchedVisit = patientVisits.find((v) => String(v.id) === String(selectedVisitId))
        if (matchedVisit) {
          await patientService.updateVisit(selectedPatient.id, matchedVisit.id, {
            ...matchedVisit,
            total_fee: form.total_fee !== '' ? Number(form.total_fee) : null,
            final_fee: form.final_fee !== '' ? Number(form.final_fee) : null,
            payment_method: form.payment_method,
            invoice_number: form.invoice_number.trim(),
          })
        }
      }

      await loadData()
      setStatusMsg('Billing & Insurance details saved successfully.')
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || err?.message || 'Unable to save Billing & Insurance details.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="w-full">
      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] w-full overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e9f3f0] text-[#1f6b58] border border-[#d4e5df]">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Billing &amp; Insurance</h1>
              <p className="text-xs text-slate-500">
                Manage patient billing fees, payment methods, invoices, and insurance coverage.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-5">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {statusMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{statusMsg}</span>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Users className="h-3.5 w-3.5 text-[#1f6b58]" />
                  <span>Select Patient</span>
                </label>
                <SearchableSelect
                  options={patientOptions}
                  value={selectedPatientId}
                  onChange={(val) => setSelectedPatientId(val ? String(val) : '')}
                  placeholder="Search by Patient ID, name, or phone..."
                  searchPlaceholder="Type patient name, ID, or phone..."
                />
              </div>

              {selectedPatient && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Appointment / Visit Record
                  </label>
                  <select
                    value={selectedVisitId}
                    onChange={(e) => handleVisitChange(e.target.value)}
                    disabled={patientVisits.length === 0}
                    className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    {patientVisits.length === 0 ? (
                      <option value="">No visits recorded (Insurance only)</option>
                    ) : (
                      patientVisits.map((v) => (
                        <option key={v.id} value={v.id}>
                          S.No {v.s_no ?? v.id} — {v.scan_type || v.visit_type || 'Visit'} ({formatISTDateTime(v.visit_date)})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}
            </div>
          </div>

          <BillingInsuranceFields form={form} errors={errors} updateField={updateField} />

          <div className="flex items-center justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={saving || !selectedPatient}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b7a53] hover:bg-[#096444] disabled:opacity-50 px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving…' : 'Save Billing & Insurance'}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
