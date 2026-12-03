function LoginHeader() {
  return (
    <div className="text-center">
      <h2 className="text-[2.15rem] font-extrabold tracking-tight text-[#102A43] sm:text-[2.5rem] leading-tight">
        Welcome back
      </h2>
      <div className="mx-auto my-3 h-[3px] w-10 rounded-full bg-[#F47770]" />
      <p className="text-[15px] text-slate-600">
        Sign in to continue to{' '}
        <span className="font-bold text-[#102A43]">Echo</span>
        <span className="font-bold text-[#F47770]">AI</span>
      </p>
    </div>
  )
}

export default LoginHeader
