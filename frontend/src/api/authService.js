// Authentication and Role-Based Access Control (RBAC) Service
import api from './axios'
import * as session from './session'

export const ROLES = {
  FOUNDER: 'Founder',
  DOCTOR: 'Doctor',
  CLINICIAN: 'Clinician',
  FRONT_DESK: 'Front desk assistant',
}

export const DEMO_USERS = [
  {
    id: 'user_founder',
    name: 'Dr Shanthi',
    role: 'Founder',
    roleLabel: 'Doctor / Founder',
    email: 'dr.shanthi@echoai.com',
    userName: 'dr.shanthi',
    password: 'password123',
    initials: 'DS',
    department: 'Pediatric & Fetal Cardiology',
  },
  {
    id: 'user_clinician',
    name: 'Dr Arjun Nair',
    role: 'Clinician',
    roleLabel: 'Clinician',
    email: 'clinician@echoai.com',
    userName: 'clinician',
    password: 'password123',
    initials: 'AN',
    department: 'Clinical Echocardiography',
  },
  {
    id: 'user_frontdesk',
    name: 'Priya Sharma',
    role: 'Front desk assistant',
    roleLabel: 'Front Desk Assistant',
    email: 'frontdesk@echoai.com',
    userName: 'frontdesk',
    password: 'password123',
    initials: 'PS',
    department: 'Patient Intake & Reception',
  },
]

export function isFrontDeskRole(role) {
  if (!role) return false
  const r = String(role).toLowerCase()
  return r.includes('front') || r.includes('desk') || r.includes('reception') || r.includes('intake')
}

export function isClinicianRole(role) {
  if (!role || isFrontDeskRole(role)) return false
  return String(role).toLowerCase().includes('clinician')
}

export function hasClinicalAccess(userOrRole) {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role
  return !isFrontDeskRole(role)
}

function resolveRoleLabel(role) {
  if (isFrontDeskRole(role)) return 'Front Desk Assistant'
  if (isClinicianRole(role)) return 'Clinician'
  return 'Doctor / Founder'
}

export function getCurrentUser() {
  try {
    const raw = localStorage.getItem('echoai_user') || sessionStorage.getItem('echoai_user')
    if (raw) {
      const parsed = JSON.parse(raw)
      const role = parsed.role || 'Founder'
      const isFrontDesk = isFrontDeskRole(role)
      const isClinician = isClinicianRole(role)
      return {
        name: parsed.name || (isFrontDesk ? 'Priya Sharma' : isClinician ? 'Dr Arjun Nair' : 'Dr Shanthi'),
        role: role,
        roleLabel: resolveRoleLabel(role),
        email: parsed.email || (isFrontDesk ? 'frontdesk@echoai.com' : isClinician ? 'clinician@echoai.com' : 'dr.shanthi@echoai.com'),
        initials: parsed.initials || (isFrontDesk ? 'PS' : isClinician ? 'AN' : 'DS'),
        department: parsed.department || (isFrontDesk ? 'Patient Intake & Reception' : isClinician ? 'Clinical Echocardiography' : 'Pediatric & Fetal Cardiology'),
        isFrontDesk,
        isClinician,
      }
    }
  } catch (e) {
    console.error('Error parsing echoai_user', e)
  }

  // Default to Founder / Doctor
  return {
    name: 'Dr Shanthi',
    role: 'Founder',
    roleLabel: 'Doctor / Founder',
    email: 'dr.shanthi@echoai.com',
    initials: 'DS',
    department: 'Pediatric & Fetal Cardiology',
    isFrontDesk: false,
    isClinician: false,
  }
}

export function setCurrentUser(user, remember = false) {
  const isFrontDesk = isFrontDeskRole(user.role)
  const isClinician = isClinicianRole(user.role)
  const userPayload = {
    ...user,
    roleLabel: resolveRoleLabel(user.role),
    isFrontDesk,
    isClinician,
  }
  const storage = remember ? localStorage : sessionStorage
  const other = remember ? sessionStorage : localStorage
  other.removeItem('echoai_user')
  storage.setItem('echoai_user', JSON.stringify(userPayload))
  window.dispatchEvent(new Event('echoai_user_updated'))
  window.dispatchEvent(new Event('doctor_profile_updated'))
}

export function switchRole(targetRole = 'Front desk assistant') {
  // Multi-tenant mode: roles come from the hospital workspace on the server and cannot be switched here.
  if (session.isMultiTenant()) return getCurrentUser()
  const wantFrontDesk = isFrontDeskRole(targetRole)
  const wantClinician = isClinicianRole(targetRole)
  const matchedDemo =
    DEMO_USERS.find((u) => {
      if (wantFrontDesk) return isFrontDeskRole(u.role)
      if (wantClinician) return isClinicianRole(u.role)
      return !isFrontDeskRole(u.role) && !isClinicianRole(u.role)
    }) || DEMO_USERS[0]

  const storage = localStorage.getItem('echoai_user') ? localStorage : sessionStorage
  const userPayload = {
    name: matchedDemo.name,
    role: matchedDemo.role,
    roleLabel: matchedDemo.roleLabel,
    email: matchedDemo.email,
    initials: matchedDemo.initials,
    department: matchedDemo.department,
    isFrontDesk: wantFrontDesk,
    isClinician: wantClinician,
  }
  storage.setItem('echoai_user', JSON.stringify(userPayload))
  window.dispatchEvent(new Event('echoai_user_updated'))
  window.dispatchEvent(new Event('doctor_profile_updated'))
  return userPayload
}

export function doesUserMatchSelectedRole(userRole, selectedRoleKey) {
  if (!selectedRoleKey) return true
  const isFrontDesk = isFrontDeskRole(userRole)
  const isClinician = isClinicianRole(userRole)

  if (selectedRoleKey === 'frontdesk') return isFrontDesk
  if (selectedRoleKey === 'clinician') return isClinician
  if (selectedRoleKey === 'doctor') return !isFrontDesk && !isClinician
  return false
}

export async function getRoleAccounts() {
  const fallback = {
    doctor: DEMO_USERS.find((u) => doesUserMatchSelectedRole(u.role, 'doctor')) || null,
    clinician: DEMO_USERS.find((u) => doesUserMatchSelectedRole(u.role, 'clinician')) || null,
    frontdesk: DEMO_USERS.find((u) => doesUserMatchSelectedRole(u.role, 'frontdesk')) || null,
  }
  if (session.isMultiTenant()) return fallback
  try {
    const res = await api.get('/auth/role-accounts')
    const data = res?.data?.data
    if (data) {
      return {
        doctor: data.doctor || fallback.doctor,
        clinician: data.clinician || fallback.clinician,
        frontdesk: data.frontdesk || fallback.frontdesk,
      }
    }
  } catch {
    // Use DEMO_USERS fallback when backend is unreachable
  }
  return fallback
}

function roleMismatchError(selectedRole) {
  const label =
    selectedRole === 'frontdesk'
      ? 'Front Desk Assistant'
      : selectedRole === 'clinician'
        ? 'Clinician'
        : 'Doctor'
  return new Error(`Selected role (${label}) does not match this account's assigned role.`)
}

// Multi-tenant sign-in. Returns the display profile, or throws an error with
// code 'workspace_required' (and the list of hospitals) when the user belongs to several.
export async function completeWorkspaceLogin(selectedRole) {
  const user = session.getSessionUser() || {}
  const ws = session.getWorkspace()
  if (!ws && !user.platform_role) {
    const err = new Error('Choose the hospital you want to work in.')
    err.code = 'workspace_required'
    err.workspaces = session.getWorkspaces().filter((w) => w.available !== false)
    if (!err.workspaces.length) {
      await session.logout()
      throw new Error('Your account does not have access to an active hospital workspace. Contact your administrator.')
    }
    throw err
  }
  if (ws && selectedRole && !doesUserMatchSelectedRole(ws.legacy_role, selectedRole)) {
    await session.logout()
    throw roleMismatchError(selectedRole)
  }
  return {
    id: user.id,
    name: user.name,
    role: ws ? ws.legacy_role : 'Platform Admin',
    email: user.email,
    userName: user.email,
    initials: user.initials,
    department: ws ? ws.name : 'Echo AI Platform',
    platformRole: user.platform_role || null,
  }
}

export async function selectWorkspace(tenantId, selectedRole) {
  await session.switchWorkspace(tenantId)
  return completeWorkspaceLogin(selectedRole)
}

// Multi-tenant mode only: asks the server to email a reset link. The answer is
// the same whether or not the account exists.
export async function requestPasswordReset(email) {
  const res = await session.authApi.post('/auth/forgot-password', { email: String(email || '').trim().toLowerCase() })
  return res?.data?.message || 'If that account exists, a reset link has been sent.'
}

// Multi-tenant mode only: ends the server session (refresh cookie) and clears in-memory tokens.
export async function signOut() {
  if (session.isMultiTenant()) await session.logout()
}

export async function loginWithCredentials({ email, password, selectedRole, mfaCode }) {
  const login = String(email || '').trim().toLowerCase()
  if ((await session.detectMode()) === 'multi') {
    let body
    try {
      body = await session.login(login, password, mfaCode)
    } catch (err) {
      throw new Error(session.errorMessage(err, 'Incorrect email or password.'))
    }
    if (body?.mfa_required && !body?.access_token) {
      const err = new Error('Enter your authentication code to continue.')
      err.code = 'mfa_required'
      throw err
    }
    return completeWorkspaceLogin(selectedRole)
  }
  try {
    const res = await api.post('/auth/login', {
      email: login,
      password,
      selected_role: selectedRole || undefined,
    })
    const userData = res?.data?.data
    if (!userData) {
      throw new Error('Authentication failed. Please try again.')
    }
    return userData
  } catch (err) {
    if (err?.response) {
      const detail = err.response.data?.detail || 'Incorrect email or password.'
      throw new Error(detail)
    }

    // Fallback only if backend server is unreachable
    const matchedUser = DEMO_USERS.find(
      (u) =>
        (u.email.toLowerCase() === login || u.userName.toLowerCase() === login) &&
        u.password === password,
    )
    if (!matchedUser) {
      throw new Error('Incorrect email or password. Please verify your credentials and try again.')
    }
    if (selectedRole && !doesUserMatchSelectedRole(matchedUser.role, selectedRole)) {
      const label =
        selectedRole === 'frontdesk'
          ? 'Front Desk Assistant'
          : selectedRole === 'clinician'
            ? 'Clinician'
            : 'Doctor'
      throw new Error(`Selected role (${label}) does not match this account's assigned role.`)
    }
    return {
      id: matchedUser.id,
      name: matchedUser.name,
      role: matchedUser.role,
      email: matchedUser.email,
      userName: matchedUser.userName,
      initials: matchedUser.initials,
      department: matchedUser.department,
    }
  }
}
