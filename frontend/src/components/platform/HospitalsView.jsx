import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Building2, ChevronRight, Mail, PlusCircle, RefreshCw, Search, Send, X } from 'lucide-react'
import * as session from '../../api/session'
import { usePlatform } from './context'
import { Alert, Button, Card, EmptyState, ErrorState, HospitalAvatar, Modal, PageHeader, Pagination, Segmented, Skeleton, StatusBadge, cx, focusRing, useToast } from './ui'
import { num, relative, shortDate } from './format'
import HospitalDrawer from './HospitalDrawer'
import { STATUS_ACTIONS, normalizeHospitalId, statusActionFor } from './statusActions'

const PAGE_SIZE = 25
const FILTERS = ['active', 'trial', 'suspended', 'inactive', 'archived']

function StatusDialog({ tenant, action, onCancel, onDone }) {
  const { api } = usePlatform()
  const spec = STATUS_ACTIONS[action]
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e?.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body = spec.reason ? { reason: reason.trim() || null } : {}
      await api.post(`/platform/tenants/${tenant.id}/${spec.endpoint}`, body)
      onDone(spec.done(tenant))
    } catch (err) {
      setError(session.errorMessage(err, 'The action failed.'))
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      busy={busy}
      icon={spec.icon}
      tone={spec.tone}
      title={spec.title(tenant)}
      description={spec.description(tenant)}
      onClose={onCancel}
      footer={
        <>
          <Button onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant={spec.tone === 'danger' ? 'danger' : 'primary'} loading={busy} onClick={submit}>
            {spec.confirm}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3">
        {spec.reason && (
          <label className="block">
            <span className="block text-[13px] font-medium text-slate-700">Reason</span>
            <textarea
              data-autofocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="For example: payment overdue since 1 December"
              className="mt-1.5 block w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm text-[#102A43] shadow-sm outline-none placeholder:text-slate-500 focus:border-[#0D9488] focus:ring-4 focus:ring-[#0D9488]/10"
            />
            <span className="mt-1 block text-xs text-slate-500">Optional. Recorded in the audit log and shown on the hospital.</span>
          </label>
        )}
        {error && <Alert>{error}</Alert>}
      </form>
    </Modal>
  )
}

function TableSkeleton() {
  return (
    <div className="divide-y divide-slate-100" aria-busy="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-4">
          <Skeleton className="h-9 w-9 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-48" />
            <Skeleton className="h-3 w-32" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="hidden h-3.5 w-24 md:block" />
        </div>
      ))}
    </div>
  )
}

export default function HospitalsView() {
  const navigate = useNavigate()
  const notify = useToast()
  const { api, can, dashboard, reloadDashboard } = usePlatform()
  const [params, setParams] = useSearchParams()
  const status = FILTERS.includes(params.get('status')) || params.get('status') === 'onboarding' ? params.get('status') : ''
  const q = (params.get('q') || '').slice(0, 100)
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1)
  // Only a UUID opens the panel: see isHospitalId.
  const rawHospital = params.get('hospital')
  const openId = normalizeHospitalId(rawHospital)

  const [search, setSearch] = useState(q)
  const [data, setData] = useState({ items: [], total: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [detailVersion, setDetailVersion] = useState(0)
  const latest = useRef(0)
  const refocusAfterLoad = useRef(false)

  const update = useCallback(
    (changes, replace = false) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, String(v)) : next.delete(k)))
          return next
        },
        { replace },
      )
    },
    [setParams],
  )

  const load = useCallback(() => {
    latest.current += 1
    const id = latest.current
    setLoading(true)
    return api
      .get('/platform/tenants', { params: { status: status || undefined, search: q || undefined, page, page_size: PAGE_SIZE } })
      .then((res) => {
        if (id !== latest.current) return
        setData(res.data.data)
        setError('')
      })
      .catch((err) => {
        if (id === latest.current) setError(session.errorMessage(err, 'Could not load hospitals.'))
      })
      .finally(() => {
        if (id === latest.current) setLoading(false)
      })
  }, [api, status, q, page])

  useEffect(() => {
    load()
  }, [load])

  // Drop a ?hospital= value that is not a hospital id.
  useEffect(() => {
    if (rawHospital && !openId) update({ hospital: '' }, true)
  }, [rawHospital, openId, update])

  // A confirmation opened from the panel closes with the panel (browser Back,
  // say), so it never outlives the hospital it was about.
  useEffect(() => {
    setDialog((d) => (d && d.fromPanel && d.tenant.id !== openId ? null : d))
  }, [openId])

  // After a status change from the table the row's buttons can change, or the
  // row can leave the filtered list. If focus was on a button that went away,
  // move it to the page's main region instead of leaving it on <body>.
  useEffect(() => {
    if (loading || !refocusAfterLoad.current) return
    refocusAfterLoad.current = false
    if (document.activeElement === document.body) document.getElementById('pa-main')?.focus()
  }, [loading, data])

  // Status counts come from the dashboard; refresh them when arriving here.
  useEffect(() => {
    if (dashboard) reloadDashboard()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The top bar search can change ?q= while this screen is open.
  // Keep what is being typed (a trailing space, say) when ?q= already matches it.
  useEffect(() => setSearch((s) => (s.trim() === q ? s : q)), [q])

  useEffect(() => {
    if (search.trim() === q) return undefined
    const timer = setTimeout(() => update({ q: search.trim(), page: '' }, true), 300)
    return () => clearTimeout(timer)
  }, [search, q, update])

  // A page past the end (after a filter or an action) falls back to the last page.
  useEffect(() => {
    if (!loading && !data.items.length && data.total > 0 && page > 1) update({ page: Math.ceil(data.total / PAGE_SIZE) }, true)
  }, [loading, data, page, update])

  const afterChange = useCallback(
    (message) => {
      if (message) notify(message)
      load()
      reloadDashboard()
      setDetailVersion((v) => v + 1)
    },
    [load, notify, reloadDashboard],
  )

  const resend = async (tenant) => {
    setBusyId(tenant.id)
    try {
      const res = await api.post(`/platform/tenants/${tenant.id}/resend-invitation`)
      const email = res.data?.data?.email
      notify(`Invitation sent again to ${email || `the administrator of ${tenant.name}`}.`)
      setDetailVersion((v) => v + 1)
    } catch (err) {
      notify(session.errorMessage(err, 'Could not send the invitation.'), { tone: 'error' })
    } finally {
      setBusyId(null)
    }
  }

  const counts = dashboard?.hospitals?.by_status || {}
  const filterOptions = [
    { value: '', label: 'All', count: dashboard?.hospitals?.total },
    ...FILTERS.map((s) => ({ value: s, label: s.charAt(0).toUpperCase() + s.slice(1), count: dashboard ? Number(counts[s] || 0) : undefined })),
    ...(counts.onboarding ? [{ value: 'onboarding', label: 'Onboarding', count: Number(counts.onboarding) }] : []),
  ]
  const canSuspend = can('platform.tenants.suspend')
  const canUpdate = can('platform.tenants.update')
  const filtered = Boolean(q || status)

  return (
    <>
      <PageHeader
        title="Hospitals"
        description="Every hospital workspace on the platform. Open a hospital to see its usage, subscription and administrators."
        actions={
          <>
            <Button icon={RefreshCw} onClick={() => afterChange()} loading={loading && !!data.items.length}>
              Refresh
            </Button>
            {can('platform.tenants.create') && (
              <Button variant="primary" icon={PlusCircle} onClick={() => navigate('/platform/onboard')}>
                Onboard hospital
              </Button>
            )}
          </>
        }
      />

      <Card bodyClassName="">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
          {/* Replace, not push: arrowing through the filters adds no history entries. */}
          <Segmented label="Filter by status" value={status} onChange={(v) => update({ status: v, page: '' }, true)} options={filterOptions} />
          <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 shadow-sm transition focus-within:border-[#0D9488] focus-within:ring-4 focus-within:ring-[#0D9488]/10 sm:w-72">
            <Search className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <span className="sr-only">Search hospitals</span>
            <input
              className="min-w-0 flex-1 bg-transparent text-sm text-[#102A43] outline-none placeholder:text-slate-500"
              placeholder="Search by name, code or city"
              value={search}
              maxLength={100}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button type="button" onClick={() => setSearch('')} className={cx('cursor-pointer rounded text-slate-500 hover:text-slate-700', focusRing)} aria-label="Clear search">
                <X className="h-4 w-4" />
              </button>
            )}
          </label>
        </div>

        {error && data.items.length > 0 && (
          <div className="px-4 pt-4">
            <Alert>{error}</Alert>
          </div>
        )}

        {loading && !data.items.length ? (
          <TableSkeleton />
        ) : error && !data.items.length ? (
          <ErrorState title="Could not load hospitals" message={error} onRetry={load} />
        ) : !data.items.length ? (
          <EmptyState
            icon={Building2}
            title={filtered ? 'No hospitals match' : 'No hospitals yet'}
            description={filtered ? 'Try another search or status filter.' : 'Onboard the first hospital to create its workspace.'}
            action={
              filtered ? (
                <Button size="sm" onClick={() => update({ q: '', status: '', page: '' })}>
                  Clear filters
                </Button>
              ) : (
                can('platform.tenants.create') && (
                  <Button size="sm" variant="primary" icon={PlusCircle} onClick={() => navigate('/platform/onboard')}>
                    Onboard hospital
                  </Button>
                )
              )
            }
          />
        ) : (
          <div className={cx('relative overflow-x-auto transition-opacity', loading && 'opacity-60')}>
            <table className="w-full min-w-[1040px] text-left text-sm">
              <thead className="bg-slate-50/70 text-xs text-slate-500">
                <tr className="border-b border-slate-100">
                  <th scope="col" className="px-5 py-3 font-semibold">Hospital</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Location</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Plan</th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">Patients</th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">Scans</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Created</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((t) => {
                  const invitePending = t.onboarding_status !== 'completed' && t.status !== 'archived'
                  const busy = busyId === t.id
                  const action = canSuspend ? statusActionFor(t.status) : null
                  const spec = action && action !== 'restore' ? STATUS_ACTIONS[action] : null
                  return (
                    <tr
                      key={t.id}
                      onClick={() => update({ hospital: t.id })}
                      className={cx('group cursor-pointer transition hover:bg-[#F6FBFA]', openId === t.id && 'bg-[#F0F9F8]')}
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <HospitalAvatar name={t.name} />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                update({ hospital: t.id })
                              }}
                              className={cx('block max-w-[240px] cursor-pointer truncate rounded-sm text-left font-semibold text-[#102A43] hover:text-[#0B6E66]', focusRing)}
                            >
                              {t.name}
                            </button>
                            <p className="max-w-[240px] truncate text-xs text-slate-500">
                              {t.hospital_code} · {t.primary_email || 'no email'}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap text-slate-600">{[t.city, t.state].filter(Boolean).join(', ') || '—'}</td>
                      <td className="px-3 py-3.5">
                        <StatusBadge status={t.status} />
                        {invitePending && (
                          <p className="mt-1 flex items-center gap-1 text-[11px] font-medium whitespace-nowrap text-amber-700">
                            <Mail className="h-3 w-3" aria-hidden="true" /> Invite pending
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <p className="text-slate-700">{t.plan || '—'}</p>
                        {t.subscription_status && (
                          <p className="text-xs text-slate-500">
                            {t.subscription_status.replace(/_/g, ' ')}
                            {t.subscription_end ? ` · until ${shortDate(t.subscription_end)}` : ''}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-right font-medium text-slate-700 tabular-nums">{num(t.usage.patients)}</td>
                      <td className="px-3 py-3.5 text-right whitespace-nowrap tabular-nums">
                        <p className="font-medium text-slate-700">{num(t.usage.scans)}</p>
                        <p className="text-[11px] text-slate-500">{num(t.usage.scans_this_month)} this month</p>
                      </td>
                      <td className="px-3 py-3.5 text-xs whitespace-nowrap text-slate-500">{relative(t.created_at)}</td>
                      <td className="px-5 py-3.5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          {/* One slot for the status action, so a focused Suspend
                              button stays focused when it turns into Activate. */}
                          {spec && (
                            <Button key="status-action" size="sm" variant={spec.variant} disabled={busy} onClick={() => setDialog({ tenant: t, action })}>
                              {spec.label}
                            </Button>
                          )}
                          {canUpdate && invitePending && (
                            <Button size="sm" icon={Send} loading={busy} onClick={() => resend(t)}>
                              Resend invite
                            </Button>
                          )}
                          <button
                            type="button"
                            onClick={() => update({ hospital: t.id })}
                            className={cx('h-8 w-8 cursor-pointer rounded-lg text-slate-500 transition group-hover:text-slate-700 hover:bg-slate-100', focusRing)}
                            aria-label={`Open ${t.name}`}
                          >
                            <ChevronRight className="mx-auto h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={(p) => update({ page: p > 1 ? p : '' })} noun="hospital(s)" />
      </Card>

      <HospitalDrawer
        tenantId={openId}
        version={detailVersion}
        busy={busyId === openId}
        onClose={() => update({ hospital: '' })}
        onAction={(tenant, action) => setDialog({ tenant, action, fromPanel: true })}
        onResend={resend}
        onChanged={afterChange}
      />

      {dialog && (
        <StatusDialog
          tenant={dialog.tenant}
          action={dialog.action}
          onCancel={() => setDialog(null)}
          onDone={(message) => {
            if (!dialog.fromPanel) refocusAfterLoad.current = true
            setDialog(null)
            afterChange(message)
          }}
        />
      )}
    </>
  )
}
