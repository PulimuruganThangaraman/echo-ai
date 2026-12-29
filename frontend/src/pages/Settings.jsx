import { useEffect, useState } from 'react'
import CustomSelect from '../components/CustomSelect'
import { useSearchParams } from 'react-router-dom'
import { Eye, Plus, Save, Trash2, Upload } from 'lucide-react'
import { Field, FieldGrid, Section, Tabs, Workspace } from '../components/WorkspaceUI'
import { workspaceService } from '../api/workspaceService'
import { getCurrentUser } from '../api/authService'
import AppearanceSettings from './AppearanceSettings'

const tabs = [
  'Company',
  'Sonographers',
  'Patient ID',
  'Preferences',
  'Report configuration',
  'Z-Score References',
]

const defaults = {
  companyName: '',
  shortName: '',
  registrationNo: '',
  taxId: '',
  comments: '',
  inactive: false,
  street: '',
  area: '',
  areaPo: '',
  zipCode: '',
  city: '',
  state: '',
  country: '',
  phone: '',
  mobile: '',
  fax: '',
  email: '',
  idMode: 'Increase Serial No. one by one',
  prefix: 'TM',
  nextNumber: 1,
  padLength: 6,
  autoStart: false,
  autoBackup: false,
  centreName: '',
  dateFormat: 'DD/MM/YYYY',
  font: 'Arial',
  fontSize: '10',
  reportType: 'Report only',
  normalComments: '',

}

const f = (key, label, type = 'text', options, addable = false) => ({ key, label, type, options, addable })

export default function Settings() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')

  const [tab, setTab] = useState(tabParam && tabs.includes(tabParam) ? tabParam : 'Company')
  const [data, setData] = useState(defaults)
  const [users, setUsers] = useState([])
  const [templates, setTemplates] = useState([])
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (tabParam && tabs.includes(tabParam)) {
      setTab(tabParam)
    }
  }, [tabParam])

  useEffect(() => {
    Promise.all([
      workspaceService.getSettings(),
      workspaceService.list('users'),
      workspaceService.getTemplates(),
    ]).then(([settings, userResult, templateResult]) => {
      const s = settings.data || {}
      const resolvedIdMode = s.idMode ?? s.id_mode ?? defaults.idMode
      const resolvedPrefix =
        s.prefix !== undefined && s.prefix !== null && String(s.prefix).trim() !== ''
          ? s.prefix
          : resolvedIdMode === 'Manual ID'
            ? 'TM'
            : defaults.prefix
      setData({
        ...defaults,
        ...s,
        registrationNo: s.registrationNo ?? s.registration_no ?? defaults.registrationNo,
        idMode: resolvedIdMode,
        prefix: resolvedPrefix,
        nextNumber: s.nextNumber ?? s.next_number ?? defaults.nextNumber,
        padLength: s.padLength ?? s.pad_length ?? defaults.padLength,
      })
      setUsers(userResult.data || [])
      setTemplates(templateResult.data || [])
    })
  }, [])

  const handleTabChange = (newTab) => {
    setTab(newTab)
    setSearchParams({ tab: newTab })
  }

  const save = async () => {
    const resolvedPrefix = data.idMode === 'Manual ID' ? (String(data.prefix || '').trim() || 'TM') : data.prefix
    const payload = {
      ...data,
      registration_no: data.registrationNo ?? data.registration_no ?? '',
      prefix: resolvedPrefix,
      id_mode: data.idMode,
      next_number: data.nextNumber,
      pad_length: data.padLength,
    }
    await workspaceService.saveSettings(payload)
    setData((prev) => ({ ...prev, prefix: resolvedPrefix }))
    setSaved(true)
    setTimeout(() => setSaved(false), 1800)
  }

  return (
    <Workspace
      title="Settings & administration"
      description="Company, users, identifiers, preferences, report styles, and templates."
      actions={
        <>
          <button className="primary-button" onClick={save}>
            <Save className="h-4 w-4" /> Save settings
          </button>
          {saved && <span className="text-sm font-medium text-emerald-700">Saved to database</span>}
        </>
      }
    >
      <Tabs items={tabs} value={tab} onChange={handleTabChange} />

      {tab === 'Company' && <Company data={data} setData={setData} />}
      {tab === 'Sonographers' && <Sonographers users={users} setUsers={setUsers} />}
      {tab === 'Patient ID' && <PatientId data={data} setData={setData} />}
      {tab === 'Preferences' && <Preferences data={data} setData={setData} />}
      {tab === 'Report configuration' && <ReportConfig data={data} setData={setData} />}

      {tab === 'Z-Score References' && <ZScoreReferences />}
    </Workspace>
  )
}

function Company({ data, setData }) {
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      <Section title="Company master">
        <FieldGrid
          fields={[
            f('companyName', 'Company name'),
            f('shortName', 'Short name'),
            f('registrationNo', 'Registration number'),
            f('taxId', 'GST / Tax number'),
            f('comments', 'Comments', 'textarea'),
            f('street', 'Street'),
            f('area', 'Area'),
            f('areaPo', 'Area (P.O.)'),
            f('zipCode', 'Zip code'),
            f('city', 'City', 'select', [], true),
            f('state', 'State', 'select', [], true),
            f('country', 'Country', 'select', ['Australia', 'India', 'USA', 'UK'], true),
            f('phone', 'Phone'),
            f('mobile', 'Mobile'),
            f('fax', 'Fax'),
            f('email', 'Email', 'email'),
            f('inactive', 'Inactive', 'checkbox'),
          ]}
          data={data}
          setData={setData}
        />
      </Section>
      <Section title="Company record">
        <div className="rounded-xl border border-primary-200 bg-primary-50 p-5">
          <p className="text-lg font-semibold text-primary-950">{data.companyName || 'Company name'}</p>
          <p className="mt-1 text-sm text-primary-700">
            {[data.city, data.state, data.country].filter(Boolean).join(', ') || 'Address not entered'}
          </p>
          <p className="mt-4 text-xs text-primary-700">Registration: {data.registrationNo || '—'}</p>
        </div>
      </Section>
    </div>
  )
}

const blankUser = {
  first_name: '',
  last_name: '',
  middle_name: '',
  initials: '',
  user_name: '',
  password: '',
  confirm_password: '',
  designation: '',
  registration_no: '',
  user_type: 'Sonographer',
  mobile: '',
  email: '',
  inactive: false,
  set_default: false,
  signature: '',
  roles: [],
  rights: {},
}

const modules = [
  'Patient Demography',
  'Fetal Echo',
  'Pediatric Echo',
  'Adult Echo',
  'Images',
  'Template Report',
  'Referral Letter',
  'Settings',
]
const roles = [
  'Primary Consultant',
  'Second Consultant',
  'Report Signed By (L)',
  'Report Signed By (R)',
  'Report Typed By',
  'Auditor',
]

function Sonographers({ users, setUsers }) {
  const [form, setForm] = useState(blankUser)
  const [selected, setSelected] = useState('')

  const choose = (user) => {
    setSelected(user.id)
    setForm({ ...blankUser, ...user, password: '', confirm_password: '' })
  }

  const save = async () => {
    const payload = { ...form }
    delete payload.confirm_password
    delete payload.password
    if (selected) {
      const result = await workspaceService.update('users', selected, payload)
      setUsers(users.map((u) => (u.id === selected ? result.data : u)))
    } else {
      const result = await workspaceService.create('users', payload)
      setUsers([...users, result.data])
      setSelected(result.data.id)
    }
  }

  const remove = async () => {
    if (!selected) return
    await workspaceService.remove('users', selected)
    setUsers(users.filter((u) => u.id !== selected))
    setSelected('')
    setForm(blankUser)
  }

  const toggleRole = (role) =>
    setForm({
      ...form,
      roles: form.roles.includes(role)
        ? form.roles.filter((item) => item !== role)
        : [...form.roles, role],
    })

  const right = (module, key) =>
    setForm({
      ...form,
      rights: {
        ...form.rights,
        [module]: {
          ...(form.rights[module] || {}),
          [key]: !(form.rights[module] || {})[key],
        },
      },
    })

  return (
    <div className="space-y-4">
      <Section title="Sonographer / Sonologist">
        <div className="mb-4 flex flex-wrap gap-2">
          <button className="primary-button" onClick={save}>
            <Save className="h-4 w-4" /> Save user
          </button>
          <button className="secondary-button" onClick={() => { setSelected(''); setForm(blankUser) }}>
            <Plus className="h-4 w-4" /> New
          </button>
          <button className="secondary-button text-red-700" onClick={remove} disabled={!selected}>
            <Trash2 className="h-4 w-4" /> Delete
          </button>
        </div>
        <FieldGrid
          fields={[
            f('first_name', 'First name'),
            f('last_name', 'Last name'),
            f('middle_name', 'Middle name'),
            f('initials', 'Initials'),
            f('user_name', 'User name'),
            f('registration_no', 'Registration number'),
            f('designation', 'Designation', 'select', ['Sonographer', 'Cardiac Sonographer', 'Consultant', 'Specialist'], true),
            f('user_type', 'User type', 'select', ['Doctor', 'Clinician', 'Sonographer', 'Administrator', 'Other user']),
            f('mobile', 'Mobile'),
            f('email', 'Email', 'email'),
            f('set_default', 'Set default user', 'checkbox'),
            f('inactive', 'Inactive', 'checkbox'),
          ]}
          data={form}
          setData={setForm}
        />
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Section title="Signature">
            <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300">
              <Upload className="mb-2 h-6 w-6" /> Click to add signature
              <input type="file" accept="image/*" className="hidden" onChange={(e) => setForm({ ...form, signature: e.target.files?.[0]?.name || '' })} />
              <span className="text-xs text-slate-500">{form.signature}</span>
            </label>
          </Section>
          <Section title="Roles">
            <div className="grid gap-2 sm:grid-cols-2">
              {roles.map((role) => (
                <label key={role} className="flex gap-2 text-sm">
                  <input type="checkbox" checked={form.roles.includes(role)} onChange={() => toggleRole(role)} />
                  {role}
                </label>
              ))}
            </div>
          </Section>
        </div>
      </Section>

      <Section title="User rights">
        <div className="overflow-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Module</th>
                <th>Read only</th>
                <th>Save</th>
                <th>Delete</th>
              </tr>
            </thead>
            <tbody>
              {modules.map((module) => (
                <tr key={module}>
                  <td>{module}</td>
                  {['read', 'save', 'delete'].map((key) => (
                    <td key={key}>
                      <input
                        type="checkbox"
                        checked={Boolean(form.rights[module]?.[key])}
                        onChange={() => right(module, key)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Saved users">
        <div className="overflow-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Initials</th>
                <th>User name</th>
                <th>Designation</th>
                <th>Inactive</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr
                  key={user.id}
                  onDoubleClick={() => choose(user)}
                  onClick={() => choose(user)}
                  className={selected === user.id ? 'selected-row' : ''}
                >
                  <td>{user.first_name} {user.last_name}</td>
                  <td>{user.initials}</td>
                  <td>{user.user_name}</td>
                  <td>{user.designation}</td>
                  <td>{user.inactive ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  )
}

function PatientId({ data, setData }) {
  const manualPrefix = String(data.prefix || 'TM').trim() || 'TM'
  const preview =
    data.idMode === 'Manual ID'
      ? `Manual entry with prefix "${manualPrefix}" (e.g. ${manualPrefix}1001234)`
      : `${data.prefix || ''}${String(data.nextNumber || 1).padStart(Number(data.padLength) || 1, '0')}`

  return (
    <Section title="Options for patient serial number generation">
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="space-y-2">
          {[
            'Manual ID',
            'Increase Serial No. one by one',
            'Add zeros before Serial No.',
            'Add alphabets and zeros before Serial No.',
            'Custom Serial No.',
          ].map((mode) => (
            <label className="flex items-center gap-2 rounded-lg border p-3" key={mode}>
              <input
                type="radio"
                checked={data.idMode === mode}
                onChange={() =>
                  setData({
                    ...data,
                    idMode: mode,
                    ...(mode === 'Manual ID' ? { prefix: 'TM' } : {}),
                  })
                }
              />
              {mode}
            </label>
          ))}
        </div>
        <div>
          <FieldGrid
            columns="lg:grid-cols-2"
            fields={[
              f('prefix', 'Prefix'),
              f('nextNumber', 'Next serial number', 'number'),
              f('padLength', 'Number length', 'number'),
            ]}
            data={data}
            setData={setData}
          />
          <div className="mt-5 rounded-lg bg-primary-50 p-5 text-primary-900">
            Preview: <strong>{preview}</strong>
          </div>
        </div>
      </div>
    </Section>
  )
}

function Preferences({ data, setData }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const subParam = searchParams.get('sub')
  const [sub, setSubState] = useState(subParam || 'General')
  useEffect(() => {
    if (subParam) setSubState(subParam)
  }, [subParam])
  const setSub = (next) => {
    setSubState(next)
    setSearchParams({ tab: 'Preferences', sub: next })
  }
  const groups = {
    General: [
      f('userWiseReport', 'User-wise report setting', 'checkbox'),
      f('autoStart', 'Auto-start DICOM service', 'checkbox'),
      f('autoBackup', 'Auto database backup', 'checkbox'),
      f('centreName', 'Centre ID/name'),
      f('lockCompleted', 'Lock completed reports', 'checkbox'),
      f('printQr', 'Print QR code in report', 'checkbox'),
      f('requireIndication', 'Indication required', 'checkbox'),
      f('requireConsultant', 'Primary consultant required', 'checkbox'),
      f('requireStatus', 'Investigation status required', 'checkbox'),
      f('referralOptional', 'Referred by not mandatory', 'checkbox'),
      f('hideSaveConfirmation', 'Hide save confirmation', 'checkbox'),
      f('hideDeleteConfirmation', 'Hide delete confirmation', 'checkbox'),
      f('hideDeleteReason', 'Hide reason-for-delete box', 'checkbox'),
      f('singleLogin', 'One-system login only', 'checkbox'),
      f('recordLocking', 'Prevent concurrent scan editing', 'checkbox'),
      f('editWindowDays', 'Non-admin edit window (days)', 'number'),
    ],
    Report: [
      f('dateFormat', 'Date format', 'select', ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']),
      f('printAfterSave', 'Print after report save', 'checkbox'),
      f('defaultReportType', 'Default report type', 'select', ['Report only', 'Report with images', 'With biometry graphs']),
      f('normalComments', 'Default normal comments', 'textarea'),
    ],
    'HIS integration': [
      f('hisEnabled', 'Enable HIS integration', 'checkbox'),
      f('hisUrl', 'HIS endpoint'),
      f('hisApiKey', 'HIS API key'),
      f('sendCompleted', 'Send completed reports', 'checkbox'),
    ],
    Appearance: null,
    'Set default': [
      f('defaultScanType', 'Default scan type', 'select', ['Adult Echo', 'Pediatric Echo', 'Fetal Echo']),
      f('defaultCountry', 'Default country', 'select', ['Australia', 'India', 'USA', 'UK'], true),
      f('defaultReferral', 'Default referral doctor'),
    ],
  }
  return (
    <>
      <Tabs items={Object.keys(groups)} value={sub} onChange={setSub} />
      {sub === 'Appearance' ? (
        <AppearanceSettings />
      ) : (
        <Section title={`${sub} preferences`}>
          <FieldGrid fields={groups[sub] || groups.General} data={data} setData={setData} />
        </Section>
      )}
    </>
  )
}

const reportSections = [
  'Header Line 1',
  'Header Line 2',
  'Header Line 3',
  'Patient Demography',
  'Case History',
  'ICD-10',
  'Echo Details',
  'Measurements',
  'Doppler',
  'Impression',
  'Images',
  'Disclaimer',
  'Footer',
]

function ReportConfig({ data, setData }) {
  const rows =
    data.reportSections ||
    reportSections.map((name) => ({
      name,
      text: '',
      print: true,
      font: 'Arial',
      size: '10',
      bold: false,
      italic: false,
      underline: false,
      align: 'Left',
      color: 'Black',
    }))

  const update = (index, key, value) =>
    setData({
      ...data,
      reportSections: rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    })

  return (
    <div className="space-y-4">
      <Section title="Report configuration">
        <FieldGrid
          fields={[
            f('hospitalAddress', 'Hospital address', 'textarea'),
            f('font', 'Default font', 'select', ['Arial', 'Calibri', 'Times New Roman']),
            f('fontSize', 'Default size', 'select', ['8', '9', '10', '11', '12', '14']),
            f('titleSetting', 'Titles setting', 'select', ['Default', 'Detailed setting']),
            f('commentsSetting', 'Comments setting', 'select', ['Always No', 'Always Yes', 'Custom']),
            f('pndtFont', 'PNDT font', 'select', ['Arial', 'Calibri', 'Times New Roman']),
          ]}
          data={data}
          setData={setData}
        />
      </Section>
      <Section title="Per-section font styles">
        <div className="overflow-auto">
          <table className="data-table min-w-[1100px]">
            <thead>
              <tr>
                <th>Section</th>
                <th>Text</th>
                <th>Print</th>
                <th>Font</th>
                <th>Size</th>
                <th>Bold</th>
                <th>Italic</th>
                <th>Underline</th>
                <th>Align</th>
                <th>Colour</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.name}>
                  <td>{row.name}</td>
                  <td>
                    <input
                      className="field-control"
                      value={row.text}
                      onChange={(e) => update(index, 'text', e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={row.print}
                      onChange={(e) => update(index, 'print', e.target.checked)}
                    />
                  </td>
                  <td>
                    <CustomSelect
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                      value={row.font}
                      onChange={(e) => update(index, 'font', e.target.value)}
                    >
                      {['Arial', 'Calibri', 'Times New Roman'].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </CustomSelect>
                  </td>
                  <td>
                    <input
                      className="field-control w-20"
                      value={row.size}
                      onChange={(e) => update(index, 'size', e.target.value)}
                    />
                  </td>
                  {['bold', 'italic', 'underline'].map((key) => (
                    <td key={key}>
                      <input
                        type="checkbox"
                        checked={row[key]}
                        onChange={(e) => update(index, key, e.target.checked)}
                      />
                    </td>
                  ))}
                  <td>
                    <CustomSelect
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                      value={row.align}
                      onChange={(e) => update(index, 'align', e.target.value)}
                    >
                      {['Left', 'Center', 'Right'].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </CustomSelect>
                  </td>
                  <td>
                    <input
                      className="field-control"
                      value={row.color}
                      onChange={(e) => update(index, 'color', e.target.value)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  )
}

function RuleOfThree({ templates, setTemplates }) {
  const blank = { title: '', title_type: 'Fetal Echo', layout: '3 × 3', views: [] }
  const [form, setForm] = useState(blank)
  const [selected, setSelected] = useState('')
  const count = Number(form.layout[0]) ** 2

  const save = async () => {
    const payload = { ...form, scan_type: form.title_type }
    const result = selected
      ? await workspaceService.updateTemplate(selected, payload)
      : await workspaceService.createTemplate(payload)
    setTemplates(selected ? templates.map((t) => (t.id === selected ? result.data : t)) : [...templates, result.data])
    setSelected(result.data.id)
  }

  const remove = async () => {
    if (!selected) return
    await workspaceService.deleteTemplate(selected)
    setTemplates(templates.filter((t) => t.id !== selected))
    setSelected('')
    setForm(blank)
  }

  const assign = (index) => {
    const name = prompt('Enter standard view name', form.views?.[index] || '')
    if (name !== null) {
      const views = [...(form.views || [])]
      views[index] = name
      setForm({ ...form, views })
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
      <div className="space-y-4">
        <Section title="Rule of Three master">
          <Field label="Title" value={form.title} onChange={(value) => setForm({ ...form, title: value })} />
          <div className="mt-3">
            <Field
              label="Title type"
              type="select"
              value={form.title_type}
              onChange={(value) => setForm({ ...form, title_type: value })}
              options={['Fetal Echo', 'Adult Echo', 'Pediatric Echo']}
            />
          </div>
          <div className="mt-3">
            <Field
              label="Template"
              type="select"
              value={form.layout}
              onChange={(value) => setForm({ ...form, layout: value, views: [] })}
              options={['2 × 2', '3 × 3', '4 × 4']}
            />
          </div>
          <div className="mt-4 flex gap-2">
            <button className="primary-button" onClick={save}>
              <Save className="h-4 w-4" /> Save
            </button>
            <button className="secondary-button" onClick={() => { setForm(blank); setSelected('') }}>
              <Plus className="h-4 w-4" /> New
            </button>
            <button className="secondary-button text-red-700" onClick={remove}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </Section>

        <Section title="Saved templates">
          <div className="space-y-2">
            {templates.map((template) => (
              <button
                key={template.id}
                onClick={() => { setSelected(template.id); setForm({ ...blank, ...template }) }}
                className={`w-full rounded-lg border p-3 text-left ${selected === template.id ? 'border-primary-500 bg-primary-50' : 'border-slate-200'}`}
              >
                <strong>{template.title || template.name || 'Untitled'}</strong>
                <div className="text-xs text-slate-500">{template.title_type || template.scan_type} · {template.layout}</div>
              </button>
            ))}
          </div>
        </Section>
      </div>

      <Section
        title={form.title || 'Rule of Three'}
        description="Click a frame to assign a standard view; images can later be placed into these positions from the report."
      >
        <div className={`grid gap-3 ${form.layout.startsWith('2') ? 'grid-cols-2' : form.layout.startsWith('4') ? 'grid-cols-4' : 'grid-cols-3'}`}>
          {Array.from({ length: count }).map((_, index) => (
            <button
              onClick={() => assign(index)}
              key={index}
              className="flex aspect-video flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 text-xs text-slate-600 hover:border-primary-400 hover:bg-primary-50"
            >
              <Eye className="mb-1 h-5 w-5" />
              {form.views?.[index] || `Unassigned ${index + 1}`}
            </button>
          ))}
        </div>
      </Section>
    </div>
  )
}

function ZScoreReferences() {
  const [refs, setRefs] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    workspaceService.getZScoreReferences()
      .then((res) => {
        if (Array.isArray(res?.data)) {
          setRefs(res.data)
        }
      })
      .catch(() => setError('Failed to load Z-score references.'))
      .finally(() => setLoading(false))
  }, [])

  const handleChange = (paramKey, field, val) => {
    setRefs((prev) =>
      prev.map((item) =>
        item.parameter_key === paramKey ? { ...item, [field]: val } : item
      )
    )
  }

  const handleSave = async () => {
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      for (const item of refs) {
        if (item.parameter_key === 'avAnnulus') continue
        const hasMean = item.mean !== null && item.mean !== undefined && String(item.mean).trim() !== ''
        const hasSd = item.standard_deviation !== null && item.standard_deviation !== undefined && String(item.standard_deviation).trim() !== ''
        if (hasMean !== hasSd) {
          setError(`Both Mean and Standard Deviation must be provided for ${item.parameter_name}.`)
          setSaving(false)
          return
        }
        if (hasSd && Number(item.standard_deviation) <= 0) {
          setError(`Standard Deviation must be greater than zero for ${item.parameter_name}.`)
          setSaving(false)
          return
        }
      }
      const user = getCurrentUser()
      const res = await workspaceService.saveZScoreReferences({ references: refs }, user)
      if (Array.isArray(res?.data)) {
        setRefs(res.data)
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || 'Failed to save references.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="py-12 text-center text-slate-500 text-sm">
        Loading Z-score references...
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Section
        title="Gestational Z-Score Reference Values (Doctor / Clinical Configuration)"
        description="Configure Mean and Standard Deviation (SD) normative values for fetal echocardiographic biometry. Parameters without approved clinical values remain pending (blank) until entered here."
      >
        {error && (
          <div className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700 border border-rose-200">
            {error}
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 font-bold uppercase text-[11px]">
                <th className="py-2.5 px-3 w-12 text-center">#</th>
                <th className="py-2.5 px-4">Anatomic Parameter</th>
                <th className="py-2.5 px-3 w-24">Unit</th>
                <th className="py-2.5 px-4 w-48">Reference Mean</th>
                <th className="py-2.5 px-4 w-48">Standard Deviation (SD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {refs.map((param, idx) => {
                const isAoVA = param.parameter_key === 'avAnnulus'
                return (
                  <tr key={param.parameter_key} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                    <td className="py-2 px-3 text-center text-slate-400">{idx + 1}</td>
                    <td className="py-2 px-4 font-semibold text-slate-800">
                      <span>{param.parameter_name}</span>
                      {isAoVA && (
                        <span className="ml-2 text-[10px] font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded px-1.5 py-0.5">
                          Fixed Root MSE (0.1082)
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-slate-500">{param.unit || 'mm'}</td>
                    <td className="py-2 px-4">
                      <input
                        type="number"
                        step="any"
                        disabled={isAoVA}
                        placeholder={isAoVA ? 'Fixed formula (Krishnan 2016)' : 'Pending clinical ref'}
                        className={`field-control text-xs py-1.5 ${isAoVA ? 'bg-slate-100 text-slate-400 cursor-not-allowed opacity-75' : ''}`}
                        value={param.mean ?? ''}
                        onChange={(e) => handleChange(param.parameter_key, 'mean', e.target.value)}
                      />
                    </td>
                    <td className="py-2 px-4">
                      <input
                        type="number"
                        step="any"
                        disabled={isAoVA}
                        placeholder={isAoVA ? 'Fixed Root MSE: 0.1082' : 'Pending (> 0)'}
                        className={`field-control text-xs py-1.5 ${isAoVA ? 'bg-slate-100 text-slate-400 cursor-not-allowed opacity-75' : ''}`}
                        value={param.standard_deviation ?? ''}
                        onChange={(e) => handleChange(param.parameter_key, 'standard_deviation', e.target.value)}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            className="primary-button"
            onClick={handleSave}
            disabled={saving}
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving References...' : 'Save Z-Score References'}
          </button>
          {saved && (
            <span className="text-sm font-medium text-emerald-700">
              Z-score references successfully saved to database!
            </span>
          )}
        </div>
      </Section>
    </div>
  )
}
