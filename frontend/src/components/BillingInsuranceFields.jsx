import { FileText, HeartPulse } from 'lucide-react'
import CustomSelect from './CustomSelect'
import CustomDatePicker from './CustomDatePicker'

export const PAYMENT_METHODS = ['Cash', 'Card', 'UPI', 'Bank Transfer', 'Insurance']

export function validateBillingInsurance(form) {
  const nextErrors = {}
  if (form.total_fee !== '' && form.total_fee !== null && Number(form.total_fee) < 0) {
    nextErrors.total_fee = 'Fee cannot be negative'
  }
  if (form.final_fee !== '' && form.final_fee !== null && Number(form.final_fee) < 0) {
    nextErrors.final_fee = 'Fee cannot be negative'
  }
  return nextErrors
}

const defaultInputClass = (error) =>
  `w-full h-9 px-3 text-xs bg-white border rounded-lg outline-none transition ${
    error
      ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-100'
      : 'border-slate-200 focus:border-[#0b7a53] focus:ring-2 focus:ring-emerald-100'
  }`

function SectionHeader({ icon: Icon, title }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-[#eaf5f0] px-3.5 py-2 text-xs font-bold text-slate-900">
      <Icon className="h-4 w-4 text-[#1f6b58] shrink-0" />
      <span>{title}</span>
    </div>
  )
}

function FormField({ label, error = '', children }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-700 mb-1">{label}</label>
      {children}
      {error && <p className="mt-1 text-[11px] font-medium text-red-600">{error}</p>}
    </div>
  )
}

/**
 * Shared Billing & Insurance form fields reused by both BookAppointmentModal and BillingInsurance page.
 */
export default function BillingInsuranceFields({
  form,
  errors = {},
  updateField,
  inputClass = defaultInputClass,
  showBilling = true,
  disabled = false,
}) {
  const fieldClass = (err) =>
    disabled
      ? 'w-full h-9 px-3 text-xs bg-slate-100 border border-slate-200 rounded-lg text-slate-600 outline-none cursor-not-allowed'
      : inputClass(err)

  return (
    <div className="space-y-4">
      {showBilling && (
        <>
          <SectionHeader icon={FileText} title="Billing Details" />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <FormField label="Total Fee (₹)" error={errors.total_fee}>
              <input
                type="number"
                min="0"
                step="1"
                placeholder="e.g. 5000"
                disabled={disabled}
                readOnly={disabled}
                tabIndex={disabled ? -1 : undefined}
                value={form.total_fee}
                onChange={(e) => {
                  const val = e.target.value
                  updateField('total_fee', val)
                  if (form.final_fee === '' || form.final_fee === form.total_fee) {
                    updateField('final_fee', val)
                  }
                }}
                className={fieldClass(errors.total_fee)}
              />
            </FormField>

            <FormField label="Final Fee (₹)" error={errors.final_fee}>
              <input
                type="number"
                min="0"
                step="1"
                placeholder="e.g. 4500"
                disabled={disabled}
                readOnly={disabled}
                tabIndex={disabled ? -1 : undefined}
                value={form.final_fee}
                onChange={(e) => updateField('final_fee', e.target.value)}
                className={fieldClass(errors.final_fee)}
              />
            </FormField>

            <FormField label="Payment Method">
              <CustomSelect
                disabled={disabled}
                value={form.payment_method}
                onChange={(e) => updateField('payment_method', e.target.value)}
                className={fieldClass()}
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </CustomSelect>
            </FormField>

            <FormField label="Consultant Invoice Number">
              <input
                type="text"
                placeholder="Auto-generated if left blank"
                disabled={disabled}
                readOnly={disabled}
                tabIndex={disabled ? -1 : undefined}
                value={form.invoice_number}
                onChange={(e) => updateField('invoice_number', e.target.value)}
                className={fieldClass()}
              />
            </FormField>
          </div>
        </>
      )}

      <SectionHeader icon={HeartPulse} title="Insurance Details" />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <FormField label="Insurance Provider">
          <input
            type="text"
            placeholder="e.g. Star Health, HDFC ERGO"
            disabled={disabled}
            readOnly={disabled}
            tabIndex={disabled ? -1 : undefined}
            value={form.insurance_provider}
            onChange={(e) => updateField('insurance_provider', e.target.value)}
            className={fieldClass()}
          />
        </FormField>

        <FormField label="Policy Number">
          <input
            type="text"
            placeholder="Enter policy number"
            disabled={disabled}
            readOnly={disabled}
            tabIndex={disabled ? -1 : undefined}
            value={form.policy_number}
            onChange={(e) => updateField('policy_number', e.target.value)}
            className={fieldClass()}
          />
        </FormField>

        <FormField label="Policy Start Date">
          <CustomDatePicker
            disabled={disabled}
            value={form.policy_start_date}
            onChange={(e) => updateField('policy_start_date', e.target.value)}
            className={fieldClass()}
          />
        </FormField>

        <FormField label="Policy Expiry Date">
          <CustomDatePicker
            disabled={disabled}
            value={form.policy_expiry_date}
            onChange={(e) => updateField('policy_expiry_date', e.target.value)}
            className={fieldClass()}
          />
        </FormField>
      </div>
    </div>
  )
}
