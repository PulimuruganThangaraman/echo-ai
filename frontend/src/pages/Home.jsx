import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import {
  DEMO_USERS,
  getRoleAccounts,
  loginWithCredentials,
  requestPasswordReset,
  selectWorkspace,
  setCurrentUser,
  signOut,
} from '../api/authService'
import { isMultiTenant } from '../api/session'
import WorkspacePicker, { MfaCodePrompt } from '../components/login/WorkspacePicker'
import EchoAILogo from '../components/EchoAILogo'
import LoginFeatureList from '../components/login/LoginFeatureList'
import LoginHeader from '../components/login/LoginHeader'
import LoginForm from '../components/login/LoginForm'
import ScanCategoryCards from '../components/login/ScanCategoryCards'
import QuickRoleAccess from '../components/login/QuickRoleAccess'

function buildGoogleAuthUrl() {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
  if (!clientId) return ''
  const redirectUri = import.meta.env.VITE_GOOGLE_REDIRECT_URI || window.location.origin
  const state = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
  sessionStorage.setItem('echoai_google_oauth_state', state)
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: 'openid email profile',
    include_granted_scopes: 'true',
    prompt: 'select_account',
    state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
}

function Home() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [selectedRole, setSelectedRole] = useState(null)
  const [roleAccounts, setRoleAccounts] = useState({})
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [workspaceChoices, setWorkspaceChoices] = useState(null)
  const [mfaPending, setMfaPending] = useState(false)

  useEffect(() => {
    // Multi-tenant mode: clinical data needs a signed-in hospital user, so there is nothing to warm up yet.
    if (!isMultiTenant()) Promise.allSettled([scanService.getDashboardStats(), patientService.getPatients()])
    getRoleAccounts().then((accounts) => setRoleAccounts(accounts || {}))
  }, [])

  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const accessToken = hashParams.get('access_token')
    const state = hashParams.get('state')
    const expectedState = sessionStorage.getItem('echoai_google_oauth_state')
    if (!accessToken || (expectedState && state !== expectedState)) return
    localStorage.setItem('echoai_google_access_token', accessToken)
    sessionStorage.removeItem('echoai_google_oauth_state')
    window.history.replaceState({}, document.title, window.location.pathname)
    navigate('/dashboard', { replace: true })
  }, [navigate])

  const handleSelectRole = (roleKey) => {
    setSelectedRole(roleKey)
    setError('')
    // Multi-tenant mode: every user signs in with their own account; nothing is pre-filled.
    if (isMultiTenant()) return

    const roleAccount = roleAccounts?.[roleKey]
    const demoMatch = DEMO_USERS.find((u) => {
      if (roleAccount?.email && u.email.toLowerCase() === roleAccount.email.toLowerCase()) return true
      if (roleKey === 'doctor') return u.role === 'Founder' || u.role === 'Doctor'
      if (roleKey === 'clinician') return u.role === 'Clinician'
      if (roleKey === 'frontdesk') return u.role === 'Front desk assistant'
      return false
    })

    const resolvedEmail = roleAccount?.email || demoMatch?.email || ''
    if (!resolvedEmail) {
      setEmail('')
      setPassword('')
      setError('No registered account found for the selected role.')
      return
    }

    setEmail(resolvedEmail)
    setPassword(demoMatch?.password || '')
  }

  const handleLogin = async (event) => {
    event.preventDefault()
    if (isSubmitting) return

    if (!selectedRole) {
      setError('Please select a role (Doctor, Clinician, or Front Desk Assistant) before signing in.')
      return
    }

    const login = email.trim().toLowerCase()
    if (!login || !password) {
      setError('Please enter both your email and password.')
      return
    }

    setIsSubmitting(true)
    setError('')
    try {
      const authenticatedUser = await loginWithCredentials({
        email: login,
        password,
        selectedRole,
      })
      finishSignIn(authenticatedUser)
    } catch (err) {
      if (err?.code === 'workspace_required') {
        setWorkspaceChoices(err.workspaces || [])
        setError('')
      } else if (err?.code === 'mfa_required') {
        setMfaPending(true)
        setError('')
      } else {
        setError(err?.message || 'Incorrect email or password. Please verify your credentials and try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleMfaSubmit = async (code) => {
    setIsSubmitting(true)
    setError('')
    try {
      const authenticatedUser = await loginWithCredentials({
        email: email.trim().toLowerCase(),
        password,
        selectedRole,
        mfaCode: code,
      })
      setMfaPending(false)
      finishSignIn(authenticatedUser)
    } catch (err) {
      if (err?.code === 'workspace_required') {
        setMfaPending(false)
        setWorkspaceChoices(err.workspaces || [])
      } else {
        setError(err?.code === 'mfa_required' ? 'That code was not accepted. Try again.' : err?.message || 'Sign-in failed.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleBackToSignIn = async () => {
    await signOut()
    setWorkspaceChoices(null)
    setMfaPending(false)
    setError('')
  }

  const handleWorkspaceSelect = async (tenantId) => {
    setIsSubmitting(true)
    setError('')
    try {
      finishSignIn(await selectWorkspace(tenantId, selectedRole))
      setWorkspaceChoices(null)
    } catch (err) {
      setError(err?.message || 'Could not open this hospital workspace.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const finishSignIn = (authenticatedUser) => {
    setCurrentUser(
      {
        id: authenticatedUser.id,
        name: authenticatedUser.name,
        role: authenticatedUser.role,
        email: authenticatedUser.email,
        userName: authenticatedUser.userName,
        initials: authenticatedUser.initials,
        department: authenticatedUser.department,
        platformRole: authenticatedUser.platformRole || undefined,
      },
      remember,
    )
    navigate(authenticatedUser.platformRole ? '/platform' : '/dashboard', { replace: true })
  }

  const handleForgotPassword = async () => {
    if (!isMultiTenant()) {
      setError('Please contact your EchoAI clinic administrator to reset your password.')
      return
    }
    const login = email.trim().toLowerCase()
    if (!login) {
      setError('Enter your email address first, then choose "Forgot password?".')
      return
    }
    try {
      setError(await requestPasswordReset(login))
    } catch {
      setError('Could not send a reset link right now. Please try again later.')
    }
  }

  return (
    <main className="relative min-h-screen w-full overflow-x-hidden bg-white text-[#102A43]">
      <div className="relative flex min-h-screen w-full flex-col lg:flex-row">
        {/* ── LEFT SECTION (~30% Desktop) WITH CURVED BOUNDARY ── */}
        <section
          aria-label="EchoAI Platform Overview"
          className="relative z-10 flex w-full shrink-0 flex-col justify-between overflow-hidden bg-[#E5F7F6] px-7 py-8 sm:px-10 sm:py-10 lg:w-[30%] lg:min-w-[390px] lg:overflow-visible lg:bg-transparent lg:px-10 lg:py-10 xl:px-12"
        >
          {/* Desktop full-height curved aqua background + sweeping boundary */}
          <svg
            aria-hidden="true"
            viewBox="0 0 520 941"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-y-0 left-0 hidden h-full w-[112%] lg:block"
            fill="none"
          >
            <defs>
              <linearGradient id="echoLeftAquaBg" x1="0%" y1="0%" x2="85%" y2="100%">
                <stop offset="0%" stopColor="#EFFBFB" />
                <stop offset="48%" stopColor="#E1F6F5" />
                <stop offset="100%" stopColor="#CBEFEB" />
              </linearGradient>
              <linearGradient id="echoLeftWave" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
                <stop offset="100%" stopColor="#BCEAE5" stopOpacity="0.35" />
              </linearGradient>
            </defs>

            <path
              d="M0 0 H448 C508 260, 502 640, 396 941 H0 Z"
              fill="url(#echoLeftAquaBg)"
            />

            <path
              d="M0 780 C 135 735, 255 835, 422 770 L 396 941 H0 Z"
              fill="url(#echoLeftWave)"
            />
            <path
              d="M0 845 C 145 810, 270 890, 405 845 L 396 941 H0 Z"
              fill="#BFECE7"
              fillOpacity="0.45"
            />

            <path
              d="M448 0 C508 260, 502 640, 396 941"
              stroke="#99DAD3"
              strokeWidth="2.5"
            />
          </svg>

          {/* Mobile/tablet subtle bottom wave */}
          <svg
            aria-hidden="true"
            viewBox="0 0 400 90"
            preserveAspectRatio="none"
            className="pointer-events-none absolute bottom-0 left-0 h-16 w-full opacity-55 lg:hidden"
            fill="none"
          >
            <path
              d="M0 45 C110 15, 250 75, 400 30 V90 H0 Z"
              fill="#FFFFFF"
              fillOpacity="0.55"
            />
          </svg>

          {/* Left Section Content */}
          <div className="relative z-10 mx-auto w-full max-w-md lg:mx-0 lg:max-w-none">
            <EchoAILogo />

            <div className="mt-9 sm:mt-11 lg:mt-12">
              <h1 className="text-[1.95rem] font-extrabold leading-[1.15] tracking-tight text-[#102A43] sm:text-[2.15rem] xl:text-[2.3rem]">
                <span className="block">Intelligent</span>
                <span className="block">Echo Reporting</span>
                <span className="block text-[#F47770]">for Better Care</span>
              </h1>
              <div className="mt-4 h-[3px] w-11 rounded-full bg-[#0D9488]" />
            </div>

            <div className="mt-8 sm:mt-10 lg:mt-11">
              <LoginFeatureList />
            </div>
          </div>

          <p className="relative z-10 mt-8 text-[11.5px] font-medium text-slate-600/85">
            Secure Clinical Echocardiography &amp; Reporting Workspace
          </p>
        </section>

        {/* ── RIGHT SECTION (~70% Desktop) – DIRECTLY ON WHITE BACKGROUND ── */}
        <section
          aria-label="Sign In"
          className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-white px-6 py-10 sm:px-10 sm:py-12 lg:px-16"
        >
          {/* Subtle top-left dot grid */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-10 top-6 hidden gap-3 opacity-30 lg:grid"
            style={{ gridTemplateColumns: 'repeat(6, 4px)' }}
          >
            {Array.from({ length: 24 }).map((_, idx) => (
              <span key={idx} className="h-1 w-1 rounded-full bg-[#7ECFC8]" />
            ))}
          </div>

          {/* Subtle concentric arcs in top-right corner */}
          <svg
            aria-hidden="true"
            viewBox="0 0 220 220"
            className="pointer-events-none absolute right-0 top-0 hidden h-52 w-52 opacity-40 lg:block"
            fill="none"
          >
            <circle cx="220" cy="0" r="95" stroke="#D3F1EE" strokeWidth="1.5" />
            <circle cx="220" cy="0" r="135" stroke="#E2F6F4" strokeWidth="1.5" />
            <circle cx="220" cy="0" r="175" stroke="#ECF9F8" strokeWidth="1.5" />
          </svg>

          {/* Subtle aqua glow bottom-right */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-[#E5F7F6]/70 blur-3xl"
          />

          {/* Refined medical ECG waveform + connected heart outline on far right */}
          <svg
            aria-hidden="true"
            viewBox="0 0 260 110"
            className="pointer-events-none absolute right-0 top-[42%] hidden w-56 -translate-y-1/2 opacity-75 xl:block"
            fill="none"
          >
            <line
              x1="0"
              y1="62"
              x2="176"
              y2="62"
              stroke="#E2F6F4"
              strokeWidth="1"
              strokeDasharray="3 4"
            />
            <path
              d="M0 62 H26 C31 62 34 55 39 55 C44 55 47 62 52 62 H64 L70 67 L78 24 L87 82 L94 49 L100 62 H112 C118 62 122 52 129 52 C136 52 140 62 146 62 H174"
              stroke="#8FD8D1"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M202 80 C202 80 176 63.5 176 45.5 C176 35.8 183.6 29 192.5 29 C197.8 29 200.8 32 202 35.2 C203.2 32 206.2 29 211.5 29 C220.4 29 228 35.8 228 45.5 C228 63.5 202 80 202 80 Z"
              stroke="#8FD8D1"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="#F3FBFB"
              fillOpacity="0.65"
            />
            <path
              d="M184 52 H194 L198 44 L203 60 L207 49 L210 52 H220"
              stroke="#B5E6E1"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          {/* Centered Login Content */}
          <div className="relative z-10 flex w-full max-w-[820px] flex-col items-center">
            <div className="w-full max-w-[490px]">
              <LoginHeader />

              {mfaPending ? (
                <MfaCodePrompt
                  error={error}
                  isSubmitting={isSubmitting}
                  onSubmit={handleMfaSubmit}
                  onBack={handleBackToSignIn}
                />
              ) : workspaceChoices ? (
                <WorkspacePicker
                  workspaces={workspaceChoices}
                  error={error}
                  isSubmitting={isSubmitting}
                  onSelect={handleWorkspaceSelect}
                  onBack={handleBackToSignIn}
                />
              ) : (
              <LoginForm
                email={email}
                password={password}
                remember={remember}
                showPassword={showPassword}
                error={error}
                isSubmitting={isSubmitting}
                onEmailChange={(val) => {
                  setEmail(val)
                  setError('')
                }}
                onPasswordChange={(val) => {
                  setPassword(val)
                  setError('')
                }}
                onRememberChange={setRemember}
                onTogglePassword={() => setShowPassword((prev) => !prev)}
                onForgotPassword={handleForgotPassword}
                onSubmit={handleLogin}
              />
              )}
            </div>

            <ScanCategoryCards />

            <QuickRoleAccess
              selectedRole={selectedRole}
              onSelectRole={handleSelectRole}
            />
          </div>
        </section>
      </div>
    </main>
  )
}

export default Home
