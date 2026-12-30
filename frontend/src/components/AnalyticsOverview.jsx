import { useMemo, useState } from 'react'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  LabelList,
} from 'recharts'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileText,
  PieChart as PieChartIcon,
  Repeat2,
  RotateCcw,
  Search,
  Stethoscope,
  TrendingDown,
  TrendingUp,
  Minus,
  User,
  Users,
  BarChart3,
  X,
} from 'lucide-react'
import { formatISTDate, formatISTTime } from '../utils/dateTime'
import CustomSelect from './CustomSelect'
import CustomDatePicker from './CustomDatePicker'
import { DATE_RANGE_PRESETS, GRANULARITY_OPTIONS } from '../utils/analyticsStats'

const SCAN_TYPE_COLORS = {
  'Adult Echo': '#147a57',
  'Pediatric Echo': '#52a384',
  'Fetal Echo': '#cbd5e1',
}

// Restrained EchoAI green & neutral scale used consistently across all Analytics tabs
const MONO_GREEN_SCALE = ['#147a57', '#2d8a68', '#52a384', '#7bb59e', '#94a3b8', '#cbd5e1']
const APPT_COLORS = MONO_GREEN_SCALE

function ChartCard({ title, subtitle, icon: Icon, right, children, className = '' }) {
  return (
    <div className={`rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${className}`}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          {Icon && <Icon className="h-4 w-4 shrink-0 text-[#147a57] mt-0.5" />}
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 leading-tight">{title}</h3>
            {subtitle && <p className="mt-0.5 text-[11px] text-slate-500">{subtitle}</p>}
          </div>
        </div>
        {right && <div className="shrink-0">{right}</div>}
      </div>
      {children}
    </div>
  )
}

function EmptyChart({ message = 'No records available for the selected filters.' }) {
  return (
    <div className="flex h-60 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 text-center">
      <BarChart3 className="h-7 w-7 text-slate-300 mb-2" />
      <p className="text-xs font-semibold text-slate-600">{message}</p>
      <p className="mt-1 text-[11px] text-slate-400">
        Try widening the date range or switching to All Time.
      </p>
    </div>
  )
}

function DeltaBadge({ deltaInfo }) {
  if (!deltaInfo) return null
  if (deltaInfo.direction === 'flat') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
        <Minus className="h-2.5 w-2.5" />
        No change
      </span>
    )
  }
  const isUp = deltaInfo.direction === 'up'
  const Icon = isUp ? TrendingUp : TrendingDown
  const label = deltaInfo.percent !== null
    ? `${isUp ? '+' : ''}${deltaInfo.percent}%`
    : `${isUp ? '+' : ''}${deltaInfo.delta}`
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
        isUp ? 'bg-[#f2f7f5] text-[#147a57]' : 'bg-slate-100 text-slate-600'
      }`}
      title="Change compared to previous period"
    >
      <Icon className="h-2.5 w-2.5" />
      {label} vs prev
    </span>
  )
}

function KpiCard({ title, value, subtitle, icon: Icon, deltaInfo }) {
  return (
    <div className="flex h-full items-center gap-3.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-slate-50 text-[#147a57]">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium text-slate-600 truncate">{title}</p>
        <p className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-900 leading-tight">
          {value}
        </p>
        <div className="mt-1 flex items-center gap-1.5 min-h-[18px]">
          {deltaInfo ? (
            <DeltaBadge deltaInfo={deltaInfo} />
          ) : (
            <span className="text-[11px] text-slate-500 truncate">{subtitle}</span>
          )}
        </div>
      </div>
    </div>
  )
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-lg text-xs">
      {label && <p className="mb-1.5 font-bold text-slate-800">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.name} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || entry.fill }}
              />
              {entry.name}
            </span>
            <span className="font-bold text-slate-900">{entry.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function AnalyticsFilterBar({
  preset,
  setPreset,
  customFrom,
  setCustomFrom,
  customTo,
  setCustomTo,
  scanType,
  setScanType,
  granularity,
  setGranularity,
  registeredOnly,
  setRegisteredOnly,
}) {
  const readSelectValue = (eventOrValue) =>
    eventOrValue && typeof eventOrValue === 'object' && 'target' in eventOrValue
      ? eventOrValue.target.value
      : eventOrValue

  const isInvalidCustomRange = Boolean(
    preset === 'custom' && customFrom && customTo && customFrom > customTo,
  )

  return (
    <div className="mb-4 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]">
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Date Range
          </label>
          <CustomSelect
            id="analytics-date-range"
            aria-label="Date Range"
            value={preset}
            onChange={(e) => {
              const nextPreset = String(readSelectValue(e) || '30d')
              setPreset(nextPreset)
            }}
            options={DATE_RANGE_PRESETS}
            className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Scan Type
          </label>
          <CustomSelect
            id="analytics-scan-type"
            aria-label="Scan Type"
            value={scanType}
            onChange={(e) => setScanType(String(readSelectValue(e) || 'All'))}
            options={['All', 'Adult Echo', 'Pediatric Echo', 'Fetal Echo']}
            className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Trend Granularity
          </label>
          <CustomSelect
            id="analytics-granularity"
            aria-label="Trend Granularity"
            value={granularity}
            onChange={(e) => setGranularity(String(readSelectValue(e) || 'day'))}
            options={GRANULARITY_OPTIONS}
            className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Patient Scope
          </label>
          <CustomSelect
            id="analytics-patient-scope"
            aria-label="Patient Scope"
            value={registeredOnly ? 'registered' : 'all'}
            onChange={(e) => setRegisteredOnly(readSelectValue(e) === 'registered')}
            options={[
              { value: 'registered', label: 'Registered Only' },
              { value: 'all', label: 'All Records' },
            ]}
            className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
          />
        </div>

        <div className="flex items-end">
          <button
            type="button"
            onClick={() => {
              setPreset('30d')
              setCustomFrom('')
              setCustomTo('')
              setScanType('All')
              setGranularity('day')
              setRegisteredOnly(true)
            }}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full border border-[#147a57]/50 bg-white px-4 text-xs font-semibold text-[#147a57] hover:bg-[#eef6f2] transition cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Filters</span>
          </button>
        </div>
      </div>

      {preset === 'custom' && (
        <div className="mt-3 space-y-2">
          <div className="grid gap-3 sm:grid-cols-2 lg:max-w-md">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">From Date</label>
              <CustomDatePicker
                id="analytics-custom-from"
                value={customFrom}
                max={customTo || undefined}
                error={isInvalidCustomRange}
                onChange={(e) => setCustomFrom(e?.target ? e.target.value : e)}
                className="h-9 border-slate-200 bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">To Date</label>
              <CustomDatePicker
                id="analytics-custom-to"
                value={customTo}
                min={customFrom || undefined}
                error={isInvalidCustomRange}
                onChange={(e) => setCustomTo(e?.target ? e.target.value : e)}
                className="h-9 border-slate-200 bg-white"
              />
            </div>
          </div>
          {isInvalidCustomRange && (
            <p className="text-xs font-medium text-rose-600">
              From Date cannot be later than To Date. Please choose a valid date range.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

export function OverviewTab({ analytics, loading, onNavigateTab }) {
  const [trendSeries, setTrendSeries] = useState('all')

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading analytics data…
      </div>
    )
  }

  const { summary, trends, scanTypeDistribution, workflowDistribution, hasAnyData } = analytics
  const nonZeroScanTypes = scanTypeDistribution.filter((item) => item.value > 0)
  const topScanType = nonZeroScanTypes.length > 0
    ? [...nonZeroScanTypes].sort((a, b) => b.value - a.value)[0]
    : null
  const doctorWorkload = analytics.consultations?.doctorWorkload || []
  const consultSummary = analytics.consultations?.summary

  const showPatients = trendSeries === 'all' || trendSeries === 'patients'
  const showVisits = trendSeries === 'all' || trendSeries === 'visits'
  const showScans = trendSeries === 'all' || trendSeries === 'scans'

  const seriesToggles = [
    { key: 'patients', label: 'New Patients' },
    { key: 'visits', label: 'Visits' },
    { key: 'scans', label: 'Scans' },
  ]

  const toggleSeries = (key) => {
    setTrendSeries((prev) => (prev === key ? 'all' : key))
  }

  const maxWorkflowCount = Math.max(
    1,
    ...workflowDistribution.map((item) => item.count || 0),
  )

  return (
    <div className="space-y-4">
      {/* KPI Grid (3 cols x 2 rows) + Tall Consultations Summary Card spanning both rows */}
      <div className="grid gap-3.5 xl:grid-cols-[minmax(0,3fr)_250px]">
        <div className="grid gap-3.5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          <KpiCard
            title="New Patients"
            value={summary.newPatients}
            subtitle={`${summary.convertedFromPending} converted from pending`}
            icon={Users}
            deltaInfo={summary.deltas.patients}
          />
          <KpiCard
            title="Visits in Period"
            value={summary.totalVisits}
            subtitle={
              summary.appointmentCompletionRate !== null
                ? `${summary.appointmentCompletionRate}% completed`
                : 'No visits in range'
            }
            icon={CalendarCheck}
            deltaInfo={summary.deltas.visits}
          />
          <KpiCard
            title="Echo Scans in Period"
            value={summary.totalScans}
            subtitle="Excludes superseded visits"
            icon={Activity}
            deltaInfo={summary.deltas.scans}
          />
          <KpiCard
            title="Report Completion Rate"
            value={summary.reportCompletionRate !== null ? `${summary.reportCompletionRate}%` : '—'}
            subtitle={`${summary.reportCompletedTotal} completed / finalized`}
            icon={FileText}
          />
          <KpiCard
            title="Abnormal Study Rate"
            value={summary.abnormalRate !== null ? `${summary.abnormalRate}%` : '—'}
            subtitle={`${summary.abnormalCount} flagged abnormal`}
            icon={AlertTriangle}
          />
          <KpiCard
            title="Avg. Scan-to-Completion"
            value={summary.avgScanToCompletionHours !== null ? `${summary.avgScanToCompletionHours} hrs` : '—'}
            subtitle="Based on recorded completion time"
            icon={Clock}
          />
        </div>

        {/* Consultations in Period Summary Card (spanning both KPI rows) */}
        {consultSummary && (
          <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-[#dfece6] bg-[#f4f9f6] px-5 py-5 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <Stethoscope className="h-6 w-6 text-[#147a57] mb-2" />
            <p className="text-xs font-semibold text-slate-800">
              Consultations in Period
            </p>
            <p className="mt-1.5 text-3xl font-semibold tracking-tight text-slate-900 leading-none">
              {consultSummary.totalConsultations}
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              {consultSummary.consultationOnly} consultation-only · {consultSummary.combinedCount} combined
              <br />
              (subset of Visits, not double-counted)
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab?.('Consultations')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#147a57] px-4 py-2 text-xs font-medium text-white hover:bg-[#0f6346] transition cursor-pointer whitespace-nowrap"
            >
              <span>See Consultations</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {!hasAnyData && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
          No patient, visit, or scan records were found for <strong className="text-slate-800">{analytics.bounds.label}</strong>. All metrics reflect actual database records without placeholder data.
        </div>
      )}

      {/* Middle Row: Trends Line Chart + Donut Chart (side-by-side legend) */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.95fr)_minmax(280px,1fr)]">
        <ChartCard
          title="Patient, Visit & Scan Trends"
          subtitle={`Grouped by ${analytics.bounds.label.toLowerCase()} records`}
          icon={BarChart3}
          right={
            <div className="inline-flex items-center rounded-full border border-slate-200 bg-white p-0.5">
              {seriesToggles.map((item) => {
                const isActive = trendSeries === item.key || (trendSeries === 'all' && item.key === 'patients')
                const isExplicit = trendSeries === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleSeries(item.key)}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition cursor-pointer ${
                      isExplicit || (trendSeries === 'all' && item.key === 'patients')
                        ? 'bg-[#147a57] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    aria-pressed={isActive}
                  >
                    {item.label}
                  </button>
                )
              })}
            </div>
          }
        >
          {trends.length === 0 ? (
            <EmptyChart />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trends} margin={{ top: 10, right: 16, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend
                    iconType="circle"
                    iconSize={7}
                    wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }}
                  />
                  {showPatients && (
                    <Line
                      type="linear"
                      dataKey="patients"
                      name="New Patients"
                      stroke="#43a047"
                      strokeWidth={2}
                      dot={{ r: 3.5, fill: '#43a047', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                    />
                  )}
                  {showVisits && (
                    <Line
                      type="linear"
                      dataKey="visits"
                      name="Visits"
                      stroke="#147a57"
                      strokeWidth={2}
                      dot={{ r: 3.5, fill: '#147a57', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                    />
                  )}
                  {showScans && (
                    <Line
                      type="linear"
                      dataKey="scans"
                      name="Scans"
                      stroke="#cbd5e1"
                      strokeWidth={2}
                      dot={{ r: 3.5, fill: '#cbd5e1', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                    />
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Scan Type Distribution"
          icon={PieChartIcon}
        >
          {nonZeroScanTypes.length === 0 ? (
            <EmptyChart message="No scans recorded in this period." />
          ) : (
            <div className="flex h-56 flex-col sm:flex-row lg:flex-col xl:flex-row items-center justify-center gap-4">
              <div className="relative h-40 w-40 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={nonZeroScanTypes}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={68}
                      paddingAngle={nonZeroScanTypes.length > 1 ? 2 : 0}
                      strokeWidth={0}
                    >
                      {nonZeroScanTypes.map((entry, idx) => (
                        <Cell
                          key={entry.name}
                          fill={SCAN_TYPE_COLORS[entry.name] || MONO_GREEN_SCALE[idx % MONO_GREEN_SCALE.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                {topScanType && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-lg font-semibold text-slate-900 leading-none">
                      {topScanType.percent}%
                    </span>
                    <span className="mt-1 text-[10px] text-slate-500 max-w-[80px] truncate">
                      {topScanType.name}
                    </span>
                  </div>
                )}
              </div>
              <div className="w-full flex-1 space-y-2.5 min-w-[140px]">
                {scanTypeDistribution.map((item) => (
                  <div key={item.name} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-2 text-slate-700">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: SCAN_TYPE_COLORS[item.name] || '#cbd5e1' }}
                      />
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span className="font-semibold text-slate-900 whitespace-nowrap">
                      {item.value} <span className="text-slate-400 font-normal">({item.percent}%)</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Bottom Row: Workflow Pipeline (minimal progress bars) + Doctor-Wise Consultation Workload */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Scan & Report Workflow Pipeline"
          subtitle="Distribution across EchoAI canonical workflow stages"
          icon={Repeat2}
        >
          {summary.totalScans === 0 ? (
            <EmptyChart message="No workflow data in this period." />
          ) : (
            <div className="space-y-2 pt-1">
              {workflowDistribution.map((stage) => {
                const count = stage.count || 0
                const pct = count > 0 ? Math.max(4, Math.round((count / maxWorkflowCount) * 100)) : 0
                return (
                  <div key={stage.name} className="flex items-center gap-3 text-[11px]">
                    <span className="w-28 sm:w-32 shrink-0 text-right text-slate-600 truncate">
                      {stage.name}
                    </span>
                    <div className="relative flex-1 h-5 rounded-md bg-slate-100/90 flex items-center overflow-hidden">
                      {count > 0 ? (
                        <div className="flex h-full w-full items-center">
                          <div
                            className="h-full rounded-md bg-[#147a57] transition-all duration-300"
                            style={{ width: `min(calc(${pct}% - 24px), 100%)`, minWidth: '18px' }}
                          />
                          <span className="ml-2 text-[11px] font-semibold text-slate-800">
                            {count}
                          </span>
                        </div>
                      ) : (
                        <span className="ml-2 text-[11px] font-medium text-slate-400">
                          0
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Doctor-Wise Consultation Workload"
          subtitle="Total consultations in period"
          icon={User}
        >
          {doctorWorkload.length === 0 ? (
            <EmptyChart message="No consultation records in this period." />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={doctorWorkload}
                  layout="vertical"
                  margin={{ top: 4, right: 28, left: 6, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    domain={[0, (dataMax) => Math.max(4, dataMax + 1)]}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={118}
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#94a3b8' }}
                    tickLine={false}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar
                    dataKey="count"
                    name="Consultations"
                    fill="#147a57"
                    radius={[0, 4, 4, 0]}
                    barSize={18}
                  >
                    <LabelList
                      dataKey="count"
                      position="right"
                      style={{ fontSize: '11px', fontWeight: 600, fill: '#334155' }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>
    </div>
  )
}

export function PatientsAppointmentsTab({ analytics }) {
  const {
    trends,
    appointmentStatusDistribution,
    genderDistribution,
    ageDistribution,
    topLocations,
    topReferrals,
    summary,
  } = analytics

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="Appointment Status Breakdown"
          subtitle={`${summary.totalVisits} active visits in selected period`}
        >
          {appointmentStatusDistribution.length === 0 ? (
            <EmptyChart message="No appointments in selected range." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={appointmentStatusDistribution} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="count" name="Visits" radius={[6, 6, 0, 0]} barSize={32}>
                    {appointmentStatusDistribution.map((entry, idx) => (
                      <Cell key={entry.name} fill={APPT_COLORS[idx % APPT_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="New Patient Registrations Trend"
          subtitle={`${summary.newPatients} registered · ${summary.convertedFromPending} converted from pending`}
        >
          {trends.length === 0 ? (
            <EmptyChart message="No patient registrations in selected range." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trends} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="patients" name="New Patients" fill="#449087" radius={[6, 6, 0, 0]} barSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Age Distribution" subtitle="Registered patients by age band">
          {summary.newPatients === 0 ? (
            <EmptyChart message="No patient demographic data in selected range." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ageDistribution} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="count" name="Patients" fill="#1f6b58" radius={[6, 6, 0, 0]} barSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard title="Gender Distribution" subtitle="Patients in selected period">
          <div className="space-y-4 pt-2">
            {genderDistribution.map((item) => (
              <div key={item.name}>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-slate-700">{item.name}</span>
                  <span className="font-bold text-slate-900">
                    {item.count} <span className="text-slate-400 font-normal">({item.percent}%)</span>
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${item.percent}%`,
                      backgroundColor:
                        item.name === 'Male' ? '#147a57' : item.name === 'Female' ? '#52a384' : '#cbd5e1',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Top Patient Locations" subtitle="By city / district / state">
          {topLocations.length === 0 ? (
            <EmptyChart message="No location records available." />
          ) : (
            <div className="space-y-2.5">
              {topLocations.map((loc) => (
                <div
                  key={loc.name}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-semibold text-slate-700">{loc.name}</span>
                  <span className="rounded-full bg-[#eaf5f0] px-2.5 py-0.5 font-bold text-[#1f6b58]">
                    {loc.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </ChartCard>

        <ChartCard title="Top Referring Doctors" subtitle="From recorded scan & visit referrals">
          {topReferrals.length === 0 ? (
            <EmptyChart message="No referral doctors recorded in this period." />
          ) : (
            <div className="space-y-2.5">
              {topReferrals.map((ref) => (
                <div
                  key={ref.name}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-semibold text-slate-700">{ref.name}</span>
                  <span className="rounded-full bg-[#eaf5f0] px-2.5 py-0.5 font-bold text-[#1f6b58]">
                    {ref.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </ChartCard>
      </div>
    </div>
  )
}

export function ClinicalReportsTab({ analytics }) {
  const [searchTerm, setSearchTerm] = useState('')
  const { reportStatusBreakdown, clinicalFlags, summary } = analytics
  const cr = analytics.clinicalReportsAnalytics || {
    totalPersistedReports: 0,
    totalActionableStudies: 0,
    completedCount: 0,
    finalizedCount: 0,
    dispatchedCount: 0,
    inProgressCount: 0,
    pendingCount: 0,
    normalVsAbnormal: [],
    reportTrends: [],
    reportByScanType: [],
    topDiagnoses: [],
    rows: [],
  }

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    if (!q) return cr.rows
    return cr.rows.filter((row) =>
      [row.patientCode, row.patientName, row.scanType, row.reportStatus, row.source, row.doctor, row.diagnosis]
        .some((field) => String(field || '').toLowerCase().includes(q)),
    )
  }, [cr.rows, searchTerm])

  const totalFlaggedNormAbn = cr.normalVsAbnormal.reduce((sum, item) => sum + (item.count || 0), 0)

  return (
    <div className="space-y-4">
      {/* Clinical Overview KPIs (3 cols x 2 rows) */}
      <div className="grid gap-3.5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
        <KpiCard
          title="Total Clinical Reports"
          value={cr.totalPersistedReports}
          subtitle="Persisted clinical_reports records"
          icon={FileText}
        />
        <KpiCard
          title="Completed Reports"
          value={cr.completedCount}
          subtitle="Report completed stage"
          icon={CheckCircle2}
        />
        <KpiCard
          title="Finalized / Dispatched"
          value={cr.finalizedCount + cr.dispatchedCount}
          subtitle={`${cr.finalizedCount} finalized · ${cr.dispatchedCount} dispatched`}
          icon={FileCheck2}
        />
        <KpiCard
          title="Reports In Progress"
          value={cr.inProgressCount}
          subtitle="Actively being authored"
          icon={Activity}
        />
        <KpiCard
          title="Pending Reports"
          value={cr.pendingCount}
          subtitle="Scan completed, report pending"
          icon={Clock}
        />
        <KpiCard
          title="Report Completion Rate"
          value={summary.reportCompletionRate !== null ? `${summary.reportCompletionRate}%` : '—'}
          subtitle={
            cr.totalActionableStudies > 0
              ? `${summary.reportCompletedTotal} of ${cr.totalActionableStudies} actionable studies`
              : 'No actionable report studies'
          }
          icon={BarChart3}
        />
      </div>

      {/* Distinction Notice */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5 text-[11px] text-slate-600">
        <strong className="text-slate-800">Note:</strong>{' '}
        <strong>Total Clinical Reports</strong> counts persisted <code>clinical_reports</code> database records only. Workflow stage cards track scan-level reporting progress separately so completed scans are not confused with finalized reports.
      </div>

      {/* Row 1: Report Status Distribution + Normal vs Abnormal */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Report Status Distribution"
          subtitle="Scan workflow status combined with clinical report flags"
          icon={FileText}
        >
          {summary.totalScans === 0 ? (
            <EmptyChart message="No studies available for report status analytics." />
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reportStatusBreakdown} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="count" name="Studies" radius={[4, 4, 0, 0]} barSize={26}>
                    {reportStatusBreakdown.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Normal vs Abnormal Studies"
          subtitle={
            summary.abnormalRate !== null
              ? `Abnormal study rate: ${summary.abnormalRate}% (${summary.abnormalCount} of ${summary.totalScans})`
              : 'No echo studies recorded in this period'
          }
          icon={AlertTriangle}
        >
          {totalFlaggedNormAbn === 0 ? (
            <EmptyChart message="No normal/abnormal study classifications in this period." />
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cr.normalVsAbnormal} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="count" name="Studies" radius={[4, 4, 0, 0]} barSize={44}>
                    {cr.normalVsAbnormal.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Row 2: Report Trends + Scan-Type-Wise Report Breakdown */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Report Trends Over Period"
          subtitle="Actionable report stages grouped by selected granularity"
          icon={BarChart3}
        >
          {cr.reportTrends.length === 0 ? (
            <EmptyChart message="No report activity recorded for the selected period." />
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cr.reportTrends} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend iconType="circle" iconSize={7} wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="finalized" name="Finalized / Dispatched" stackId="r" fill="#147a57" />
                  <Bar dataKey="completed" name="Completed" stackId="r" fill="#2d8a68" />
                  <Bar dataKey="inProgress" name="In Progress" stackId="r" fill="#52a384" />
                  <Bar dataKey="pending" name="Pending" stackId="r" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Scan-Type-Wise Report Breakdown"
          subtitle="Actionable reports grouped by Echo scan type"
          icon={PieChartIcon}
        >
          {cr.totalActionableStudies === 0 ? (
            <EmptyChart message="No actionable reports by scan type in this period." />
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cr.reportByScanType} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend iconType="circle" iconSize={7} wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="finalized" name="Finalized / Dispatched" stackId="s" fill="#147a57" />
                  <Bar dataKey="completed" name="Completed" stackId="s" fill="#2d8a68" />
                  <Bar dataKey="inProgress" name="In Progress" stackId="s" fill="#52a384" />
                  <Bar dataKey="pending" name="Pending" stackId="s" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Row 3: Clinical Finding Flags + Top Diagnoses / Impressions */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Clinical Finding Flags"
          subtitle="Boolean classification flags recorded on echo scans"
          icon={Activity}
        >
          {summary.totalScans === 0 ? (
            <EmptyChart message="No clinical flags recorded in this period." />
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={clinicalFlags} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="count" name="Scans" radius={[4, 4, 0, 0]} barSize={26}>
                    {clinicalFlags.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Top Diagnoses & Impressions"
          subtitle="Non-empty recorded diagnosis / conclusion entries"
          icon={FileText}
        >
          {cr.topDiagnoses.length === 0 ? (
            <EmptyChart message="No structured diagnosis or impression text recorded yet." />
          ) : (
            <div className="space-y-2.5 pt-1">
              {cr.topDiagnoses.map((item) => (
                <div
                  key={item.name}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                >
                  <span className="text-slate-700 truncate">{item.name}</span>
                  <span className="rounded-full bg-[#f2f7f5] px-2.5 py-0.5 font-semibold text-[#147a57] shrink-0">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </ChartCard>
      </div>

      {/* Searchable Report Details Table */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200/80 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Report Details</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {filteredRows.length} {filteredRows.length === 1 ? 'record' : 'records'} matching selected filters
            </p>
          </div>
          <div className="relative min-w-[220px]">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search patient, ID, status, doctor..."
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-8 pr-7 text-xs text-slate-800 placeholder-slate-400 focus:border-[#147a57] focus:bg-white focus:outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200/80 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Patient ID</th>
                <th className="px-4 py-3">Patient Name</th>
                <th className="px-4 py-3">Scan Type</th>
                <th className="px-4 py-3">Report Status</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Report Date</th>
                <th className="px-4 py-3">Doctor / Attribution</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    No clinical reports or actionable report workflows found for the selected filters.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 transition">
                    <td className="px-4 py-3 font-medium text-slate-800 whitespace-nowrap">{row.patientCode}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{row.patientName}</td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{row.scanType}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex rounded-full bg-[#f2f7f5] px-2.5 py-0.5 text-[11px] font-medium text-[#147a57]">
                        {row.reportStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{row.source}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {row.reportDate ? (
                        <>
                          <p className="font-medium text-slate-900">{formatISTDate(row.reportDate)}</p>
                          <p className="text-[11px] text-slate-400">{formatISTTime(row.reportDate)}</p>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{row.doctor || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function ConsultationsTab({ analytics, scanType = 'All' }) {
  const [searchTerm, setSearchTerm] = useState('')
  const consultations = analytics.consultations || {
    summary: {
      totalConsultations: 0,
      consultationOnly: 0,
      combinedCount: 0,
      echoOnlyCount: 0,
      completedCount: 0,
      pendingCount: 0,
      cancelledCount: 0,
      noShowCount: 0,
      draftCount: 0,
      todaysConsultations: 0,
      upcomingConsultations: 0,
      delta: null,
    },
    trends: [],
    statusDistribution: [],
    typeDistribution: [],
    doctorWorkload: [],
    rows: [],
  }

  const { summary, trends, statusDistribution, typeDistribution, doctorWorkload, rows } = consultations

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) =>
      [r.patientName, r.patientCode, r.consultantDoctor, r.consultationType, r.status, r.categoryLabel]
        .some((field) => String(field || '').toLowerCase().includes(q)),
    )
  }, [rows, searchTerm])

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title="Total Consultations"
          value={summary.totalConsultations}
          subtitle={`${summary.consultationOnly} consult-only · ${summary.combinedCount} combined`}
          icon={Stethoscope}
          deltaInfo={summary.delta}
        />
        <KpiCard
          title="Completed Consultations"
          value={summary.completedCount}
          subtitle={`${summary.pendingCount} pending / scheduled`}
          icon={CheckCircle2}
        />
        <KpiCard
          title="Cancelled / No-Show"
          value={summary.cancelledCount + summary.noShowCount}
          subtitle={`${summary.cancelledCount} cancelled · ${summary.noShowCount} no-show`}
          icon={AlertTriangle}
        />
        <KpiCard
          title="Today / Upcoming"
          value={`${summary.todaysConsultations} / ${summary.upcomingConsultations}`}
          subtitle="Active scheduled consultations"
          icon={CalendarCheck}
        />
      </div>

      {/* De-duplication & Filter Scope Notice */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5 text-[11px] font-medium text-slate-600 flex flex-wrap items-center justify-between gap-2">
        <span>
          Consultations are a subset of Visits (<strong>Consultation-Only + Combined</strong>). Echo-Scan-Only visits ({summary.echoOnlyCount}) are excluded here to prevent double-counting.
        </span>
        {scanType !== 'All' && (
          <span className="rounded-full bg-[#e6f4f1] px-2.5 py-0.5 font-semibold text-[#1f6b58]">
            Filtered: combined Consultation + {scanType}
          </span>
        )}
      </div>

      {/* Trends + Status */}
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="Consultation Trends"
          subtitle="Consultation-Only vs Combined (Consultation + Echo Scan)"
        >
          {trends.length === 0 ? (
            <EmptyChart message="No consultations recorded in this period." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trends} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="consultationOnly" name="Consultation Only" stackId="c" fill="#147a57" />
                  <Bar dataKey="combined" name="Combined (Consult + Echo)" stackId="c" fill="#7bb59e" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Consultation Status Distribution"
          subtitle="Grouped by appointment status"
        >
          {statusDistribution.length === 0 ? (
            <EmptyChart message="No consultation statuses available in this period." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={statusDistribution} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="count" name="Consultations" radius={[6, 6, 0, 0]} barSize={30}>
                    {statusDistribution.map((entry, idx) => (
                      <Cell key={entry.name} fill={APPT_COLORS[idx % APPT_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Type Distribution + Doctor Workload */}
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="Consultation Type Distribution"
          subtitle="Recorded consultation mode and visit subtype"
        >
          {typeDistribution.length === 0 ? (
            <EmptyChart message="No consultation types recorded in this period." />
          ) : (
            <div className="space-y-3.5 pt-1">
              {typeDistribution.map((item) => (
                <div key={item.name}>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-slate-700">{item.name}</span>
                    <span className="font-bold text-slate-900">
                      {item.count} <span className="text-slate-400 font-normal">({item.percent}%)</span>
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-[#1f6b58] transition-all duration-500"
                      style={{ width: `${item.percent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Doctor-Wise Consultation Workload"
          subtitle="Attributed via recorded consultant name (doctor_id not populated yet)"
        >
          {doctorWorkload.length === 0 ? (
            <EmptyChart message="No consultant workload data available." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={doctorWorkload}
                  layout="vertical"
                  margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11, fill: '#334155' }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="count" name="Consultations" fill="#449087" radius={[0, 6, 6, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Detailed Consultation Breakdown Table */}
      <div className="rounded-2xl border border-slate-200/85 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200/80 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Consultation Breakdown</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {filteredRows.length} {filteredRows.length === 1 ? 'record' : 'records'} in selected filters
            </p>
          </div>
          <div className="relative min-w-[220px]">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search patient, doctor, status..."
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-8 pr-7 text-xs text-slate-800 placeholder-slate-400 focus:border-[#1f6b58] focus:bg-white focus:outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Consultation Type</th>
                <th className="px-4 py-3">Consultant</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Linked Echo Scan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    No consultation records found for the selected filters.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 transition">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="font-semibold text-slate-900">{formatISTDate(row.visitDate)}</p>
                      <p className="text-[11px] text-slate-400">{formatISTTime(row.visitDate)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{row.patientName}</p>
                      <p className="text-[11px] text-slate-400">{row.patientCode}</p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          row.category === 'combined'
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-[#f2f7f5] text-[#147a57]'
                        }`}
                      >
                        {row.categoryLabel}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{row.consultationType}</td>
                    <td className="px-4 py-3 text-slate-700">{row.consultantDoctor}</td>
                    <td className="px-4 py-3 whitespace-nowrap font-semibold text-slate-800">{row.status}</td>
                    <td className="px-4 py-3 text-slate-600">{row.hasEchoScan ? row.scanTypes || 'Yes' : 'No'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
