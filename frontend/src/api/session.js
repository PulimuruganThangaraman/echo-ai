// Multi-tenant session handling.
//
// Active only when the backend reports multi-tenant mode (GET /api/v1/health).
// The access token lives in memory only; the refresh token is an HttpOnly cookie
// the browser sends to /api/v1/auth. Nothing secret is written to localStorage.
import axios from 'axios'

const state = {
  mode: null, // null (unknown) | 'legacy' | 'multi'
  accessToken: null,
  workspace: null,
  workspaces: [],
  user: null,
  refreshing: null,
}

// Same base URL rules as api/axios.js.
function apiRoot() {
  const raw = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '')
  if (!raw || raw === '/api') return '/api'
  let base = raw.replace('http://localhost:8002', 'http://127.0.0.1:8002')
  if (!base.startsWith('http://') && !base.startsWith('https://') && !base.startsWith('/')) base = `https://${base}`
  return base.endsWith('/api') ? base : `${base}/api`
}

const v1 = axios.create({
  baseURL: `${apiRoot()}/v1`,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
})

v1.interceptors.request.use((config) => {
  if (state.accessToken && config.headers && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${state.accessToken}`
  }
  return config
})

// The access token lasts 15 minutes: on a 401, renew it once from the refresh
// cookie and repeat the request (same rule as api/axios.js for the existing screens).
const NO_RENEW = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/invitations', '/auth/reset-password', '/auth/forgot-password']
v1.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error?.config
    const url = config?.url || ''
    if (
      error?.response?.status === 401 &&
      config &&
      !config._retried &&
      state.accessToken &&
      !NO_RENEW.some((path) => url.startsWith(path))
    ) {
      config._retried = true
      try {
        await refresh()
        config.headers.Authorization = `Bearer ${state.accessToken}`
        return v1(config)
      } catch {
        window.dispatchEvent(new Event('echoai_session_expired'))
      }
    }
    return Promise.reject(error)
  },
)

const CSRF = { 'X-CSRF-Protection': '1' }
const CLINICAL_CACHE_PREFIXES = ['echoai_patient_', 'echoai_visits_', 'echoai_all_visits_cache', 'echoai_patients_list']

export function isMultiTenant() {
  return state.mode === 'multi'
}

export function getAccessToken() {
  return state.accessToken
}

export function getWorkspace() {
  return state.workspace
}

export function getWorkspaces() {
  return state.workspaces
}

export function getSessionUser() {
  return state.user
}

export function isPlatformAdmin() {
  return Boolean(state.user?.platform_role)
}

export function can(permission) {
  return Boolean(state.workspace?.permissions?.includes(permission))
}

export function errorMessage(err, fallback = 'Something went wrong. Please try again.') {
  const data = err?.response?.data
  const message = data?.detail || data?.error?.message || err?.message || fallback
  // Validation errors list the fields at fault: show them.
  const fields = Array.isArray(data?.error?.details) ? data.error.details.filter((d) => d?.field && d?.message) : []
  if (!fields.length || typeof message !== 'string') return typeof message === 'string' ? message : fallback
  return `${message} ${fields.map((d) => `${d.field.replace(/_/g, ' ')}: ${d.message}`).join('; ')}`
}

// Patient and visit data cached by the existing screens must never carry over
// to another hospital or another user.
export function clearClinicalCaches() {
  for (const store of [localStorage, sessionStorage]) {
    const keys = []
    for (let i = 0; i < store.length; i += 1) keys.push(store.key(i))
    keys.filter((k) => k && CLINICAL_CACHE_PREFIXES.some((p) => k.startsWith(p))).forEach((k) => store.removeItem(k))
  }
}

// Display-only profile the existing screens read (name, role label). No tokens.
function displayUser() {
  const u = state.user || {}
  const ws = state.workspace
  const role = ws?.legacy_role || (u.platform_role ? 'Platform Admin' : 'Founder')
  return {
    id: u.id,
    name: u.name,
    role,
    email: u.email,
    userName: u.email,
    initials: u.initials,
    department: ws ? ws.name : 'Echo AI Platform',
    hospital: ws?.name || '',
    tenantId: ws?.tenant_id || null,
    platformRole: u.platform_role || null,
  }
}

function apply(body) {
  const previousTenant = state.workspace?.tenant_id
  state.accessToken = body?.access_token || null
  state.user = body?.user || state.user
  state.workspaces = body?.workspaces || state.workspaces
  state.workspace = body?.workspace || null
  if (previousTenant && previousTenant !== state.workspace?.tenant_id) clearClinicalCaches()
  return body
}

export async function detectMode() {
  if (state.mode) return state.mode
  try {
    const res = await axios.get(`${apiRoot()}/v1/health`, { timeout: 4000 })
    state.mode = res?.data?.multi_tenant ? 'multi' : 'legacy'
  } catch {
    state.mode = 'legacy'
  }
  return state.mode
}

export async function login(email, password, mfaCode) {
  clearClinicalCaches()
  const res = await v1.post('/auth/login', { email, password, mfa_code: mfaCode || undefined })
  return apply(res.data.data)
}

export async function refresh() {
  if (!state.refreshing) {
    state.refreshing = v1
      .post('/auth/refresh', {}, { headers: CSRF })
      .then((res) => apply(res.data.data))
      .finally(() => {
        state.refreshing = null
      })
  }
  return state.refreshing
}

export async function switchWorkspace(tenantId) {
  const res = await v1.post('/auth/switch-workspace', { tenant_id: tenantId })
  clearClinicalCaches()
  return apply(res.data.data)
}

export async function switchBranch(branchId) {
  const res = await v1.post('/auth/switch-branch', { branch_id: branchId })
  clearClinicalCaches()
  return apply(res.data.data)
}

export async function logout() {
  try {
    await v1.post('/auth/logout', {}, { headers: CSRF })
  } catch {
    // the session may already be gone
  }
  state.accessToken = null
  state.workspace = null
  state.workspaces = []
  state.user = null
  clearClinicalCaches()
}

export function storeDisplayUser(remember = false) {
  const payload = displayUser()
  const storage = remember ? localStorage : sessionStorage
  const other = remember ? sessionStorage : localStorage
  other.removeItem('echoai_user')
  storage.setItem('echoai_user', JSON.stringify(payload))
  window.dispatchEvent(new Event('echoai_user_updated'))
  window.dispatchEvent(new Event('doctor_profile_updated'))
  return payload
}

// Called once before the app renders: restores the session from the refresh cookie.
export async function bootstrap() {
  const mode = await detectMode()
  if (mode !== 'multi') return mode
  const hadUser = Boolean(sessionStorage.getItem('echoai_user') || localStorage.getItem('echoai_user'))
  if (!hadUser) return mode
  try {
    await refresh()
    const remember = Boolean(localStorage.getItem('echoai_user'))
    storeDisplayUser(remember)
  } catch (err) {
    // Sign out only when the server says the session is gone. A rate limit, a
    // restarting server or a network error leaves it to be tried again next load.
    const status = err?.response?.status
    if (status === 401 || status === 403) {
      sessionStorage.removeItem('echoai_user')
      localStorage.removeItem('echoai_user')
      clearClinicalCaches()
    }
  }
  return mode
}

// Invitation and password-reset links (multi-tenant mode).
export async function invitationInfo(token) {
  const res = await v1.get(`/auth/invitations/${encodeURIComponent(token)}`)
  return res.data.data
}

export async function acceptInvitation(token, password, fullName) {
  await detectMode()
  clearClinicalCaches()
  const res = await v1.post('/auth/invitations/accept', { token, password, full_name: fullName || undefined })
  return apply(res.data.data)
}

export async function resetPassword(token, password) {
  const res = await v1.post('/auth/reset-password', { token, password })
  return res.data?.message || 'Password updated. Sign in with your new password.'
}

export const authApi = v1
