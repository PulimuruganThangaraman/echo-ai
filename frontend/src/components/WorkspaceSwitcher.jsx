// Multi-tenant mode: replaces the demo "Switch Role" menu. A user's role comes from
// their hospital membership on the server; what they can switch is the hospital
// (if they belong to several) and the branch (if they have access to several).
import { useEffect, useRef, useState } from 'react'
import { Building2, Check, ChevronDown, GitBranch, Loader2 } from 'lucide-react'
import * as session from '../api/session'

export default function WorkspaceSwitcher() {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ref = useRef(null)
  const ws = session.getWorkspace()
  const workspaces = session.getWorkspaces().filter((w) => w.available !== false)
  const branches = ws?.branches || []

  useEffect(() => {
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [])

  if (!ws) return null
  const canSwitch = workspaces.length > 1 || branches.length > 1
  const roleText = (ws.role_names || []).join(', ') || ws.legacy_role
  const branch = branches.find((b) => b.id === ws.branch_id)

  // A full page load after switching drops every screen's in-memory data from the
  // previous hospital or branch; the session is restored from the refresh cookie.
  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      session.storeDisplayUser(Boolean(localStorage.getItem('echoai_user')))
      window.location.assign('/dashboard')
    } catch (err) {
      setError(session.errorMessage(err, 'Could not switch.'))
      setBusy(false)
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => canSwitch && setOpen((v) => !v)}
        className={`inline-flex max-w-[320px] items-center gap-1.5 rounded-xl border border-teal-200 bg-white px-3 py-1.5 text-xs font-bold text-teal-900 shadow-2xs transition ${
          canSwitch ? 'cursor-pointer hover:bg-teal-50' : 'cursor-default'
        }`}
        title={`${ws.name}${branch ? ` · ${branch.name}` : ''} · ${roleText}`}
        aria-expanded={open}
        aria-haspopup={canSwitch ? 'menu' : undefined}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Building2 className="h-3.5 w-3.5 shrink-0" />}
        <span className="truncate">
          {ws.name}
          {branch && branches.length > 1 ? ` · ${branch.name}` : ''}
        </span>
        <span className="hidden shrink-0 font-semibold text-slate-500 sm:inline">· {roleText}</span>
        {ws.read_only && <span className="shrink-0 rounded bg-amber-50 px-1 text-[10px] text-amber-700">read-only</span>}
        {canSwitch && <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />}
      </button>

      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
          {workspaces.length > 1 && (
            <>
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Hospital</div>
              {workspaces.map((w) => {
                const active = w.tenant_id === ws.tenant_id
                return (
                  <button
                    key={w.tenant_id}
                    type="button"
                    role="menuitem"
                    disabled={busy || active}
                    onClick={() => run(() => session.switchWorkspace(w.tenant_id))}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition cursor-pointer disabled:cursor-default ${
                      active ? 'bg-teal-50 font-bold text-teal-900' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{w.name}</span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-teal-600" />}
                  </button>
                )
              })}
            </>
          )}
          {branches.length > 1 && (
            <>
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Branch</div>
              {branches.map((b) => {
                const active = b.id === ws.branch_id
                return (
                  <button
                    key={b.id}
                    type="button"
                    role="menuitem"
                    disabled={busy || active}
                    onClick={() => run(() => session.switchBranch(b.id))}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition cursor-pointer disabled:cursor-default ${
                      active ? 'bg-teal-50 font-bold text-teal-900' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <GitBranch className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{b.name}</span>
                    </span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-teal-600" />}
                  </button>
                )
              })}
            </>
          )}
          {error && <p className="px-3 py-2 text-[11px] font-medium text-rose-700">{error}</p>}
        </div>
      )}
    </div>
  )
}
