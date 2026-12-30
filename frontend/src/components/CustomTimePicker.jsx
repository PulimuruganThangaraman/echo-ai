import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clock } from 'lucide-react'
import { getISTTodayDateStr } from '../utils/dateTime'

function buildSlots(startHour, endHour, period) {
  const slots = []
  for (let h = startHour; h <= endHour; h++) {
    for (let m = 0; m < 60; m += 15) {
      const value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
      const hour12 = h % 12 === 0 ? 12 : h % 12
      const label = `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`
      slots.push({ value, label, minutes: h * 60 + m })
    }
  }
  return slots
}

export const AM_SLOTS = buildSlots(8, 11, 'AM')
export const PM_SLOTS = [
  ...buildSlots(12, 19, 'PM'),
  { value: '20:00', label: '08:00 PM', minutes: 20 * 60 },
]
export const ALL_TIME_SLOTS = [...AM_SLOTS, ...PM_SLOTS]

export function getAvailableTimeSlots({
  selectedDate = '',
  bookedSlots = [],
  hidePastSlots = false,
  currentValue = '',
} = {}) {
  const bookedSet = new Set(
    (bookedSlots || [])
      .map((s) => String(s || '').trim().slice(0, 5))
      .filter(Boolean)
  )
  const normalizedCurrent = String(currentValue || '').trim().slice(0, 5)
  const todayStr = getISTTodayDateStr()
  const isToday = Boolean(selectedDate) && String(selectedDate).slice(0, 10) === todayStr
  const now = new Date()
  const currentMinutes = now.getHours() * 60 + now.getMinutes()

  const filterList = (list) =>
    list.filter((slot) => {
      if (hidePastSlots && isToday && slot.minutes <= currentMinutes) {
        return false
      }
      if (bookedSet.has(slot.value) && slot.value !== normalizedCurrent) {
        return false
      }
      return true
    })

  const am = filterList(AM_SLOTS)
  const pm = filterList(PM_SLOTS)
  return { am, pm, all: [...am, ...pm] }
}

function formatTime12Hour(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}/.test(String(hhmm).trim())) return ''
  const [hStr, mStr] = String(hhmm).trim().split(':')
  const h = Number(hStr)
  const m = Number(mStr)
  if (Number.isNaN(h) || Number.isNaN(m)) return ''
  const period = h >= 12 ? 'PM' : 'AM'
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`
}

export default function CustomTimePicker({
  value = '',
  onChange,
  disabledSlots = [],
  bookedSlots = [],
  selectedDate = '',
  hidePastSlots = false,
  placeholder = 'Select time',
  disabled = false,
  error = false,
  className = '',
  id,
  name,
  'aria-label': ariaLabel,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [activeTab, setActiveTab] = useState(() => {
    const hour = value ? Number(String(value).split(':')[0]) : 9
    return !Number.isNaN(hour) && hour >= 12 ? 'PM' : 'AM'
  })

  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)

  const disabledSet = useMemo(() => new Set(disabledSlots.map(String)), [disabledSlots])
  const { am: availableAmSlots, pm: availablePmSlots } = useMemo(
    () =>
      getAvailableTimeSlots({
        selectedDate,
        bookedSlots,
        hidePastSlots,
        currentValue: value,
      }),
    [selectedDate, bookedSlots, hidePastSlots, value]
  )

  useEffect(() => {
    if (!isOpen) return
    const hour = value ? Number(String(value).split(':')[0]) : 9
    const preferred = !Number.isNaN(hour) && hour >= 12 ? 'PM' : 'AM'
    if (hidePastSlots || bookedSlots.length > 0) {
      if (preferred === 'AM' && availableAmSlots.length === 0 && availablePmSlots.length > 0) {
        setActiveTab('PM')
        return
      }
      if (preferred === 'PM' && availablePmSlots.length === 0 && availableAmSlots.length > 0) {
        setActiveTab('AM')
        return
      }
    }
    setActiveTab(preferred)
  }, [isOpen, value, hidePastSlots, bookedSlots.length, availableAmSlots.length, availablePmSlots.length])

  const [menuStyle, setMenuStyle] = useState({
    top: 0,
    left: 0,
    width: 360,
    maxHeight: 380,
  })

  useLayoutEffect(() => {
    if (!isOpen) return undefined
    const updatePosition = () => {
      const triggerEl = triggerRef.current
      if (!triggerEl) return
      const rect = triggerEl.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const margin = 12
      const gap = 6
      const width = Math.max(360, Math.min(400, Math.max(rect.width, 360)))
      const left = Math.max(margin, Math.min(rect.left, vw - width - margin))
      const spaceBelow = Math.max(0, vh - rect.bottom - gap - margin)
      const spaceAbove = Math.max(0, rect.top - gap - margin)
      const preferredHeight = 320
      const openUpward = spaceBelow < preferredHeight && spaceAbove > spaceBelow
      if (openUpward) {
        setMenuStyle({
          bottom: Math.round(vh - rect.top + gap),
          top: undefined,
          left: Math.round(left),
          width: Math.round(width),
          maxHeight: Math.round(Math.min(420, spaceAbove)),
        })
      } else {
        setMenuStyle({
          top: Math.round(rect.bottom + gap),
          bottom: undefined,
          left: Math.round(left),
          width: Math.round(width),
          maxHeight: Math.round(Math.min(420, spaceBelow)),
        })
      }
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [isOpen])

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

  const handleSelectSlot = (slotVal) => {
    if (disabledSet.has(slotVal)) return
    setIsOpen(false)
    if (onChange) {
      onChange({ target: { value: slotVal, name, id } })
    }
    triggerRef.current?.focus()
  }

  const displayText = formatTime12Hour(value)
  const hasErrorBorder = Boolean(error) || /\bborder-red-/.test(className)
  const visibleSlots = activeTab === 'AM' ? availableAmSlots : availablePmSlots
  const amCount = availableAmSlots.length
  const pmCount = availablePmSlots.length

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
        <Clock className={`h-3.5 w-3.5 shrink-0 ${isOpen ? 'text-[#0b7a53]' : 'text-slate-400'}`} />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="dialog"
            aria-label="Select appointment time"
            style={{
              position: 'fixed',
              ...(menuStyle.bottom !== undefined
                ? { bottom: `${menuStyle.bottom}px` }
                : { top: `${menuStyle.top}px` }),
              left: `${menuStyle.left}px`,
              width: `${menuStyle.width}px`,
              maxHeight: `${menuStyle.maxHeight}px`,
              zIndex: 9999,
            }}
            className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 shadow-[0_12px_32px_rgba(15,23,42,0.14)] select-none"
          >
            {/* AM / PM Segmented Tabs */}
            <div className="mb-3 grid shrink-0 grid-cols-2 gap-1.5 rounded-lg bg-slate-100/90 p-1">
              <button
                type="button"
                disabled={amCount === 0 && (hidePastSlots || bookedSlots.length > 0)}
                onClick={() => setActiveTab('AM')}
                className={`flex flex-col items-center justify-center rounded-md px-2.5 py-2 text-xs transition ${
                  amCount === 0 && (hidePastSlots || bookedSlots.length > 0)
                    ? 'text-slate-300 cursor-not-allowed'
                    : activeTab === 'AM'
                      ? 'bg-white text-[#0b7a53] font-bold shadow-xs cursor-pointer'
                      : 'text-slate-600 hover:text-slate-900 font-semibold cursor-pointer'
                }`}
              >
                <span>Morning (08:00 – 11:45 AM)</span>
                <span className={`mt-0.5 text-[10px] font-medium ${activeTab === 'AM' ? 'text-[#0b7a53]/80' : 'text-slate-400'}`}>
                  {amCount} {amCount === 1 ? 'slot' : 'slots'}
                </span>
              </button>
              <button
                type="button"
                disabled={pmCount === 0 && (hidePastSlots || bookedSlots.length > 0)}
                onClick={() => setActiveTab('PM')}
                className={`flex flex-col items-center justify-center rounded-md px-2.5 py-2 text-xs transition ${
                  pmCount === 0 && (hidePastSlots || bookedSlots.length > 0)
                    ? 'text-slate-300 cursor-not-allowed'
                    : activeTab === 'PM'
                      ? 'bg-white text-[#0b7a53] font-bold shadow-xs cursor-pointer'
                      : 'text-slate-600 hover:text-slate-900 font-semibold cursor-pointer'
                }`}
              >
                <span>Afternoon / Evening (12:00 – 08:00 PM)</span>
                <span className={`mt-0.5 text-[10px] font-medium ${activeTab === 'PM' ? 'text-[#0b7a53]/80' : 'text-slate-400'}`}>
                  {pmCount} {pmCount === 1 ? 'slot' : 'slots'}
                </span>
              </button>
            </div>

            {/* 4-column 15-minute slot grid */}
            <div className="min-h-0 flex-1 overflow-y-auto">
              {visibleSlots.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-8 text-center">
                  <Clock className="mb-1.5 h-5 w-5 text-slate-400" />
                  <p className="text-xs font-semibold text-slate-600">
                    No available slots
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    All {activeTab === 'AM' ? 'morning' : 'afternoon'} slots are booked or have passed.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  {visibleSlots.map((slot) => {
                    const isSelected = String(value).slice(0, 5) === slot.value
                    const isSlotDisabled = disabledSet.has(slot.value)
                    return (
                      <button
                        key={slot.value}
                        type="button"
                        disabled={isSlotDisabled}
                        onClick={() => handleSelectSlot(slot.value)}
                        className={`rounded-lg border px-2 py-2.5 text-[11px] transition whitespace-nowrap ${
                          isSlotDisabled
                            ? 'border-slate-200/70 bg-slate-100 text-slate-300 cursor-not-allowed opacity-65'
                            : isSelected
                              ? 'border-[#0b7a53] bg-[#0b7a53] text-white font-semibold shadow-sm cursor-pointer'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-[#0b7a53] hover:bg-[#e9f3f0]/70 hover:text-[#0b7a53] font-medium cursor-pointer'
                        }`}
                      >
                        {slot.label}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
