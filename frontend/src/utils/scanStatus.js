import {
  CheckCircle2,
  Circle,
  Clock,
  FileCheck,
  FileCheck2,
  FileEdit,
  Play,
  Send,
} from 'lucide-react'

export const SCAN_STATUS_OPTIONS = [
  { value: 'Scan not started', label: 'Scan not started', icon: Circle, tone: 'neutral' },
  { value: 'Scan In Progress', label: 'Scan In Progress', icon: Play, tone: 'blue' },
  { value: 'Scan pending', label: 'Scan pending', icon: Clock, tone: 'slate' },
  { value: 'Scan completed', label: 'Scan completed', icon: CheckCircle2, tone: 'green' },
  { value: 'Report in progress', label: 'Report in progress', icon: FileEdit, tone: 'blue' },
  { value: 'Report completed', label: 'Report completed', icon: FileCheck, tone: 'green' },
  { value: 'Report finalized', label: 'Report finalized', icon: FileCheck2, tone: 'green-strong' },
  { value: 'Report dispatch', label: 'Report dispatch', icon: Send, tone: 'slate' },
]

export const FRONT_DESK_ALLOWED_STATUS_VALUES = new Set([
  'Scan not started',
  'Scan In Progress',
  'Scan pending',
  'Scan completed',
])

export const FRONT_DESK_SCAN_STATUS_OPTIONS = SCAN_STATUS_OPTIONS.filter((opt) =>
  FRONT_DESK_ALLOWED_STATUS_VALUES.has(opt.value)
)

export const CONSULTATION_STATUS_OPTIONS = [
  { value: 'Consultation Not Started', label: 'Consultation Not Started', icon: Circle, tone: 'neutral' },
  { value: 'Consultation In Progress', label: 'Consultation In Progress', icon: Play, tone: 'blue' },
  { value: 'Consultation Completed', label: 'Consultation Completed', icon: CheckCircle2, tone: 'green' },
  { value: 'Report finalized', label: 'Report finalized', icon: FileCheck2, tone: 'green-strong' },
  { value: 'Report dispatch', label: 'Report dispatch', icon: Send, tone: 'slate' },
]

export const FRONT_DESK_CONSULTATION_STATUS_OPTIONS = CONSULTATION_STATUS_OPTIONS.filter((opt) =>
  ['Consultation Not Started', 'Consultation In Progress', 'Consultation Completed'].includes(opt.value)
)

export function getScanStatusOptionsForUser(user, isConsultation = false) {
  if (isConsultation) {
    return user?.isFrontDesk ? FRONT_DESK_CONSULTATION_STATUS_OPTIONS : CONSULTATION_STATUS_OPTIONS
  }
  return user?.isFrontDesk ? FRONT_DESK_SCAN_STATUS_OPTIONS : SCAN_STATUS_OPTIONS
}

export const COMPLETED_STAGE_STATUSES = new Set([
  'Scan completed',
  'Consultation Completed',
  'Report in progress',
  'Report completed',
  'Report finalized',
  'Report dispatch',
])

export const LEGACY_STATUS_MAP = {
  'scan not started': 'Scan not started',
  'not started': 'Scan not started',
  'scheduled': 'Scan not started',
  'scan in progress': 'Scan In Progress',
  'in progress': 'Scan In Progress',
  'in_progress': 'Scan In Progress',
  'inprogress': 'Scan In Progress',
  'scan pending': 'Scan pending',
  'pending': 'Scan pending',
  'draft': 'Scan pending',
  'scan completed': 'Scan completed',
  'completed': 'Scan completed',
  'consultation not started': 'Consultation Not Started',
  'consultation in progress': 'Consultation In Progress',
  'consultation completed': 'Consultation Completed',
  'report in progress': 'Report in progress',
  'report completed': 'Report completed',
  'report finalized': 'Report finalized',
  'report finalised': 'Report finalized',
  'report dispatch': 'Report dispatch',
  'report dispatched': 'Report dispatch',
}

export function getNormalizedScanStatus(scan, visitMap = null) {
  const isConsult = Boolean(scan?.isConsultation)
  const raw = isConsult
    ? (scan.visit_id !== undefined && scan.visit_id !== null && visitMap
      ? visitMap.get(String(scan.visit_id))?.appointment_status
      : '')
    : scan?.status
  const key = String(raw || '').trim().toLowerCase()
  if (isConsult) {
    if (key === 'consultation in progress' || key === 'in progress' || key === 'in_progress') {
      return 'Consultation In Progress'
    }
    if (key === 'consultation completed' || key === 'completed') {
      return 'Consultation Completed'
    }
    if (key === 'report finalized' || key === 'report finalised') return 'Report finalized'
    if (key === 'report dispatch' || key === 'report dispatched') return 'Report dispatch'
    return 'Consultation Not Started'
  }
  return LEGACY_STATUS_MAP[key] || 'Scan not started'
}

export function getScanStatusMeta(status) {
  return (
    SCAN_STATUS_OPTIONS.find((opt) => opt.value === status) ||
    CONSULTATION_STATUS_OPTIONS.find((opt) => opt.value === status) ||
    SCAN_STATUS_OPTIONS[0]
  )
}

// Manual priority wins; before anyone sets it, fall back to the AI abnormal flag.
export function getScanPriority(scan) {
  const manual = String(scan?.priority || '').toLowerCase()
  if (manual === 'urgent' || manual === 'normal') return { value: manual, byAi: false }
  return { value: scan?.abnormal ? 'urgent' : 'normal', byAi: Boolean(scan?.abnormal) }
}
