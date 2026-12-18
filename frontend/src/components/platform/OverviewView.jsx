import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import {
  Activity,
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  FileText,
  GitBranch,
  HardDrive,
  IndianRupee,
  PlusCircle,
  Receipt,
  RefreshCw,
  Stethoscope,
  UserCog,
  Users,
} from 'lucide-react'
import { usePlatform } from './context'
import { Alert, Button, Card, EmptyState, ErrorState, HospitalAvatar, PageHeader, Skeleton, StatusBadge, cx, focusRing } from './ui'
import { ChartCard, MeterList, SeriesTable, Sparkline, TimeSeriesChart } from './charts'
import { bytes, money, monthlySeries, num, relative } from './format'

const STATUS_ORDER = ['active', 'trial', 'onboarding', 'suspended', 'inactive', 'archived']

function StatTile({ icon: Icon, label, value, hint, trend, trendLabel, to }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-slate-500">{label}</p>
          <p className="mt-2 truncate text-[28px] leading-none font-semibold tracking-tight text-[#102A43]">{value}</p>
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E8F6F4] text-[#0D9488] ring-1 ring-inset ring-[#0D9488]/10">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-4 flex items-end justify-between gap-4">
        <p className="min-w-0 text-xs leading-relaxed text-slate-500">{hint}</p>
        {trend && (
          <div className="w-24 shrink-0">
            <Sparkline values={trend} label={trendLabel} />
          </div>
        )}
      </div>
    </>
  )
  const cls =
    'block rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(16,42,67,0.04)] transition'
  return to ? (
    <Link to={to} className={cx(cls, 'hover:border-[#0D9488]/30 hover:shadow-md hover:shadow-[#0D9488]/5', focusRing)}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  )
}

function AttentionRow({ icon: Icon, label, value, count, tone, to }) {
  const clear = !count
  const tones = {
    critical: 'bg-rose-50 text-rose-600 ring-rose-600/10',
    warning: 'bg-amber-50 text-amber-600 ring-amber-600/15',
    info: 'bg-sky-50 text-sky-600 ring-sky-600/10',
  }
  const inner = (
    <>
      <span
        className={cx(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset',
          clear ? 'bg-slate-50 text-slate-400 ring-slate-200' : tones[tone],
        )}
      >
        {clear ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <Icon className="h-4 w-4" aria-hidden="true" />}
      </span>
      <span className={cx('min-w-0 flex-1 text-[13px]', clear ? 'text-slate-500' : 'font-medium text-slate-700')}>{label}</span>
      <span className={cx('text-sm tabular-nums', clear ? 'text-slate-500' : 'font-semibold text-[#102A43]')}>{value}</span>
      {to && <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />}
    </>
  )
  return (
    <li>
      {to ? (
        <Link to={to} className={cx('-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 transition hover:bg-slate-50', focusRing)}>
          {inner}
        </Link>
      ) : (
        <div className="flex items-center gap-3 py-2.5">{inner}</div>
      )}
    </li>
  )
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[132px] rounded-2xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Skeleton className="h-[320px] rounded-2xl xl:col-span-2" />
        <Skeleton className="h-[320px] rounded-2xl" />
      </div>
    </div>
  )
}

export default function OverviewView() {
  const navigate = useNavigate()
  const { dashboard: d, dashboardError, reloadDashboard, can } = usePlatform()
  const [refreshing, setRefreshing] = useState(false)
  const canBilling = can('platform.billing.view')
  const canCreate = can('platform.tenants.create')

  // The console loads the figures once; coming back here refreshes them.
  useEffect(() => {
    if (d) reloadDashboard()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const scans = useMemo(() => monthlySeries(d?.scan_trend), [d])
  const growth = useMemo(() => monthlySeries(d?.tenant_growth), [d])

  const refresh = async () => {
    setRefreshing(true)
    await reloadDashboard()
    setRefreshing(false)
  }

  const header = (
    <PageHeader
      title="Overview"
      description={`${format(new Date(), 'EEEE, d MMMM yyyy')} · Figures across every hospital workspace on the platform.`}
      actions={
        <>
          <Button icon={RefreshCw} onClick={refresh} loading={refreshing}>
            Refresh
          </Button>
          {canCreate && (
            <Button variant="primary" icon={PlusCircle} onClick={() => navigate('/platform/onboard')}>
              Onboard hospital
            </Button>
          )}
        </>
      }
    />
  )

  if (!d) {
    return (
      <>
        {header}
        {dashboardError ? (
          <Card>
            <ErrorState title="Could not load the platform overview" message={dashboardError} onRetry={refresh} />
          </Card>
        ) : (
          <OverviewSkeleton />
        )}
      </>
    )
  }

  const h = d.hospitals
  const u = d.usage
  const subs = d.subscriptions
  const statusRows = STATUS_ORDER.filter((s) => ['active', 'trial', 'suspended'].includes(s) || h.by_status?.[s]).map((s) => ({
    key: s,
    label: <StatusBadge status={s} />,
    value: Number(h.by_status?.[s] || 0),
  }))
  const typeRows = [
    { key: 'adult', label: 'Adult echo', value: Number(u.adult_echo || 0) },
    { key: 'fetal', label: 'Fetal echo', value: Number(u.fetal_echo || 0) },
    { key: 'pediatric', label: 'Pediatric echo', value: Number(u.pediatric_echo || 0) },
  ]
  const typeTotal = typeRows.reduce((sum, r) => sum + r.value, 0)
  // Revenue figures are for roles with platform.billing.view; the server
  // returns revenue: null to other roles. Check both, since the permission
  // list and the dashboard are fetched separately.
  const showRevenue = canBilling && Boolean(d.revenue)
  const outstanding = Number(d.revenue?.outstanding || 0)
  const subTotal = Object.values(subs.by_status || {}).reduce((sum, n) => sum + Number(n || 0), 0)

  return (
    <>
      {header}
      {dashboardError && <Alert className="mb-4">{dashboardError}</Alert>}
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            icon={Building2}
            label="Hospitals"
            value={num(h.total)}
            hint={`${num(h.active)} active · ${num(h.trial)} on trial`}
            trend={growth.map((g) => g.value)}
            trendLabel="New hospitals per month, last 12 months"
            to="/platform/hospitals"
          />
          {showRevenue ? (
            <StatTile
              icon={IndianRupee}
              label="Monthly recurring revenue"
              value={money(d.revenue.mrr, d.revenue.currency)}
              hint={`ARR ${money(d.revenue.arr, d.revenue.currency)}`}
              to="/platform/billing"
            />
          ) : (
            <StatTile
              icon={CreditCard}
              label="Subscriptions"
              value={num(subTotal)}
              hint={`${num(subs.by_status?.active)} active · ${num(subs.by_status?.trial)} on trial`}
            />
          )}
          <StatTile
            icon={Activity}
            label="Scans this month"
            value={num(u.scans_this_month)}
            hint={`Month to date · ${num(u.scans)} all time`}
            trend={scans.map((s) => s.value)}
            trendLabel="Scans per month, last 12 months"
          />
          <StatTile icon={Users} label="Patients" value={num(u.patients)} hint={`${num(u.branches)} branches · ${num(u.doctors)} doctors`} />
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <ChartCard
            className="xl:col-span-2"
            title="Scan volume"
            subtitle="Scans per month across all hospitals, last 12 months"
            chart={
              <TimeSeriesChart
                data={scans}
                kind="area"
                height={244}
                unit="scans"
                ariaLabel="Scans per month across all hospitals, last 12 months"
                emptyTitle="No scans recorded yet"
                emptyText="Monthly scan volume appears here once hospitals start scanning."
              />
            }
            table={<SeriesTable data={scans} unit="scans" />}
          />
          <Card title="Needs attention" subtitle="Items that may need a follow-up">
            <ul className="-my-1 divide-y divide-slate-100">
              <AttentionRow
                icon={AlertTriangle}
                tone="critical"
                label="Suspended hospitals"
                count={h.suspended}
                value={num(h.suspended)}
                to={h.suspended ? '/platform/hospitals?status=suspended' : undefined}
              />
              <AttentionRow
                icon={CalendarClock}
                tone="warning"
                label="Renewals in the next 30 days"
                count={subs.upcoming_renewals}
                value={num(subs.upcoming_renewals)}
                to={subs.upcoming_renewals && canBilling ? '/platform/billing' : undefined}
              />
              <AttentionRow
                icon={AlertTriangle}
                tone="critical"
                label="Expired subscriptions"
                count={subs.expired}
                value={num(subs.expired)}
                to={subs.expired && canBilling ? '/platform/billing' : undefined}
              />
              {showRevenue && (
                <AttentionRow
                  icon={Receipt}
                  tone="warning"
                  label="Outstanding invoices"
                  count={outstanding}
                  value={money(outstanding, d.revenue.currency)}
                  to={outstanding ? '/platform/billing' : undefined}
                />
              )}
              <AttentionRow
                icon={CalendarClock}
                tone="info"
                label="Hospitals on trial"
                count={h.trial}
                value={num(h.trial)}
                to={h.trial ? '/platform/hospitals?status=trial' : undefined}
              />
            </ul>
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          <Card title="Hospitals by status" subtitle={`${num(h.total)} hospital workspaces`}>
            {h.total ? (
              <MeterList rows={statusRows} total={h.total} />
            ) : (
              <EmptyState icon={Building2} title="No hospitals yet" description="Hospitals appear here once they are onboarded." className="py-6" />
            )}
          </Card>
          <ChartCard
            title="New hospitals"
            subtitle="Onboarded per month, last 12 months"
            chart={
              <TimeSeriesChart
                data={growth}
                kind="columns"
                height={196}
                unit="hospitals"
                ariaLabel="Hospitals onboarded per month, last 12 months"
                emptyTitle="No hospitals onboarded this year"
              />
            }
            table={<SeriesTable data={growth} unit="hospitals" />}
          />
          <Card title="Scans by type" subtitle={`${num(typeTotal)} scans in total`} className="lg:col-span-2 xl:col-span-1">
            {typeTotal ? (
              <MeterList rows={typeRows} total={typeTotal} />
            ) : (
              <EmptyState icon={Stethoscope} title="No scans yet" description="Adult, fetal and pediatric echo counts appear here." className="py-6" />
            )}
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card
            title="Recently onboarded"
            subtitle="The newest hospital workspaces"
            className="xl:col-span-2"
            bodyClassName=""
            actions={
              <Link to="/platform/hospitals" className={cx('inline-flex items-center gap-1 rounded-sm text-xs font-semibold text-[#0B6E66] hover:text-[#08544E]', focusRing)}>
                View all <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            }
          >
            {d.recent_hospitals.length === 0 ? (
              <EmptyState
                icon={Building2}
                title="No hospitals yet"
                description="Create the first hospital workspace to get started."
                action={
                  canCreate && (
                    <Button variant="primary" size="sm" icon={PlusCircle} onClick={() => navigate('/platform/onboard')}>
                      Onboard a hospital
                    </Button>
                  )
                }
              />
            ) : (
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-sm">
                  <thead className="text-xs text-slate-500">
                    <tr className="border-b border-slate-100">
                      <th scope="col" className="px-5 py-2.5 font-semibold">Hospital</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Location</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-semibold">Patients</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                      <th scope="col" className="px-5 py-2.5 text-right font-semibold">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {d.recent_hospitals.map((t) => (
                      <tr key={t.id} className="transition hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <Link to={`/platform/hospitals?hospital=${t.id}`} className={cx('flex items-center gap-3 rounded-md', focusRing)}>
                            <HospitalAvatar name={t.name} size="sm" />
                            <span className="min-w-0">
                              <span className="block truncate font-medium text-[#102A43]">{t.name}</span>
                              <span className="block text-xs text-slate-500">{t.hospital_code}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-slate-600">{[t.city, t.state].filter(Boolean).join(', ') || '—'}</td>
                        <td className="px-3 py-3 text-right text-slate-700 tabular-nums">{num(t.usage?.patients)}</td>
                        <td className="px-3 py-3">
                          <StatusBadge status={t.status} />
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-500">{relative(t.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card title="Platform usage" subtitle="Totals across all hospitals">
            <dl className="-my-1 divide-y divide-slate-100">
              {[
                [GitBranch, 'Branches', num(u.branches)],
                [Stethoscope, 'Doctors', num(u.doctors)],
                [UserCog, 'Staff accounts', num(u.staff)],
                [FileText, 'Reports', num(u.reports)],
                [HardDrive, 'Storage used', bytes(u.storage_bytes)],
              ].map(([Icon, text, value]) => (
                <div key={text} className="flex items-center gap-3 py-2.5">
                  <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  <dt className="flex-1 text-[13px] text-slate-600">{text}</dt>
                  <dd className="text-sm font-semibold text-[#102A43] tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </>
  )
}
