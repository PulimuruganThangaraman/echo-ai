import { Children, Fragment, isValidElement, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'
import { useDropdownPosition } from '../utils/useDropdownPosition'

function extractNodeText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractNodeText).join('')
  if (isValidElement(node)) return extractNodeText(node.props?.children)
  return ''
}

function parseOptionsFromChildren(children) {
  const items = []
  const visit = (nodes) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement(child)) return
      if (child.type === Fragment) {
        visit(child.props.children)
        return
      }
      if (child.type === 'optgroup') {
        if (child.props.label) {
          items.push({ isGroupLabel: true, label: String(child.props.label), value: `__group_${child.props.label}` })
        }
        visit(child.props.children)
        return
      }
      if (child.type === 'option') {
        const text = extractNodeText(child.props.children)
        const val = child.props.value !== undefined ? String(child.props.value) : text
        items.push({
          value: val,
          label: text || val,
          disabled: Boolean(child.props.disabled),
        })
      }
    })
  }
  visit(children)
  return items
}

export default function CustomSelect({
  value = '',
  onChange,
  options,
  children,
  placeholder = 'Select',
  className = '',
  disabled = false,
  id,
  name,
  title,
  error = false,
  maxMenuHeight = 260,
  minWidth = 0,
  placement = 'auto',
  searchable = false,
  searchPlaceholder = 'Search...',
  emptyMessage = 'No matching results',
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIdx, setHighlightedIdx] = useState(-1)
  const [searchQuery, setSearchQuery] = useState('')
  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const searchInputRef = useRef(null)

  const parsedOptions = useMemo(() => {
    if (Array.isArray(options) && options.length > 0) {
      return options.map((opt) =>
        typeof opt === 'object' && opt !== null
          ? {
              value: String(opt.value ?? ''),
              label: String(opt.label ?? opt.value ?? ''),
              keywords: Array.isArray(opt.keywords) ? opt.keywords.map(String) : [],
              disabled: Boolean(opt.disabled),
            }
          : { value: String(opt), label: String(opt), keywords: [], disabled: false }
      )
    }
    return parseOptionsFromChildren(children)
  }, [options, children])

  const filteredOptions = useMemo(() => {
    if (!searchable || !searchQuery.trim()) return parsedOptions
    const q = searchQuery.trim().toLowerCase()
    return parsedOptions.filter((opt) => {
      if (opt.isGroupLabel) return false
      if (opt.value === '') return false
      if (opt.label.toLowerCase().includes(q)) return true
      return Array.isArray(opt.keywords) && opt.keywords.some((kw) => kw.toLowerCase().includes(q))
    })
  }, [parsedOptions, searchable, searchQuery])

  const selectableOptions = useMemo(
    () => parsedOptions.filter((o) => !o.isGroupLabel),
    [parsedOptions]
  )

  const normalizedValue = value === null || value === undefined ? '' : String(value)

  const selectedOption = useMemo(
    () => selectableOptions.find((o) => o.value === normalizedValue) || null,
    [selectableOptions, normalizedValue]
  )

  const menuStyle = useDropdownPosition({
    isOpen,
    triggerRef,
    menuRef,
    onClose: () => setIsOpen(false),
    maxMenuHeight,
    minWidth,
    placement,
  })

  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (e) => {
      const inContainer = containerRef.current && containerRef.current.contains(e.target)
      const inMenu = menuRef.current && menuRef.current.contains(e.target)
      if (!inContainer && !inMenu) {
        setIsOpen(false)
      }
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

  useEffect(() => {
    if (!isOpen) {
      setHighlightedIdx(-1)
      setSearchQuery('')
      return
    }
    const idx = filteredOptions.findIndex((o) => !o.isGroupLabel && !o.disabled && o.value === normalizedValue)
    setHighlightedIdx(idx >= 0 ? idx : filteredOptions.findIndex((o) => !o.isGroupLabel && !o.disabled))
    if (searchable) {
      requestAnimationFrame(() => searchInputRef.current?.focus())
    }
  }, [isOpen, filteredOptions, normalizedValue, searchable])

  const commitValue = (nextVal) => {
    setIsOpen(false)
    setSearchQuery('')
    if (onChange) {
      onChange({ target: { value: nextVal, name, id } })
    }
    triggerRef.current?.focus()
  }

  const moveHighlight = (delta) => {
    if (filteredOptions.length === 0) return
    let next = highlightedIdx
    for (let step = 0; step < filteredOptions.length; step++) {
      next = (next + delta + filteredOptions.length) % filteredOptions.length
      const item = filteredOptions[next]
      if (item && !item.isGroupLabel && !item.disabled) {
        setHighlightedIdx(next)
        break
      }
    }
  }

  const handleSearchKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      moveHighlight(1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      moveHighlight(-1)
    } else if (e.key === 'Enter') {
      if (highlightedIdx >= 0) {
        e.preventDefault()
        const item = filteredOptions[highlightedIdx]
        if (item && !item.isGroupLabel && !item.disabled) {
          commitValue(item.value)
        }
      }
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setIsOpen(false)
      triggerRef.current?.focus()
    }
  }

  const handleTriggerKeyDown = (e) => {
    if (disabled) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!isOpen) setIsOpen(true)
      else moveHighlight(1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!isOpen) setIsOpen(true)
      else moveHighlight(-1)
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (isOpen && highlightedIdx >= 0) {
        e.preventDefault()
        const item = filteredOptions[highlightedIdx]
        if (item && !item.isGroupLabel && !item.disabled) {
          commitValue(item.value)
        }
      }
    }
  }

  const isPlaceholderSelected = !selectedOption || selectedOption.value === ''
  const displayLabel = selectedOption ? selectedOption.label : placeholder

  const hasExplicitFixedWidth = /\b(w-\d+|w-\[|min-w-)/.test(className) && !/\bw-full\b/.test(className)
  const hasWidthClass = /\b(w-|min-w-|flex-1)\b/.test(className)
  const hasHeightClass = /\bh-\d+\b/.test(className)
  const hasErrorBorder = Boolean(error) || /\bborder-red-/.test(className)

  const triggerClasses = [
    'flex items-center justify-between gap-2 text-left outline-none transition',
    !hasWidthClass && 'w-full',
    !hasHeightClass && 'h-9',
    className ||
      'px-3 text-xs bg-white border border-slate-200 rounded-lg',
    disabled
      ? 'bg-slate-100 text-slate-500 cursor-not-allowed opacity-75'
      : 'cursor-pointer hover:border-slate-300',
    isOpen && !disabled
      ? hasErrorBorder
        ? 'border-red-500 ring-2 ring-red-100'
        : '!border-[#0b7a53] ring-2 ring-emerald-100'
      : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div ref={containerRef} className={`relative ${hasExplicitFixedWidth ? 'inline-block' : 'w-full'}`}>
      <button
        ref={triggerRef}
        id={id}
        name={name}
        type="button"
        disabled={disabled}
        title={title}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        className={triggerClasses}
      >
        <span
          className={`truncate ${
            disabled
              ? 'text-slate-500'
              : isPlaceholderSelected
                ? 'text-slate-400 font-normal'
                : 'text-slate-900 font-medium'
          }`}
        >
          {displayLabel}
        </span>
        {!disabled && (
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-[#0b7a53]' : ''
            }`}
          />
        )}
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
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
            className="rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl space-y-0.5 overflow-y-auto"
          >
            {searchable && (
              <div className="sticky top-0 z-10 bg-white pb-1.5 pt-0.5 px-0.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder={searchPlaceholder}
                    className="w-full h-8 pl-8 pr-2.5 text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#0b7a53] focus:bg-white"
                  />
                </div>
              </div>
            )}
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt, idx) => {
                if (opt.isGroupLabel) {
                  return (
                    <div
                      key={opt.value}
                      className="px-2.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 select-none"
                    >
                      {opt.label}
                    </div>
                  )
                }
                const isSelected = opt.value === normalizedValue
                const isHighlighted = idx === highlightedIdx
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onClick={() => !opt.disabled && commitValue(opt.value)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                      opt.disabled
                        ? 'text-slate-400 bg-slate-50/70 cursor-not-allowed opacity-65'
                        : isSelected
                          ? 'bg-[#e9f3f0] text-[#1f6b58] font-semibold cursor-pointer'
                          : isHighlighted
                            ? 'bg-slate-100 text-slate-900 font-medium cursor-pointer'
                            : 'text-slate-700 hover:bg-slate-50 font-medium cursor-pointer'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#0b7a53]" />}
                  </button>
                )
              })
            ) : (
              <div className="px-3 py-3 text-center text-xs text-slate-400">{emptyMessage}</div>
            )}
          </div>,
          document.body
        )}
    </div>
  )
}
