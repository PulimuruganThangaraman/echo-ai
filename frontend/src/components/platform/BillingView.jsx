import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BadgeCheck, CreditCard, IndianRupee, Receipt, RefreshCw, TrendingUp } from 'lucide-react'
import * as session from '../../api/session'
import { usePlatform } from './context'
import { Alert, Button, Card, EmptyState, ErrorState, HospitalAvatar, PageHeader, Pagination, Skeleton, StatusBadge, cx, focusRing } from './ui'
import { ChartCard, MeterList } from './charts'
import { money, num, relative, shortDate, storageLimit } from './format'

const PAGE_SIZE = 25
const SUB_ORDER = ['active', 'trial', 'pending_payment', 'past_due', 'grace_period', 'suspended', 'expired', 'cancelled']

function Kpi({ icon: Icon, label, value, hint }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(16,42,67,0.04)]">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] font-medium text-slate-500">{label}</p>
        <Icon className="h-[18px] w-[18px] text-[#0D9488]" aria-hidden="true" />
      </div>
      <p className="mt-2 truncate text-2xl font-semibold tracking-tight text-[#102A43]">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

function limit(value) {
  return value === null || value === undefined ? 'Unlimited' : num(value)
}

function PlanCard({ plan, hospitals }) {
  const custom = plan.code === 'custom'
  const monthly = Number(plan.monthly_price || 0)
  return (
    <article className={cx('flex flex-col rounded-2xl border bg-white p-5', plan.is_active ? 'border-slate-200/80' : 'border-dashed border-slate-300 opacity-75')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#102A43]">{plan.name}</h3>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">{plan.code}</p>
        </div>
        {plan.is_active ? (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15">Available</span>
        ) : (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-500/15">Retired</span>
        )}
      </div>
      <p className="mt-4 text-2xl font-semibold tracking-tight text-[#102A43]">
        {custom ? 'Custom' : monthly > 0 ? money(monthly) : 'Free'}
        {!custom && monthly > 0 && <span className="text-sm font-medium text-slate-500"> / month</span>}
      </p>
      <p className="mt-0.5 text-xs text-slate-500">
        {custom ? 'Priced per agreement' : Number(plan.yearly_price) > 0 ? `${money(plan.yearly_price)} billed yearly` : plan.trial_days ? `${plan.trial_days}-day trial` : '—'}
      </p>
      {plan.description && <p className="mt-3 text-xs leading-relaxed text-slate-600">{plan.description}</p>}
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-4 text-xs">
        {[
          ['Branches', limit(plan.max_branches)],
          ['Doctors', limit(plan.max_doctors)],
          ['Staff', limit(plan.max_staff)],
          ['Patients', limit(plan.max_patients)],
          ['Scans / month', limit(plan.max_monthly_scans)],
          ['Storage', storageLimit(plan.max_storage_mb)],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2">
            <dt className="text-slate-500">{k}</dt>
            <dd className="font-medium text-[#102A43] tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {hospitals !== null && (
        <p className="mt-4 flex items-center gap-1.5 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <BadgeCheck className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
          {num(hospitals)} hospital(s) on this plan
        </p>
      )}
    </article>
  )
}

export default function BillingView() {
  const navigate = useNavigate()
  const { api, can, dashboard, dashboardError, reloadDashboard } = usePlatform()
  const [revenue, setRevenue] = useState(null)
  const [plans, setPlans] = useState(null)
  const [subs, setSubs] = useState({ items: [], total: 0 })
  const [page, setPage] = useState(1)
  const [loadingSubs, setLoadingSubs] = useState(true)
  // One error per request, so a failure shows where its data would be instead
  // of leaving a loading placeholder up.
  const [revenueError, setRevenueError] = useState('')
  const [plansError, setPlansError] = useState('')
  const [subsError, setSubsError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const latest = useRef(0)
  const canPlans = can('platform.plans.view')
  const canSubs = can('platform.subscriptions.view')

  const loadSummary = useCallback(() => {
    const jobs = [
      api
        .get('/platform/revenue')
        .then((res) => {
          setRevenue(res.data.data)
          setRevenueError('')
        })
        .catch((err) => setRevenueError(session.errorMessage(err, 'Could not load revenue figures.'))),
      canPlans
        ? api
            .get('/platform/plans')
            .then((res) => {
              setPlans(res.data.data)
              setPlansError('')
            })
            .catch((err) => setPlansError(session.errorMessage(err, 'Could not load the plan catalogue.')))
        : Promise.resolve(),
    ]
    return Promise.all(jobs)
  }, [api, canPlans])

  const loadSubs = useCallback(() => {
    if (!canSubs) return Promise.resolve()
    latest.current += 1
    const id = latest.current
    setLoadingSubs(true)
    return api
      .get('/platform/subscriptions', { params: { page, page_size: PAGE_SIZE } })
      .then((res) => {
        if (id !== latest.current) return
        setSubs(res.data.data)
        setSubsError('')
      })
      .catch((err) => id === latest.current && setSubsError(session.errorMessage(err, 'Could not load subscriptions.')))
      .finally(() => id === latest.current && setLoadingSubs(false))
  }, [api, canSubs, page])

  useEffect(() => {
    loadSummary()
  }, [loadSummary])
  useEffect(() => {
    loadSubs()
  }, [loadSubs])
  // Refresh the shared dashboard figures on arrival, or retry them if the
  // console's first load failed.
  useEffect(() => {
    if (dashboard || dashboardError) reloadDashboard()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const refresh = async () => {
    setRefreshing(true)
    await Promise.all([loadSummary(), loadSubs(), reloadDashboard()])
    setRefreshing(false)
  }

  const currency = dashboard?.revenue?.currency || 'INR'
  const errors = [revenueError, plansError, subsError, dashboardError].filter(Boolean)
  const unavailable = (label, hint) => <Kpi icon={label.icon} label={label.text} value="—" hint={hint} />
  const byPlan = [...(revenue?.by_plan || [])].sort((a, b) => Number(b.mrr) - Number(a.mrr))
  const mrr = Number(revenue?.mrr || 0)
  const subCounts = dashboard?.subscriptions?.by_status || {}
  const subTotal = Object.values(subCounts).reduce((s, v) => s + Number(v || 0), 0)
  const subRows = SUB_ORDER.filter((s) => subCounts[s])
    .concat(Object.keys(subCounts).filter((s) => !SUB_ORDER.includes(s) && subCounts[s]))
    .map((s) => ({ key: s, label: <StatusBadge status={s} />, value: Number(subCounts[s]) }))
  const hospitalsOn = (name) => byPlan.find((r) => r.plan === name)?.tenants || 0

  return (
    <>
      <PageHeader
        title="Plans & billing"
        description="Recurring revenue, the plan catalogue and every hospital's current subscription."
        actions={
          <Button icon={RefreshCw} onClick={refresh} loading={refreshing}>
            Refresh
          </Button>
        }
      />
      {errors.length > 0 && (
        <Alert className="mb-4">
          {errors.length === 1 ? errors[0] : `Some billing figures could not be loaded: ${errors.join(' ')}`} Use Refresh to try again.
        </Alert>
      )}

      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {revenue ? (
            <>
              <Kpi icon={IndianRupee} label="Monthly recurring revenue" value={money(revenue.mrr, currency)} hint="Active, past-due and grace-period subscriptions" />
              <Kpi icon={TrendingUp} label="Annual run rate" value={money(revenue.arr, currency)} hint="MRR × 12" />
            </>
          ) : revenueError ? (
            <>
              {unavailable({ icon: IndianRupee, text: 'Monthly recurring revenue' }, 'Could not be loaded')}
              {unavailable({ icon: TrendingUp, text: 'Annual run rate' }, 'Could not be loaded')}
            </>
          ) : (
            [0, 1].map((i) => <Skeleton key={i} className="h-[112px] rounded-2xl" />)
          )}
          {dashboard ? (
            <>
              <Kpi
                icon={CreditCard}
                label="Active subscriptions"
                value={num(subCounts.active || 0)}
                hint={`${num(subCounts.trial || 0)} on trial · ${num(dashboard.subscriptions.upcoming_renewals)} renewals in 30 days`}
              />
              <Kpi
                icon={Receipt}
                label="Outstanding invoices"
                value={dashboard.revenue ? money(dashboard.revenue.outstanding, currency) : '—'}
                hint="Issued or overdue, not yet paid"
              />
            </>
          ) : dashboardError ? (
            <>
              {unavailable({ icon: CreditCard, text: 'Active subscriptions' }, 'Could not be loaded')}
              {unavailable({ icon: Receipt, text: 'Outstanding invoices' }, 'Could not be loaded')}
            </>
          ) : (
            [0, 1].map((i) => <Skeleton key={i} className="h-[112px] rounded-2xl" />)
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ChartCard
            title="Revenue by plan"
            subtitle="Monthly recurring revenue from each plan"
            chart={
              !revenue && revenueError ? (
                <ErrorState className="py-6" title="Could not load revenue" message={revenueError} onRetry={loadSummary} />
              ) : !revenue ? (
                <Skeleton className="h-40" />
              ) : mrr > 0 ? (
                <MeterList
                  rows={byPlan.map((r) => ({ key: r.plan, label: `${r.plan} · ${num(r.tenants)} hospital(s)`, value: Number(r.mrr) }))}
                  total={mrr}
                  format={(v) => money(v, currency)}
                />
              ) : (
                <EmptyState
                  icon={IndianRupee}
                  className="py-6"
                  title="No recurring revenue yet"
                  description="Trials and free plans do not count towards MRR. Revenue appears once a hospital is on an active paid subscription."
                />
              )
            }
            table={
              <div className="relative overflow-x-auto rounded-lg border border-slate-100">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-semibold">Plan</th>
                      <th scope="col" className="px-3 py-2 text-right font-semibold">Hospitals</th>
                      <th scope="col" className="px-3 py-2 text-right font-semibold">MRR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {byPlan.map((r) => (
                      <tr key={r.plan}>
                        <td className="px-3 py-1.5 text-slate-700">{r.plan}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{num(r.tenants)}</td>
                        <td className="px-3 py-1.5 text-right font-medium tabular-nums">{money(r.mrr, currency)}</td>
                      </tr>
                    ))}
                    {!byPlan.length && (
                      <tr>
                        <td colSpan={3} className="px-3 py-3 text-center text-slate-500">
                          {revenue ? 'No subscriptions yet.' : revenueError ? 'Revenue could not be loaded.' : 'Loading…'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            }
          />
          <Card title="Subscriptions by status" subtitle={`${num(subTotal)} current subscriptions`}>
            {!dashboard && dashboardError ? (
              <ErrorState className="py-6" title="Could not load subscription counts" message={dashboardError} onRetry={reloadDashboard} />
            ) : !dashboard ? (
              <Skeleton className="h-40" />
            ) : subTotal ? (
              <MeterList rows={subRows} total={subTotal} />
            ) : (
              <EmptyState icon={CreditCard} className="py-6" title="No subscriptions yet" description="Each onboarded hospital starts with a subscription." />
            )}
          </Card>
        </div>

        {canPlans && (
          <section aria-labelledby="plan-catalogue">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <h2 id="plan-catalogue" className="text-sm font-semibold text-[#102A43]">
                  Plan catalogue
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Prices and default limits of each plan. A limit set on a hospital applies instead of its plan&apos;s, and a plan change does not reset it.
                </p>
              </div>
            </div>
            {!plans && plansError ? (
              <Card>
                <ErrorState title="Could not load the plan catalogue" message={plansError} onRetry={loadSummary} />
              </Card>
            ) : !plans ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-72 rounded-2xl" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
                {plans.map((p) => (
                  <PlanCard key={p.code} plan={p} hospitals={revenue ? hospitalsOn(p.name) : null} />
                ))}
              </div>
            )}
          </section>
        )}

        {canSubs && (
          <Card title="Subscriptions" subtitle="Each hospital's current plan and billing period" bodyClassName="">
            {loadingSubs && !subs.items.length ? (
              <div className="space-y-3 p-5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-10" />
                ))}
              </div>
            ) : !subs.items.length && subsError ? (
              <ErrorState title="Could not load subscriptions" message={subsError} onRetry={loadSubs} />
            ) : !subs.items.length ? (
              <EmptyState icon={CreditCard} title="No subscriptions yet" description="Subscriptions appear once hospitals are onboarded." />
            ) : (
              <div className={cx('relative overflow-x-auto', loadingSubs && 'opacity-60')}>
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-slate-50/70 text-xs text-slate-500">
                    <tr className="border-b border-slate-100">
                      <th scope="col" className="px-5 py-3 font-semibold">Hospital</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Plan</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Subscription</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Period ends</th>
                      <th scope="col" className="px-5 py-3 font-semibold">Hospital status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {subs.items.map((t) => (
                      <tr
                        key={t.id}
                        className="cursor-pointer transition hover:bg-[#F6FBFA]"
                        onClick={() => navigate(`/platform/hospitals?hospital=${t.id}`)}
                      >
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <HospitalAvatar name={t.name} size="sm" />
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  navigate(`/platform/hospitals?hospital=${t.id}`)
                                }}
                                className={cx('block max-w-[240px] cursor-pointer truncate rounded-sm text-left font-medium text-[#102A43] hover:text-[#0B6E66]', focusRing)}
                              >
                                {t.name}
                              </button>
                              <p className="text-xs text-slate-500">{t.hospital_code}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-slate-700">{t.plan || '—'}</td>
                        <td className="px-3 py-3">{t.subscription_status ? <StatusBadge status={t.subscription_status} /> : '—'}</td>
                        <td className="px-3 py-3 text-slate-600">
                          {t.subscription_end ? (
                            <>
                              {shortDate(t.subscription_end)}
                              <span className="block text-xs text-slate-500">{relative(t.subscription_end)}</span>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-5 py-3">
                          <StatusBadge status={t.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination page={page} pageSize={PAGE_SIZE} total={subs.total} onPage={setPage} noun="subscription(s)" />
          </Card>
        )}
      </div>
    </>
  )
}
