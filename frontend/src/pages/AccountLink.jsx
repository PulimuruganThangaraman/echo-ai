// Public pages opened from emailed links (multi-tenant mode only):
//   /accept-invitation?token=...  – join a hospital workspace and set a password
//   /reset-password?token=...     – choose a new password
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Loader2, Lock, User } from 'lucide-react'
import * as session from '../api/session'
import { setCurrentUser } from '../api/authService'

const field =
  'flex h-12 items-center gap-3 rounded-lg border border-slate-200/90 bg-white px-4 text-slate-400 shadow-[0_1px_2px_rgba(16,42,67,0.03)] transition focus-within:border-[#0D9488] focus-within:ring-2 focus-within:ring-[#0D9488]/15'
const input = 'min-w-0 flex-1 bg-white text-sm text-[#102A43] outline-none placeholder:text-slate-400'
const primary =
  'flex h-12 w-full items-center justify-center gap-2.5 rounded-lg bg-gradient-to-r from-[#139E93] to-[#0B857B] text-[15px] font-semibold text-white shadow-md shadow-[#0D9488]/20 transition hover:from-[#109388] hover:to-[#09786f] disabled:cursor-not-allowed disabled:opacity-70 cursor-pointer'
const errorBox = 'rounded-lg border border-[#F47770]/40 bg-[#FFF5F4] px-3.5 py-2 text-xs font-medium text-[#b93831]'
const okBox = 'rounded-lg border border-[#0D9488]/30 bg-[#E5F7F6] px-3.5 py-2 text-xs font-medium text-[#0B6E66]'

function Shell({ title, subtitle, children }) {
  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-[#F3FBFB] px-5 py-10 text-[#102A43]">
      <div className="w-full max-w-[460px] rounded-2xl border border-slate-200/80 bg-white p-8 shadow-sm">
        <div className="text-center">
          <p className="text-sm font-bold">
            <span className="text-[#102A43]">Echo</span>
            <span className="text-[#F47770]">AI</span>
          </p>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight">{title}</h1>
          <div className="mx-auto my-3 h-[3px] w-10 rounded-full bg-[#F47770]" />
          {subtitle && <p className="text-sm text-slate-600">{subtitle}</p>}
        </div>
        <div className="mt-6">{children}</div>
      </div>
    </main>
  )
}

function PasswordFields({ password, confirm, onPassword, onConfirm }) {
  return (
    <>
      <div className={field}>
        <Lock className="h-[18px] w-[18px] shrink-0 text-slate-500" strokeWidth={1.75} />
        <input
          type="password"
          className={input}
          placeholder="New password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => onPassword(e.target.value)}
        />
      </div>
      <div className={field}>
        <Lock className="h-[18px] w-[18px] shrink-0 text-slate-500" strokeWidth={1.75} />
        <input
          type="password"
          className={input}
          placeholder="Confirm password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => onConfirm(e.target.value)}
        />
      </div>
      <p className="text-xs text-slate-500">
        At least 10 characters, mixing at least three of: lowercase, uppercase, digits, symbols.
      </p>
    </>
  )
}

export function AcceptInvitation() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const token = params.get('token') || ''
  const [info, setInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // Keep the one-time token out of the browser history and referrer.
    window.history.replaceState({}, document.title, '/accept-invitation')
    if (!token) {
      setError('This invitation link is incomplete.')
      setLoading(false)
      return
    }
    session
      .invitationInfo(token)
      .then((data) => {
        setInfo(data)
        setFullName(data?.full_name || '')
      })
      .catch((err) => setError(session.errorMessage(err, 'This invitation is no longer valid.')))
      .finally(() => setLoading(false))
  }, [token])

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!info?.existing_account && password !== confirm) {
      setError('The passwords do not match.')
      return
    }
    setBusy(true)
    try {
      await session.acceptInvitation(token, password, info?.existing_account ? undefined : fullName)
      const profile = session.storeDisplayUser(false)
      setCurrentUser(profile, false)
      navigate(profile.platformRole && !profile.tenantId ? '/platform' : '/dashboard', { replace: true })
    } catch (err) {
      setError(session.errorMessage(err, 'Could not accept the invitation.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell
      title="Join your hospital workspace"
      subtitle={info ? `You have been invited to ${info.hospital} as ${info.email}.` : ''}
    >
      {loading ? (
        <div className="flex justify-center py-6 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : info ? (
        <form className="space-y-3.5" onSubmit={submit} noValidate>
          {info.existing_account ? (
            <>
              <p className="text-sm text-slate-600">
                You already have an Echo AI account. Enter its password to add this hospital to it.
              </p>
              <div className={field}>
                <Lock className="h-[18px] w-[18px] shrink-0 text-slate-500" strokeWidth={1.75} />
                <input
                  type="password"
                  className={input}
                  placeholder="Your current password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </>
          ) : (
            <>
              <div className={field}>
                <User className="h-[18px] w-[18px] shrink-0 text-slate-500" strokeWidth={1.75} />
                <input
                  type="text"
                  className={input}
                  placeholder="Full name"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
              <PasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} />
            </>
          )}
          {error && (
            <p role="alert" className={errorBox}>
              {error}
            </p>
          )}
          <button type="submit" disabled={busy || !password} className={primary}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" strokeWidth={2.2} />}
            <span>Accept invitation</span>
          </button>
        </form>
      ) : (
        <div className="space-y-4">
          <p role="alert" className={errorBox}>
            {error}
          </p>
          <Link to="/" className="block text-center text-sm font-medium text-[#0D9488] hover:underline">
            Go to sign in
          </Link>
        </div>
      )}
    </Shell>
  )
}

export function ResetPassword() {
  const [params] = useSearchParams()
  const [token] = useState(params.get('token') || '')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState(token ? '' : 'This reset link is incomplete.')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.history.replaceState({}, document.title, '/reset-password')
  }, [])

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (password !== confirm) {
      setError('The passwords do not match.')
      return
    }
    setBusy(true)
    try {
      setDone(await session.resetPassword(token, password))
    } catch (err) {
      setError(session.errorMessage(err, 'This reset link is no longer valid.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell title="Choose a new password">
      {done ? (
        <div className="space-y-4">
          <p className={okBox}>{done}</p>
          <Link to="/" className="block text-center text-sm font-medium text-[#0D9488] hover:underline">
            Go to sign in
          </Link>
        </div>
      ) : (
        <form className="space-y-3.5" onSubmit={submit} noValidate>
          <PasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} />
          {error && (
            <p role="alert" className={errorBox}>
              {error}
            </p>
          )}
          <button type="submit" disabled={busy || !token || !password} className={primary}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" strokeWidth={2.2} />}
            <span>Update password</span>
          </button>
        </form>
      )}
    </Shell>
  )
}
