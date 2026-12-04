import { Stethoscope, UserCheck, Users } from 'lucide-react'

function ReceptionistIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <circle cx="12" cy="7.5" r="3" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M6.5 16C6.5 13.5 8.9 12 12 12C15.1 12 17.5 13.5 17.5 16"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M4 16.5H20V19.5H4V16.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export const QUICK_ROLE_OPTIONS = [
  {
    key: 'doctor',
    label: 'Doctor',
    Icon: Stethoscope,
    idleClass:
      'border-[#BEE8E3] bg-[#F4FBFB] hover:border-[#0D9488]/60 hover:bg-[#EAF9F8]',
    selectedClass:
      'border-[#0D9488] bg-[#E6F7F5] ring-2 ring-[#0D9488]/20',
    iconWrapClass: 'bg-white border-[#0D9488]/20 text-[#0D9488]',
    labelClass: 'text-[#102A43] group-hover:text-[#0D9488]',
    pillClass: 'border-[#0D9488]/30 bg-[#EAF9F8] text-[#0B7A70]',
  },
  {
    key: 'clinician',
    label: 'Clinician',
    Icon: UserCheck,
    idleClass:
      'border-sky-200/80 bg-[#F4FAFE] hover:border-sky-400/70 hover:bg-sky-50/90',
    selectedClass:
      'border-sky-500 bg-sky-50 ring-2 ring-sky-500/20',
    iconWrapClass: 'bg-white border-sky-200 text-sky-600',
    labelClass: 'text-[#102A43] group-hover:text-sky-700',
    pillClass: 'border-sky-300 bg-sky-50 text-sky-700',
  },
  {
    key: 'frontdesk',
    label: 'Front Desk Assistant',
    Icon: ReceptionistIcon,
    idleClass:
      'border-[#FAD4D1] bg-[#FFF7F6] hover:border-[#F47770]/70 hover:bg-[#FFF0EE]',
    selectedClass:
      'border-[#F47770] bg-[#FFECEA] ring-2 ring-[#F47770]/20',
    iconWrapClass: 'bg-white border-[#F47770]/25 text-[#F47770]',
    labelClass: 'text-[#102A43] group-hover:text-[#d95b54]',
    pillClass: 'border-[#F47770]/40 bg-[#FFF5F4] text-[#c94b44]',
  },
]

function QuickRoleAccess({ selectedRole, onSelectRole }) {
  return (
    <section aria-label="Quick Role Access" className="mt-7 w-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5 text-[#0D9488]" strokeWidth={2} />
          <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#102A43]">
            QUICK ROLE ACCESS
          </h3>
        </div>
        <span className="text-[11.5px] font-medium text-slate-500">
          Select your role to continue
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {QUICK_ROLE_OPTIONS.map((card) => {
          const isSelected = selectedRole === card.key
          const Icon = card.Icon

          return (
            <button
              key={card.key}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectRole(card.key)}
              className={`group flex h-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left shadow-[0_1px_4px_rgba(16,42,67,0.03)] transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm active:translate-y-0 cursor-pointer ${
                isSelected ? card.selectedClass : card.idleClass
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border shadow-2xs transition ${card.iconWrapClass}`}
              >
                <Icon className="h-4.5 w-4.5" strokeWidth={1.8} />
              </div>
              <span className={`text-[13px] font-semibold leading-tight transition ${card.labelClass}`}>
                {card.label}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

export default QuickRoleAccess
