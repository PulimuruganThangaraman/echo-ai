// Small hand-built SVG charts for the platform console (the app has no chart
// library). One series per chart in the brand teal, hairline grid, hover and
// keyboard tooltips, and a table view for every chart.
import { useCallback, useId, useLayoutEffect, useState } from 'react'
import { BarChart3, Table2 } from 'lucide-react'
import { Card, cx, focusRing } from './ui'
import { compact, num } from './format'

const TEAL = '#0D9488'
const TEAL_STRONG = '#0B6E66'
const GRID = '#EEF2F5'
const BASELINE = '#CBD5E1'
const TICK = '#64748B'

// Width of an element, kept current with ResizeObserver. Returns a callback
// ref, so it follows the element even when a different node mounts.
export function useElementWidth() {
  const [node, setNode] = useState(null)
  const [width, setWidth] = useState(0)
  const ref = useCallback((el) => {
    ref.current = el
    setNode(el)
  }, [])
  useLayoutEffect(() => {
    const el = node
    if (!el) return undefined
    const update = () => setWidth(el.clientWidth)
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [node])
  return [ref, width]
}

function niceStep(raw) {
  const power = 10 ** Math.floor(Math.log10(raw))
  const f = raw / power
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * power
}

// Clean axis ticks from zero (0 / 5 / 10 / 15). Counts never get fractional ticks.
export function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0, 1]
  const step = Math.max(1, niceStep(max / count))
  const top = Math.ceil(max / step) * step
  const ticks = []
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v)
  return ticks
}

function columnPath(x, yTop, w, base, radius = 4) {
  const r = Math.max(0, Math.min(radius, base - yTop, w / 2))
  return `M${x},${base}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + w - r}Q${x + w},${yTop} ${x + w},${yTop + r}V${base}Z`
}

function tickLabel(d, i) {
  const month = d.key?.slice(5)
  return i === 0 || month === '01' ? `${d.label} ’${d.key.slice(2, 4)}` : d.label
}

// A monthly series as an area line ("area") or as columns ("columns").
export function TimeSeriesChart({ data, kind = 'area', height = 216, unit, ariaLabel, emptyTitle, emptyText }) {
  const [ref, width] = useElementWidth()
  const [active, setActive] = useState(null)
  const liveId = useId()
  const n = data.length
  const max = Math.max(0, ...data.map((d) => d.value))

  if (max === 0) {
    // The measured element stays mounted so the chart can size itself once data arrives.
    return (
      <div ref={ref}>
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-100 bg-[#FAFCFC] px-6 text-center" style={{ height }}>
          <BarChart3 className="h-6 w-6 text-slate-300" aria-hidden="true" />
          <p className="mt-2 text-sm font-semibold text-slate-600">{emptyTitle}</p>
          {emptyText && <p className="mt-1 max-w-xs text-xs text-slate-500">{emptyText}</p>}
        </div>
      </div>
    )
  }

  const M = { top: 18, right: kind === 'area' ? 46 : 8, bottom: 28, left: 44 }
  const ticks = niceTicks(max)
  const top = ticks[ticks.length - 1]
  const innerW = Math.max(0, width - M.left - M.right)
  const innerH = height - M.top - M.bottom
  const base = M.top + innerH
  const y = (v) => base - (v / top) * innerH
  const band = n ? innerW / n : 0
  const x = (i) => (kind === 'area' ? M.left + (n === 1 ? innerW / 2 : (i * innerW) / (n - 1)) : M.left + band * (i + 0.5))
  const spacing = kind === 'area' ? innerW / Math.max(1, n - 1) : band
  const labelEvery = Math.max(1, Math.ceil(46 / Math.max(1, spacing)))
  const barW = Math.min(24, band * 0.62)
  const maxIndex = data.findIndex((d) => d.value === max)
  const last = n - 1

  const indexAt = (clientX) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect || !n) return null
    const px = clientX - rect.left
    const i = kind === 'area' ? Math.round((px - M.left) / Math.max(1, spacing)) : Math.floor((px - M.left) / Math.max(1, band))
    return Math.min(last, Math.max(0, i))
  }
  const onKeyDown = (e) => {
    const moves = { ArrowLeft: -1, ArrowRight: 1 }
    if (e.key in moves) {
      e.preventDefault()
      setActive((i) => Math.min(last, Math.max(0, (i ?? last) + moves[e.key])))
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      setActive(e.key === 'Home' ? 0 : last)
    } else if (e.key === 'Escape') {
      setActive(null)
    }
  }

  const linePath = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.value)}`).join('')
  const areaPath = `${linePath}L${x(last)},${base}L${x(0)},${base}Z`
  const current = active === null ? null : data[active]
  const tipLeft = current ? Math.min(Math.max(x(active), 72), width - 72) : 0

  return (
    <div
      ref={ref}
      className={cx('relative rounded-lg', focusRing)}
      tabIndex={0}
      role="group"
      aria-roledescription="chart"
      aria-label={`${ariaLabel}. Use the left and right arrow keys to read each month.`}
      aria-describedby={liveId}
      onKeyDown={onKeyDown}
      onFocus={() => setActive((i) => i ?? last)}
      onBlur={() => setActive(null)}
      onPointerMove={(e) => setActive(indexAt(e.clientX))}
      onPointerLeave={() => setActive(null)}
    >
      {width > 0 && (
        <svg width={width} height={height} className="block overflow-visible" aria-hidden="true">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? BASELINE : GRID} strokeWidth="1" shapeRendering="crispEdges" />
              <text x={M.left - 10} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill={TICK} style={{ fontVariantNumeric: 'tabular-nums' }}>
                {compact(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) =>
            (last - i) % labelEvery === 0 ? (
              <text key={d.key} x={x(i)} y={base + 18} textAnchor="middle" fontSize="11" fill={TICK}>
                {tickLabel(d, i)}
              </text>
            ) : null,
          )}

          {kind === 'area' ? (
            <>
              <path d={areaPath} fill={TEAL} fillOpacity="0.1" />
              <path d={linePath} fill="none" stroke={TEAL} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {current && (
                <line x1={x(active)} x2={x(active)} y1={M.top} y2={base} stroke="#94A3B8" strokeWidth="1" shapeRendering="crispEdges" />
              )}
              <circle cx={x(last)} cy={y(data[last].value)} r="4" fill={TEAL} stroke="#fff" strokeWidth="2" />
              <text x={x(last) + 9} y={y(data[last].value)} dy="0.32em" fontSize="12" fontWeight="600" fill="#102A43">
                {compact(data[last].value)}
              </text>
              {current && <circle cx={x(active)} cy={y(current.value)} r="5" fill={TEAL} stroke="#fff" strokeWidth="2" />}
            </>
          ) : (
            data.map((d, i) => {
              if (!d.value) return null
              const left = x(i) - barW / 2
              return (
                <g key={d.key}>
                  <path d={columnPath(left, y(d.value), barW, base)} fill={active === i ? TEAL_STRONG : TEAL} />
                  {i === maxIndex && (
                    <text x={x(i)} y={y(d.value) - 6} textAnchor="middle" fontSize="11" fontWeight="600" fill="#102A43">
                      {compact(d.value)}
                    </text>
                  )}
                </g>
              )
            })
          )}
        </svg>
      )}
      {current && (
        <div
          className="pointer-events-none absolute z-10 min-w-[8.5rem] -translate-x-1/2 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-lg shadow-slate-900/10"
          style={{ left: tipLeft, top: Math.max(0, y(current.value) - 66) }}
        >
          <p className="text-[11px] font-medium text-slate-500">{current.fullLabel}</p>
          <p className="mt-0.5 flex items-center gap-2">
            <span className="h-0.5 w-3 rounded-full" style={{ background: TEAL }} aria-hidden="true" />
            <span className="text-sm font-semibold text-[#102A43] tabular-nums">{num(current.value)}</span>
            <span className="text-xs text-slate-500">{unit}</span>
          </p>
        </div>
      )}
      <p id={liveId} className="sr-only" aria-live="polite">
        {current ? `${current.fullLabel}: ${num(current.value)} ${unit}` : ''}
      </p>
    </div>
  )
}

export function SeriesTable({ data, unit, firstColumn = 'Month' }) {
  // The table scrolls, so it is a focusable region: keyboard users can scroll
  // it in browsers that do not make scroll containers focusable themselves.
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={`${unit} by ${firstColumn.toLowerCase()}`}
      className={cx('relative max-h-[260px] overflow-auto rounded-lg border border-slate-100', focusRing)}
    >
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">
              {firstColumn}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold capitalize">
              {unit}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {data.map((d) => (
            <tr key={d.key}>
              <td className="px-3 py-1.5 text-slate-600">{d.fullLabel || d.label}</td>
              <td className="px-3 py-1.5 text-right font-medium text-[#102A43] tabular-nums">{d.display ?? num(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// A card with a Chart / Table switch in its header.
export function ChartCard({ title, subtitle, chart, table, className = '', extra }) {
  const [view, setView] = useState('chart')
  const toggle = (
    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label={`${title}: view`}>
      {[
        ['chart', BarChart3, 'Chart'],
        ['table', Table2, 'Table'],
      ].map(([key, Icon, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={view === key}
          onClick={() => setView(key)}
          title={`${text} view`}
          className={cx(
            'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] font-semibold transition',
            focusRing,
            view === key ? 'bg-white text-[#102A43] shadow-sm' : 'text-slate-600 hover:text-slate-900',
          )}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {text}
        </button>
      ))}
    </div>
  )
  return (
    <Card
      title={title}
      subtitle={subtitle}
      className={className}
      actions={
        <>
          {extra}
          {toggle}
        </>
      }
    >
      {view === 'chart' ? chart : table}
    </Card>
  )
}

function share(value, total) {
  if (!total || !value) return '0%'
  const p = (value / total) * 100
  return p < 1 ? '<1%' : `${Math.round(p)}%`
}

// One row per part: name, figure and share, with a bar against the total.
export function MeterList({ rows, total, format = num }) {
  return (
    <ul className="space-y-4">
      {rows.map((r) => {
        const pct = total ? Math.max(0, Math.min(100, (r.value / total) * 100)) : 0
        return (
          <li key={r.key}>
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-[13px] text-slate-700">{r.label}</span>
              <span className="shrink-0 text-right text-[13px]">
                <span className="font-semibold text-[#102A43] tabular-nums">{format(r.value)}</span>
                <span className="ml-2 inline-block w-9 text-xs text-slate-500 tabular-nums">{share(r.value, total)}</span>
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#E3F1EF]" aria-hidden="true">
              {pct > 0 && <div className="h-full rounded-full bg-[#0D9488]" style={{ width: `${Math.max(pct, 1.5)}%` }} />}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

// A 12-point trend for a stat tile: muted line, the current month in teal.
export function Sparkline({ values, height = 34, label }) {
  const [ref, width] = useElementWidth()
  const max = Math.max(1, ...values)
  const pad = 4
  const pts = values.map((v, i) => [
    pad + (values.length === 1 ? 0 : (i * (width - pad * 2)) / (values.length - 1)),
    height - pad - (v / max) * (height - pad * 2),
  ])
  const end = pts[pts.length - 1]
  return (
    <div ref={ref} className="h-[34px] w-full" role="img" aria-label={label}>
      {width > 0 && pts.length > 1 && (
        <svg width={width} height={height} aria-hidden="true" className="block overflow-visible">
          <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#CBD5E1" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
          <polyline points={pts.slice(-2).map((p) => p.join(',')).join(' ')} fill="none" stroke={TEAL} strokeWidth="2" strokeLinecap="round" />
          <circle cx={end[0]} cy={end[1]} r="3.5" fill={TEAL} stroke="#fff" strokeWidth="2" />
        </svg>
      )}
    </div>
  )
}
