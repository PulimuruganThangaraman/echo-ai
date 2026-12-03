import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react'

function LoginForm({
  email,
  password,
  remember,
  showPassword,
  error,
  isSubmitting,
  onEmailChange,
  onPasswordChange,
  onRememberChange,
  onTogglePassword,
  onForgotPassword,
  onSubmit,
}) {
  return (
    <form className="mt-7 space-y-3.5" onSubmit={onSubmit} noValidate>
      <div>
        <label htmlFor="login-email" className="sr-only">
          Email
        </label>
        <div className="flex h-12 items-center gap-3 rounded-lg border border-slate-200/90 bg-white px-4 text-slate-400 shadow-[0_1px_2px_rgba(16,42,67,0.03)] transition focus-within:border-[#0D9488] focus-within:ring-2 focus-within:ring-[#0D9488]/15">
          <Mail className="h-[18px] w-[18px] shrink-0 text-slate-500" strokeWidth={1.75} />
          <input
            id="login-email"
            type="text"
            value={email}
            onChange={(e) => onEmailChange(e.target.value)}
            className="min-w-0 flex-1 bg-white text-sm text-[#102A43] outline-none placeholder:text-slate-400"
            placeholder="Email"
            autoComplete="username"
            required
          />
        </div>
      </div>

      <div>
        <label htmlFor="login-password" className="sr-only">
          Password
        </label>
        <div className="flex h-12 items-center gap-3 rounded-lg border border-slate-200/90 bg-white px-4 text-slate-400 shadow-[0_1px_2px_rgba(16,42,67,0.03)] transition focus-within:border-[#0D9488] focus-within:ring-2 focus-within:ring-[#0D9488]/15">
          <Lock className="h-[18px] w-[18px] shrink-0 text-slate-500" strokeWidth={1.75} />
          <input
            id="login-password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            className="min-w-0 flex-1 bg-white text-sm text-[#102A43] outline-none placeholder:text-slate-400"
            placeholder="Password"
            autoComplete="current-password"
            required
          />
          <button
            type="button"
            onClick={onTogglePassword}
            className="rounded-md p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff className="h-[18px] w-[18px]" strokeWidth={1.75} /> : <Eye className="h-[18px] w-[18px]" strokeWidth={1.75} />}
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between pt-0.5 text-[13px]">
        <label className="flex cursor-pointer items-center gap-2 text-slate-700 select-none">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => onRememberChange(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 accent-[#0D9488] cursor-pointer"
          />
          <span>Remember me</span>
        </label>
        <button
          type="button"
          onClick={onForgotPassword}
          className="font-medium text-[#E2625B] transition hover:text-[#c94b44] hover:underline cursor-pointer"
        >
          Forgot password?
        </button>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-[#F47770]/40 bg-[#FFF5F4] px-3.5 py-2 text-xs font-medium text-[#b93831]"
        >
          {error}
        </p>
      )}

      <div className="pt-1">
        <button
          type="submit"
          disabled={isSubmitting}
          className="flex h-12 w-full items-center justify-center gap-2.5 rounded-lg bg-gradient-to-r from-[#139E93] to-[#0B857B] text-[15px] font-semibold text-white shadow-md shadow-[#0D9488]/20 transition hover:from-[#109388] hover:to-[#09786f] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70 cursor-pointer"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Signing In...</span>
            </>
          ) : (
            <>
              <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
              <span>Sign In</span>
            </>
          )}
        </button>
      </div>
    </form>
  )
}

export default LoginForm
