// Hospital status actions, worded as the server applies them
// (backend app/modules/platform/service.py set_status, auth/service.py).
// Suspended: staff can sign in, read-only. Archived: staff cannot sign in.
// Activate and restore change only the hospital's status: a subscription
// that is expired, cancelled or suspended keeps the workspace read-only.
import { Archive, ArchiveRestore, Ban, PlayCircle } from 'lucide-react'

export const READ_ONLY_SUBSCRIPTION = ['expired', 'cancelled', 'suspended']

function regainAccess(tenant) {
  if (READ_ONLY_SUBSCRIPTION.includes(tenant?.subscription_status)) {
    return `Its subscription is ${tenant.subscription_status}, so the workspace stays read-only until the subscription is active again (change the plan on the Subscription tab).`
  }
  return 'Staff regain the access their subscription allows. A hospital whose subscription is still on trial goes back to its trial.'
}

export const STATUS_ACTIONS = {
  suspend: {
    endpoint: 'suspend',
    icon: Ban,
    tone: 'danger',
    reason: true,
    label: 'Suspend',
    variant: 'dangerSoft',
    title: (t) => `Suspend ${t.name}?`,
    description: () => 'Staff can still sign in, but the workspace becomes read-only until you activate it again. No data is deleted.',
    confirm: 'Suspend hospital',
    done: (t) => `${t.name} is suspended. Its staff now have read-only access.`,
  },
  archive: {
    endpoint: 'archive',
    icon: Archive,
    tone: 'danger',
    reason: true,
    label: 'Archive',
    variant: 'dangerSoft',
    title: (t) => `Archive ${t.name}?`,
    description: () => 'Staff can no longer sign in to this workspace. No data is deleted, and you can restore the workspace later.',
    confirm: 'Archive hospital',
    done: (t) => `${t.name} is archived. Its staff can no longer sign in.`,
  },
  activate: {
    endpoint: 'activate',
    icon: PlayCircle,
    tone: 'default',
    reason: false,
    label: 'Activate',
    variant: 'successSoft',
    title: (t) => `Activate ${t.name}?`,
    // Staff of a suspended hospital can already sign in (read-only); staff of
    // an inactive or onboarding hospital cannot.
    description: (t) => {
      const opening = t.status === 'suspended' ? 'The hospital is no longer suspended.' : 'Staff can sign in again.'
      if (READ_ONLY_SUBSCRIPTION.includes(t.subscription_status)) return `${opening} ${regainAccess(t)}`
      return `${t.status === 'suspended' ? 'The workspace is no longer read-only.' : opening} ${regainAccess(t)}`
    },
    confirm: 'Activate hospital',
    done: (t) => (t.status === 'suspended' ? `${t.name} is no longer suspended.` : `${t.name} is activated.`),
  },
  restore: {
    endpoint: 'activate',
    icon: ArchiveRestore,
    tone: 'default',
    reason: false,
    label: 'Restore',
    variant: 'successSoft',
    title: (t) => `Restore ${t.name}?`,
    description: (t) => `Staff can sign in again. ${regainAccess(t)}`,
    confirm: 'Restore hospital',
    done: (t) => `${t.name} is restored.`,
  },
}

// The one status action offered for a hospital's current status, shared by
// the hospitals table and the hospital panel so the two never disagree.
// Suspend applies only to a hospital staff can currently sign in to: on an
// inactive hospital it would let staff sign in again (read-only).
export function statusActionFor(status) {
  if (status === 'active' || status === 'trial') return 'suspend'
  if (status === 'suspended' || status === 'inactive' || status === 'onboarding') return 'activate'
  if (status === 'archived') return 'restore'
  return null
}

// Hospital ids are UUIDs. Anything else in ?hospital= is ignored, so a
// crafted link cannot steer the panel's request to another API path.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isHospitalId(value) {
  return typeof value === 'string' && UUID.test(value)
}

// The server returns ids in lower case; compare and request in that form.
export function normalizeHospitalId(value) {
  return isHospitalId(value) ? value.toLowerCase() : null
}
