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

export const COMBINED_WORKFLOW_STATUS_OPTIONS = [
  { value: 'Scan not started', label: 'Scan Not Started', icon: Circle, tone: 'neutral', group: 'scan' },
  { value: 'Scan In Progress', label: 'Scan In Progress', icon: Play, tone: 'blue', group: 'scan' },
  { value: 'Scan pending', label: 'Scan Pending', icon: Clock, tone: 'slate', group: 'scan' },
  { value: 'Scan completed', label: 'Scan Completed', icon: CheckCircle2, tone: 'green', group: 'scan' },
  { value: 'Consultation Not Started', label: 'Consultation Not Started', icon: Circle, tone: 'neutral', group: 'consultation' },
  { value: 'Consultation In Progress', label: 'Consultation In Progress', icon: Play, tone: 'blue', group: 'consultation' },
  { value: 'Consultation Completed', label: 'Consultation Completed', icon: CheckCircle2, tone: 'green', group: 'consultation' },
]

export function getScanStatusOptionsForUser(user, isConsultation = false, isCombined = false) {
  if (isCombined) {
    return COMBINED_WORKFLOW_STATUS_OPTIONS
  }
  if (isConsultation) {
    return user?.isFrontDesk ? FRONT_DESK_CONSULTATION_STATUS_OPTIONS : CONSULTATION_STATUS_OPTIONS
  }
  return user?.isFrontDesk ? FRONT_DESK_SCAN_STATUS_OPTIONS : SCAN_STATUS_OPTIONS
}

export const SCAN_TO_CONSULT_DELAY_MS = 5000

export function isScanCompletedStage(scanStatus) {
  const key = String(scanStatus || '').trim().toLowerCase()
  return (
    key === 'scan completed' ||
    key === 'completed' ||
    key === 'report in progress' ||
    key === 'report completed' ||
    key === 'report finalized' ||
    key === 'report finalised' ||
    key === 'report dispatch' ||
    key === 'report dispatched'
  )
}

function parseCompletedAtMs(raw) {
  if (!raw) return null
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw.getTime()
  }
  let str = String(raw).trim().replace(' ', 'T')
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
    str += 'Z'
  }
  const dt = new Date(str)
  return Number.isNaN(dt.getTime()) ? null : dt.getTime()
}

/**
 * Resolve the single current display status for a consolidated
 * (Echo Scan + Doctor Consultation) visit without mutating either record.
 *
 * Independent options:
 *   Scan (4 steps): Scan Not Started, Scan In Progress, Scan Pending, Scan Completed
 *   Consultation (3 steps): Consultation Not Started, Consultation In Progress, Consultation Completed
 *
 * Automatic transition:
 *   Once the scan reaches Scan Completed and 5 seconds have elapsed from
 *   the persisted `completed_at` timestamp (and consultation hasn't started),
 *   returns 'Consultation Not Started'.
 */
export function resolveCombinedOverallStatus(
  scanStatus,
  visitAppointmentStatus,
  scanCompletedAt = null,
  nowMs = Date.now()
) {
  const visitKey = String(visitAppointmentStatus || '').trim().toLowerCase()
  const scanKey = String(scanStatus || '').trim().toLowerCase()

  if (visitKey === 'consultation completed') {
    return 'Consultation Completed'
  }
  if (visitKey === 'consultation in progress') {
    return 'Consultation In Progress'
  }
  if (visitKey === 'consultation not started') {
    return 'Consultation Not Started'
  }
  if (isScanCompletedStage(scanStatus)) {
    const completedMs = parseCompletedAtMs(scanCompletedAt)
    if (completedMs !== null && nowMs - completedMs >= SCAN_TO_CONSULT_DELAY_MS) {
      return 'Consultation Not Started'
    }
    return 'Scan completed'
  }
  if (scanKey === 'scan pending' || scanKey === 'pending' || scanKey === 'draft') {
    return 'Scan pending'
  }
  if (scanKey === 'scan in progress' || scanKey === 'in progress' || scanKey === 'in_progress' || scanKey === 'inprogress') {
    return 'Scan In Progress'
  }
  return 'Scan not started'
}

export function getScanToConsultRemainingMs(scanStatus, visitAppointmentStatus, scanCompletedAt, nowMs = Date.now()) {
  const visitKey = String(visitAppointmentStatus || '').trim().toLowerCase()
  if (
    visitKey === 'consultation not started' ||
    visitKey === 'consultation in progress' ||
    visitKey === 'consultation completed'
  ) {
    return null
  }
  if (!isScanCompletedStage(scanStatus)) return null
  const completedMs = parseCompletedAtMs(scanCompletedAt)
  if (completedMs === null) return null
  return Math.max(0, SCAN_TO_CONSULT_DELAY_MS - (nowMs - completedMs))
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
