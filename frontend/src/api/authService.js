// Authentication and Role-Based Access Control (RBAC) Service
import api from './axios'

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

const LOGIN_HISTORY_KEY = 'echoai_login_history'

export function resolvePostLoginRoute(user) {
  const identifier = String(
    user?.id || user?.email || user?.userName || user?.role || 'default',
  )
    .trim()
    .toLowerCase()

  try {
    const raw = localStorage.getItem(LOGIN_HISTORY_KEY)
    const history = raw ? JSON.parse(raw) : {}
    if (history && typeof history === 'object' && history[identifier]) {
      return '/dashboard'
    }
    const nextHistory = {
      ...(history && typeof history === 'object' ? history : {}),
      [identifier]: true,
    }
    localStorage.setItem(LOGIN_HISTORY_KEY, JSON.stringify(nextHistory))
    return '/home'
  } catch {
    return '/home'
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

export async function loginWithCredentials({ email, password, selectedRole }) {
  const login = String(email || '').trim().toLowerCase()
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
