// Side panel with one hospital's details, usage counts, subscription and
// administrators. Counts only: no patient records are fetched or shown.
import { useEffect, useId, useRef, useState } from 'react'
import {
  Activity,
  Archive,
  CalendarClock,
  Check,
  Copy,
  CreditCard,
  GitBranch,
  HardDrive,
  Layers,
  Mail,
  Pencil,
  Send,
  ShieldCheck,
  Stethoscope,
  UserCog,
  Users,
  X,
} from 'lucide-react'
import * as session from '../../api/session'
import { usePlatform } from './context'
import { Alert, Button, Drawer, EmptyState, ErrorState, Field, HospitalAvatar, Segmented, Skeleton, StatusBadge, cx, focusRing, inputCls } from './ui'
import { bytes, initials, money, num, relative, shortDate, storageLimit } from './format'
import { READ_ONLY_SUBSCRIPTION, STATUS_ACTIONS, isHospitalId, statusActionFor } from './statusActions'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const EDIT_FIELDS = [
  ['name', 'Hospital name', { required: true, minLength: 2, maxLength: 200 }],
  ['legal_name', 'Legal name', { maxLength: 200 }],
  ['hospital_type', 'Type', { maxLength: 80 }],
  ['contact_person', 'Contact person', { maxLength: 120 }],
  ['primary_email', 'Hospital email', { type: 'email', maxLength: 254 }],
  ['primary_mobile', 'Hospital mobile', { maxLength: 20, inputMode: 'tel' }],
  ['alternate_mobile', 'Alternate mobile', { maxLength: 20, inputMode: 'tel' }],
  ['website', 'Website', { maxLength: 200 }],
  ['registration_number', 'Registration number', { maxLength: 80 }],
  ['gst_number', 'GST number', { maxLength: 20 }],
  ['address_line', 'Address', { maxLength: 300, wide: true }],
  ['city', 'City', { maxLength: 80 }],
  ['district', 'District', { maxLength: 80 }],
  ['state', 'State', { maxLength: 80 }],
  ['postal_code', 'PIN code', { maxLength: 12 }],
]

// Limits a Super Admin can set on a hospital. A blank (null) limit follows the
// hospital's current plan; the server checks the hospital's value first
// (backend app/modules/subscriptions/entitlements.py, _limit).
const LIMIT_FIELDS = [
  ['max_doctors', 'Doctors'],
  ['max_staff', 'Staff accounts'],
  ['max_branches', 'Branches'],
  ['max_monthly_scans', 'Scans per month'],
  ['max_storage_mb', 'Storage (MB)'],
]
const LIMIT_KEYS = LIMIT_FIELDS.map(([key]) => key)
const LIMIT_MAX = 10000000

const TABS = [
  ['overview', 'Overview'],
  ['subscription', 'Subscription'],
  ['people', 'People & branches'],
]

function isBlank(value) {
  return value === null || value === undefined || value === ''
}

function Panel({ title, icon: Icon, actions, children, className = '' }) {
  return (
    <section className={cx('rounded-2xl border border-slate-200/80 bg-white', className)}>
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <h3 className="flex items-center gap-2 text-[13px] font-semibold text-[#102A43]">
          {Icon && <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />}
          {title}
        </h3>
        {actions}
      </header>
      <div className="p-4">{children}</div>
    </section>
  )
}

function Mini({ icon: Icon, label, value }) {
  return (
    <div className="rounded-xl border border-slate-200/70 bg-white p-3">
      <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold text-[#102A43]">{value}</p>
    </div>
  )
}

// A value of 0 is a real value (a limit of zero), so only null, undefined and
// '' show as "not set".
function Facts({ items }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([label, value, wide]) => (
        <div key={label} className={cx('min-w-0', wide && 'sm:col-span-2')}>
          <dt className="text-[11px] font-medium text-slate-500">{label}</dt>
          <dd className="mt-0.5 text-[13px] break-words text-[#102A43]">
            {isBlank(value) ? (
              <>
                <span className="text-slate-500" aria-hidden="true">
                  —
                </span>
                <span className="sr-only">Not set</span>
              </>
            ) : (
              value
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function CopyValue({ value, label }) {
  const [state, setState] = useState('')
  useEffect(() => {
    if (!state) return undefined
    const timer = setTimeout(() => setState(''), 2500)
    return () => clearTimeout(timer)
  }, [state])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <code className="font-mono text-xs break-all text-[#102A43]">{value}</code>
      <button
        type="button"
        onClick={copy}
        className={cx('inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-[#0B6E66] hover:bg-[#F0FAF9]', focusRing)}
        aria-label={label}
      >
        {state === 'copied' ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
        {state === 'copied' ? 'Copied' : 'Copy'}
      </button>
      <span className="sr-only" role="status">
        {state === 'copied' ? 'Copied to the clipboard.' : ''}
      </span>
      {state === 'failed' && <span className="text-[11px] text-[#9F2F29]">Copy failed: select the ID and copy it.</span>}
    </span>
  )
}

function EditDetails({ data, onCancel, onSaved }) {
  const { api } = usePlatform()
  const [form, setForm] = useState(() => Object.fromEntries(EDIT_FIELDS.map(([k]) => [k, data[k] ?? ''])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const name = form.name.trim()
    if (name.length < 2) return setError('The hospital name needs at least 2 characters.')
    const email = form.primary_email.trim()
    if (email && !EMAIL.test(email)) return setError('Enter a valid hospital email address.')
    const changes = {}
    EDIT_FIELDS.forEach(([key]) => {
      const value = String(form[key] ?? '').trim()
      const next = key === 'name' ? value : value || null
      if ((data[key] ?? null) !== next && !(data[key] === '' && next === null)) changes[key] = next
    })
    if (!Object.keys(changes).length) return onCancel()
    setBusy(true)
    try {
      const res = await api.put(`/platform/tenants/${data.id}`, { changes })
      onSaved(res.data.data)
    } catch (err) {
      setError(session.errorMessage(err, 'Could not save the changes.'))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {EDIT_FIELDS.map(([key, text, { wide, required, ...props }]) => (
          <Field key={key} label={text} required={required} className={wide ? 'sm:col-span-2' : ''}>
            <input
              className={inputCls}
              value={form[key]}
              onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
              required={required}
              aria-required={required || undefined}
              autoFocus={key === 'name'}
              {...props}
            />
          </Field>
        ))}
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          Save changes
        </Button>
      </div>
    </form>
  )
}

function EditLimits({ data, onCancel, onSaved }) {
  const { api } = usePlatform()
  const [form, setForm] = useState(() => Object.fromEntries(LIMIT_KEYS.map((k) => [k, isBlank(data[k]) ? '' : String(data[k])])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const changes = {}
    for (const [key, text] of LIMIT_FIELDS) {
      const raw = String(form[key] ?? '').trim()
      if (raw && (!/^\d+$/.test(raw) || Number(raw) > LIMIT_MAX)) {
        setError(`${text}: enter a whole number from 0 to ${num(LIMIT_MAX)}, or leave it blank to follow the plan.`)
        return
      }
      const next = raw === '' ? null : Number(raw)
      if ((isBlank(data[key]) ? null : Number(data[key])) !== next) changes[key] = next
    }
    if (!Object.keys(changes).length) return onCancel()
    setBusy(true)
    try {
      const res = await api.put(`/platform/tenants/${data.id}`, { changes })
      onSaved(res.data.data)
    } catch (err) {
      setError(session.errorMessage(err, 'Could not save the limits.'))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {LIMIT_FIELDS.map(([key, text], i) => (
          <Field key={key} label={text}>
            <input
              className={inputCls}
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="Follows plan"
              value={form[key]}
              maxLength={9}
              autoFocus={i === 0}
              onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
            />
          </Field>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-slate-600">Leave a limit blank to follow the hospital&apos;s current plan. A limit of 0 allows none.</p>
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={() => setForm(Object.fromEntries(LIMIT_KEYS.map((k) => [k, ''])))} disabled={busy}>
          Clear all (follow the plan)
        </Button>
        <div className="flex gap-2">
          <Button onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={busy}>
            Save limits
          </Button>
        </div>
      </div>
    </form>
  )
}

function SubscriptionTab({ data, onUpdated }) {
  const { api, can } = usePlatform()
  const sub = data.subscription
  const canManage = can('platform.subscriptions.manage')
  const canUpdate = can('platform.tenants.update')
  const [plans, setPlans] = useState(null)
  const [planCode, setPlanCode] = useState(sub?.plan_code || '')
  const [cycle, setCycle] = useState(sub?.billing_cycle === 'yearly' ? 'yearly' : 'monthly')
  const [followPlan, setFollowPlan] = useState(null)
  const [days, setDays] = useState('14')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!canManage || !can('platform.plans.view')) return undefined
    let alive = true
    api
      .get('/platform/plans')
      .then((res) => alive && setPlans(res.data.data.filter((p) => p.is_active || p.code === sub?.plan_code)))
      .catch(() => alive && setPlans([]))
    return () => {
      alive = false
    }
  }, [api, can, canManage, sub?.plan_code])

  useEffect(() => {
    setPlanCode(sub?.plan_code || '')
    setCycle(sub?.billing_cycle === 'yearly' ? 'yearly' : 'monthly')
    setFollowPlan(null)
  }, [sub?.id, sub?.plan_code, sub?.billing_cycle])

  if (!sub) {
    return <EmptyState icon={CreditCard} title="No subscription" description="This hospital has no current subscription." />
  }

  // An expired, cancelled or suspended subscription can be renewed on the same
  // plan and cycle: the server starts a new active period for any plan_code.
  const renew = READ_ONLY_SUBSCRIPTION.includes(sub.status) && planCode === sub.plan_code && cycle === sub.billing_cycle
  const unchanged = planCode === sub.plan_code && cycle === sub.billing_cycle && !renew
  const chosen = plans?.find((p) => p.code === planCode)
  const currentPlan = plans?.find((p) => p.code === sub.plan_code)
  const daysNumber = Number(days)
  const daysValid = Number.isInteger(daysNumber) && daysNumber >= 1 && daysNumber <= 365

  // Hospitals get their plan's limits copied onto them at onboarding, and a
  // plan change does not touch them. Offer to clear them so they follow the
  // new plan; ticked by default only when they still equal the current plan's.
  const setLimits = LIMIT_KEYS.filter((k) => !isBlank(data[k]))
  // A plan limit that is blank means unlimited, so any value set on the
  // hospital differs from it.
  const customLimits = !currentPlan || setLimits.some((k) => isBlank(currentPlan[k]) || Number(data[k]) !== Number(currentPlan[k]))
  const planChanging = Boolean(planCode) && planCode !== sub.plan_code
  const offerFollow = canUpdate && planChanging && setLimits.length > 0
  const follow = offerFollow && (followPlan ?? !customLimits)

  const applyPlan = async () => {
    setBusy('plan')
    setError('')
    let next = null
    try {
      const res = await api.post(`/platform/tenants/${data.id}/subscription`, { plan_code: planCode, billing_cycle: cycle })
      next = res.data.data
    } catch (err) {
      setError(session.errorMessage(err, 'Could not change the subscription.'))
      setBusy('')
      return
    }
    let message = planChanging
      ? `${data.name} moved to the ${chosen?.name || planCode} plan.`
      : renew
        ? `${data.name}'s subscription was renewed.`
        : `${data.name} now bills ${cycle}.`
    if (follow) {
      try {
        const res = await api.put(`/platform/tenants/${data.id}`, { changes: Object.fromEntries(LIMIT_KEYS.map((k) => [k, null])) })
        next = res.data.data
        message += ' Its limits now follow the plan.'
      } catch (err) {
        onUpdated(next, message)
        setError(`The plan changed, but the limits could not be cleared: ${session.errorMessage(err, 'the request failed.')} Edit them under Overview → Limits.`)
        setBusy('')
        return
      }
    }
    setBusy('')
    onUpdated(next, message)
  }

  const extendTrial = async () => {
    setBusy('trial')
    setError('')
    try {
      const res = await api.post(`/platform/tenants/${data.id}/subscription`, { extend_trial_days: daysNumber })
      onUpdated(res.data.data, `Trial for ${data.name} extended by ${daysNumber} day(s).`)
    } catch (err) {
      setError(session.errorMessage(err, 'Could not change the subscription.'))
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="space-y-4">
      <Panel title="Current subscription" icon={CreditCard} actions={<StatusBadge status={sub.status} />}>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-lg font-semibold text-[#102A43]">{data.plan || sub.plan_code || '—'}</p>
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-[#102A43]">{money(sub.price, data.currency || 'INR')}</span> / {sub.billing_cycle === 'yearly' ? 'year' : 'month'}
          </p>
        </div>
        <div className="mt-4">
          <Facts
            items={[
              ['Billing cycle', sub.billing_cycle ? sub.billing_cycle.charAt(0).toUpperCase() + sub.billing_cycle.slice(1) : null],
              ['Current period ends', sub.current_period_end ? `${shortDate(sub.current_period_end)} (${relative(sub.current_period_end)})` : null],
              ['Trial ends', sub.trial_end ? `${shortDate(sub.trial_end)} (${relative(sub.trial_end)})` : null],
            ]}
          />
        </div>
      </Panel>

      {error && <Alert>{error}</Alert>}

      {canManage && plans && plans.length > 0 && (
        <Panel title="Change plan" icon={Layers}>
          <fieldset>
            <legend className="sr-only">Plan</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {plans.map((p) => {
                const selected = p.code === planCode
                const price = cycle === 'yearly' ? p.yearly_price : p.monthly_price
                return (
                  <label
                    key={p.code}
                    className={cx(
                      'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#0D9488]',
                      selected ? 'border-[#0D9488] bg-[#F0FAF9] ring-2 ring-[#0D9488]/15' : 'border-slate-200 hover:border-slate-300',
                    )}
                  >
                    <input type="radio" name="plan" className="mt-0.5 h-4 w-4 accent-[#0D9488]" checked={selected} onChange={() => setPlanCode(p.code)} />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-[#102A43]">
                        {p.name}
                        {p.code === sub.plan_code && <span className="ml-1.5 text-[11px] font-medium text-slate-600">(current)</span>}
                      </span>
                      <span className="block text-xs text-slate-600">
                        {Number(price) > 0 ? `${money(price)} / ${cycle === 'yearly' ? 'year' : 'month'}` : p.code === 'custom' ? 'Custom pricing' : 'Free'}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>
          {offerFollow && (
            <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#0D9488]"
                checked={follow}
                onChange={(e) => setFollowPlan(e.target.checked)}
              />
              <span className="text-xs leading-relaxed text-slate-600">
                <span className="block text-[13px] font-semibold text-[#102A43]">Make this hospital&apos;s limits follow the new plan</span>
                {customLimits
                  ? 'This hospital has limits that differ from its current plan. Leave this unticked to keep them.'
                  : 'Its limits still match the current plan. Untick to keep them at these values.'}
              </span>
            </label>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <Segmented
              label="Billing cycle"
              value={cycle}
              onChange={setCycle}
              options={[
                { value: 'monthly', label: 'Monthly' },
                { value: 'yearly', label: 'Yearly' },
              ]}
            />
            <Button variant="primary" disabled={unchanged || !planCode} loading={busy === 'plan'} onClick={applyPlan}>
              {renew ? 'Renew subscription' : 'Apply plan change'}
            </Button>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-600">
            A plan change starts a new, active subscription period today at the plan&apos;s current price. The previous subscription stays in the history.
            Limits set on the hospital do not change unless you tick the box above; you can also edit them under Overview → Limits.
          </p>
        </Panel>
      )}

      {canManage && sub.status === 'trial' && (
        <Panel title="Extend trial" icon={CalendarClock}>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Extra days" className="w-32">
              <input type="number" min={1} max={365} step={1} className={inputCls} value={days} onChange={(e) => setDays(e.target.value)} />
            </Field>
            <Button disabled={!daysValid} loading={busy === 'trial'} onClick={extendTrial}>
              Extend trial
            </Button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Between 1 and 365 days, added to the current trial end date.</p>
        </Panel>
      )}
    </div>
  )
}

// A response is used only if it is the hospital that was asked for.
function isTenantDetail(value, id) {
  return Boolean(value && typeof value === 'object' && value.id === id && value.usage && typeof value.usage === 'object')
}

export default function HospitalDrawer({ tenantId, version, busy, onClose, onAction, onResend, onChanged }) {
  const { api, can } = usePlatform()
  const baseId = useId()
  const titleId = `${baseId}-title`
  const panelId = `${baseId}-panel`
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('overview')
  const [editing, setEditing] = useState('')
  const [reload, setReload] = useState(0)
  const tabRefs = useRef({})
  const titleRef = useRef(null)
  const editRefs = useRef({})
  const returnTo = useRef('')
  const validId = isHospitalId(tenantId)

  useEffect(() => {
    setTab('overview')
    setEditing('')
    setData(null)
    setError('')
  }, [tenantId])

  useEffect(() => {
    if (!validId) return undefined
    let alive = true
    api
      .get(`/platform/tenants/${encodeURIComponent(tenantId)}`)
      .then((res) => {
        if (!alive) return
        const next = res.data?.data
        if (!isTenantDetail(next, tenantId)) {
          setError('Could not load this hospital.')
          return
        }
        setData(next)
        setError('')
      })
      .catch((err) => alive && setError(session.errorMessage(err, 'Could not load this hospital.')))
    return () => {
      alive = false
    }
  }, [api, tenantId, validId, version, reload])

  // Give focus back to the Edit button that opened a form once it closes.
  useEffect(() => {
    if (editing || !returnTo.current) return
    editRefs.current[returnTo.current]?.focus()
    returnTo.current = ''
  }, [editing])

  // A status change swaps the footer buttons. If the focused one went away,
  // keep focus in the panel (on its heading) rather than losing it to <body>.
  useEffect(() => {
    if (!data) return
    const active = document.activeElement
    if (!active || active === document.body) titleRef.current?.focus()
  }, [data])

  const closeEdit = () => {
    returnTo.current = editing
    setEditing('')
  }

  const updated = (next, message) => {
    if (isTenantDetail(next, tenantId)) setData(next)
    onChanged(message)
  }

  const onTabKey = (e) => {
    const keys = TABS.map(([key]) => key)
    const at = keys.indexOf(tab)
    let next
    if (e.key === 'ArrowRight') next = keys[(at + 1) % keys.length]
    else if (e.key === 'ArrowLeft') next = keys[(at - 1 + keys.length) % keys.length]
    else if (e.key === 'Home') next = keys[0]
    else if (e.key === 'End') next = keys[keys.length - 1]
    else return
    e.preventDefault()
    setTab(next)
    tabRefs.current[next]?.focus()
  }

  const canUpdate = can('platform.tenants.update')
  const canSuspend = can('platform.tenants.suspend')
  const canArchive = can('platform.tenants.archive')
  const st = data?.status
  const invitePending = data && data.onboarding_status !== 'completed' && st !== 'archived'
  const statusAction = canSuspend ? statusActionFor(st) : null
  const statusSpec = statusAction ? STATUS_ACTIONS[statusAction] : null

  return (
    <Drawer open={Boolean(tenantId)} onClose={onClose} labelledBy={titleId}>
      <header className="border-b border-slate-200/80 bg-white px-6 pt-5">
        <div className="flex items-start gap-4">
          {data ? <HospitalAvatar name={data.name} size="lg" /> : <Skeleton className="h-12 w-12 rounded-xl" />}
          <div className="min-w-0 flex-1">
            <h2 id={titleId} ref={titleRef} tabIndex={-1} className={cx('truncate rounded-sm text-lg font-semibold text-[#102A43]', focusRing)}>
              {data?.name || (error || !validId ? 'Hospital' : 'Loading…')}
            </h2>
            {data && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <StatusBadge status={data.status} />
                <span>{data.hospital_code}</span>
                <span aria-hidden="true">·</span>
                <span>{data.plan || 'No plan'}</span>
                <span aria-hidden="true">·</span>
                <span>Created {shortDate(data.created_at)}</span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className={cx('-mt-1 -mr-2 h-9 w-9 shrink-0 cursor-pointer rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700', focusRing)}
            aria-label="Close"
          >
            <X className="mx-auto h-5 w-5" />
          </button>
        </div>
        <div role="tablist" aria-label="Hospital sections" onKeyDown={onTabKey} className="mt-4 -mb-px flex gap-5">
          {TABS.map(([key, text]) => (
            <button
              key={key}
              ref={(el) => {
                tabRefs.current[key] = el
              }}
              id={`${baseId}-tab-${key}`}
              type="button"
              role="tab"
              aria-selected={tab === key}
              aria-controls={panelId}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => setTab(key)}
              disabled={!data}
              className={cx(
                'cursor-pointer rounded-sm border-b-2 pb-3 text-sm font-medium whitespace-nowrap transition disabled:cursor-default',
                focusRing,
                tab === key ? 'border-[#0D9488] text-[#0B6E66]' : 'border-transparent text-slate-600 hover:text-slate-900',
              )}
            >
              {text}
            </button>
          ))}
        </div>
      </header>

      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${tab}`}
        tabIndex={0}
        className="flex-1 space-y-4 overflow-y-auto px-6 py-5 outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] focus-visible:ring-inset"
      >
        {!validId && (
          <ErrorState title="This hospital link is not valid" message="Close this panel and open the hospital from the list." />
        )}
        {validId && error && !data && <ErrorState title="Could not load this hospital" message={error} onRetry={() => setReload((n) => n + 1)} />}
        {validId && error && data && <Alert>{error}</Alert>}
        {validId && !data && !error && (
          <div className="space-y-4" aria-busy="true">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-[68px] rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-48 rounded-2xl" />
          </div>
        )}

        {data && tab === 'overview' && (
          <>
            {data.status_reason && ['suspended', 'archived', 'inactive'].includes(st) && (
              <Alert tone="warning">
                <span className="font-semibold">{st.charAt(0).toUpperCase() + st.slice(1)}:</span> {data.status_reason}
              </Alert>
            )}
            {invitePending && <Alert tone="info">The hospital administrator has not accepted the invitation yet.</Alert>}
            <div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Mini icon={Users} label="Patients" value={num(data.usage.patients)} />
                <Mini icon={Activity} label="Scans" value={num(data.usage.scans)} />
                <Mini icon={CalendarClock} label="This month" value={num(data.usage.scans_this_month)} />
                <Mini icon={HardDrive} label="Storage" value={bytes(data.usage.storage_bytes)} />
                <Mini icon={GitBranch} label="Branches" value={num(data.usage.branches)} />
                <Mini icon={Stethoscope} label="Doctors" value={num(data.usage.doctors)} />
                <Mini icon={UserCog} label="Staff" value={num(data.usage.staff)} />
                <Mini icon={Layers} label="Modules" value={num((data.enabled_modules || []).length)} />
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" /> Counts only. Patient records are not visible from the platform.
              </p>
            </div>

            <Panel
              title="Hospital details"
              actions={
                canUpdate &&
                !editing && (
                  <Button
                    ref={(el) => {
                      editRefs.current.details = el
                    }}
                    size="sm"
                    variant="ghost"
                    icon={Pencil}
                    onClick={() => setEditing('details')}
                    aria-label="Edit hospital details"
                  >
                    Edit
                  </Button>
                )
              }
            >
              {editing === 'details' ? (
                <EditDetails
                  data={data}
                  onCancel={closeEdit}
                  onSaved={(next) => {
                    closeEdit()
                    updated(next, 'Hospital details saved.')
                  }}
                />
              ) : (
                <Facts
                  items={[
                    ['Legal name', data.legal_name],
                    ['Type', data.hospital_type],
                    ['Contact person', data.contact_person],
                    ['Hospital email', data.primary_email],
                    ['Hospital mobile', data.primary_mobile],
                    ['Alternate mobile', data.alternate_mobile],
                    ['Registration number', data.registration_number],
                    ['GST number', data.gst_number],
                    [
                      'Address',
                      [data.address_line, data.city, data.district, data.state, data.postal_code, data.country].filter(Boolean).join(', '),
                      true,
                    ],
                    ['Website', data.website],
                    ['Workspace code', data.tenant_code],
                    ['Time zone', data.time_zone],
                    ['Currency', data.currency],
                    ['Tenant ID', <CopyValue key="id" value={data.id} label="Copy tenant ID" />, true],
                  ]}
                />
              )}
            </Panel>

            <Panel title="Modules" icon={Layers}>
              {(data.enabled_modules || []).length ? (
                <div className="flex flex-wrap gap-2">
                  {data.enabled_modules.map((m) => (
                    <span key={m} className="rounded-lg bg-[#F0FAF9] px-2.5 py-1 text-xs font-semibold text-[#0B6E66] ring-1 ring-inset ring-[#0D9488]/15">
                      {m}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-slate-500">No modules enabled.</p>
              )}
            </Panel>

            <Panel
              title="Limits"
              icon={ShieldCheck}
              actions={
                canUpdate &&
                !editing && (
                  <Button
                    ref={(el) => {
                      editRefs.current.limits = el
                    }}
                    size="sm"
                    variant="ghost"
                    icon={Pencil}
                    onClick={() => setEditing('limits')}
                    aria-label="Edit limits"
                  >
                    Edit
                  </Button>
                )
              }
            >
              {editing === 'limits' ? (
                <EditLimits
                  data={data}
                  onCancel={closeEdit}
                  onSaved={(next) => {
                    closeEdit()
                    updated(next, 'Limits saved.')
                  }}
                />
              ) : (
                <>
                  <Facts
                    items={LIMIT_FIELDS.map(([key, text]) => [
                      text === 'Storage (MB)' ? 'Storage' : text,
                      isBlank(data[key]) ? 'Follows plan' : key === 'max_storage_mb' ? storageLimit(data[key]) : num(data[key]),
                    ])}
                  />
                  <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                    The hospital&apos;s own limits apply first. A limit that is not set follows the current plan.
                  </p>
                </>
              )}
            </Panel>
          </>
        )}

        {data && tab === 'subscription' && <SubscriptionTab data={data} onUpdated={updated} />}

        {data && tab === 'people' && (
          <>
            <Panel title="Administrators" icon={UserCog}>
              {data.administrators?.length ? (
                <ul className="-my-2 divide-y divide-slate-100">
                  {data.administrators.map((a) => (
                    <li key={a.user_id} className="flex items-center gap-3 py-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#102A43] text-[11px] font-bold text-white">
                        {initials(a.name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-[#102A43]">{a.name}</p>
                        <p className="truncate text-xs text-slate-500">{a.email}</p>
                      </div>
                      <div className="text-right">
                        <StatusBadge status={a.status} />
                        <p className="mt-1 text-[11px] text-slate-500">{a.last_login_at ? `Signed in ${relative(a.last_login_at)}` : 'Never signed in'}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon={Mail}
                  className="py-6"
                  title="No hospital administrator"
                  description="No one holds the hospital administrator role in this workspace."
                  action={
                    canUpdate &&
                    invitePending && (
                      <Button size="sm" icon={Send} loading={busy} onClick={() => onResend(data)}>
                        Resend invite
                      </Button>
                    )
                  }
                />
              )}
            </Panel>
            <Panel title="Branches" icon={GitBranch}>
              {data.branches?.length ? (
                <ul className="-my-2 divide-y divide-slate-100">
                  {data.branches.map((b) => (
                    <li key={b.id} className="flex items-center gap-3 py-2.5">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">{b.code}</span>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-[#102A43]">{b.name}</span>
                      <StatusBadge status={b.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-slate-500">No branches.</p>
              )}
            </Panel>
          </>
        )}
      </div>

      {data && (canUpdate || canSuspend || canArchive) && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-slate-200/80 bg-white px-6 py-3.5">
          {canUpdate && invitePending && (
            <Button size="sm" icon={Send} loading={busy} onClick={() => onResend(data)}>
              Resend invite
            </Button>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            {/* One slot for the status action, so the focused button stays the
                same element when Suspend becomes Activate. */}
            {statusSpec && (
              <Button key="status-action" size="sm" variant={statusSpec.variant} icon={statusSpec.icon} onClick={() => onAction(data, statusAction)}>
                {statusSpec.label}
              </Button>
            )}
            {canArchive && st !== 'archived' && (
              <Button size="sm" variant="dangerSoft" icon={Archive} onClick={() => onAction(data, 'archive')}>
                Archive
              </Button>
            )}
          </div>
        </footer>
      )}
    </Drawer>
  )
}
