import { useState } from 'react'
import { ArrowLeft, ArrowRight, Building2, KeyRound, Loader2 } from 'lucide-react'

const errorBox =
  'rounded-lg border border-[#F47770]/40 bg-[#FFF5F4] px-3.5 py-2 text-xs font-medium text-[#b93831]'
const backButton =
  'flex items-center gap-1.5 text-[13px] font-medium text-slate-600 transition hover:text-[#0D9488] cursor-pointer'

// Shown after sign-in when the account belongs to more than one hospital.
function WorkspacePicker({ workspaces, error, isSubmitting, onSelect, onBack }) {
  return (
    <div className="mt-7 space-y-3.5">
      <p className="text-sm font-semibold text-[#102A43]">Choose a hospital workspace</p>
      <ul className="space-y-2.5">
        {workspaces.map((ws) => (
          <li key={ws.tenant_id}>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onSelect(ws.tenant_id)}
              className="flex h-14 w-full items-center gap-3 rounded-lg border border-slate-200/90 bg-white px-4 text-left shadow-[0_1px_2px_rgba(16,42,67,0.03)] transition hover:border-[#0D9488] hover:ring-2 hover:ring-[#0D9488]/15 disabled:cursor-not-allowed disabled:opacity-70 cursor-pointer"
            >
              <Building2 className="h-[18px] w-[18px] shrink-0 text-[#0D9488]" strokeWidth={1.75} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-[#102A43]">{ws.name}</span>
                <span className="block truncate text-xs text-slate-500">
                  {[ws.hospital_code, ws.designation].filter(Boolean).join(' · ')}
                </span>
              </span>
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
              ) : (
                <ArrowRight className="h-4 w-4 text-slate-400" strokeWidth={2} />
              )}
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className={errorBox}>
          {error}
        </p>
      )}
      <button type="button" onClick={onBack} className={backButton}>
        <ArrowLeft className="h-4 w-4" /> Use a different account
      </button>
    </div>
  )
}

// Shown when the account has two-factor authentication turned on.
export function MfaCodePrompt({ error, isSubmitting, onSubmit, onBack }) {
  const [code, setCode] = useState('')
  return (
    <form
      className="mt-7 space-y-3.5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (code.trim()) onSubmit(code.trim())
      }}
    >
      <p className="text-sm font-semibold text-[#102A43]">Enter the 6-digit code from your authenticator app</p>
      <div className="flex h-12 items-center gap-3 rounded-lg border border-slate-200/90 bg-white px-4 text-slate-400 shadow-[0_1px_2px_rgba(16,42,67,0.03)] transition focus-within:border-[#0D9488] focus-within:ring-2 focus-within:ring-[#0D9488]/15">
        <KeyRound className="h-[18px] w-[18px] shrink-0 text-slate-500" strokeWidth={1.75} />
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={10}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ''))}
          className="min-w-0 flex-1 bg-white text-sm tracking-[0.3em] text-[#102A43] outline-none placeholder:tracking-normal placeholder:text-slate-400"
          placeholder="Authentication code"
          autoFocus
        />
      </div>
      {error && (
        <p role="alert" className={errorBox}>
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={isSubmitting || !code.trim()}
        className="flex h-12 w-full items-center justify-center gap-2.5 rounded-lg bg-gradient-to-r from-[#139E93] to-[#0B857B] text-[15px] font-semibold text-white shadow-md shadow-[#0D9488]/20 transition hover:from-[#109388] hover:to-[#09786f] disabled:cursor-not-allowed disabled:opacity-70 cursor-pointer"
      >
        {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" strokeWidth={2.2} />}
        <span>Verify</span>
      </button>
      <button type="button" onClick={onBack} className={backButton}>
        <ArrowLeft className="h-4 w-4" /> Back to sign in
      </button>
    </form>
  )
}

export default WorkspacePicker
