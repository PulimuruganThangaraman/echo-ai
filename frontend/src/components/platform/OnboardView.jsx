import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Baby, Building2, Check, ChevronDown, CircleDot, HeartPulse, Layers, Mail, MapPin, Plus, Stethoscope, UserCog } from 'lucide-react'
import * as session from '../../api/session'
import { usePlatform } from './context'
import { Alert, Button, Field, PageHeader, Segmented, cx, focusRing, inputCls, useToast } from './ui'
import { isHospitalId } from './statusActions'
import { money } from './format'

const MODULES = [
  { name: 'Adult Echo', icon: HeartPulse, text: 'Transthoracic adult studies' },
  { name: 'Fetal Echo', icon: Baby, text: 'Fetal cardiac assessment' },
  { name: 'Pediatric Echo', icon: Stethoscope, text: 'Paediatric congenital studies' },
]

const EMPTY_FORM = {
  name: '',
  hospital_code: '',
  hospital_type: '',
  contact_person: '',
  primary_email: '',
  primary_mobile: '',
  address_line: '',
  city: '',
  district: '',
  state: '',
  postal_code: '',
  branch_name: '',
  legal_name: '',
  registration_number: '',
  gst_number: '',
  website: '',
  admin_name: '',
  admin_email: '',
  admin_mobile: '',
  plan_code: 'free_trial',
  billing_cycle: 'monthly',
  enabled_modules: MODULES.map((m) => m.name),
}

function Section({ step, icon: Icon, title, description, children }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(16,42,67,0.04)]">
      <header className="flex items-start gap-3.5 border-b border-slate-100 px-5 py-4 sm:px-6">
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E8F6F4] text-[#0D9488] ring-1 ring-inset ring-[#0D9488]/10">
          <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
          <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#102A43] text-[9px] font-bold text-white">{step}</span>
        </span>
        <div>
          <h2 className="text-[15px] font-semibold text-[#102A43]">{title}</h2>
          {description && <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{description}</p>}
        </div>
      </header>
      <div className="px-5 py-5 sm:px-6">{children}</div>
    </section>
  )
}

function priceText(plan, cycle) {
  if (!plan) return ''
  if (plan.code === 'custom') return 'Custom pricing'
  const price = cycle === 'yearly' ? plan.yearly_price : plan.monthly_price
  return Number(price) > 0 ? `${money(price)} / ${cycle === 'yearly' ? 'year' : 'month'}` : 'Free'
}

export default function OnboardView() {
  const navigate = useNavigate()
  const notify = useToast()
  const { api, can, reloadDashboard } = usePlatform()
  const [form, setForm] = useState(EMPTY_FORM)
  const [plans, setPlans] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moreOpen, setMoreOpen] = useState(false)
  // One key per form, so a double submit cannot create the hospital twice.
  const onboardingKey = useMemo(() => crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`, [])

  useEffect(() => {
    if (!can('platform.plans.view')) return undefined
    let alive = true
    api
      .get('/platform/plans')
      .then((res) => alive && setPlans(res.data.data.filter((p) => p.is_active)))
      .catch(() => alive && setPlans([]))
    return () => {
      alive = false
    }
  }, [api, can])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const toggleModule = (m) =>
    setForm((f) => ({
      ...f,
      enabled_modules: f.enabled_modules.includes(m) ? f.enabled_modules.filter((x) => x !== m) : [...f.enabled_modules, m],
    }))

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (form.name.trim().length < 2 || form.admin_name.trim().length < 2) {
      setError('Hospital name and administrator name need at least 2 characters.')
      return
    }
    if (!form.enabled_modules.length) {
      setError('Enable at least one scan module.')
      return
    }
    setBusy(true)
    const payload = Object.fromEntries(
      Object.entries(form)
        .map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])
        .filter(([, v]) => v !== ''),
    )
    try {
      const res = await api.post('/platform/tenants', { ...payload, onboarding_key: onboardingKey })
      const out = res.data.data
      notify(
        out.created
          ? `Hospital created (${out.hospital_code}). An invitation was emailed to ${payload.admin_email}.`
          : `This hospital was already created (${out.hospital_code}); nothing was duplicated.`,
        { duration: 12000 },
      )
      reloadDashboard()
      // Open the new hospital's panel: it shows the invitation status and the
      // tenant ID (needed, for example, to import legacy data into it).
      navigate(isHospitalId(out.tenant_id) ? `/platform/hospitals?hospital=${out.tenant_id}` : '/platform/hospitals')
    } catch (err) {
      setError(session.errorMessage(err, 'Could not create the hospital.'))
      setBusy(false)
    }
  }

  const field = (key, text, props = {}, extra = {}) => (
    <Field key={key} label={text} required={props.required} hint={extra.hint} className={extra.className}>
      <input className={inputCls} value={form[key]} onChange={set(key)} {...props} />
    </Field>
  )

  const planOptions = plans.length ? plans : [{ code: 'free_trial', name: 'Free trial', monthly_price: '0', yearly_price: '0' }]
  const plan = planOptions.find((p) => p.code === form.plan_code)
  const location = [form.city, form.state].map((s) => s.trim()).filter(Boolean).join(', ')
  const checklist = [
    ['Hospital name', form.name.trim().length >= 2],
    ['Administrator name', form.admin_name.trim().length >= 2],
    ['Administrator email', Boolean(form.admin_email.trim())],
    ['At least one module', form.enabled_modules.length > 0],
  ]

  return (
    <>
      <PageHeader
        title="Onboard a hospital"
        description="Create a hospital workspace with its main branch, and invite its administrator to finish the setup."
      />
      <form onSubmit={submit} noValidate className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <Section step={1} icon={Building2} title="Hospital" description="How the hospital appears across EchoAI and on its reports.">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {field('name', 'Hospital name', { required: true, minLength: 2, maxLength: 200, placeholder: 'e.g. Shanthi Echo Centre' })}
              {field('hospital_code', 'Hospital code (optional)', { maxLength: 30 }, { hint: 'Leave blank to generate one.' })}
              {field('hospital_type', 'Type (e.g. Echo centre)', { maxLength: 80 })}
              {field('contact_person', 'Contact person', { maxLength: 120 })}
              {field('primary_email', 'Hospital email', { type: 'email', maxLength: 254 })}
              {field('primary_mobile', 'Hospital mobile', { maxLength: 20, inputMode: 'tel' })}
            </div>
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              className={cx('mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-xs font-semibold text-[#0B6E66] hover:text-[#08544E]', focusRing)}
            >
              <ChevronDown className={cx('h-4 w-4 transition', moreOpen && 'rotate-180')} aria-hidden="true" />
              Legal and tax details (optional)
            </button>
            {moreOpen && (
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                {field('legal_name', 'Legal name', { maxLength: 200 })}
                {field('registration_number', 'Registration number', { maxLength: 80 })}
                {field('gst_number', 'GST number', { maxLength: 20 })}
                {field('website', 'Website', { maxLength: 200, placeholder: 'https://' })}
              </div>
            )}
          </Section>

          <Section step={2} icon={MapPin} title="Location and main branch" description="The first branch is created with the workspace.">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {field('address_line', 'Address', { maxLength: 300 }, { className: 'md:col-span-2' })}
              {field('city', 'City', { maxLength: 80 })}
              {field('district', 'District', { maxLength: 80 })}
              {field('state', 'State', { maxLength: 80 })}
              {field('postal_code', 'PIN code', { maxLength: 12, inputMode: 'numeric' })}
              {field('branch_name', 'Main branch name', { maxLength: 120 }, { hint: `Defaults to “${form.name.trim() || 'Hospital name'} - Main”.` })}
            </div>
          </Section>

          <Section step={3} icon={UserCog} title="Hospital administrator" description="The person who manages this hospital's staff, branches and settings.">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {field('admin_name', 'Full name', { required: true, minLength: 2, maxLength: 120 })}
              {field('admin_email', 'Email', { type: 'email', required: true, maxLength: 254 })}
              {field('admin_mobile', 'Mobile', { maxLength: 20, inputMode: 'tel' })}
            </div>
            <p className="mt-4 flex items-start gap-2 rounded-xl bg-[#F4FAF9] px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]" aria-hidden="true" />
              The administrator receives an email link to set their own password. No password is created here.
            </p>
          </Section>

          <Section step={4} icon={Layers} title="Plan and modules" description="Plans can be changed later from the hospital's subscription.">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-slate-700">Plan</span>
              <Segmented
                label="Billing cycle"
                value={form.billing_cycle}
                onChange={(v) => setForm((f) => ({ ...f, billing_cycle: v }))}
                options={[
                  { value: 'monthly', label: 'Monthly' },
                  { value: 'yearly', label: 'Yearly' },
                ]}
              />
            </div>
            <fieldset className="mt-3">
              <legend className="sr-only">Plan</legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                {planOptions.map((p) => {
                  const selected = form.plan_code === p.code
                  return (
                    <label
                      key={p.code}
                      className={cx(
                        'relative flex cursor-pointer flex-col rounded-xl border p-4 transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#0D9488]',
                        selected ? 'border-[#0D9488] bg-[#F0FAF9] ring-2 ring-[#0D9488]/15' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/60',
                      )}
                    >
                      <input
                        type="radio"
                        name="plan_code"
                        value={p.code}
                        checked={selected}
                        onChange={() => setForm((f) => ({ ...f, plan_code: p.code }))}
                        className="sr-only"
                      />
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#102A43]">{p.name}</span>
                        <span
                          className={cx(
                            'flex h-5 w-5 items-center justify-center rounded-full border',
                            selected ? 'border-[#0D9488] bg-[#0D9488] text-white' : 'border-slate-300 bg-white',
                          )}
                          aria-hidden="true"
                        >
                          {selected && <Check className="h-3 w-3" strokeWidth={3} />}
                        </span>
                      </span>
                      <span className="mt-1 text-[13px] font-medium text-slate-700">{priceText(p, form.billing_cycle)}</span>
                      {p.trial_days ? <span className="mt-0.5 text-xs text-slate-600">{p.trial_days}-day trial</span> : null}
                      {p.description && <span className="mt-2 text-xs leading-relaxed text-slate-600">{p.description}</span>}
                    </label>
                  )
                })}
              </div>
            </fieldset>

            <fieldset className="mt-6">
              <legend className="text-[13px] font-medium text-slate-700">
                Scan modules<span className="sr-only"> (choose at least one)</span>
              </legend>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {MODULES.map((m) => {
                  const on = form.enabled_modules.includes(m.name)
                  const Icon = m.icon
                  return (
                    <label
                      key={m.name}
                      className={cx(
                        'flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#0D9488]',
                        on ? 'border-[#0D9488]/50 bg-[#F0FAF9]' : 'border-slate-200 hover:bg-slate-50/60',
                      )}
                    >
                      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#0D9488]" checked={on} onChange={() => toggleModule(m.name)} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#102A43]">
                          <Icon className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                          {m.name}
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-600">{m.text}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          </Section>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-24">
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(16,42,67,0.04)]">
            <div className="bg-gradient-to-br from-[#12324A] to-[#0B2133] px-5 py-4 text-white">
              <p className="text-[11px] font-semibold tracking-[0.12em] text-[#5EEAD4] uppercase">New workspace</p>
              <p className="mt-1 truncate text-lg font-semibold">{form.name.trim() || 'Hospital name'}</p>
              <p className="truncate text-xs text-slate-300">{location || 'Location not set'}</p>
            </div>
            <dl className="space-y-3 px-5 py-4 text-[13px]">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Administrator</dt>
                <dd className="truncate text-right font-medium text-[#102A43]">{form.admin_email.trim() || '—'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Plan</dt>
                <dd className="text-right font-medium text-[#102A43]">
                  {plan?.name || form.plan_code}
                  <span className="block text-xs font-normal text-slate-500">{priceText(plan, form.billing_cycle)}</span>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Modules</dt>
                <dd className="text-right font-medium text-[#102A43]">{form.enabled_modules.length ? form.enabled_modules.join(', ') : 'None'}</dd>
              </div>
            </dl>
            <ul className="space-y-2 border-t border-slate-100 px-5 py-4">
              {checklist.map(([text, ok]) => (
                <li key={text} className={cx('flex items-center gap-2 text-xs', ok ? 'text-slate-700' : 'text-slate-500')}>
                  {ok ? <Check className="h-3.5 w-3.5 text-emerald-600" strokeWidth={3} aria-hidden="true" /> : <CircleDot className="h-3.5 w-3.5" aria-hidden="true" />}
                  {text}
                  <span className="sr-only">{ok ? ' (done)' : ' (to do)'}</span>
                </li>
              ))}
            </ul>
            <div className="space-y-3 border-t border-slate-100 px-5 py-4">
              {error && (
                <p role="alert" className="rounded-xl border border-[#F47770]/40 bg-[#FFF5F4] px-3.5 py-2.5 text-xs leading-relaxed font-medium text-[#9F2F29]">
                  {error}
                </p>
              )}
              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                icon={Plus}
                loading={busy}
                disabled={!form.name || !form.admin_name || !form.admin_email}
              >
                Create hospital workspace
              </Button>
              <Button className="w-full" variant="ghost" onClick={() => navigate('/platform/hospitals')} disabled={busy}>
                Cancel
              </Button>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4">
            <p className="text-[13px] font-semibold text-[#102A43]">What happens next</p>
            <ol className="mt-3 space-y-3">
              {[
                'The workspace and its main branch are created.',
                'The administrator gets an email invitation to set a password.',
                'Once they accept, they add doctors and staff and start scanning.',
              ].map((text, i) => (
                <li key={text} className="flex gap-3 text-xs leading-relaxed text-slate-600">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E8F6F4] text-[10px] font-bold text-[#0B6E66]">{i + 1}</span>
                  {text}
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </form>
    </>
  )
}
