import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Calendar as CalendarIcon, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useDropdownPosition } from '../utils/useDropdownPosition'

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function parseYmd(str) {
  if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(String(str).trim())) return null
  const [y, m, d] = String(str).trim().split('-').map(Number)
  return { year: y, month: m - 1, day: d }
}

function formatYmd(year, monthIdx, day) {
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function formatDisplayDate(str) {
  const parsed = parseYmd(str)
  if (!parsed) return ''
  return `${String(parsed.day).padStart(2, '0')}/${String(parsed.month + 1).padStart(2, '0')}/${parsed.year}`
}

function ymdToSegments(str) {
  const parsed = parseYmd(str)
  if (!parsed) return { day: '', month: '', year: '' }
  return {
    day: String(parsed.day).padStart(2, '0'),
    month: String(parsed.month + 1).padStart(2, '0'),
    year: String(parsed.year),
  }
}

function parseManualDisplayDate(raw, min = '', max = '') {
  const normalized = String(raw || '').trim().replace(/[-.]/g, '/')
  const match = normalized.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (!match) {
    return { valid: false, error: 'Enter a valid date (DD/MM/YYYY)' }
  }
  const day = Number(match[1])
  const month = Number(match[2])
  const year = Number(match[3])
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, error: 'Enter a valid date (DD/MM/YYYY)' }
  }
  const dt = new Date(year, month - 1, day)
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
    return { valid: false, error: 'Enter a valid date (DD/MM/YYYY)' }
  }
  const ymd = formatYmd(year, month - 1, day)
  if (min && ymd < min) {
    return { valid: false, error: `Date must be on or after ${formatDisplayDate(min)}` }
  }
  if (max && ymd > max) {
    return { valid: false, error: `Date must be on or before ${formatDisplayDate(max)}` }
  }
  return { valid: true, ymd, formatted: formatDisplayDate(ymd) }
}

function formatTypedDateInput(raw, prev) {
  const cleaned = String(raw || '').replace(/[^\d/]/g, '').replace(/\/{2,}/g, '/')
  if (cleaned.length < String(prev || '').length) {
    return cleaned.slice(0, 10)
  }
  const digits = cleaned.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) {
    return digits.length === 2 && !cleaned.endsWith('/') ? `${digits}/` : cleaned.slice(0, 10)
  }
  if (digits.length <= 4) {
    const base = `${digits.slice(0, 2)}/${digits.slice(2)}`
    return digits.length === 4 && !cleaned.endsWith('/') ? `${base}/` : base
  }
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`
}

function getTodayYmdIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

export default function CustomDatePicker({
  value = '',
  onChange,
  min = '',
  max = '',
  placeholder = 'DD/MM/YYYY',
  disabled = false,
  error = false,
  className = '',
  id,
  name,
  'aria-label': ariaLabel,
}) {
  const todayYmd = getTodayYmdIST()
  const parsedSelected = parseYmd(value)
  const parsedToday = parseYmd(todayYmd)

  const [isOpen, setIsOpen] = useState(false)
  const [pickerMode, setPickerMode] = useState('days') // 'days' | 'months' | 'years'
  const [viewYear, setViewYear] = useState(() => parsedSelected?.year ?? parsedToday.year)
  const [viewMonth, setViewMonth] = useState(() => parsedSelected?.month ?? parsedToday.month)
  const [segments, setSegments] = useState(() => ymdToSegments(value))
  const [invalidError, setInvalidError] = useState('')

  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const dayRef = useRef(null)
  const monthRef = useRef(null)
  const yearRef = useRef(null)
  const menuRef = useRef(null)
  const lastEmittedYmdRef = useRef(value || '')

  useEffect(() => {
    if ((value || '') === (lastEmittedYmdRef.current || '')) return
    lastEmittedYmdRef.current = value || ''
    setSegments(ymdToSegments(value))
    setInvalidError('')
  }, [value])

  useEffect(() => {
    if (isOpen) {
      const target = parseYmd(value) || parseYmd(todayYmd)
      setViewYear(target.year)
      setViewMonth(target.month)
      setPickerMode('days')
    }
  }, [isOpen, value, todayYmd])

  const menuStyle = useDropdownPosition({
    isOpen,
    triggerRef,
    menuRef,
    onClose: () => setIsOpen(false),
    maxMenuHeight: 340,
    minWidth: 280,
  })

  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (e) => {
      const inContainer = containerRef.current && containerRef.current.contains(e.target)
      const inMenu = menuRef.current && menuRef.current.contains(e.target)
      if (!inContainer && !inMenu) setIsOpen(false)
    }
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setIsOpen(false)
        dayRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [isOpen])

  const isDateDisabled = (ymd) => {
    if (min && ymd < min) return true
    if (max && ymd > max) return true
    return false
  }

  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay()
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate()

    const cells = []
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const day = daysInPrevMonth - i
      const prevM = viewMonth === 0 ? 11 : viewMonth - 1
      const prevY = viewMonth === 0 ? viewYear - 1 : viewYear
      cells.push({
        day,
        ymd: formatYmd(prevY, prevM, day),
        inCurrentMonth: false,
      })
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        day: d,
        ymd: formatYmd(viewYear, viewMonth, d),
        inCurrentMonth: true,
      })
    }
    const remaining = 42 - cells.length
    for (let d = 1; d <= remaining; d++) {
      const nextM = viewMonth === 11 ? 0 : viewMonth + 1
      const nextY = viewMonth === 11 ? viewYear + 1 : viewYear
      cells.push({
        day: d,
        ymd: formatYmd(nextY, nextM, d),
        inCurrentMonth: false,
      })
    }
    return cells
  }, [viewYear, viewMonth])

  const yearBlockStart = Math.floor(viewYear / 12) * 12
  const yearList = Array.from({ length: 12 }, (_, i) => yearBlockStart + i)

  const emitYmd = (nextYmd) => {
    lastEmittedYmdRef.current = nextYmd
    if (onChange) {
      onChange({ target: { value: nextYmd, name, id } })
    }
  }

  const commitDate = (nextYmd) => {
    setIsOpen(false)
    setSegments(ymdToSegments(nextYmd))
    setInvalidError('')
    emitYmd(nextYmd)
    yearRef.current?.focus()
  }

  const evaluateSegments = (nextSegs, showPartialError = false) => {
    const { day, month, year } = nextSegs
    if (!day && !month && !year) {
      setInvalidError('')
      if (lastEmittedYmdRef.current !== '') {
        emitYmd('')
      }
      return
    }

    if (day.length < 2 || month.length < 2 || year.length < 4) {
      setInvalidError(showPartialError ? 'Enter a valid date (DD/MM/YYYY)' : '')
      if (lastEmittedYmdRef.current !== '') {
        emitYmd('')
      }
      return
    }

    const result = parseManualDisplayDate(`${day}/${month}/${year}`, min, max)
    if (result.valid) {
      setInvalidError('')
      const parsed = parseYmd(result.ymd)
      if (parsed) {
        setViewYear(parsed.year)
        setViewMonth(parsed.month)
      }
      if (lastEmittedYmdRef.current !== result.ymd) {
        emitYmd(result.ymd)
      }
    } else {
      setInvalidError(result.error)
      if (lastEmittedYmdRef.current !== '') {
        emitYmd('')
      }
    }
  }

  const handleSegmentChange = (part, rawVal) => {
    if (rawVal.includes('/')) {
      const cleanedNoSlash = rawVal.replace(/\D/g, '')
      if (part === 'day' && cleanedNoSlash) {
        const padded = cleanedNoSlash.slice(0, 2).padStart(2, '0')
        const nextSegs = { ...segments, day: padded }
        setSegments(nextSegs)
        evaluateSegments(nextSegs, false)
        monthRef.current?.focus()
        monthRef.current?.select()
        return
      }
      if (part === 'month' && cleanedNoSlash) {
        const padded = cleanedNoSlash.slice(0, 2).padStart(2, '0')
        const nextSegs = { ...segments, month: padded }
        setSegments(nextSegs)
        evaluateSegments(nextSegs, false)
        yearRef.current?.focus()
        yearRef.current?.select()
        return
      }
    }

    const maxLen = part === 'year' ? 4 : 2
    const digits = rawVal.replace(/\D/g, '').slice(0, maxLen)
    const nextSegs = { ...segments, [part]: digits }
    setSegments(nextSegs)
    evaluateSegments(nextSegs, false)

    if (part === 'day' && digits.length === 2) {
      monthRef.current?.focus()
      monthRef.current?.select()
    } else if (part === 'month' && digits.length === 2) {
      yearRef.current?.focus()
      yearRef.current?.select()
    }
  }

  const handleSegmentKeyDown = (part, e) => {
    if (e.key === 'ArrowDown' && !isOpen && !disabled) {
      e.preventDefault()
      setIsOpen(true)
      return
    }

    const inputEl = e.currentTarget
    const val = inputEl.value
    const selStart = inputEl.selectionStart ?? 0
    const selEnd = inputEl.selectionEnd ?? 0

    if (e.key === '/' || e.key === 'ArrowRight') {
      if (e.key === '/' || (selStart === val.length && selEnd === val.length)) {
        if (part === 'day') {
          e.preventDefault()
          monthRef.current?.focus()
          monthRef.current?.select()
        } else if (part === 'month') {
          e.preventDefault()
          yearRef.current?.focus()
          yearRef.current?.select()
        }
      }
      return
    }

    if (e.key === 'ArrowLeft') {
      if (selStart === 0 && selEnd === 0) {
        if (part === 'year') {
          e.preventDefault()
          monthRef.current?.focus()
          monthRef.current?.select()
        } else if (part === 'month') {
          e.preventDefault()
          dayRef.current?.focus()
          dayRef.current?.select()
        }
      }
      return
    }

    if (e.key === 'Backspace' && val === '' && selStart === 0 && selEnd === 0) {
      if (part === 'year') {
        e.preventDefault()
        monthRef.current?.focus()
      } else if (part === 'month') {
        e.preventDefault()
        dayRef.current?.focus()
      }
    }
  }

  const handleContainerBlur = (e) => {
    if (containerRef.current && containerRef.current.contains(e.relatedTarget)) {
      return
    }
    evaluateSegments(segments, true)
  }

  const handlePrev = () => {
    if (pickerMode === 'years') {
      setViewYear((y) => y - 12)
      return
    }
    if (pickerMode === 'months') {
      setViewYear((y) => y - 1)
      return
    }
    if (viewMonth === 0) {
      setViewMonth(11)
      setViewYear((y) => y - 1)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const handleNext = () => {
    if (pickerMode === 'years') {
      setViewYear((y) => y + 12)
      return
    }
    if (pickerMode === 'months') {
      setViewYear((y) => y + 1)
      return
    }
    if (viewMonth === 11) {
      setViewMonth(0)
      setViewYear((y) => y + 1)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const hasErrorBorder = Boolean(error || invalidError) || /\bborder-red-/.test(className)

  return (
    <div ref={containerRef} onBlur={handleContainerBlur} className="relative w-full">
      <div
        ref={triggerRef}
        onClick={(e) => {
          if (disabled) return
          const isCalendarButton =
            e.target instanceof Element && Boolean(e.target.closest('button[aria-label="Open calendar"]'))
          if (isCalendarButton) return
          setIsOpen(true)
          const isInputEl =
            e.target === dayRef.current ||
            e.target === monthRef.current ||
            e.target === yearRef.current
          if (!isInputEl) {
            if (!segments.day) dayRef.current?.focus()
            else if (!segments.month) monthRef.current?.focus()
            else yearRef.current?.focus()
          }
        }}
        className={`flex h-9 w-full items-center justify-between gap-1 rounded-lg border bg-white px-3 text-xs outline-none transition ${
          className || ''
        } ${
          disabled
            ? 'bg-slate-100 text-slate-500 cursor-not-allowed opacity-75'
            : 'hover:border-slate-300 cursor-pointer'
        } ${
          invalidError
            ? '!border-red-400 focus-within:!border-red-500 focus-within:ring-2 focus-within:ring-red-100'
            : isOpen && !disabled
              ? hasErrorBorder
                ? 'border-red-500 ring-2 ring-red-100'
                : '!border-[#0b7a53] ring-2 ring-emerald-100'
              : hasErrorBorder
                ? 'focus-within:border-red-500 focus-within:ring-2 focus-within:ring-red-100'
                : 'focus-within:!border-[#0b7a53] focus-within:ring-2 focus-within:ring-emerald-100'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-0.5 text-xs">
          <input
            ref={dayRef}
            id={id}
            name={name ? `${name}_day` : undefined}
            type="text"
            inputMode="numeric"
            maxLength={2}
            disabled={disabled}
            aria-label={`${ariaLabel || 'Date'} day`}
            aria-invalid={Boolean(error || invalidError)}
            placeholder="DD"
            value={segments.day}
            onChange={(e) => handleSegmentChange('day', e.target.value)}
            onKeyDown={(e) => handleSegmentKeyDown('day', e)}
            className={`w-[2.2ch] bg-transparent text-center text-xs outline-none placeholder:text-slate-400 ${
              disabled ? 'cursor-not-allowed text-slate-500 font-normal' : 'text-slate-900 font-normal'
            }`}
          />
          <span className="text-slate-400 select-none">/</span>
          <input
            ref={monthRef}
            name={name ? `${name}_month` : undefined}
            type="text"
            inputMode="numeric"
            maxLength={2}
            disabled={disabled}
            aria-label={`${ariaLabel || 'Date'} month`}
            aria-invalid={Boolean(error || invalidError)}
            placeholder="MM"
            value={segments.month}
            onChange={(e) => handleSegmentChange('month', e.target.value)}
            onKeyDown={(e) => handleSegmentKeyDown('month', e)}
            className={`w-[2.5ch] bg-transparent text-center text-xs outline-none placeholder:text-slate-400 ${
              disabled ? 'cursor-not-allowed text-slate-500 font-normal' : 'text-slate-900 font-normal'
            }`}
          />
          <span className="text-slate-400 select-none">/</span>
          <input
            ref={yearRef}
            name={name ? `${name}_year` : undefined}
            type="text"
            inputMode="numeric"
            maxLength={4}
            disabled={disabled}
            aria-label={`${ariaLabel || 'Date'} year`}
            aria-invalid={Boolean(error || invalidError)}
            placeholder="YYYY"
            value={segments.year}
            onChange={(e) => handleSegmentChange('year', e.target.value)}
            onKeyDown={(e) => handleSegmentKeyDown('year', e)}
            className={`w-[4.2ch] bg-transparent text-center text-xs outline-none placeholder:text-slate-400 ${
              disabled ? 'cursor-not-allowed text-slate-500 font-normal' : 'text-slate-900 font-normal'
            }`}
          />
        </div>
        <button
          type="button"
          disabled={disabled}
          aria-label="Open calendar"
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          onClick={(e) => {
            e.stopPropagation()
            if (!disabled) setIsOpen((prev) => !prev)
          }}
          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded transition ${
            disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-slate-100'
          }`}
        >
          <CalendarIcon className={`h-3.5 w-3.5 shrink-0 ${isOpen ? 'text-[#0b7a53]' : 'text-slate-400'}`} />
        </button>
      </div>
      {invalidError && (
        <p className="mt-1 text-[11px] font-medium text-red-600">{invalidError}</p>
      )}

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="dialog"
            aria-label="Choose date"
            data-datepicker-popover="true"
            style={{
              position: 'fixed',
              ...(menuStyle.bottom !== undefined
                ? { bottom: `${menuStyle.bottom}px` }
                : { top: `${menuStyle.top}px` }),
              left: `${menuStyle.left}px`,
              width: `${Math.max(280, Math.min(310, menuStyle.width))}px`,
              maxHeight: `${menuStyle.maxHeight}px`,
              zIndex: 9999,
            }}
            className="overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl select-none"
          >
            {/* Header: Prev / Month-Year / Next */}
            <div className="mb-2.5 flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={handlePrev}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition cursor-pointer"
                aria-label="Previous"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPickerMode((m) => (m === 'months' ? 'days' : 'months'))}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 hover:bg-[#e9f3f0] hover:text-[#1f6b58] transition cursor-pointer"
                >
                  <span>{MONTHS[viewMonth]}</span>
                  <ChevronDown className="h-3 w-3 text-slate-400" />
                </button>
                <button
                  type="button"
                  onClick={() => setPickerMode((m) => (m === 'years' ? 'days' : 'years'))}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 hover:bg-[#e9f3f0] hover:text-[#1f6b58] transition cursor-pointer"
                >
                  <span>{pickerMode === 'years' ? `${yearBlockStart}–${yearBlockStart + 11}` : viewYear}</span>
                  <ChevronDown className="h-3 w-3 text-slate-400" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleNext}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition cursor-pointer"
                aria-label="Next"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Body: Days / Months / Years */}
            {pickerMode === 'days' && (
              <>
                <div className="mb-1 grid grid-cols-7 text-center">
                  {WEEKDAYS.map((wd) => (
                    <div key={wd} className="py-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                      {wd}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-0.5 text-center">
                  {calendarCells.map((cell) => {
                    const cellDisabled = isDateDisabled(cell.ymd)
                    const isSelected = value === cell.ymd
                    const isToday = todayYmd === cell.ymd
                    return (
                      <button
                        key={cell.ymd}
                        type="button"
                        disabled={cellDisabled}
                        onClick={() => !cellDisabled && commitDate(cell.ymd)}
                        className={`h-8 w-full rounded-lg text-xs transition ${
                          cellDisabled
                            ? 'text-slate-300 cursor-not-allowed'
                            : isSelected
                              ? 'bg-[#0b7a53] text-white font-bold shadow-2xs cursor-pointer'
                              : isToday
                                ? 'bg-[#e9f3f0] text-[#1f6b58] font-bold ring-1 ring-[#0b7a53]/30 hover:bg-[#dceee8] cursor-pointer'
                                : cell.inCurrentMonth
                                  ? 'text-slate-700 font-medium hover:bg-slate-100 cursor-pointer'
                                  : 'text-slate-400 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        {cell.day}
                      </button>
                    )
                  })}
                </div>
              </>
            )}

            {pickerMode === 'months' && (
              <div className="grid grid-cols-3 gap-1.5 py-1">
                {SHORT_MONTHS.map((mLabel, mIdx) => {
                  const isCurrent = mIdx === viewMonth
                  return (
                    <button
                      key={mLabel}
                      type="button"
                      onClick={() => {
                        setViewMonth(mIdx)
                        setPickerMode('days')
                      }}
                      className={`rounded-lg py-2 text-xs transition cursor-pointer ${
                        isCurrent
                          ? 'bg-[#0b7a53] text-white font-bold'
                          : 'text-slate-700 font-medium hover:bg-[#e9f3f0] hover:text-[#1f6b58]'
                      }`}
                    >
                      {mLabel}
                    </button>
                  )
                })}
              </div>
            )}

            {pickerMode === 'years' && (() => {
              const maxYr = max ? (parseYmd(max)?.year ?? parsedToday.year) : parsedToday.year + 10
              const minYr = min ? (parseYmd(min)?.year ?? 1900) : 1900
              const count = Math.max(1, maxYr - minYr + 1)
              return (
                <div className="grid max-h-52 grid-cols-3 gap-1.5 overflow-y-auto py-1 pr-0.5">
                  {Array.from({ length: count }, (_, idx) => maxYr - idx).map((yr) => {
                    const isCurrent = yr === viewYear
                    return (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => {
                          setViewYear(yr)
                          setPickerMode('days')
                        }}
                        className={`rounded-lg py-2 text-xs transition cursor-pointer ${
                          isCurrent
                            ? 'bg-[#0b7a53] text-white font-bold'
                            : 'text-slate-700 font-medium hover:bg-[#e9f3f0] hover:text-[#1f6b58]'
                        }`}
                      >
                        {yr}
                      </button>
                    )
                  })}
                </div>
              )
            })()}

            {/* Footer: Clear & Today */}
            <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2">
              <button
                type="button"
                onClick={() => commitDate('')}
                className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={isDateDisabled(todayYmd)}
                onClick={() => !isDateDisabled(todayYmd) && commitDate(todayYmd)}
                className="rounded-lg px-2.5 py-1 text-xs font-semibold text-[#0b7a53] hover:bg-[#e9f3f0] disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
              >
                Today
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
