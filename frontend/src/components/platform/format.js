// Formatting helpers for the platform console. Indian grouping (1,00,000) to
// match the rupee amounts the platform bills in.
import { differenceInCalendarDays, format, formatDistanceToNowStrict, isValid, parseISO } from 'date-fns'

const integer = new Intl.NumberFormat('en-IN')
const compactFormat = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 })

export function num(value) {
  return integer.format(Number(value || 0))
}

// Full figures under 10,000; compact above (12.9K, 1.2L).
export function compact(value) {
  const n = Number(value || 0)
  return Math.abs(n) < 10000 ? integer.format(n) : compactFormat.format(n)
}

export function money(value, currency = 'INR') {
  const n = Number(value || 0)
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n)
  } catch {
    return `${currency} ${n.toFixed(0)}`
  }
}

export function bytes(value) {
  const v = Number(value || 0)
  if (v < 1024) return `${v} B`
  if (v < 1024 ** 2) return `${(v / 1024).toFixed(0)} KB`
  if (v < 1024 ** 3) return `${(v / 1024 ** 2).toFixed(1)} MB`
  return `${(v / 1024 ** 3).toFixed(2)} GB`
}

export function storageLimit(mb) {
  if (mb === null || mb === undefined) return 'Unlimited'
  const n = Number(mb)
  return n >= 1024 ? `${(n / 1024).toFixed(n % 1024 ? 1 : 0)} GB` : `${n} MB`
}

export function toDate(value) {
  if (!value) return null
  const d = typeof value === 'string' ? parseISO(value) : new Date(value)
  return isValid(d) ? d : null
}

export function shortDate(value) {
  const d = toDate(value)
  return d ? format(d, 'd MMM yyyy') : '—'
}

export function dateTime(value) {
  const d = toDate(value)
  return d ? format(d, 'd MMM yyyy, HH:mm') : '—'
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

// "3 days ago", "in 2 months". A plain date (a subscription's period end,
// say) counts in whole calendar days, so a period ending today reads "today"
// rather than "11 hours ago". A timestamp within a minute either side reads
// "just now", so a client clock a little behind the server never shows
// "in 3 seconds".
export function relative(value) {
  const d = toDate(value)
  if (!d) return '—'
  if (typeof value === 'string' && DATE_ONLY.test(value)) {
    const days = differenceInCalendarDays(d, new Date())
    if (days === 0) return 'today'
    if (days === 1) return 'tomorrow'
    if (days === -1) return 'yesterday'
    if (Math.abs(days) < 30) return days > 0 ? `in ${days} days` : `${-days} days ago`
  } else if (Math.abs(d.getTime() - Date.now()) < 60 * 1000) {
    return 'just now'
  }
  const words = formatDistanceToNowStrict(d)
  return d.getTime() > Date.now() ? `in ${words}` : `${words} ago`
}

export function humanize(value) {
  const s = String(value || '').replace(/[_.]/g, ' ').trim()
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '—'
}

export function initials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!parts.length) return '?'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

export function shortId(value) {
  const s = String(value || '')
  return s.length > 8 ? s.slice(0, 8) : s || '—'
}

// The last `count` calendar months as YYYY-MM keys, oldest first.
export function lastMonths(count = 12, now = new Date()) {
  const keys = []
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  return keys
}

export function monthDate(key) {
  const [y, m] = String(key).split('-').map(Number)
  return new Date(y, (m || 1) - 1, 1)
}

// Monthly series from the API only list months that had activity; a month
// with no rows is a real zero, so fill the gaps over the last 12 months.
export function monthlySeries(rows, count = 12) {
  const byMonth = new Map((rows || []).map((r) => [r.month, Number(r.count || 0)]))
  return lastMonths(count).map((key) => {
    const d = monthDate(key)
    return {
      key,
      label: format(d, 'MMM'),
      fullLabel: format(d, 'MMMM yyyy'),
      value: byMonth.get(key) || 0,
    }
  })
}
