import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, RefreshCw, ScrollText } from 'lucide-react'
import * as session from '../../api/session'
import { usePlatform } from './context'
import { Alert, Button, Card, EmptyState, ErrorState, PageHeader, Pagination, Skeleton, StatusBadge, cx, focusRing } from './ui'
import { dateTime, humanize, relative, shortId } from './format'

const PAGE_SIZE = 25

const ACTIONS = {
  'platform.tenant_created': 'Hospital onboarded',
  'platform.tenant_updated': 'Hospital details updated',
  'platform.tenant_suspend': 'Hospital suspended',
  'platform.tenant_activate': 'Hospital activated',
  'platform.tenant_archive': 'Hospital archived',
  'platform.tenant_deactivate': 'Hospital deactivated',
  'platform.admin_invitation_resent': 'Admin invitation resent',
  'platform.subscription_changed': 'Subscription changed',
  'platform.admin_bootstrapped': 'Platform administrator created',
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'auth.logout_all': 'Signed out everywhere',
  'auth.password_reset_requested': 'Password reset requested',
  'auth.password_reset': 'Password reset',
  'auth.password_change': 'Password changed',
  'auth.mfa_enabled': 'Two-step sign-in turned on',
  'auth.mfa_disabled': 'Two-step sign-in turned off',
  'auth.switch_workspace': 'Switched workspace',
  'auth.invitation_accepted': 'Invitation accepted',
}

// Labels for failed attempts, so a failed sign-in never reads "Signed in".
const FAILED = {
  'auth.login': 'Sign-in failed',
  'auth.password_change': 'Password change failed',
}

function actionLabel(row) {
  const failed = row.status === 'failure' || row.status === 'failed'
  if (failed && FAILED[row.action]) return FAILED[row.action]
  const label = ACTIONS[row.action] || humanize(String(row.action || '').replace(/^platform\./, ''))
  return failed ? `${label} (failed)` : label
}

function valueText(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export default function AuditView() {
  const { api, can, user } = usePlatform()
  const [page, setPage] = useState(1)
  const [data, setData] = useState({ items: [], total: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [names, setNames] = useState({})
  const [open, setOpen] = useState(null)
  const latest = useRef(0)

  const load = useCallback(() => {
    latest.current += 1
    const id = latest.current
    setLoading(true)
    return api
      .get('/platform/audit-logs', { params: { page, page_size: PAGE_SIZE } })
      .then((res) => {
        if (id !== latest.current) return
        setData(res.data.data)
        setError('')
      })
      .catch((err) => id === latest.current && setError(session.errorMessage(err, 'Could not load the audit log.')))
      .finally(() => id === latest.current && setLoading(false))
  }, [api, page])

  useEffect(() => {
    load()
  }, [load])

  // Show hospital names instead of IDs where the hospital is in the first 100.
  useEffect(() => {
    if (!can('platform.tenants.view')) return undefined
    let alive = true
    api
      .get('/platform/tenants', { params: { page_size: 100 } })
      .then((res) => alive && setNames(Object.fromEntries(res.data.data.items.map((t) => [t.id, t.name]))))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [api, can])

  const target = (row) => {
    if (!row.entity_id) return humanize(row.entity_type)
    if (row.entity_type === 'tenant' && names[row.entity_id]) return names[row.entity_id]
    return `${humanize(row.entity_type)} ${shortId(row.entity_id)}`
  }
  // A sign-in attempt for an email address that has no account has no user.
  const actor = (row) => {
    if (row.user_id) return row.user_id === user.id ? 'You' : `User ${shortId(row.user_id)}`
    return row.module === 'auth' || String(row.action || '').startsWith('auth.') ? 'Unknown account' : 'System'
  }

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Platform actions (onboarding, status, subscription and limit changes) and account activity outside a hospital workspace, including failed sign-ins and password resets. Activity inside a hospital is kept in that hospital's own log."
        actions={
          <Button icon={RefreshCw} onClick={load} loading={loading && !!data.items.length}>
            Refresh
          </Button>
        }
      />
      {error && data.items.length > 0 && <Alert className="mb-4">{error}</Alert>}
      <Card bodyClassName="">
        {loading && !data.items.length ? (
          <div className="space-y-3 p-5" aria-busy="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : error && !data.items.length ? (
          <ErrorState title="Could not load the audit log" message={error} onRetry={load} />
        ) : !data.items.length ? (
          <EmptyState icon={ScrollText} title="No platform activity yet" description="Actions taken in this console are recorded here." />
        ) : (
          <div className={cx('relative overflow-x-auto', loading && 'opacity-60')}>
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-50/70 text-xs text-slate-500">
                <tr className="border-b border-slate-100">
                  <th scope="col" className="px-5 py-3 font-semibold">When</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Action</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Target</th>
                  <th scope="col" className="px-3 py-3 font-semibold">By</th>
                  <th scope="col" className="px-3 py-3 font-semibold">IP address</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Result</th>
                  <th scope="col" className="px-5 py-3">
                    <span className="sr-only">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((row) => {
                  const expanded = open === row.id
                  const details = row.new_values && typeof row.new_values === 'object' ? Object.entries(row.new_values) : []
                  return (
                    <Fragment key={row.id}>
                      <tr className={cx('transition', expanded ? 'bg-[#F6FBFA]' : 'hover:bg-slate-50/70')}>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <p className="text-[13px] text-[#102A43]">{dateTime(row.created_at)}</p>
                          <p className="text-[11px] text-slate-500">{relative(row.created_at)}</p>
                        </td>
                        <td className="px-3 py-3">
                          <p className="text-[13px] font-medium text-[#102A43]">{actionLabel(row)}</p>
                          <p className="font-mono text-[11px] text-slate-500">{row.action}</p>
                        </td>
                        <td className="max-w-[220px] truncate px-3 py-3 text-[13px] text-slate-700">{target(row)}</td>
                        <td className="px-3 py-3 text-[13px] text-slate-700">{actor(row)}</td>
                        <td className="px-3 py-3 font-mono text-xs text-slate-500">{row.ip_address || '—'}</td>
                        <td className="px-3 py-3">{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                        <td className="px-5 py-3 text-right">
                          {details.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setOpen(expanded ? null : row.id)}
                              aria-expanded={expanded}
                              className={cx('inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#0B6E66] hover:bg-[#F0FAF9]', focusRing)}
                            >
                              Details
                              <ChevronDown className={cx('h-3.5 w-3.5 transition', expanded && 'rotate-180')} aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-[#F6FBFA]">
                          <td colSpan={7} className="px-5 pb-4">
                            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-xl border border-slate-200/80 bg-white p-4 sm:grid-cols-2 lg:grid-cols-3">
                              {details.map(([k, v]) => (
                                <div key={k} className="min-w-0">
                                  <dt className="text-[11px] font-medium text-slate-500">{humanize(k)}</dt>
                                  <dd className="mt-0.5 font-mono text-xs break-words text-[#102A43]">{valueText(v)}</dd>
                                </div>
                              ))}
                            </dl>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} noun="event(s)" />
      </Card>
    </>
  )
}
