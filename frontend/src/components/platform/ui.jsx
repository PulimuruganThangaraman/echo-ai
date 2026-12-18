// Building blocks shared by the platform console screens.
import { createContext, forwardRef, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, RefreshCw, X } from 'lucide-react'
import { initials, num } from './format'

export function cx(...classes) {
  return classes.filter(Boolean).join(' ')
}

// Solid keyboard-focus outline: #0D9488 is 3.7:1 against white, above the
// 3:1 that WCAG 1.4.11 asks of a focus indicator.
export const focusRing = 'outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D9488]'

// ------------------------------------------------------------------ surfaces
export function Card({ title, subtitle, actions, children, className = '', bodyClassName = 'p-5', as: Tag = 'section' }) {
  const titleId = useId()
  return (
    <Tag
      aria-labelledby={title ? titleId : undefined}
      className={cx('min-w-0 rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(16,42,67,0.04)]', className)}
    >
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            {title && (
              <h2 id={titleId} className="text-sm font-semibold text-[#102A43]">
                {title}
              </h2>
            )}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </Tag>
  )
}

export function PageHeader({ title, description, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-[#102A43]">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-slate-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

// ------------------------------------------------------------------ controls
const BUTTON_VARIANTS = {
  primary:
    'bg-gradient-to-b from-[#14A396] to-[#0D9488] text-white shadow-sm shadow-[#0D9488]/25 hover:from-[#109488] hover:to-[#0B857B]',
  secondary: 'border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50 hover:text-slate-900',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  danger: 'bg-rose-600 text-white shadow-sm hover:bg-rose-700',
  dangerSoft: 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100',
  successSoft: 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
}
const BUTTON_SIZES = {
  sm: 'h-8 gap-1.5 rounded-lg px-2.5 text-xs',
  md: 'h-9 gap-2 rounded-lg px-3.5 text-sm',
  lg: 'h-11 gap-2 rounded-xl px-5 text-sm',
}

export const Button = forwardRef(function Button(
  { variant = 'secondary', size = 'md', icon: Icon, loading = false, className = '', children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      {...props}
      disabled={props.disabled || loading}
      className={cx(
        'inline-flex shrink-0 cursor-pointer items-center justify-center font-semibold whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-55',
        focusRing,
        BUTTON_SIZES[size],
        BUTTON_VARIANTS[variant],
        className,
      )}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : Icon ? <Icon className="h-4 w-4" aria-hidden="true" /> : null}
      {children}
    </button>
  )
})

export const inputCls =
  'mt-1.5 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-[#102A43] shadow-sm outline-none transition placeholder:text-slate-500 focus:border-[#0D9488] focus:ring-4 focus:ring-[#0D9488]/10 disabled:bg-slate-50 disabled:text-slate-500'
export const labelCls = 'block text-[13px] font-medium text-slate-700'

// A labelled input. The visible label is the label's first <span>.
export function Field({ label, required = false, hint, className = '', children }) {
  return (
    <label className={cx('block', className)}>
      <span className={labelCls}>
        {label}
        {required && (
          <span className="text-[#E5534B]" aria-hidden="true">
            {' *'}
          </span>
        )}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

// A single choice among a few options (a filter, or a form value such as the
// billing cycle). It is a radio group: one Tab stop, arrow keys move.
export function Segmented({ value, onChange, options, label }) {
  const refs = useRef([])
  const selected = Math.max(0, options.findIndex((o) => o.value === value))
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    let next
    if (step) next = (selected + step + options.length) % options.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = options.length - 1
    else return
    e.preventDefault()
    onChange(options[next].value)
    refs.current[next]?.focus()
  }
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-50/80 p-1"
    >
      {options.map((o, i) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={i === selected ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cx(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
              focusRing,
              active ? 'bg-white text-[#102A43] shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span
                className={cx(
                  'rounded-md px-1.5 py-px text-[11px] tabular-nums',
                  active ? 'bg-[#E5F7F6] text-[#0B6E66]' : 'bg-slate-200/70 text-slate-600',
                )}
              >
                {num(o.count)}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// ------------------------------------------------------------------ status
const STATUS = {
  active: ['bg-emerald-50 text-emerald-700 ring-emerald-600/15', 'bg-emerald-500', 'Active'],
  trial: ['bg-sky-50 text-sky-700 ring-sky-600/15', 'bg-sky-500', 'Trial'],
  suspended: ['bg-rose-50 text-rose-700 ring-rose-600/15', 'bg-rose-500', 'Suspended'],
  archived: ['bg-slate-100 text-slate-600 ring-slate-500/15', 'bg-slate-400', 'Archived'],
  inactive: ['bg-slate-100 text-slate-600 ring-slate-500/15', 'bg-slate-400', 'Inactive'],
  onboarding: ['bg-amber-50 text-amber-800 ring-amber-600/20', 'bg-amber-500', 'Onboarding'],
  pending: ['bg-amber-50 text-amber-800 ring-amber-600/20', 'bg-amber-500', 'Pending'],
  invited: ['bg-amber-50 text-amber-800 ring-amber-600/20', 'bg-amber-500', 'Invited'],
  pending_payment: ['bg-amber-50 text-amber-800 ring-amber-600/20', 'bg-amber-500', 'Pending payment'],
  past_due: ['bg-orange-50 text-orange-800 ring-orange-600/20', 'bg-orange-500', 'Past due'],
  grace_period: ['bg-amber-50 text-amber-800 ring-amber-600/20', 'bg-amber-500', 'Grace period'],
  expired: ['bg-rose-50 text-rose-700 ring-rose-600/15', 'bg-rose-500', 'Expired'],
  cancelled: ['bg-slate-100 text-slate-600 ring-slate-500/15', 'bg-slate-400', 'Cancelled'],
  success: ['bg-emerald-50 text-emerald-700 ring-emerald-600/15', 'bg-emerald-500', 'Success'],
  failure: ['bg-rose-50 text-rose-700 ring-rose-600/15', 'bg-rose-500', 'Failed'],
  failed: ['bg-rose-50 text-rose-700 ring-rose-600/15', 'bg-rose-500', 'Failed'],
}

export function StatusBadge({ status, className = '' }) {
  const [tone, dot, text] = STATUS[status] || ['bg-slate-100 text-slate-600 ring-slate-500/15', 'bg-slate-400', null]
  const fallback = String(status || '—').replace(/_/g, ' ')
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ring-1 ring-inset', tone, className)}>
      <span className={cx('h-1.5 w-1.5 rounded-full', dot)} aria-hidden="true" />
      {text || fallback.charAt(0).toUpperCase() + fallback.slice(1)}
    </span>
  )
}

export function HospitalAvatar({ name, size = 'md' }) {
  const sizes = { sm: 'h-8 w-8 text-[11px]', md: 'h-9 w-9 text-xs', lg: 'h-12 w-12 text-sm' }
  return (
    <span
      aria-hidden="true"
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#E5F7F6] to-[#CDEDEA] font-bold text-[#0B6E66] ring-1 ring-inset ring-[#0D9488]/15',
        sizes[size],
      )}
    >
      {initials(name)}
    </span>
  )
}

// ------------------------------------------------------------------ feedback
export function Spinner({ className = 'h-5 w-5' }) {
  return <Loader2 className={cx('animate-spin text-slate-400', className)} aria-label="Loading" />
}

export function Skeleton({ className = '' }) {
  return <div className={cx('animate-pulse rounded-lg bg-slate-100', className)} aria-hidden="true" />
}

export function EmptyState({ icon: Icon = Info, title, description, action, className = '' }) {
  return (
    <div className={cx('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F0F7F6] text-[#0D9488] ring-1 ring-inset ring-[#0D9488]/10">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <p className="mt-3 text-sm font-semibold text-[#102A43]">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

// Shown in place of a list or chart whose data failed to load, so a failure
// never reads as "there is nothing here yet".
export function ErrorState({ title = 'This could not be loaded', message, onRetry, className = '' }) {
  return (
    <div role="alert" className={cx('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FFF5F4] text-[#C2413A] ring-1 ring-inset ring-[#F47770]/30">
        <AlertTriangle className="h-5 w-5" aria-hidden="true" />
      </span>
      <p className="mt-3 text-sm font-semibold text-[#102A43]">{title}</p>
      {message && <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-600">{message}</p>}
      {onRetry && (
        <Button className="mt-4" size="sm" icon={RefreshCw} onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}

export function Alert({ tone = 'error', children, className = '' }) {
  const tones = {
    error: ['border-[#F47770]/40 bg-[#FFF5F4] text-[#9F2F29]', AlertTriangle],
    warning: ['border-amber-200 bg-amber-50 text-amber-900', AlertTriangle],
    info: ['border-[#0D9488]/20 bg-[#F0FAF9] text-[#0B5F58]', Info],
    success: ['border-emerald-200 bg-emerald-50 text-emerald-800', CheckCircle2],
  }
  const [cls, Icon] = tones[tone] || tones.error
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px]', cls, className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 leading-relaxed">{children}</p>
    </div>
  )
}

export function Pagination({ page, pageSize, total, onPage, noun = 'item(s)' }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total ? (page - 1) * pageSize + 1 : 0
  const to = Math.min(total, page * pageSize)
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
      <p className="text-xs text-slate-500">
        {total ? (
          <>
            Showing <span className="font-semibold text-slate-700">{num(from)}</span>–<span className="font-semibold text-slate-700">{num(to)}</span> of{' '}
            <span className="font-semibold text-slate-700">{num(total)}</span> {noun}
          </>
        ) : (
          `0 ${noun}`
        )}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" icon={ChevronLeft} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
            Previous
          </Button>
          <span className="px-2 text-xs text-slate-500 tabular-nums">
            {page} / {pages}
          </span>
          <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
            Next
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ overlays
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

// Open dialogs, innermost last: only the top one answers Escape and Tab.
const dialogStack = []
// The page's own overflow, saved when the first dialog opens and put back when
// the last one closes. Saving it per dialog would restore the wrong value when
// dialogs close out of order (for example the panel closing under a modal).
let savedOverflow = ''

// When the element that opened a dialog has gone, focus the next dialog down,
// or else the page's main region, so focus never falls back to <body>.
function focusFallback() {
  const top = dialogStack[dialogStack.length - 1]
  if (top?.panel?.isConnected) {
    top.panel.focus()
    return
  }
  const main = document.getElementById('pa-main')
  if (main) main.focus({ preventScroll: true })
}

// Keeps keyboard focus inside an open dialog, locks page scroll, and gives
// focus back on close. Used by Modal, Drawer and the console's mobile menu.
export function useDialogFocus(open, panelRef, onClose) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return undefined
    const previous = document.activeElement
    const panel = panelRef.current
    if (!dialogStack.length) savedOverflow = document.body.style.overflow
    const token = { panel }
    dialogStack.push(token)
    document.body.style.overflow = 'hidden'
    // Focus a field marked data-autofocus, else the dialog itself: Tab then
    // moves into it, and no button is pre-selected for a stray Enter.
    ;(panel?.querySelector('[data-autofocus]') || panel)?.focus()
    const onKey = (e) => {
      if (dialogStack[dialogStack.length - 1] !== token) return
      if (e.key === 'Escape') {
        if (!closeRef.current) return
        e.stopPropagation()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab' || !panel) return
      // A dialog that is not displayed (the phone menu after the window grows
      // past its breakpoint) must not hold Tab.
      if (!panel.getClientRects().length) return
      const items = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0)
      const active = document.activeElement
      if (!items.length) {
        e.preventDefault()
        panel.focus()
        return
      }
      const firstEl = items[0]
      const lastEl = items[items.length - 1]
      // Focus on the dialog itself, outside it, or on something inside that is
      // not a Tab stop (a heading focused by script): bring it to the ends.
      if (active === panel || !panel.contains(active) || !items.includes(active)) {
        e.preventDefault()
        ;(e.shiftKey ? lastEl : firstEl).focus()
      } else if (e.shiftKey && active === firstEl) {
        e.preventDefault()
        lastEl.focus()
      } else if (!e.shiftKey && active === lastEl) {
        e.preventDefault()
        firstEl.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const at = dialogStack.indexOf(token)
      if (at !== -1) dialogStack.splice(at, 1)
      if (!dialogStack.length) document.body.style.overflow = savedOverflow
      const top = dialogStack[dialogStack.length - 1]
      const canReturn =
        previous && previous !== document.body && previous.isConnected && typeof previous.focus === 'function' && (!top || top.panel?.contains(previous))
      if (canReturn) previous.focus()
      else focusFallback()
    }
  }, [open, panelRef])
}

export function Modal({ open, title, description, icon: Icon, tone = 'default', onClose, children, footer, busy = false }) {
  const panelRef = useRef(null)
  const titleId = useId()
  const descId = useId()
  useDialogFocus(open, panelRef, busy ? null : onClose)
  if (!open) return null
  const iconTone = tone === 'danger' ? 'bg-rose-50 text-rose-600 ring-rose-600/10' : 'bg-[#E5F7F6] text-[#0D9488] ring-[#0D9488]/10'
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center p-4 sm:items-center">
      <div className="pa-fade-in absolute inset-0 bg-[#0B1F33]/45 backdrop-blur-[2px]" onClick={busy ? undefined : onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className="pa-pop-in relative w-full max-w-md rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/5 outline-none"
      >
        <div className="flex gap-4 px-6 pt-6">
          {Icon && (
            <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset', iconTone)}>
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold text-[#102A43]">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-sm leading-relaxed text-slate-600">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className={cx('-mt-1 -mr-2 h-8 w-8 shrink-0 cursor-pointer rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50', focusRing)}
            aria-label="Close"
          >
            <X className="mx-auto h-4 w-4" />
          </button>
        </div>
        {children && <div className="px-6 pt-4">{children}</div>}
        {footer && <div className="mt-6 flex justify-end gap-2 rounded-b-2xl border-t border-slate-100 bg-slate-50/70 px-6 py-3.5">{footer}</div>}
      </div>
    </div>
  )
}

export function Drawer({ open, onClose, labelledBy, children, width = 'max-w-2xl' }) {
  const panelRef = useRef(null)
  useDialogFocus(open, panelRef, onClose)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div className="pa-fade-in absolute inset-0 bg-[#0B1F33]/35 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={cx('pa-slide-in relative flex h-full w-full flex-col bg-[#F7FAFA] shadow-2xl outline-none', width)}
      >
        {children}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ toasts
const ToastContext = createContext(() => {})

export function useToast() {
  return useContext(ToastContext)
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const counter = useRef(0)
  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), [])
  const notify = useCallback(
    (message, { tone = 'success', duration } = {}) => {
      counter.current += 1
      const id = counter.current
      setToasts((list) => [...list.slice(-3), { id, message, tone }])
      const ms = duration ?? (tone === 'error' ? 0 : 7000)
      if (ms) setTimeout(() => dismiss(id), ms)
    },
    [dismiss],
  )
  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-24 z-[80] flex w-[min(26rem,calc(100vw-2rem))] flex-col gap-2 sm:right-6" aria-live="polite">
        {toasts.map((t) => {
          const Icon = t.tone === 'error' ? AlertTriangle : CheckCircle2
          return (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className="pa-pop-in pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg shadow-slate-900/10"
            >
              <Icon className={cx('mt-0.5 h-5 w-5 shrink-0', t.tone === 'error' ? 'text-rose-600' : 'text-emerald-600')} aria-hidden="true" />
              <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-slate-700">{t.message}</p>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className={cx('-m-1 h-7 w-7 shrink-0 cursor-pointer rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700', focusRing)}
                aria-label="Dismiss"
              >
                <X className="mx-auto h-4 w-4" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}
