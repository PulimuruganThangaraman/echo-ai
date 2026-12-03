import { FileText, Layers, Sparkles } from 'lucide-react'

const features = [
  {
    title: 'Capture & Manage Echo Studies',
    description: 'Organize patient studies, DICOM clips, and measurements in one clinical workspace.',
    icon: Layers,
    accent: 'teal',
  },
  {
    title: 'AI-Assisted Clinical Insights',
    description: 'Surface automated structural findings, Z-scores, and ventricular function metrics.',
    icon: Sparkles,
    accent: 'coral',
  },
  {
    title: 'Generate Structured Clinical Reports',
    description: 'Produce standardized Adult, Fetal, and Pediatric Echo reports ready for sign-off.',
    icon: FileText,
    accent: 'teal',
  },
]

function LoginFeatureList() {
  return (
    <ul className="space-y-4 sm:space-y-5">
      {features.map((item) => {
        const Icon = item.icon
        const isCoral = item.accent === 'coral'

        return (
          <li key={item.title} className="flex items-start gap-3.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border bg-white/85 shadow-xs ${
                isCoral
                  ? 'border-[#F47770]/25 text-[#F47770]'
                  : 'border-[#0D9488]/20 text-[#0D9488]'
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={1.8} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold leading-snug text-[#102A43]">
                {item.title}
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                {item.description}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export default LoginFeatureList
