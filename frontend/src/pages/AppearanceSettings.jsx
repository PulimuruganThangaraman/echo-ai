import { useState } from 'react'
import {
  Calendar,
  Check,
  CheckCircle2,
  Home,
  LayoutDashboard,
  Moon,
  Palette,
  RotateCcw,
  Sun,
  Users,
} from 'lucide-react'
import { useTheme } from '../context/ThemeContext'

export default function AppearanceSettings() {
  const { mode, brand, activePalette, themes, setMode, setBrand, resetAppearance } = useTheme()
  const [savedNotice, setSavedNotice] = useState('')

  const showSaved = (msg = 'Appearance preferences saved') => {
    setSavedNotice(msg)
    window.setTimeout(() => setSavedNotice(''), 2500)
  }

  const handleSelectMode = (nextMode) => {
    setMode(nextMode)
    showSaved(`Switched to ${nextMode === 'dark' ? 'Dark' : 'Light'} mode`)
  }

  const handleSelectBrand = (nextBrandId, brandName) => {
    setBrand(nextBrandId)
    showSaved(`Applied ${brandName} theme`)
  }

  const handleReset = () => {
    resetAppearance()
    showSaved('Reset to default Light mode & EchoAI Green')
  }

  const previewDark = mode === 'dark'
  const previewSurface = previewDark ? '#111827' : '#ffffff'
  const previewCanvas = previewDark ? '#0b1120' : '#f8fafc'
  const previewBorder = previewDark ? '#263348' : '#e2e8f0'
  const previewText = previewDark ? '#f1f5f9' : '#0f172a'
  const previewMuted = previewDark ? '#94a3b8' : '#64748b'
  const previewSoft = previewDark ? activePalette.darkSoft : activePalette.soft
  const previewSoftBorder = previewDark ? activePalette.darkBorder : activePalette.border

  return (
    <div className="w-full flex-1 flex flex-col space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Appearance</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Personalize your EchoAI workspace with Light or Dark mode and a brand color theme.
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
          {/* A. Theme Mode */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex items-center gap-2">
              <Sun className="h-4 w-4 text-[#1f6b58]" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">Theme Mode</h2>
                <p className="text-xs text-slate-500">Choose how EchoAI looks across your workspace.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Light Mode Card */}
              <button
                type="button"
                onClick={() => handleSelectMode('light')}
                aria-pressed={mode === 'light'}
                className={`group flex flex-col rounded-xl border p-3.5 text-left transition cursor-pointer ${
                  mode === 'light'
                    ? 'border-[#1f6b58] bg-[#e9f3f0]/50 ring-2 ring-[#1f6b58]/15'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                {/* Mini Light Thumbnail */}
                <div
                  data-appearance-swatch="true"
                  className="mb-3 h-20 w-full rounded-lg border border-slate-200 bg-[#f8fafc] p-2 flex gap-2 overflow-hidden"
                >
                  <div className="w-10 rounded bg-white border border-slate-200 p-1 space-y-1">
                    <div
                      data-appearance-swatch="true"
                      style={{ backgroundColor: activePalette.primary }}
                      className="h-2 w-full rounded-sm"
                    />
                    <div className="h-1.5 w-3/4 rounded-sm bg-slate-200" />
                    <div className="h-1.5 w-2/3 rounded-sm bg-slate-200" />
                  </div>
                  <div className="flex-1 rounded bg-white border border-slate-200 p-1.5 space-y-1.5">
                    <div className="h-2 w-1/2 rounded-sm bg-slate-200" />
                    <div className="grid grid-cols-2 gap-1">
                      <div className="h-5 rounded bg-slate-100 border border-slate-200" />
                      <div className="h-5 rounded bg-slate-100 border border-slate-200" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <Sun className="h-4 w-4 text-slate-700" />
                    <span className="text-xs font-bold text-slate-900">Light</span>
                  </div>
                  {mode === 'light' && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1f6b58] text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
              </button>

              {/* Dark Mode Card */}
              <button
                type="button"
                onClick={() => handleSelectMode('dark')}
                aria-pressed={mode === 'dark'}
                className={`group flex flex-col rounded-xl border p-3.5 text-left transition cursor-pointer ${
                  mode === 'dark'
                    ? 'border-[#1f6b58] bg-[#e9f3f0]/50 ring-2 ring-[#1f6b58]/15'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                {/* Mini Dark Thumbnail */}
                <div
                  data-appearance-swatch="true"
                  className="mb-3 h-20 w-full rounded-lg border border-[#263348] bg-[#0b1120] p-2 flex gap-2 overflow-hidden"
                >
                  <div className="w-10 rounded bg-[#111827] border border-[#263348] p-1 space-y-1">
                    <div
                      data-appearance-swatch="true"
                      style={{ backgroundColor: activePalette.primary }}
                      className="h-2 w-full rounded-sm"
                    />
                    <div className="h-1.5 w-3/4 rounded-sm bg-[#263348]" />
                    <div className="h-1.5 w-2/3 rounded-sm bg-[#263348]" />
                  </div>
                  <div className="flex-1 rounded bg-[#111827] border border-[#263348] p-1.5 space-y-1.5">
                    <div className="h-2 w-1/2 rounded-sm bg-[#263348]" />
                    <div className="grid grid-cols-2 gap-1">
                      <div className="h-5 rounded bg-[#162032] border border-[#263348]" />
                      <div className="h-5 rounded bg-[#162032] border border-[#263348]" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <Moon className="h-4 w-4 text-slate-700" />
                    <span className="text-xs font-bold text-slate-900">Dark</span>
                  </div>
                  {mode === 'dark' && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1f6b58] text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
              </button>
            </div>
          </section>

          {/* B. Brand Color Theme */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-[#1f6b58]" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Brand Color Theme</h2>
                  <p className="text-xs text-slate-500">
                    Select an accent palette for navigation, buttons, and active states.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                {activePalette.name}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {themes.map((theme) => {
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
                          style={{ backgroundColor: theme.primary }}
                          className="flex h-4 w-4 items-center justify-center rounded-full text-white"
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

        {/* Right Column: Live Preview */}
        <div className="xl:col-span-5">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Live Preview</h2>
                <p className="text-xs text-slate-500">
                  Real-time preview of {mode === 'dark' ? 'Dark' : 'Light'} mode &bull; {activePalette.name}
                </p>
              </div>
            </div>

            {/* Scoped Interactive Preview Frame */}
            <div
              data-appearance-swatch="true"
              style={{
                backgroundColor: previewCanvas,
                borderColor: previewBorder,
                color: previewText,
              }}
              className="rounded-xl border overflow-hidden shadow-xs"
            >
              <div className="flex min-h-[290px]">
                {/* Mini Sidebar */}
                <div
                  data-appearance-swatch="true"
                  style={{
                    backgroundColor: previewSurface,
                    borderColor: previewBorder,
                  }}
                  className="w-36 shrink-0 border-r p-2.5 flex flex-col justify-between"
                >
                  <div className="space-y-1">
                    <div
                      data-appearance-swatch="true"
                      style={{ color: activePalette.primary }}
                      className="px-2 py-1 text-xs font-extrabold tracking-tight"
                    >
                      EchoAI
                    </div>

                    <div
                      data-appearance-swatch="true"
                      style={{
                        backgroundColor: activePalette.primary,
                        color: '#ffffff',
                      }}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold"
                    >
                      <Home className="h-3 w-3 shrink-0" />
                      <span>Home</span>
                    </div>

                    <div
                      data-appearance-swatch="true"
                      style={{ color: previewMuted }}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-medium"
                    >
                      <LayoutDashboard className="h-3 w-3 shrink-0" />
                      <span>Dashboard</span>
                    </div>

                    <div
                      data-appearance-swatch="true"
                      style={{
                        backgroundColor: previewSoft,
                        color: activePalette.primary,
                      }}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold"
                    >
                      <Calendar className="h-3 w-3 shrink-0" />
                      <span>Appointment</span>
                    </div>

                    <div
                      data-appearance-swatch="true"
                      style={{ color: previewMuted }}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-medium"
                    >
                      <Users className="h-3 w-3 shrink-0" />
                      <span>Patients</span>
                    </div>
                  </div>

                  <div
                    data-appearance-swatch="true"
                    style={{
                      backgroundColor: previewSoft,
                      color: previewText,
                    }}
                    className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[10px] font-semibold"
                  >
                    <span
                      data-appearance-swatch="true"
                      style={{ backgroundColor: activePalette.primary, color: '#ffffff' }}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold"
                    >
                      DS
                    </span>
                    <span className="truncate">Dr Shanthi</span>
                  </div>
                </div>

                {/* Mini Main Content */}
                <div className="flex-1 p-3 space-y-3 min-w-0">
                  {/* Top Action Bar */}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      data-appearance-swatch="true"
                      style={{ color: previewText }}
                      className="text-xs font-bold truncate"
                    >
                      Today&apos;s Scans
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        data-appearance-swatch="true"
                        style={{
                          backgroundColor: previewSurface,
                          borderColor: previewBorder,
                          color: previewText,
                        }}
                        className="rounded-lg border px-2 py-1 text-[10px] font-semibold"
                      >
                        Filter
                      </span>
                      <span
                        data-appearance-swatch="true"
                        style={{
                          backgroundColor: activePalette.primaryBtn,
                          color: '#ffffff',
                        }}
                        className="rounded-lg px-2.5 py-1 text-[10px] font-semibold"
                      >
                        + Book
                      </span>
                    </div>
                  </div>

                  {/* Mini KPI Cards */}
                  <div className="grid grid-cols-2 gap-2">
                    <div
                      data-appearance-swatch="true"
                      style={{
                        backgroundColor: previewSoft,
                        borderColor: previewSoftBorder,
                      }}
                      className="rounded-lg border p-2"
                    >
                      <div
                        data-appearance-swatch="true"
                        style={{ color: previewMuted }}
                        className="text-[10px] font-medium"
                      >
                        Scheduled
                      </div>
                      <div
                        data-appearance-swatch="true"
                        style={{ color: previewText }}
                        className="text-sm font-bold"
                      >
                        12
                      </div>
                    </div>
                    <div
                      data-appearance-swatch="true"
                      style={{
                        backgroundColor: previewSurface,
                        borderColor: previewBorder,
                      }}
                      className="rounded-lg border p-2"
                    >
                      <div
                        data-appearance-swatch="true"
                        style={{ color: previewMuted }}
                        className="text-[10px] font-medium"
                      >
                        Pending Scans
                      </div>
                      <div
                        data-appearance-swatch="true"
                        style={{ color: previewText }}
                        className="text-sm font-bold"
                      >
                        4
                      </div>
                    </div>
                  </div>

                  {/* Mini Table */}
                  <div
                    data-appearance-swatch="true"
                    style={{
                      backgroundColor: previewSurface,
                      borderColor: previewBorder,
                    }}
                    className="rounded-lg border overflow-hidden"
                  >
                    <div
                      data-appearance-swatch="true"
                      style={{
                        backgroundColor: previewCanvas,
                        borderColor: previewBorder,
                        color: previewMuted,
                      }}
                      className="grid grid-cols-3 border-b px-2.5 py-1.5 text-[10px] font-bold"
                    >
                      <span>Patient</span>
                      <span>Type</span>
                      <span className="text-right">Status</span>
                    </div>
                    <div
                      data-appearance-swatch="true"
                      style={{ borderColor: previewBorder }}
                      className="grid grid-cols-3 items-center border-b px-2.5 py-1.5 text-[10px]"
                    >
                      <span className="font-semibold truncate">Santhi K.</span>
                      <span style={{ color: previewMuted }} className="truncate">Adult Echo</span>
                      <span className="text-right">
                        <span
                          data-appearance-swatch="true"
                          style={{
                            backgroundColor: previewSoft,
                            color: activePalette.primary,
                            borderColor: previewSoftBorder,
                          }}
                          className="inline-block rounded-full border px-1.5 py-0.5 text-[9px] font-semibold"
                        >
                          Completed
                        </span>
                      </span>
                    </div>
                    <div className="grid grid-cols-3 items-center px-2.5 py-1.5 text-[10px]">
                      <span className="font-semibold truncate">Arjun R.</span>
                      <span style={{ color: previewMuted }} className="truncate">Fetal Echo</span>
                      <span className="text-right">
                        <span
                          data-appearance-swatch="true"
                          style={{
                            backgroundColor: previewSoft,
                            color: activePalette.primary,
                            borderColor: previewSoftBorder,
                          }}
                          className="inline-block rounded-full border px-1.5 py-0.5 text-[9px] font-semibold"
                        >
                          In Progress
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
