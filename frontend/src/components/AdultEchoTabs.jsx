import { Field, Section } from './WorkspaceUI'
import { FieldLabel, Finding, MeasurementInput, MeasurementRows, RetiredEntries } from './PediatricEchoTabs'
import {
  ADULT_TABS, adultAnatomySections, adultBiometrySections, adultBodyFields, adultDopplerSites, adultMModeSections, adultTdiSites,
} from '../data/adultEchoFields'
import { ADULT_Z_REFERENCES, adultRetiredEntries } from '../utils/adultEcho'

// Data-entry tabs for the Adult Echo report, matching the Pediatric Echo UI structure identically.
// `data` already includes the calculated values.

const Z_HINT = 'No published Z-score reference'

function Earlier({ tab, data, setData }) {
  return <RetiredEntries data={data} setData={setData} entries={adultRetiredEntries(data, tab)} />
}

function ZScoreNote() {
  return (
    <p className="text-xs text-slate-500">
      Automatic Z-scores are calculated for parameters with published adult references using patient age, sex, and Du Bois BSA. Parameters without an available reference remain manual/blank.
    </p>
  )
}

const measurementCards = (sections, { data, setData, errors }) => sections.map((section) => (
  <Section key={section.title} title={section.abbr ? `${section.title} (${section.abbr})` : section.title}>
    <MeasurementRows
      fields={section.fields}
      data={data}
      setData={setData}
      errors={errors}
      zHint={(field) => ADULT_Z_REFERENCES[field.key]?.source || Z_HINT}
    />
  </Section>
))

export function AdultPatientInformation({ data, setData, errors = {} }) {
  return (
    <Section title="Patient Information">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {adultBodyFields.map((field) => (
          <div key={field.key} className="space-y-1">
            <FieldLabel field={field} data={data} />
            <MeasurementInput field={field} data={data} setData={setData} error={errors[field.key]} />
          </div>
        ))}
      </div>
    </Section>
  )
}

export function AdultAnatomy({ data, setData, errors = {}, setErrors }) {
  return (
    <div className="space-y-4">
      {adultAnatomySections.map((section) => (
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
                onChange={(value) => setData((prev) => ({ ...prev, comments: value }))}
              />
            </div>
          )}
        </Section>
      ))}
      <Earlier tab={ADULT_TABS.anatomy} data={data} setData={setData} />
    </div>
  )
}

export function Adult2DMeasurements({ data, setData, errors = {} }) {
  const [annular, pulmonary, aortic] = measurementCards(adultBiometrySections, { data, setData, errors })
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">{annular}{pulmonary}</div>
        {aortic}
      </div>
      <ZScoreNote />
      <Earlier tab={ADULT_TABS.twoD} data={data} setData={setData} />
    </div>
  )
}

export function AdultPulsedDoppler({ data, setData, errors = {} }) {
  const [tv, tr, mv, aov, pulv] = measurementCards(adultDopplerSites, { data, setData, errors })
  const columns = 'grid grid-cols-[3.5rem_repeat(3,minmax(0,1fr))] gap-2'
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
            <div className={`${columns} text-[11px] font-medium text-slate-500`}>
              <span>Site</span>
              {adultTdiSites[0].fields.map((f) => <span key={f.key}>{f.label}</span>)}
            </div>
            {adultTdiSites.map((site) => (
              <div key={site.title} className={`${columns} items-start`}>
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
      <Earlier tab={ADULT_TABS.doppler} data={data} setData={setData} />
    </div>
  )
}

export function AdultMMode({ data, setData, errors = {} }) {
  const [rv, septum, lv, laAo, derived] = measurementCards(adultMModeSections, { data, setData, errors })
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">{rv}{septum}{laAo}</div>
        <div className="space-y-4">{lv}{derived}</div>
      </div>
      <ZScoreNote />
      <Earlier tab={ADULT_TABS.mMode} data={data} setData={setData} />
    </div>
  )
}
