import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clock } from 'lucide-react'
import { getISTCurrentTimeStr, getISTTodayDateStr } from '../utils/dateTime'
import {
  buildTimeSlotGroups,
  buildTimeSlots,
  filterAvailableTimeSlots,
  resolveAppointmentHoursConfig,
} from '../utils/appointmentHours'

const ACTIVE_GROUPS = buildTimeSlotGroups()
const ACTIVE_SLOTS = buildTimeSlots(resolveAppointmentHoursConfig())

export const AM_SLOTS = ACTIVE_SLOTS.filter((s) => s.hour < 12)
export const PM_SLOTS = ACTIVE_SLOTS.filter((s) => s.hour >= 12)
export const ALL_TIME_SLOTS = ACTIVE_SLOTS
export const TIME_SLOT_GROUPS = ACTIVE_GROUPS

function getCurrentISTMinutes() {
  const [hStr, mStr] = getISTCurrentTimeStr().split(':')
  const h = Number(hStr)
  const m = Number(mStr)
  if (Number.isNaN(h) || Number.isNaN(m)) return 0
  return h * 60 + m
}

export function getAvailableTimeSlots({
  selectedDate = '',
  bookedSlots = [],
  hidePastSlots = false,
  currentValue = '',
} = {}) {
  return filterAvailableTimeSlots({
    selectedDate,
    bookedSlots,
    hidePastSlots,
    currentValue,
    todayStr: getISTTodayDateStr(),
    currentMinutes: getCurrentISTMinutes(),
  })
}

function formatTime24Hour(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}/.test(String(hhmm).trim())) return ''
  const [hStr, mStr] = String(hhmm).trim().split(':')
  const h = Number(hStr)
  const m = Number(mStr)
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return ''
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function findGroupKeyForSlot(groups, hhmm) {
  const normalized = String(hhmm || '').trim().slice(0, 5)
  if (!normalized || !/^\d{2}:\d{2}$/.test(normalized)) return groups[0]?.key || 'AM'
  const hour = Number(normalized.split(':')[0])
  const match = groups.find((group) => group.slots.some((slot) => slot.hour === hour))
  return match?.key || groups[0]?.key || 'AM'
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
  const groups = TIME_SLOT_GROUPS
  const [isOpen, setIsOpen] = useState(false)
  const [activeTab, setActiveTab] = useState(() => findGroupKeyForSlot(groups, value || '09:00'))

  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const wasOpenRef = useRef(false)

  const disabledSet = useMemo(() => new Set(disabledSlots.map((s) => String(s || '').trim().slice(0, 5))), [disabledSlots])
  const bookedSet = useMemo(
    () => new Set((bookedSlots || []).map((s) => String(s || '').trim().slice(0, 5)).filter(Boolean)),
    [bookedSlots]
  )
  const normalizedValue = String(value || '').trim().slice(0, 5)

  const groupViewModels = useMemo(() => {
    const todayStr = getISTTodayDateStr()
    const isToday = Boolean(selectedDate) && String(selectedDate).slice(0, 10) === todayStr
    const currentMinutes = getCurrentISTMinutes()

    return groups.map((group) => {
      const displaySlots = group.slots
        .filter((slot) => !(hidePastSlots && isToday && slot.minutes <= currentMinutes))
        .map((slot) => {
          const isBooked = bookedSet.has(slot.value) && slot.value !== normalizedValue
          const isDisabled = disabledSet.has(slot.value)
          return {
            ...slot,
            isBooked,
            isDisabled,
            isAvailable: !isBooked && !isDisabled,
          }
        })
      const availableCount = displaySlots.filter((s) => s.isAvailable).length
      const bookedCount = displaySlots.filter((s) => s.isBooked).length
      return {
        ...group,
        displaySlots,
        availableCount,
        bookedCount,
      }
    })
  }, [groups, selectedDate, hidePastSlots, bookedSet, disabledSet, normalizedValue])

  // Initialize activeTab ONLY when the popup opens (false -> true), so clicking
  // Night / Morning / Afternoon / Evening never gets snapped back on re-renders.
  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current
    wasOpenRef.current = isOpen
    if (!justOpened) return

    const preferredKey = findGroupKeyForSlot(groups, value || getISTCurrentTimeStr())
    const preferredGroup = groupViewModels.find((g) => g.key === preferredKey)
    if (preferredGroup && preferredGroup.availableCount > 0) {
      setActiveTab(preferredKey)
      return
    }
    const firstWithAvailable = groupViewModels.find((g) => g.availableCount > 0)
    if (firstWithAvailable) {
      setActiveTab(firstWithAvailable.key)
      return
    }
    const firstWithAny = groupViewModels.find((g) => g.displaySlots.length > 0)
    setActiveTab(firstWithAny?.key || preferredKey)
  }, [isOpen, value, groups, groupViewModels])

  const [menuStyle, setMenuStyle] = useState({
    top: 0,
    left: 0,
    width: 392,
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
      const desiredWidth = groups.length > 2 ? 416 : 380
      const width = Math.min(vw - margin * 2, Math.max(desiredWidth, Math.min(rect.width, 440)))
      const left = Math.max(margin, Math.min(rect.left, vw - width - margin))
      const spaceBelow = Math.max(0, vh - rect.bottom - gap - margin)
      const spaceAbove = Math.max(0, rect.top - gap - margin)
      const preferredHeight = 360
      const openUpward = spaceBelow < preferredHeight && spaceAbove > spaceBelow
      if (openUpward) {
        setMenuStyle({
          bottom: Math.round(vh - rect.top + gap),
          top: undefined,
          left: Math.round(left),
          width: Math.round(width),
          maxHeight: Math.round(Math.min(440, spaceAbove)),
        })
      } else {
        setMenuStyle({
          top: Math.round(rect.bottom + gap),
          bottom: undefined,
          left: Math.round(left),
          width: Math.round(width),
          maxHeight: Math.round(Math.min(440, spaceBelow)),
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
  }, [isOpen, groups.length])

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

  const handleSelectSlot = (slot) => {
    if (!slot.isAvailable) return
    setIsOpen(false)
    if (onChange) {
      onChange({ target: { value: slot.value, name, id } })
    }
    triggerRef.current?.focus()
  }

  const displayText = formatTime24Hour(value)
  const hasErrorBorder = Boolean(error) || /\bborder-red-/.test(className)
  const activeGroup = groupViewModels.find((g) => g.key === activeTab) || groupViewModels[0]
  const totalAvailableCount = groupViewModels.reduce((sum, g) => sum + g.availableCount, 0)
  const tabGridCols = groups.length === 4 ? 'grid-cols-4' : 'grid-cols-2'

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
        <span className={`truncate ${displayText ? 'text-slate-900 font-normal' : 'text-slate-400 font-normal'}`}>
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
            className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-[0_12px_32px_rgba(15,23,42,0.14)] select-none"
          >
            {/* Period Segmented Tabs */}
            <div className={`mb-2 grid shrink-0 ${tabGridCols} gap-1 rounded-lg bg-slate-100/90 p-1`}>
              {groupViewModels.map((group) => {
                const isActive = group.key === activeGroup?.key
                const isTabEmpty = group.availableCount === 0 && group.bookedCount === 0 && (hidePastSlots || bookedSlots.length > 0)
                return (
                  <button
                    key={group.key}
                    type="button"
                    disabled={isTabEmpty}
                    onClick={() => setActiveTab(group.key)}
                    title={`${group.label} (${group.rangeLabel})`}
                    className={`flex flex-col items-center justify-center rounded-md px-1.5 py-1.5 text-[11px] transition ${
                      isTabEmpty
                        ? 'text-slate-300 cursor-not-allowed'
                        : isActive
                          ? 'bg-white text-[#0b7a53] font-bold shadow-xs cursor-pointer'
                          : 'text-slate-600 hover:text-slate-900 font-semibold cursor-pointer'
                    }`}
                  >
                    <span className="truncate max-w-full">
                      {groups.length > 2 ? group.label : `${group.label} (${group.rangeLabel})`}
                    </span>
                    <span className={`mt-0.5 text-[10px] font-medium ${isActive ? 'text-[#0b7a53]/80' : 'text-slate-400'}`}>
                      {group.availableCount} {group.availableCount === 1 ? 'slot' : 'slots'}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* Active range & compact summary */}
            {activeGroup && (
              <div className="mb-2 flex shrink-0 items-center justify-between px-0.5 text-[10px] text-slate-500">
                <span className="font-medium text-slate-600">{activeGroup.rangeLabel}</span>
                <span>
                  {totalAvailableCount} available
                  {activeGroup.bookedCount > 0 ? ` · ${activeGroup.bookedCount} booked` : ''}
                </span>
              </div>
            )}

            {/* 4-column 15-minute slot grid */}
            <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
              {!activeGroup || activeGroup.displaySlots.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-8 text-center">
                  <Clock className="mb-1.5 h-5 w-5 text-slate-400" />
                  <p className="text-xs font-semibold text-slate-600">
                    No available slots
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    All {activeGroup?.emptyLabel || 'period'} slots are booked or have passed.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-1.5">
                  {activeGroup.displaySlots.map((slot) => {
                    const isSelected = normalizedValue === slot.value
                    return (
                      <button
                        key={slot.value}
                        type="button"
                        disabled={!slot.isAvailable}
                        onClick={() => handleSelectSlot(slot)}
                        title={slot.isBooked ? `${slot.label} — Already booked` : slot.isDisabled ? `${slot.label} — Unavailable` : slot.label}
                        className={`rounded-lg border px-1.5 py-2 text-[11px] font-normal leading-tight transition whitespace-nowrap ${
                          slot.isBooked
                            ? 'border-rose-200 bg-rose-50/70 text-rose-400 cursor-not-allowed'
                            : slot.isDisabled
                              ? 'border-slate-200/70 bg-slate-100 text-slate-300 cursor-not-allowed opacity-65'
                              : isSelected
                                ? 'border-[#0b7a53] bg-[#0b7a53] text-white shadow-sm cursor-pointer'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-[#0b7a53] hover:bg-[#e9f3f0]/70 hover:text-[#0b7a53] cursor-pointer'
                        }`}
                      >
                        <span className={`block ${slot.isBooked ? 'line-through' : ''}`}>{slot.label}</span>
                        {slot.isBooked && (
                          <span className="block text-[9px] font-semibold uppercase tracking-wide text-rose-500">
                            Booked
                          </span>
                        )}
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
