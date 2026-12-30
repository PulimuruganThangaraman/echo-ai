import { useState } from 'react'
import { Info, X } from 'lucide-react'
import { Field, Section } from './WorkspaceUI'
import {
  PED_TABS,
  pediatric2DSections,
  pediatricAnatomySections,
  pediatricDopplerSites,
  pediatricMModeSections,
  pediatricTdiSites,
} from '../data/pediatricEchoFields'
import { PEDIATRIC_Z_REFERENCES, isBlank, retiredEntries } from '../utils/pediatricEcho'

// Data-entry tabs for the Pediatric Echo report. `data` already includes the calculated values.

const setKey = (setData, key, value) => setData((prev) => ({ ...prev, [key]: value }))

export function MeasurementInput({ field, data, setData, error, manualOverride = false, onBlurEmpty }) {
  const id = `ped-${field.key}`
  const isAssist = field.calc === 'assist'
  const derived = isAssist ? data[`${field.key}Calc`] : ''
  const hasManual = !isBlank(data[field.key])
  const isAutoActive = field.calc === 'only' || (isAssist && !hasManual && !manualOverride && !isBlank(derived))
  const readOnly = isAutoActive
  const displayValue = isAutoActive && isAssist ? derived : (data[field.key] ?? '')

  return (
    <div className="min-w-0">
      <div className="relative">
        <input
          id={id}
          aria-label={`${field.label}${field.unit ? ` (${field.unit})` : ''}`}
          type={readOnly ? 'text' : 'number'}
          inputMode="decimal"
          min={readOnly ? undefined : 0}
          step="any"
          readOnly={readOnly}
          tabIndex={readOnly ? -1 : undefined}
          title={field.formula}
          placeholder={readOnly ? '—' : ''}
          value={displayValue}
          className={`field-control h-9 ${!field.unit ? '' : field.unit.length > 3 ? 'pr-14' : 'pr-10'} ${
            readOnly ? 'cursor-default border-dashed bg-slate-100 font-semibold text-teal-800' : ''
          } ${error ? 'border-red-500 ring-1 ring-red-500' : ''}`}
          onKeyDown={readOnly ? undefined : (e) => {
            if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault()
          }}
          onWheel={readOnly ? undefined : (e) => e.currentTarget.blur()}
          onBlur={readOnly ? undefined : (e) => {
            if (isAssist && isBlank(e.target.value)) {
              onBlurEmpty?.()
            }
          }}
          onChange={readOnly ? undefined : (e) => {
            const value = e.target.value
            if (value !== '' && !(Number(value) >= 0)) return
            setKey(setData, field.key, value)
          }}
        />
        {field.unit && (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-slate-500">
            {field.unit}
          </span>
        )}
      </div>
      {error && <span className="text-xs font-medium text-red-600">{error}</span>}
    </div>
  )
}

const PEDIATRIC_Z_HINT = 'No published Z-score reference'

function ZScoreInput({ field, data, setData, hint = PEDIATRIC_Z_HINT }) {
  const key = `${field.key}ZScore`
  const manual = data[key] ?? ''
  const autoZ = data[`${field.key}ZScoreCalc`] ?? ''
  const isAuto = isBlank(manual) && !isBlank(autoZ)
  const displayValue = isAuto ? autoZ : manual
  const resolvedHint = typeof hint === 'function' ? hint(field) : hint
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={`${field.label} Z-score`}
      title={resolvedHint === PEDIATRIC_Z_HINT ? (PEDIATRIC_Z_REFERENCES[field.key]?.source || resolvedHint) : resolvedHint}
      placeholder="Z"
      value={displayValue}
      className={`field-control h-9 px-2 text-center ${
        isAuto ? 'border-dashed bg-slate-100 font-semibold text-teal-800' : ''
      }`}
      onChange={(e) => {
        if (/^[-+]?\d*\.?\d*$/.test(e.target.value)) setKey(setData, key, e.target.value)
      }}
    />
  )
}

export function FieldLabel({ field, data, manualOverride = false, onEnableManual, onUseAuto }) {
  const isAssist = field.calc === 'assist'
  const hasAuto = isAssist && !isBlank(data[`${field.key}Calc`])
  const hasManual = isAssist && !isBlank(data[field.key])
  const showAutoBadge = field.calc === 'only' || (isAssist && !hasManual && !manualOverride && hasAuto)
  const showManualBadge = isAssist && (hasManual || manualOverride)

  return (
    <div className="flex flex-wrap items-center gap-1 pt-2">
      <label htmlFor={`ped-${field.key}`} className="text-xs font-medium text-slate-700">
        {field.label}
      </label>
      {showAutoBadge && (
        <span className="rounded border border-slate-200 bg-slate-100 px-1 text-[10px] font-semibold text-teal-800">
          AUTO
        </span>
      )}
      {showManualBadge && (
        <span className="rounded border border-amber-200 bg-amber-50 px-1 text-[10px] font-semibold text-amber-800">
          Manual
        </span>
      )}
      {(field.formula || field.note) && (
        <span title={field.formula || field.note} aria-label={field.formula || field.note} className="text-slate-400">
          <Info className="h-3.5 w-3.5" />
        </span>
      )}
      {isAssist && !hasManual && !manualOverride && hasAuto && onEnableManual && (
        <button
          type="button"
          onClick={onEnableManual}
          className="ml-1 text-[10px] font-semibold text-slate-500 hover:text-teal-700 underline cursor-pointer"
        >
          Override
        </button>
      )}
      {isAssist && (hasManual || manualOverride) && hasAuto && onUseAuto && (
        <button
          type="button"
          onClick={onUseAuto}
          className="ml-1 text-[10px] font-semibold text-teal-700 hover:text-teal-900 underline cursor-pointer"
        >
          Use Auto
        </button>
      )}
    </div>
  )
}

// Label | measurement | optional Z-score
export function MeasurementRows({ fields, data, setData, errors, zHint }) {
  const [manualOverrides, setManualOverrides] = useState({})
  const withZ = fields.some((f) => f.z)
  const columns = withZ ? 'grid-cols-[minmax(0,1fr)_minmax(0,9rem)_4.5rem]' : 'grid-cols-[minmax(0,1fr)_minmax(0,9rem)]'
  return (
    <div className="space-y-2">
      {withZ && (
        <div className={`grid ${columns} gap-3 text-[11px] font-medium text-slate-500`}>
          <span>Measurement</span><span>Value</span><span className="text-center">Z-score</span>
        </div>
      )}
      {fields.map((field) => (
        <div key={field.key} className={`grid ${columns} items-start gap-3`}>
          <FieldLabel
            field={field}
            data={data}
            manualOverride={Boolean(manualOverrides[field.key])}
            onEnableManual={() => setManualOverrides((prev) => ({ ...prev, [field.key]: true }))}
            onUseAuto={() => {
              setManualOverrides((prev) => ({ ...prev, [field.key]: false }))
              setKey(setData, field.key, '')
            }}
          />
          <MeasurementInput
            field={field}
            data={data}
            setData={setData}
            error={errors[field.key]}
            manualOverride={Boolean(manualOverrides[field.key])}
            onBlurEmpty={() => setManualOverrides((prev) => ({ ...prev, [field.key]: false }))}
          />
          {withZ && (field.z ? <ZScoreInput field={field} data={data} setData={setData} hint={zHint} /> : <span />)}
        </div>
      ))}
    </div>
  )
}

export function RetiredEntries({ tab, data, setData, entries = retiredEntries(data, tab) }) {
  if (entries.length === 0) return null
  return (
    <Section
      title="Recorded in the earlier form"
      description="These values have no matching field in the current form. They stay in the report until removed."
    >
      <ul className="divide-y divide-slate-100">
        {entries.map((entry) => (
          <li key={entry.key} className="flex items-start justify-between gap-3 py-2 text-xs text-slate-700">
            <span className="min-w-0 whitespace-pre-line break-words">
              <strong className="text-slate-900">{entry.label}:</strong> {entry.val || '—'}
              {!isBlank(entry.z) && ` (Z ${entry.z})`}
              {!isBlank(entry.comment) && ` – ${entry.comment}`}
            </span>
            <button
              type="button"
              aria-label={`Remove ${entry.label}`}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
              onClick={() => setData((prev) => ({ ...prev, ...Object.fromEntries(entry.keys.map((k) => [k, ''])) }))}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

const bodyFields = [
  { key: 'height', label: 'Height', unit: 'cm' },
  { key: 'weight', label: 'Weight', unit: 'kg' },
  { key: 'bsa', label: 'BSA', unit: 'm²', calc: 'only', formula: 'Mosteller: √(height cm × weight kg ÷ 3600)' },
  { key: 'bmi', label: 'BMI', unit: 'kg/m²', calc: 'only', formula: 'Weight kg ÷ (height m)²' },
]

export function PediatricPatientInformation({ data, setData, errors = {} }) {
  return (
    <Section title="Patient Information">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {bodyFields.map((field) => (
          <div key={field.key} className="space-y-1">
            <FieldLabel field={field} data={data} />
            <MeasurementInput field={field} data={data} setData={setData} error={errors[field.key]} />
          </div>
        ))}
      </div>
    </Section>
  )
}

export function Finding({ field, data, setData, errors, setErrors }) {
  const commentKey = `${field.key}Comment`
  const isAbnormal = data[field.key] === 'Abnormal'
  const setCommentError = (needed) =>
    setErrors((prev) => ({
      ...prev,
      [commentKey]: needed ? `${field.label} comment is required when marked abnormal` : '',
    }))
  return (
    <>
      <Field
        label={field.label}
        type={field.type}
        options={field.options}
        addable={field.addable}
        optionField={field.key}
        value={data[field.key]}
        onChange={(value) => {
          setKey(setData, field.key, value)
          if (field.comment) setCommentError(value === 'Abnormal' && isBlank(data[commentKey]))
        }}
      />
      {field.comment && (
        <Field
          label={`${field.label} Comments${isAbnormal ? ' *' : ''}`}
          placeholder={isAbnormal ? 'Describe abnormal findings (required)...' : ''}
          value={data[commentKey]}
          onChange={(value) => {
            setKey(setData, commentKey, value)
            setCommentError(isAbnormal && isBlank(value))
          }}
          hasError={Boolean(errors[commentKey])}
          error={errors[commentKey]}
        />
      )}
    </>
  )
}

export function PediatricAnatomy({ data, setData, errors = {}, setErrors }) {
  return (
    <div className="space-y-4">
      {pediatricAnatomySections.map((section) => (
        <Section key={section.title} title={section.title}>
          <div className="grid gap-3 lg:grid-cols-2">
            {section.cards.map((card) => (
              <div key={card[0].key} className="grid content-start gap-2 rounded-lg border border-slate-100 bg-slate-50 p-3 sm:grid-cols-2">
                {card.map((field) => (
                  <Finding key={field.key} field={field} data={data} setData={setData} errors={errors} setErrors={setErrors} />
                ))}
              </div>
            ))}
          </div>
          {section.title === 'Pericardium' && (
            <div className="mt-3">
              <Field
                type="textarea"
                rows={4}
                label="Additional Comments"
                value={data.comments}
                onChange={(value) => setKey(setData, 'comments', value)}
              />
            </div>
          )}
        </Section>
      ))}
      <RetiredEntries tab={PED_TABS.anatomy} data={data} setData={setData} />
    </div>
  )
}

function ZScoreNote() {
  if (Object.keys(PEDIATRIC_Z_REFERENCES).length > 0) return null
  return (
    <p className="text-xs text-slate-500">
      Z-scores are entered manually. Automatic Z-scores need height, weight and a validated pediatric reference, which is not configured yet.
    </p>
  )
}

export function Pediatric2DMeasurements({ data, setData, errors = {} }) {
  const [annular, pulmonary, aortic] = pediatric2DSections.map((section) => (
    <Section key={section.title} title={section.title}>
      <MeasurementRows fields={section.fields} data={data} setData={setData} errors={errors} />
    </Section>
  ))
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">{annular}{pulmonary}</div>
        {aortic}
      </div>
      <ZScoreNote />
      <RetiredEntries tab={PED_TABS.twoD} data={data} setData={setData} />
    </div>
  )
}

export function PediatricPulsedDoppler({ data, setData, errors = {} }) {
  const [tv, tr, mv, aov, pulv] = pediatricDopplerSites.map((site) => (
    <Section key={site.title} title={site.abbr ? `${site.title} (${site.abbr})` : site.title}>
      <MeasurementRows fields={site.fields} data={data} setData={setData} errors={errors} />
    </Section>
  ))
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">{tv}{mv}</div>
        <div className="space-y-4">{tr}{aov}</div>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {pulv}
        <Section title="Tissue Doppler">
          <div className="space-y-2">
            <div className="grid grid-cols-[3.5rem_repeat(3,minmax(0,1fr))] gap-2 text-[11px] font-medium text-slate-500">
              <span>Site</span>
              {pediatricTdiSites[0].fields.map((f) => <span key={f.key}>{f.label}</span>)}
            </div>
            {pediatricTdiSites.map((site) => (
              <div key={site.title} className="grid grid-cols-[3.5rem_repeat(3,minmax(0,1fr))] items-start gap-2">
                <span className="pt-2 text-xs font-medium text-slate-700">{site.title}</span>
                {site.fields.map((field) => (
                  <MeasurementInput
                    key={field.key}
                    field={{ ...field, label: `${site.title} ${field.label}` }}
                    data={data}
                    setData={setData}
                    error={errors[field.key]}
                  />
                ))}
              </div>
            ))}
          </div>
        </Section>
      </div>
      <RetiredEntries tab={PED_TABS.doppler} data={data} setData={setData} />
    </div>
  )
}

export function PediatricMMode({ data, setData, errors = {} }) {
  const [rv, septum, lv, laAo, derived] = pediatricMModeSections.map((section) => (
    <Section key={section.title} title={section.title}>
      <MeasurementRows fields={section.fields} data={data} setData={setData} errors={errors} />
    </Section>
  ))
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">{rv}{septum}{laAo}</div>
        <div className="space-y-4">{lv}{derived}</div>
      </div>
      <ZScoreNote />
      <RetiredEntries tab={PED_TABS.mMode} data={data} setData={setData} />
    </div>
  )
}
