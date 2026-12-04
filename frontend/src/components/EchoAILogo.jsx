import { useId } from 'react'

function EchoAILogo({ compact = false, light = false, showSubtitle = true }) {
  const gradientId = useId()
  const iconSize = compact ? 'h-9 w-9' : 'h-12 w-12'
  const textSize = compact ? 'text-xl' : 'text-2xl'
  const subtitleSize = compact ? 'text-[10px]' : 'text-[11px]'

  return (
    <div
      className={`flex items-center ${compact ? 'gap-2.5' : 'gap-3'}`}
      aria-label="EchoAI Echocardiography Reporting Platform"
    >
      <div className={`relative flex shrink-0 items-center justify-center ${iconSize}`}>
        <svg viewBox="0 0 48 48" className="h-full w-full" fill="none" aria-hidden="true">
          <defs>
            <linearGradient
              id={gradientId}
              x1="6"
              y1="8"
              x2="42"
              y2="41"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor={light ? '#FFFFFF' : '#0D9488'} />
              <stop offset="100%" stopColor={light ? '#CCFBF1' : '#0B7A70'} />
            </linearGradient>
          </defs>
          {/* Proportioned medical heart outline */}
          <path
            d="M24 41.2C23.5 41.2 23 41 22.6 40.7C13.9 34.4 6.5 27.3 6.5 18.1C6.5 12.1 11.1 7.5 16.9 7.5C20.1 7.5 22.6 9 24 11.2C25.4 9 27.9 7.5 31.1 7.5C36.9 7.5 41.5 12.1 41.5 18.1C41.5 27.3 34.1 34.4 25.4 40.7C25 41 24.5 41.2 24 41.2Z"
            stroke={`url(#${gradientId})`}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Clean ECG waveform running naturally through the heart */}
          <path
            d="M9.5 23.5H15.5L18.2 19.8L20.4 26.8L23.6 15.2L26.8 30.2L29.2 22L31 23.5H38.5"
            stroke={light ? '#FFFFFF' : '#0D9488'}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Coral accent on the primary QRS peak */}
          <path
            d="M20.4 26.8L23.6 15.2L26.8 30.2"
            stroke="#F47770"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="min-w-0">
        <div className={`${textSize} font-extrabold tracking-tight leading-none`}>
          <span className={light ? 'text-white' : 'text-[#102A43]'}>Echo</span>
          <span className="text-[#F47770]">AI</span>
        </div>
        {showSubtitle && (
          <div
            className={`mt-1 ${subtitleSize} font-medium leading-tight tracking-wide ${
              light ? 'text-white/85' : 'text-slate-600'
            }`}
          >
            Echocardiography Reporting Platform
          </div>
        )}
      </div>
    </div>
  )
}

export default EchoAILogo
