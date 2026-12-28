import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Search, Trash2, X } from 'lucide-react'
import { normalizeIcdEntries, searchIcd10Codes } from '../data/icd10Codes'

export default function IcdCommentsInput({ value, onChange, label = 'ICD Comments', disabled = false }) {
  const [query, setQuery] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const containerRef = useRef(null)

  const entries = useMemo(() => normalizeIcdEntries(value), [value])
  const suggestions = useMemo(() => searchIcd10Codes(query, 8), [query])

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const emitEntries = (nextEntries) => {
    if (disabled) return
    onChange(nextEntries)
  }

  const handleSelectSuggestion = (item) => {
    if (disabled) return
    const exists = entries.some(
      (entry) => entry.code && entry.code.toUpperCase() === item.code.toUpperCase()
    )
    if (!exists) {
      emitEntries([...entries, { code: item.code, description: item.description }])
    }
    setQuery('')
    setDropdownOpen(false)
  }

  const handleAddCustom = () => {
    if (disabled) return
    const trimmed = query.trim()
    if (!trimmed) return
    const match = trimmed.match(/^([A-Z]\d{2}(?:\.[A-Z0-9]+)?)\s*[-–:\s]\s*(.+)$/i)
    const newEntry = match
      ? { code: match[1].toUpperCase(), description: match[2].trim() }
      : { code: '', description: trimmed }
    emitEntries([...entries, newEntry])
    setQuery('')
    setDropdownOpen(false)
  }

  const handleUpdateDescription = (idx, nextDesc) => {
    const next = entries.map((entry, i) => (i === idx ? { ...entry, description: nextDesc } : entry))
    emitEntries(next)
  }

  const handleRemoveEntry = (idx) => {
    const next = entries.filter((_, i) => i !== idx)
    emitEntries(next)
  }

  return (
    <div ref={containerRef} className="space-y-2">
      <label className="field-label">
        <span className="select-none">{label}</span>
      </label>

      <div className="relative">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              disabled={disabled}
              value={query}
              onFocus={() => !disabled && setDropdownOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value)
                setDropdownOpen(true)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (suggestions.length > 0) {
                    handleSelectSuggestion(suggestions[0])
                  } else if (query.trim()) {
                    handleAddCustom()
                  }
                } else if (e.key === 'Escape') {
                  setDropdownOpen(false)
                }
              }}
              placeholder="Type diagnosis or ICD-10 code (e.g. VSD, Q21.0, Fetal echo, Arrhythmia)..."
              className="field-control pl-8 pr-8"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  setDropdownOpen(false)
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
                aria-label="Clear ICD search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {query.trim() && (
            <button
              type="button"
              onClick={handleAddCustom}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-3 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
              title="Add custom ICD comment"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          )}
        </div>

        {dropdownOpen && query.trim() && (
          <div className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
            {suggestions.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {suggestions.map((item) => {
                  const alreadyAdded = entries.some(
                    (entry) => entry.code && entry.code.toUpperCase() === item.code.toUpperCase()
                  )
                  return (
                    <li key={item.code}>
                      <button
                        type="button"
                        onClick={() => handleSelectSuggestion(item)}
                        className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-xs transition hover:bg-teal-50 cursor-pointer"
                      >
                        <span className="shrink-0 rounded bg-teal-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-teal-800">
                          {item.code}
                        </span>
                        <span className="flex-1 text-slate-700 leading-snug">{item.description}</span>
                        {alreadyAdded && (
                          <span className="shrink-0 text-[10px] font-semibold text-slate-400">Added</span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="px-3 py-2.5 text-xs text-slate-500">
                No matching ICD-10 code found. Press <strong>Enter</strong> or click <strong>Add</strong> to add as custom ICD comment.
              </div>
            )}
          </div>
        )}
      </div>

      {entries.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
          {entries.map((entry, idx) => (
            <div
              key={`${entry.code || 'custom'}-${idx}`}
              className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5"
            >
              {entry.code && (
                <span className="shrink-0 rounded bg-teal-50 border border-teal-200 px-1.5 py-0.5 font-mono text-[11px] font-bold text-teal-800">
                  {entry.code}
                </span>
              )}
              <input
                type="text"
                value={entry.description}
                onChange={(e) => handleUpdateDescription(idx, e.target.value)}
                aria-label={`ICD description ${entry.code || idx + 1}`}
                className="min-w-0 flex-1 border-0 bg-transparent text-xs text-slate-800 focus:outline-none focus:ring-0"
              />
              <button
                type="button"
                onClick={() => handleRemoveEntry(idx)}
                title="Remove ICD entry"
                aria-label={`Remove ICD entry ${entry.code || idx + 1}`}
                className="shrink-0 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
