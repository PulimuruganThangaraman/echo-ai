import { useMemo, useState } from 'react'
import {
  Calendar,
  Check,
  CheckCircle2,
  Home,
  LayoutDashboard,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  Sun,
  Users,
} from 'lucide-react'
import { useTheme } from '../context/ThemeContext'

function PreviewPanel({ title, subtitle, isDark, isActive, palette }) {
  const surface = isDark ? '#111827' : '#ffffff'
  const canvas = isDark ? '#0b1120' : '#f8fafc'
  const border = isDark ? '#263348' : '#e2e8f0'
  const text = isDark ? '#f1f5f9' : '#0f172a'
  const muted = isDark ? '#94a3b8' : '#64748b'
  const soft = isDark ? palette.darkSoft : palette.soft
  const softBorder = isDark ? palette.darkBorder : palette.border

  return (
    <div
      data-appearance-swatch="true"
      style={{
        backgroundColor: surface,
        borderColor: isActive ? palette.primary : border,
      }}
      className={`rounded-xl border p-3 space-y-2.5 transition ${isActive ? 'ring-2 ring-offset-0' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isDark ? (
            <Moon className="h-3.5 w-3.5 shrink-0" style={{ color: palette.primary }} />
          ) : (
            <Sun className="h-3.5 w-3.5 shrink-0" style={{ color: palette.primary }} />
          )}
          <span
            data-appearance-swatch="true"
            style={{ color: text }}
            className="text-xs font-bold truncate"
          >
            {title}
          </span>
        </div>
        <span
          data-appearance-swatch="true"
          style={{
            backgroundColor: isActive ? soft : canvas,
            color: isActive ? palette.primary : muted,
            borderColor: isActive ? softBorder : border,
          }}
          className="rounded-full border px-2 py-0.5 text-[10px] font-semibold shrink-0"
        >
          {isActive ? 'Active' : subtitle}
        </span>
      </div>

      {/* Mini EchoAI App Frame */}
      <div
        data-appearance-swatch="true"
        style={{
          backgroundColor: canvas,
          borderColor: border,
          color: text,
        }}
        className="rounded-lg border overflow-hidden"
      >
        <div className="flex min-h-[210px]">
          {/* Mini Sidebar */}
          <div
            data-appearance-swatch="true"
            style={{
              backgroundColor: surface,
              borderColor: border,
            }}
            className="w-28 shrink-0 border-r p-2 flex flex-col justify-between"
          >
            <div className="space-y-1">
              <div
                data-appearance-swatch="true"
                style={{ color: palette.primary }}
                className="px-1.5 py-0.5 text-[11px] font-extrabold tracking-tight"
              >
                EchoAI
              </div>

              <div
                data-appearance-swatch="true"
                style={{ backgroundColor: palette.primary, color: '#ffffff' }}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-semibold"
              >
                <Home className="h-2.5 w-2.5 shrink-0" />
                <span>Home</span>
              </div>

              <div
                data-appearance-swatch="true"
                style={{ color: muted }}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-medium"
              >
                <LayoutDashboard className="h-2.5 w-2.5 shrink-0" />
                <span>Dashboard</span>
              </div>

              <div
                data-appearance-swatch="true"
                style={{ backgroundColor: soft, color: palette.primary }}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-semibold"
              >
                <Calendar className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">Appointments</span>
              </div>

              <div
                data-appearance-swatch="true"
                style={{ color: muted }}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-medium"
              >
                <Users className="h-2.5 w-2.5 shrink-0" />
                <span>Patients</span>
              </div>
            </div>

            <div
              data-appearance-swatch="true"
              style={{ backgroundColor: soft, color: text }}
              className="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[9px] font-semibold"
            >
              <span
                data-appearance-swatch="true"
                style={{ backgroundColor: palette.primary, color: '#ffffff' }}
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[8px] font-bold"
              >
                DS
              </span>
              <span className="truncate">Dr. Shanti</span>
            </div>
          </div>

          {/* Mini Home Content */}
          <div className="flex-1 p-2.5 space-y-2 min-w-0">
            {/* Home Header */}
            <div className="flex items-center justify-between gap-2">
              <span
                data-appearance-swatch="true"
                style={{ color: text }}
                className="text-[11px] font-bold truncate"
              >
                Good morning, Dr. Shanti
              </span>
              <span
                data-appearance-swatch="true"
                style={{ backgroundColor: palette.primaryBtn, color: '#ffffff' }}
                className="rounded-md px-2 py-0.5 text-[9px] font-semibold shrink-0"
              >
                + Book
              </span>
            </div>

            {/* 4 Dashboard Summary Cards */}
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: 'Scheduled', val: '4', accent: true },
                { label: 'Pending', val: '2', accent: false },
                { label: 'Sign-off', val: '3', accent: false },
                { label: 'Reports', val: '3', accent: false },
              ].map((card) => (
                <div
                  key={card.label}
                  data-appearance-swatch="true"
                  style={{
                    backgroundColor: card.accent ? soft : surface,
                    borderColor: card.accent ? softBorder : border,
                  }}
                  className="rounded-md border p-1.5"
                >
                  <div
                    data-appearance-swatch="true"
                    style={{ color: muted }}
                    className="text-[8px] font-medium truncate"
                  >
                    {card.label}
                  </div>
                  <div
                    data-appearance-swatch="true"
                    style={{ color: text }}
                    className="text-[11px] font-bold leading-tight mt-0.5"
                  >
                    {card.val}
                  </div>
                </div>
              ))}
            </div>

            {/* Today's Scans Mini Table */}
            <div
              data-appearance-swatch="true"
              style={{ backgroundColor: surface, borderColor: border }}
              className="rounded-md border overflow-hidden"
            >
              <div
                data-appearance-swatch="true"
                style={{ backgroundColor: canvas, borderColor: border, color: muted }}
                className="grid grid-cols-4 border-b px-2 py-1 text-[8px] font-bold uppercase"
              >
                <span>Patient</span>
                <span>Scan</span>
                <span>Status</span>
                <span className="text-right">Action</span>
              </div>

              <div
                data-appearance-swatch="true"
                style={{ borderColor: border }}
                className="grid grid-cols-4 items-center border-b px-2 py-1 text-[9px]"
              >
                <span className="font-semibold truncate">Shreya S.</span>
                <span style={{ color: muted }} className="truncate">Adult Echo</span>
                <span>
                  <span
                    data-appearance-swatch="true"
                    style={{ backgroundColor: soft, color: palette.primary, borderColor: softBorder }}
                    className="inline-block rounded-full border px-1.5 py-0.2 text-[8px] font-semibold truncate max-w-full"
                  >
                    Completed
                  </span>
                </span>
                <span className="text-right">
                  <span
                    data-appearance-swatch="true"
                    style={{ backgroundColor: palette.primary, color: '#ffffff' }}
                    className="inline-block rounded px-1.5 py-0.5 text-[8px] font-semibold"
                  >
                    Review
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-4 items-center px-2 py-1 text-[9px]">
                <span className="font-semibold truncate">Arjun R.</span>
                <span style={{ color: muted }} className="truncate">Fetal Echo</span>
                <span>
                  <span
                    data-appearance-swatch="true"
                    style={{ backgroundColor: canvas, color: muted, borderColor: border }}
                    className="inline-block rounded-full border px-1.5 py-0.2 text-[8px] font-medium truncate max-w-full"
                  >
                    In Progress
                  </span>
                </span>
                <span className="text-right">
                  <span
                    data-appearance-swatch="true"
                    style={{ backgroundColor: palette.primary, color: '#ffffff' }}
                    className="inline-block rounded px-1.5 py-0.5 text-[8px] font-semibold"
                  >
                    Review
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function AppearanceSettings() {
  const {
    mode,
    resolvedMode,
    brand,
    activePalette,
    themes,
    categories,
    setMode,
    setBrand,
    resetAppearance,
  } = useTheme()
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [savedNotice, setSavedNotice] = useState('')

  const showSaved = (msg = 'Appearance preferences saved') => {
    setSavedNotice(msg)
    window.setTimeout(() => setSavedNotice(''), 2500)
  }

  const handleSelectMode = (nextMode) => {
    setMode(nextMode)
    const label = nextMode === 'dark' ? 'Dark' : nextMode === 'system' ? 'System' : 'Light'
    showSaved(`Switched to ${label} mode`)
  }

  const handleSelectBrand = (nextBrandId, brandName) => {
    setBrand(nextBrandId)
    showSaved(`Applied ${brandName} theme`)
  }

  const handleReset = () => {
    resetAppearance()
    setSelectedCategory('All')
    showSaved('Reset to default Light mode & EchoAI Green')
  }

  const categoryCounts = useMemo(() => {
    const counts = { All: themes.length }
    categories.forEach((cat) => {
      if (cat !== 'All') {
        counts[cat] = themes.filter((t) => t.category === cat).length
      }
    })
    return counts
  }, [themes, categories])

  const filteredThemes = useMemo(() => {
    if (selectedCategory === 'All') return themes
    return themes.filter((t) => t.category === selectedCategory)
  }, [themes, selectedCategory])

  return (
    <div className="w-full flex-1 flex flex-col space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Appearance</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Personalize your EchoAI workspace with Light, Dark, or System mode and 35 brand color themes.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#cde3db] bg-[#e9f3f0] px-3 py-1.5 text-xs font-semibold text-[#1f6b58]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{savedNotice}</span>
            </span>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset to Default</span>
          </button>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Column: Theme Mode + Brand Color Theme */}
        <div className="xl:col-span-7 space-y-5">
          {/* A. Theme Mode (3 Options: Light, Dark, System) */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex items-center gap-2">
              <Sun className="h-4 w-4 text-[#1f6b58]" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">Theme Mode</h2>
                <p className="text-xs text-slate-500">
                  Choose Light, Dark, or sync automatically with your operating system.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {/* Light Mode Card */}
              <button
                type="button"
                onClick={() => handleSelectMode('light')}
                aria-pressed={mode === 'light'}
                className={`group flex flex-col rounded-xl border p-3 text-left transition cursor-pointer ${
                  mode === 'light'
                    ? 'border-[#1f6b58] bg-[#e9f3f0]/50 ring-2 ring-[#1f6b58]/15'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div
                  data-appearance-swatch="true"
                  className="mb-2.5 h-16 w-full rounded-lg border border-slate-200 bg-[#f8fafc] p-1.5 flex gap-1.5 overflow-hidden"
                >
                  <div className="w-8 rounded bg-white border border-slate-200 p-1 space-y-1">
                    <div
                      data-appearance-swatch="true"
                      style={{ backgroundColor: activePalette.primary }}
                      className="h-1.5 w-full rounded-sm"
                    />
                    <div className="h-1 w-3/4 rounded-sm bg-slate-200" />
                    <div className="h-1 w-2/3 rounded-sm bg-slate-200" />
                  </div>
                  <div className="flex-1 rounded bg-white border border-slate-200 p-1 space-y-1">
                    <div className="h-1.5 w-1/2 rounded-sm bg-slate-200" />
                    <div className="grid grid-cols-2 gap-1">
                      <div className="h-4 rounded bg-slate-100 border border-slate-200" />
                      <div className="h-4 rounded bg-slate-100 border border-slate-200" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-1.5">
                    <Sun className="h-3.5 w-3.5 text-slate-700" />
                    <span className="text-xs font-bold text-slate-900">Light</span>
                  </div>
                  {mode === 'light' && (
                    <span
                      data-appearance-swatch="true"
                      className="flex h-4 w-4 items-center justify-center rounded-full bg-[#1f6b58] text-white"
                    >
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[10px] text-slate-500">Clean white surfaces</p>
              </button>

              {/* Dark Mode Card */}
              <button
                type="button"
                onClick={() => handleSelectMode('dark')}
                aria-pressed={mode === 'dark'}
                className={`group flex flex-col rounded-xl border p-3 text-left transition cursor-pointer ${
                  mode === 'dark'
                    ? 'border-[#1f6b58] bg-[#e9f3f0]/50 ring-2 ring-[#1f6b58]/15'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div
                  data-appearance-swatch="true"
                  className="mb-2.5 h-16 w-full rounded-lg border border-[#263348] bg-[#0b1120] p-1.5 flex gap-1.5 overflow-hidden"
                >
                  <div className="w-8 rounded bg-[#111827] border border-[#263348] p-1 space-y-1">
                    <div
                      data-appearance-swatch="true"
                      style={{ backgroundColor: activePalette.primary }}
                      className="h-1.5 w-full rounded-sm"
                    />
                    <div className="h-1 w-3/4 rounded-sm bg-[#263348]" />
                    <div className="h-1 w-2/3 rounded-sm bg-[#263348]" />
                  </div>
                  <div className="flex-1 rounded bg-[#111827] border border-[#263348] p-1 space-y-1">
                    <div className="h-1.5 w-1/2 rounded-sm bg-[#263348]" />
                    <div className="grid grid-cols-2 gap-1">
                      <div className="h-4 rounded bg-[#162032] border border-[#263348]" />
                      <div className="h-4 rounded bg-[#162032] border border-[#263348]" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-1.5">
                    <Moon className="h-3.5 w-3.5 text-slate-700" />
                    <span className="text-xs font-bold text-slate-900">Dark</span>
                  </div>
                  {mode === 'dark' && (
                    <span
                      data-appearance-swatch="true"
                      className="flex h-4 w-4 items-center justify-center rounded-full bg-[#1f6b58] text-white"
                    >
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[10px] text-slate-500">Dark navy contrast</p>
              </button>

              {/* System Mode Card */}
              <button
                type="button"
                onClick={() => handleSelectMode('system')}
                aria-pressed={mode === 'system'}
                className={`group flex flex-col rounded-xl border p-3 text-left transition cursor-pointer ${
                  mode === 'system'
                    ? 'border-[#1f6b58] bg-[#e9f3f0]/50 ring-2 ring-[#1f6b58]/15'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div
                  data-appearance-swatch="true"
                  className="mb-2.5 h-16 w-full rounded-lg border border-slate-200 overflow-hidden grid grid-cols-2"
                >
                  {/* Left half Light */}
                  <div className="bg-[#f8fafc] p-1.5 space-y-1 border-r border-slate-200">
                    <div
                      data-appearance-swatch="true"
                      style={{ backgroundColor: activePalette.primary }}
                      className="h-1.5 w-full rounded-sm"
                    />
                    <div className="h-3.5 rounded bg-white border border-slate-200" />
                    <div className="h-2 rounded bg-white border border-slate-200" />
                  </div>
                  {/* Right half Dark */}
                  <div className="bg-[#0b1120] p-1.5 space-y-1">
                    <div
                      data-appearance-swatch="true"
                      style={{ backgroundColor: activePalette.primary }}
                      className="h-1.5 w-full rounded-sm"
                    />
                    <div className="h-3.5 rounded bg-[#111827] border border-[#263348]" />
                    <div className="h-2 rounded bg-[#111827] border border-[#263348]" />
                  </div>
                </div>

                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-1.5">
                    <Monitor className="h-3.5 w-3.5 text-slate-700" />
                    <span className="text-xs font-bold text-slate-900">System</span>
                  </div>
                  {mode === 'system' && (
                    <span
                      data-appearance-swatch="true"
                      className="flex h-4 w-4 items-center justify-center rounded-full bg-[#1f6b58] text-white"
                    >
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[10px] text-slate-500">
                  Follows OS ({resolvedMode === 'dark' ? 'Dark' : 'Light'})
                </p>
              </button>
            </div>
          </section>

          {/* B. Brand Color Theme (35 Colors + 6 Category Filters) */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-[#1f6b58]" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Brand Color Theme</h2>
                  <p className="text-xs text-slate-500">
                    Select an accent palette for navigation, buttons, and active states.
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                <span
                  data-appearance-swatch="true"
                  style={{ backgroundColor: activePalette.primary }}
                  className="h-2.5 w-2.5 rounded-full"
                />
                {activePalette.name}
              </span>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5">
              {categories.map((cat) => {
                const isCatActive = selectedCategory === cat
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      isCatActive
                        ? 'border-[#1f6b58] bg-[#e9f3f0] text-[#1f6b58]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cat} ({categoryCounts[cat] ?? 0})
                  </button>
                )
              })}
            </div>

            {/* Swatch Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
              {filteredThemes.map((theme) => {
                const isSelected = brand === theme.id
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => handleSelectBrand(theme.id, theme.name)}
                    aria-pressed={isSelected}
                    className={`flex flex-col items-start gap-2 rounded-xl border p-2.5 text-left transition cursor-pointer ${
                      isSelected
                        ? 'border-[#1f6b58] bg-[#e9f3f0]/50 ring-2 ring-[#1f6b58]/15'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        data-appearance-swatch="true"
                        style={{ backgroundColor: theme.primary }}
                        className="h-6 w-6 rounded-lg shadow-2xs border border-black/10"
                      />
                      {isSelected && (
                        <span
                          data-appearance-swatch="true"
                          className="flex h-4 w-4 items-center justify-center rounded-full bg-[#1f6b58] text-white"
                        >
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold text-slate-800 truncate w-full">
                      {theme.name}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        </div>

        {/* Right Column: Dual Live Previews (Light Mode + Dark Mode) */}
        <div className="xl:col-span-5">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Live Preview</h2>
                <p className="text-xs text-slate-500">
                  Side-by-side Light &amp; Dark preview &bull; {activePalette.name}
                </p>
              </div>
            </div>

            <div className="space-y-3.5">
              <PreviewPanel
                title="Light Mode Preview"
                subtitle="Light"
                isDark={false}
                isActive={resolvedMode === 'light'}
                palette={activePalette}
              />
              <PreviewPanel
                title="Dark Mode Preview"
                subtitle="Dark"
                isDark={true}
                isActive={resolvedMode === 'dark'}
                palette={activePalette}
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
