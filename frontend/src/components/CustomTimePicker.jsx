import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clock } from 'lucide-react'
import { useDropdownPosition } from '../utils/useDropdownPosition'

function buildSlots(startHour, endHour, period) {
  const slots = []
  for (let h = startHour; h <= endHour; h++) {
    for (let m = 0; m < 60; m += 15) {
      const value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
      const hour12 = h % 12 === 0 ? 12 : h % 12
      const label = `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`
      slots.push({ value, label })
    }
  }
  return slots
}

const AM_SLOTS = buildSlots(8, 11, 'AM')
const PM_SLOTS = buildSlots(12, 17, 'PM')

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

  useEffect(() => {
    if (!isOpen) return
    const hour = value ? Number(String(value).split(':')[0]) : 9
    setActiveTab(!Number.isNaN(hour) && hour >= 12 ? 'PM' : 'AM')
  }, [isOpen, value])

  const menuStyle = useDropdownPosition({
    isOpen,
    triggerRef,
    menuRef,
    onClose: () => setIsOpen(false),
    maxMenuHeight: 320,
    minWidth: 340,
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
  const visibleSlots = activeTab === 'AM' ? AM_SLOTS : PM_SLOTS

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
              width: `${Math.max(340, Math.min(380, menuStyle.width))}px`,
              maxHeight: `${menuStyle.maxHeight}px`,
              zIndex: 9999,
            }}
            className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-xl select-none"
          >
            {/* AM / PM Tabs */}
            <div className="mb-2.5 grid shrink-0 grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('AM')}
                className={`rounded-lg px-2.5 py-2 text-xs transition cursor-pointer ${
                  activeTab === 'AM'
                    ? 'bg-[#e9f3f0] text-[#1f6b58] font-bold border border-[#cde3db]'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 font-semibold border border-transparent'
                }`}
              >
                AM (08:00 – 11:45)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('PM')}
                className={`rounded-lg px-2.5 py-2 text-xs transition cursor-pointer ${
                  activeTab === 'PM'
                    ? 'bg-[#e9f3f0] text-[#1f6b58] font-bold border border-[#cde3db]'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 font-semibold border border-transparent'
                }`}
              >
                PM (12:00 – 05:45)
              </button>
            </div>

            {/* 4-column 15-minute slot grid */}
            <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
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
                      className={`rounded-lg border px-1.5 py-2 text-[11px] transition whitespace-nowrap ${
                        isSlotDisabled
                          ? 'border-slate-200/70 bg-slate-100 text-slate-300 cursor-not-allowed opacity-65'
                          : isSelected
                            ? 'border-[#0b7a53] bg-[#0b7a53] text-white font-semibold shadow-2xs cursor-pointer'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-[#0b7a53]/50 hover:bg-[#e9f3f0]/50 font-medium cursor-pointer'
                      }`}
                    >
                      {slot.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
