import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react'
import { customOptionService } from '../api/customOptionService'

export default function AddableSelect({
  field,
  value,
  onChange,
  options = [],
  className = 'field-control',
  disabled = false,
  searchable = false,
  searchPlaceholder = 'Search...',
  includeCustomOptions = true,
}) {
  const instanceId = useRef(`addable-${field}-${Math.random().toString(36).substring(2, 9)}`).current
  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const searchInputRef = useRef(null)
  const [customOptions, setCustomOptions] = useState([])
  const [isAdding, setIsAdding] = useState(false)
  const [isDropdownOpen, setIsDropdownOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState({ top: 0, left: 0, width: 240 })
  const [searchQuery, setSearchQuery] = useState('')
  const [newValue, setNewValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!includeCustomOptions) {
      setCustomOptions([])
      return
    }
    let active = true
    customOptionService.getOptions(field)
      .then((result) => { if (active) setCustomOptions((result.data || []).map((item) => item.value)) })
      .catch(() => { if (active) setError('Unable to load saved options') })
    return () => { active = false }
  }, [field, includeCustomOptions])

  // Listen for when another AddableSelect opens, and close this one
  useEffect(() => {
    const handleOtherOpened = (e) => {
      if (e.detail?.id && e.detail.id !== instanceId) {
        setIsAdding(false)
        setError('')
        setNewValue('')
      }
    }
    window.addEventListener('addable-select-opened', handleOtherOpened)
    return () => {
      window.removeEventListener('addable-select-opened', handleOtherOpened)
    }
  }, [instanceId])

  // Close when clicking outside of this component or its portaled menu
  useEffect(() => {
    if (!isAdding && !isDropdownOpen) return

    const handleClickOutside = (e) => {
      const inContainer = containerRef.current && containerRef.current.contains(e.target)
      const inMenu = menuRef.current && menuRef.current.contains(e.target)
      if (!inContainer && !inMenu) {
        setIsAdding(false)
        setIsDropdownOpen(false)
        setSearchQuery('')
        setError('')
        setNewValue('')
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isAdding, isDropdownOpen])

  useEffect(() => {
    if (!isDropdownOpen || !triggerRef.current) return

    const updatePosition = () => {
      if (!triggerRef.current) return
      const rect = triggerRef.current.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      const estimatedMenuHeight = 280
      const openAbove = spaceBelow < estimatedMenuHeight && rect.top > spaceBelow
      setMenuStyle({
        top: openAbove ? Math.max(8, rect.top - estimatedMenuHeight - 4) : rect.bottom + 4,
        left: rect.left,
        width: rect.width,
      })
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    if (searchInputRef.current) {
      searchInputRef.current.focus()
    }
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [isDropdownOpen])

  const allOptions = useMemo(
    () => [
      ...new Set([
        ...options.filter((item) => item && item !== 'Other'),
        ...(includeCustomOptions ? customOptions : []),
      ]),
    ],
    [options, customOptions, includeCustomOptions],
  )

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return allOptions
    return allOptions.filter((option) => String(option).toLowerCase().includes(q))
  }, [allOptions, searchQuery])

  const toggleAdding = () => {
    if (disabled) return
    if (!isAdding) {
      // Notify all other AddableSelect components to close
      window.dispatchEvent(new CustomEvent('addable-select-opened', { detail: { id: instanceId } }))
      setIsAdding(true)
      setError('')
    } else {
      setIsAdding(false)
      setError('')
      setNewValue('')
    }
  }

  const saveOption = async () => {
    const nextValue = newValue.trim()
    if (!nextValue) return
    setSaving(true)
    setError('')
    try {
      const result = await customOptionService.createOption(field, nextValue)
      const savedValue = result.data?.value || nextValue
      setCustomOptions((current) => [...new Set([...current, savedValue])])
      onChange(savedValue)
      setNewValue('')
      setIsAdding(false)
    } catch {
      setError('Unable to save this option')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div ref={containerRef}>
      <div className="flex gap-1">
        {searchable ? (
          <div className="relative min-w-0 flex-1">
            <button
              ref={triggerRef}
              type="button"
              disabled={disabled}
              onClick={() => {
                if (disabled) return
                setIsDropdownOpen((prev) => !prev)
                setSearchQuery('')
              }}
              className={`${className} flex items-center justify-between gap-2 text-left pr-3 ${
                disabled ? 'bg-slate-100 text-slate-500 cursor-not-allowed opacity-80' : 'cursor-pointer'
              }`}
              aria-expanded={isDropdownOpen}
            >
              <span className={`truncate ${value ? 'text-slate-900' : 'text-slate-400'}`}>
                {value || 'Select'}
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            </button>

            {isDropdownOpen &&
              createPortal(
                <div
                  ref={menuRef}
                  style={{
                    position: 'fixed',
                    top: `${menuStyle.top}px`,
                    left: `${menuStyle.left}px`,
                    width: `${menuStyle.width}px`,
                    zIndex: 9999,
                  }}
                  className="rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
                >
                  <div className="border-b border-slate-100 p-2 bg-slate-50/70">
                    <div className="relative flex items-center">
                      <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setIsDropdownOpen(false)
                            setSearchQuery('')
                          } else if (e.key === 'Enter' && filteredOptions.length > 0) {
                            e.preventDefault()
                            onChange(filteredOptions[0])
                            setIsDropdownOpen(false)
                            setSearchQuery('')
                          }
                        }}
                        placeholder={searchPlaceholder}
                        className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-800 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="absolute right-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          aria-label="Clear search"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto p-1 text-xs">
                    {value && (
                      <button
                        type="button"
                        onClick={() => {
                          onChange('')
                          setIsDropdownOpen(false)
                          setSearchQuery('')
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-slate-500 hover:bg-slate-50 cursor-pointer"
                      >
                        <span>Select</span>
                      </button>
                    )}
                    {filteredOptions.length > 0 ? (
                      filteredOptions.map((option) => {
                        const isSelected = option === value
                        return (
                          <button
                            key={option}
                            type="button"
                            onClick={() => {
                              onChange(option)
                              setIsDropdownOpen(false)
                              setSearchQuery('')
                            }}
                            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition cursor-pointer ${
                              isSelected
                                ? 'bg-teal-50 font-semibold text-teal-800'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span className="truncate">{option}</span>
                            {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-teal-600" />}
                          </button>
                        )
                      })
                    ) : (
                      <div className="px-3 py-4 text-center text-slate-400">
                        No matching options found
                      </div>
                    )}
                  </div>
                </div>,
                document.body
              )}
          </div>
        ) : (
          <select
            disabled={disabled}
            className={`${className} ${disabled ? 'bg-slate-100 text-slate-500 cursor-not-allowed opacity-80' : ''}`}
            value={value || ''}
            onChange={(event) => onChange(event.target.value)}
          >
            <option value="">Select</option>
            {allOptions.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        )}
        <button
          type="button"
          disabled={disabled}
          title={`Add ${field.replaceAll('_', ' ')}`}
          onClick={toggleAdding}
          className={`legacy-plus-button ${disabled ? 'opacity-40 cursor-not-allowed hover:bg-transparent' : ''}`}
        >
          {isAdding ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
        </button>
      </div>

      {isAdding && (
        <div className="mt-2 flex gap-1 rounded-lg border border-teal-200 bg-teal-50 p-2">
          <input
            className="min-w-0 flex-1 rounded-md border border-teal-300 bg-white px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-teal-500"
            value={newValue}
            onChange={(event) => setNewValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                saveOption()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                setIsAdding(false)
                setNewValue('')
                setError('')
              }
            }}
            placeholder="Enter a new value"
            autoFocus
          />
          <button type="button" disabled={saving || !newValue.trim()} onClick={saveOption} className="rounded-md bg-teal-600 px-3 text-white disabled:opacity-50">
            <Check className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  )
}
