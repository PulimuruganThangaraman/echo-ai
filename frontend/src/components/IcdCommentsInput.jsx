import { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, Loader2, Plus, Search, X } from 'lucide-react'
import { icdService } from '../api/icdService'
import { appendUniqueIcdEntry, normalizeIcdEntries } from '../data/icd10Codes'

const SEARCH_DEBOUNCE_MS = 250
const RESULT_LIMIT = 15

export default function IcdCommentsInput({
  value,
  onChange,
  label = 'ICD Comments',
  disabled = false,
  fiscalYear,
  defaultSystem = 'ICD-10-CM',
}) {
  const [codingSystem, setCodingSystem] = useState(defaultSystem)
  const [query, setQuery] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [suggestions, setSuggestions] = useState([])
  const [loading, setLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [activeVersion, setActiveVersion] = useState(fiscalYear || '')
  const containerRef = useRef(null)
  const abortRef = useRef(null)

  const entries = useMemo(() => normalizeIcdEntries(value), [value])
  const isIcd11 = codingSystem === 'ICD-11-MMS'

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) {
      if (abortRef.current) abortRef.current.abort()
      setSuggestions([])
      setLoading(false)
      setSearchError('')
      return undefined
    }

    const timer = setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setLoading(true)
      setSearchError('')

      try {
        if (isIcd11) {
          const res = await icdService.searchIcd11Codes(trimmed, {
            limit: RESULT_LIMIT,
            signal: controller.signal,
          })
          setSuggestions(Array.isArray(res?.data) ? res.data : [])
          if (res?.release_id) setActiveVersion(res.release_id)
        } else {
          const res = await icdService.searchCodes(trimmed, {
            fiscalYear,
            limit: RESULT_LIMIT,
            signal: controller.signal,
          })
          setSuggestions(Array.isArray(res?.data) ? res.data : [])
          if (res?.fiscal_year) setActiveVersion(res.fiscal_year)
        }
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
          return
        }
        setSuggestions([])
        setSearchError(err?.userMessage || `Unable to search ${isIcd11 ? 'ICD-11 MMS' : 'ICD-10-CM'} codes right now.`)
      } finally {
        if (abortRef.current === controller) {
          setLoading(false)
        }
      }
    }, SEARCH_DEBOUNCE_MS)

    return () => {
      clearTimeout(timer)
    }
  }, [query, fiscalYear, isIcd11])

  useEffect(() => () => {
    if (abortRef.current) abortRef.current.abort()
  }, [])

  const emitEntries = (nextEntries) => {
    if (disabled) return
    onChange(nextEntries)
  }

  const handleSystemChange = (nextSystem) => {
    if (nextSystem === codingSystem) return
    if (abortRef.current) abortRef.current.abort()
    setCodingSystem(nextSystem)
    setSuggestions([])
    setActiveVersion('')
    setSearchError('')
  }

  const handleSelectSuggestion = (item) => {
    if (disabled || !item) return
    const next = isIcd11
      ? appendUniqueIcdEntry(entries, {
          code: item.code,
          description: item.title,
          short_description: item.title,
          long_description: item.coding_note || item.title,
          fiscal_year: item.release_id || activeVersion,
          is_billable: Boolean(item.is_leaf),
          browser_url: item.browser_url,
          coding_system: 'ICD-11-MMS',
          source_type: 'master',
        })
      : appendUniqueIcdEntry(entries, {
          code: item.code,
          description: item.short_description,
          short_description: item.short_description,
          long_description: item.long_description || item.short_description,
          fiscal_year: item.fiscal_year || activeVersion,
          is_billable: Boolean(item.is_billable),
          coding_system: 'ICD-10-CM',
          source_type: 'master',
        })
    emitEntries(next)
    setQuery('')
    setSuggestions([])
    setDropdownOpen(false)
  }

  const handleAddCustom = () => {
    if (disabled) return
    const trimmed = query.trim()
    if (!trimmed) return
    const next = appendUniqueIcdEntry(entries, {
      code: '',
      description: trimmed,
      short_description: trimmed,
      long_description: trimmed,
      fiscal_year: activeVersion || fiscalYear,
      is_billable: false,
      coding_system: codingSystem,
      source_type: 'custom',
    })
    emitEntries(next)
    setQuery('')
    setSuggestions([])
    setDropdownOpen(false)
  }

  const handleRemoveEntry = (idx) => {
    if (disabled) return
    emitEntries(entries.filter((_, i) => i !== idx))
  }

  return (
    <div ref={containerRef} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="field-label mb-0">
          <span className="select-none">{label}</span>
        </label>
        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-semibold">
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleSystemChange('ICD-10-CM')}
              className={`rounded px-2 py-0.5 transition cursor-pointer ${
                !isIcd11
                  ? 'bg-white text-teal-700 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              ICD-10-CM
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleSystemChange('ICD-11-MMS')}
              className={`rounded px-2 py-0.5 transition cursor-pointer ${
                isIcd11
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              ICD-11 MMS
            </button>
          </div>
          {activeVersion && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              {activeVersion}
            </span>
          )}
        </div>
      </div>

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
              placeholder={
                isIcd11
                  ? 'Search WHO ICD-11 MMS code or title (e.g. LA88.41, BC43.0, Atrial fibrillation)...'
                  : 'Search ICD-10-CM code or diagnosis (e.g. Q21.0, Ventricular septal defect, Arrhythmia)...'
              }
              className="field-control pl-8 pr-8"
            />
            {loading ? (
              <Loader2 className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-teal-600" />
            ) : query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  setSuggestions([])
                  setDropdownOpen(false)
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
                aria-label="Clear ICD search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          {query.trim() && (
            <button
              type="button"
              disabled={disabled}
              onClick={handleAddCustom}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-3 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer disabled:opacity-50"
              title="Add as custom ICD comment"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          )}
        </div>

        {dropdownOpen && query.trim() && (
          <div className="absolute left-0 right-0 z-30 mt-1 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
            {loading && suggestions.length === 0 ? (
              <div className="flex items-center gap-2 px-3 py-3 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" />
                <span>Searching {isIcd11 ? 'ICD-11 MMS' : 'ICD-10-CM'} codes...</span>
              </div>
            ) : searchError ? (
              <div className="px-3 py-2.5 text-xs text-red-600">{searchError}</div>
            ) : suggestions.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {suggestions.map((item) => {
                  const itemSys = isIcd11 ? 'ICD-11-MMS' : 'ICD-10-CM'
                  const primaryText = isIcd11 ? item.title : item.short_description
                  const secondaryText = isIcd11 ? item.coding_note : item.long_description
                  const alreadyAdded = entries.some(
                    (entry) =>
                      entry.source_type === 'master' &&
                      entry.coding_system === itemSys &&
                      entry.code &&
                      entry.code.toUpperCase() === String(item.code).toUpperCase()
                  )
                  const showSecondary =
                    secondaryText &&
                    secondaryText.trim().toLowerCase() !== String(primaryText || '').trim().toLowerCase()
                  const badgePositive = isIcd11 ? Boolean(item.is_leaf) : Boolean(item.is_billable)
                  const badgeLabel = isIcd11
                    ? (badgePositive ? 'Leaf' : 'Grouping')
                    : (badgePositive ? 'Billable' : 'Non-billable')
                  return (
                    <li key={`${itemSys}-${item.release_id || item.fiscal_year || 'active'}-${item.code}`}>
                      <button
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => handleSelectSuggestion(item)}
                        className={`flex w-full items-start gap-2.5 px-3 py-2 text-left text-xs transition ${
                          alreadyAdded
                            ? 'bg-slate-50/70 opacity-65 cursor-default'
                            : 'hover:bg-teal-50 cursor-pointer'
                        }`}
                      >
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                            isIcd11
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-teal-100 text-teal-800'
                          }`}
                        >
                          {item.code}
                        </span>
                        <span className="min-w-0 flex-1 leading-snug">
                          <span className="block font-medium text-slate-800">{primaryText}</span>
                          {showSecondary && (
                            <span className="mt-0.5 block text-[11px] text-slate-500 line-clamp-2">
                              {secondaryText}
                            </span>
                          )}
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              badgePositive
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            {badgeLabel}
                          </span>
                          {alreadyAdded && (
                            <span className="text-[10px] font-semibold text-slate-400">Selected</span>
                          )}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="px-3 py-2.5 text-xs text-slate-500">
                No matching {isIcd11 ? 'ICD-11 MMS' : 'ICD-10-CM'} code found. Press <strong>Enter</strong> or click <strong>Add</strong> to save as a custom comment.
              </div>
            )}
          </div>
        )}
      </div>

      {entries.length > 0 && (
        <div className="flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
          {entries.map((entry, idx) => {
            const isMaster = entry.source_type === 'master' && entry.code
            const entryIs11 = entry.coding_system === 'ICD-11-MMS'
            return (
              <span
                key={`${entry.coding_system}-${entry.source_type}-${entry.code || 'custom'}-${idx}`}
                title={entry.long_description || entry.description}
                className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                  !isMaster
                    ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                    : entryIs11
                      ? 'border-indigo-200 bg-white text-slate-800 shadow-2xs'
                      : 'border-teal-200 bg-white text-slate-800 shadow-2xs'
                }`}
              >
                {isMaster ? (
                  <>
                    <span
                      className={`shrink-0 font-mono text-[11px] font-bold ${
                        entryIs11 ? 'text-indigo-700' : 'text-teal-700'
                      }`}
                    >
                      {entry.code}
                    </span>
                    <span className="truncate">{entry.description}</span>
                    {entryIs11 && (
                      <span className="shrink-0 rounded bg-indigo-50 px-1 py-0.5 text-[9px] font-semibold text-indigo-700">
                        ICD-11
                      </span>
                    )}
                    {entry.fiscal_year && (
                      <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[9px] font-semibold text-slate-500">
                        {entry.fiscal_year}
                      </span>
                    )}
                    {entry.is_billable !== undefined && (
                      <span
                        className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold ${
                          entry.is_billable
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {entryIs11 ? (entry.is_billable ? 'Leaf' : 'Group') : (entry.is_billable ? 'Billable' : 'Non-billable')}
                      </span>
                    )}
                    {entryIs11 && entry.browser_url && (
                      <a
                        href={entry.browser_url}
                        target="_blank"
                        rel="noreferrer"
                        title="Open in WHO ICD-11 Browser"
                        className="shrink-0 text-indigo-500 hover:text-indigo-700"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </>
                ) : (
                  <>
                    <span className="shrink-0 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-semibold uppercase text-amber-800">
                      Custom
                    </span>
                    <span className="truncate">{entry.description}</span>
                  </>
                )}
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => handleRemoveEntry(idx)}
                    title={`Remove ${entry.code || entry.description}`}
                    aria-label={`Remove ICD entry ${entry.code || idx + 1}`}
                    className="ml-0.5 shrink-0 rounded-full p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}
