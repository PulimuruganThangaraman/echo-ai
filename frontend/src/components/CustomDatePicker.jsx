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

  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)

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
        triggerRef.current?.focus()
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

  const commitDate = (nextYmd) => {
    setIsOpen(false)
    if (onChange) {
      onChange({ target: { value: nextYmd, name, id } })
    }
    triggerRef.current?.focus()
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

  const displayText = formatDisplayDate(value)
  const hasErrorBorder = Boolean(error) || /\bborder-red-/.test(className)

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        ref={triggerRef}
        id={id}
        name={name}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-xs outline-none transition ${
          className || ''
        } ${
          disabled
            ? 'bg-slate-100 text-slate-500 cursor-not-allowed opacity-75'
            : 'cursor-pointer hover:border-slate-300'
        } ${
          isOpen && !disabled
            ? hasErrorBorder
              ? 'border-red-500 ring-2 ring-red-100'
              : '!border-[#0b7a53] ring-2 ring-emerald-100'
            : ''
        }`}
      >
        <span className={`truncate ${displayText ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>
          {displayText || placeholder}
        </span>
        <CalendarIcon className={`h-3.5 w-3.5 shrink-0 ${isOpen ? 'text-[#0b7a53]' : 'text-slate-400'}`} />
      </button>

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

            {pickerMode === 'years' && (
              <div className="grid grid-cols-3 gap-1.5 py-1">
                {yearList.map((yr) => {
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
            )}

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
