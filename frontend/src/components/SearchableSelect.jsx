import { useState, useRef, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Search, ChevronDown, X, Check } from 'lucide-react'
import { useDropdownPosition } from '../utils/useDropdownPosition'

/**
 * A searchable custom dropdown select component.
 *
 * @param {Array<{value: string|number, label: string, badge?: string, visitCount?: number}>} options
 * @param {string|number} value
 * @param {function(string|number): void} onChange
 * @param {string} placeholder
 * @param {string} searchPlaceholder
 * @param {string} className
 * @param {boolean} disabled
 */
export default function SearchableSelect({
  options = [],
  value = '',
  onChange,
  placeholder = 'Select',
  searchPlaceholder = 'Search...',
  className = 'w-full',
  disabled = false,
  clearable = true,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const searchInputRef = useRef(null)

  // Find selected option
  const selectedOption = useMemo(() => {
    return options.find((opt) => String(opt.value) === String(value))
  }, [options, value])

  // Filter options based on search query
  const filteredOptions = useMemo(() => {
    if (!searchQuery.trim()) return options
    const q = searchQuery.toLowerCase().trim()
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        String(opt.value).toLowerCase().includes(q) ||
        (opt.badge && String(opt.badge).toLowerCase().includes(q)) ||
        (opt.phone && String(opt.phone).toLowerCase().includes(q)) ||
        (opt.aadhaar && String(opt.aadhaar).toLowerCase().includes(q)) ||
        (opt.subtext && String(opt.subtext).toLowerCase().includes(q))
    )
  }, [options, searchQuery])

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event) {
      const inContainer = containerRef.current && containerRef.current.contains(event.target)
      const inMenu = menuRef.current && menuRef.current.contains(event.target)
      if (!inContainer && !inMenu) {
        setIsOpen(false)
        setSearchQuery('')
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const menuStyle = useDropdownPosition({
    isOpen,
    triggerRef,
    menuRef,
    onClose: () => {
      setIsOpen(false)
      setSearchQuery('')
    },
    maxMenuHeight: 288,
    minWidth: 280,
  })

  // Auto focus search input when opened
  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      searchInputRef.current.focus()
    }
  }, [isOpen])

  const handleSelect = (val) => {
    onChange(val)
    setIsOpen(false)
    setSearchQuery('')
  }

  const handleClear = (e) => {
    e.stopPropagation()
    onChange('')
    setIsOpen(false)
    setSearchQuery('')
  }

  return (
    <div className={`relative inline-block text-left ${className}`} ref={containerRef}>
      {/* Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 shadow-2xs transition hover:border-slate-300 focus:border-[#0b7a53] focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-100 ${
          isOpen ? '!border-[#0b7a53] ring-2 ring-emerald-100' : ''
        }`}
      >
        <span className={`block truncate font-normal ${!selectedOption ? 'text-slate-400' : 'text-slate-900'}`}>
          {selectedOption ? (
            <span className="flex items-center gap-2 truncate">
              <span className="truncate">{selectedOption.label}</span>
              {selectedOption.badge && (
                <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700 border border-teal-200 shrink-0">
                  {selectedOption.badge}
                </span>
              )}
            </span>
          ) : (
            placeholder
          )}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {clearable && value !== '' && value !== null && value !== undefined && (
            <span
              role="button"
              tabIndex={0}
              onClick={handleClear}
              onKeyDown={(e) => e.key === 'Enter' && handleClear(e)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              title="Clear selection"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform duration-150 ${isOpen ? 'rotate-180 text-[#0b7a53]' : ''}`} />
        </div>
      </button>

      {/* Dropdown Menu */}
      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              ...(menuStyle.placement === 'top' && menuStyle.bottom !== undefined
                ? { bottom: `${menuStyle.bottom}px` }
                : { top: `${menuStyle.top}px` }),
              left: `${menuStyle.left}px`,
              width: `${menuStyle.width}px`,
              maxHeight: `${menuStyle.maxHeight}px`,
              zIndex: 9999,
            }}
            className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ring-1 ring-black/5"
          >
            {/* Search Box */}
            <div className="shrink-0 p-2 border-b border-slate-100 bg-slate-50/80 backdrop-blur-xs">
            <div className="relative flex items-center">
              <Search className="absolute left-2.5 h-4 w-4 text-slate-400 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 py-1.5 text-xs text-slate-800 outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Options List */}
          <div className="min-h-0 flex-1 overflow-y-auto p-1 text-sm scrollbar-thin scrollbar-thumb-slate-200">
            {/* Clear/Unselect Option - only show when something is selected and no search query */}
            {value !== '' && value !== null && value !== undefined && !searchQuery.trim() && (
              <div
                onClick={() => handleSelect('')}
                className="flex cursor-pointer items-center justify-between rounded-md px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 mb-1 border-b border-slate-100"
              >
                <span>Clear selection</span>
                <X className="h-3 w-3 text-slate-400" />
              </div>
            )}

            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt) => {
                const isSelected = String(opt.value) === String(value)
                return (
                  <div
                    key={opt.value}
                    onClick={() => handleSelect(opt.value)}
                    className={`flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-xs font-normal transition-colors ${
                      isSelected
                        ? 'bg-[#e9f3f0] text-[#1f6b58]'
                        : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <div className="flex flex-col truncate pr-2">
                      <span className="truncate font-normal">{opt.label}</span>
                      {opt.phone && (
                        <span className="text-[11px] text-slate-400 font-normal">
                          Phone: {opt.phone}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {opt.badge && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                            opt.visitCount > 0
                              ? 'bg-teal-50 text-teal-700 border-teal-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          {opt.badge}
                        </span>
                      )}
                      {isSelected && <Check className="h-3.5 w-3.5 text-[#0b7a53]" />}
                    </div>
                  </div>
                )
              })
            ) : (
              <div className="px-3 py-4 text-center text-xs text-slate-400">
                {options.length === 0 ? 'No patients found' : `No patients match "${searchQuery}"`}
              </div>
            )}
          </div>
        </div>,
          document.body
        )}
    </div>
  )
}
