import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import Sidebar from './Sidebar'
import NotificationDropdown from './NotificationDropdown'
import AppointmentReminderBanner from './AppointmentReminderBanner'
import { getCurrentUser } from '../api/authService'
import { patientService } from '../api/patientService'
import { scanService } from '../api/scanService'
import { resolvePatientDisplayId } from '../utils/patientId'

const ROUTE_LABELS = {
  home: 'Home',
  dashboard: 'Dashboard',
  appointments: 'Appointment',
  visits: 'Appointment',
  patients: 'Patients',
  'new-patient': 'New Patient',
  reports: 'Reports',
  settings: 'Settings',
  profile: 'Profile',
  notifications: 'Notifications',
  search: 'Search',
  analytics: 'Analytics',
  administration: 'Administration',
  images: 'Images',
  'echo-studies': 'Report',
  'echo-scan': 'Echo Scan',
  'adult-echo-report': 'Adult Echo Report',
  'fetal-echo-report': 'Fetal Echo Report',
  'pediatric-echo-report': 'Pediatric Echo Report',
  'consultation-report': 'Consultation Report',
  'referral-doctors': 'Referral Doctors',
}

function formatSegmentLabel(segment) {
  if (!segment) return ''
  if (ROUTE_LABELS[segment]) return ROUTE_LABELS[segment]
  return segment
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

function buildBreadcrumbs(pathname, search, reportPatientDisplayId = '') {
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length === 0 || (segments.length === 1 && segments[0] === 'home')) {
    return [{ label: 'Home', to: '/home' }]
  }

  const params = new URLSearchParams(search || '')
  const crumbs = [{ label: 'Home', to: '/home' }]
  const first = segments[0]

  // Special route mappings for nested/contextual workflows
  if (first === 'new-patient') {
    crumbs.push({ label: 'Patients', to: '/patients' })
    crumbs.push({ label: 'New Patient' })
    return crumbs
  }

  if (first === 'patients') {
    crumbs.push({ label: 'Patients', to: '/patients' })
    if (segments[1] === 'new') {
      crumbs.push({ label: 'New Patient' })
    } else if (segments[2] === 'edit') {
      crumbs.push({ label: 'Patient Details' })
    } else if (segments[1]) {
      crumbs.push({ label: 'Visits' })
    }
    return crumbs
  }

  if (first === 'appointments' || first === 'visits') {
    const baseRoute = first === 'appointments' ? '/appointments' : '/visits'
    if (first === 'appointments' && segments[1] === 'new') {
      crumbs.push({ label: 'Appointment', to: '/appointments' })
      crumbs.push({ label: 'Book Appointment' })
      return crumbs
    }
    if (first === 'appointments' && segments[2] === 'convert-to-patient') {
      crumbs.push({ label: 'Appointment', to: '/appointments' })
      crumbs.push({ label: 'Convert to Patient' })
      return crumbs
    }
    const hasPatient = Boolean(
      params.get('patient') || params.get('patientId') || params.get('patient_id')
    )
    if (hasPatient) {
      crumbs.push({ label: 'Appointment', to: baseRoute })
      crumbs.push({ label: 'Visits' })
    } else {
      crumbs.push({ label: 'Appointment' })
    }
    return crumbs
  }

  if (
    first === 'echo-studies' ||
    first === 'adult-echo-report' ||
    first === 'fetal-echo-report' ||
    first === 'pediatric-echo-report' ||
    first === 'consultation-report'
  ) {
    const fromParam = String(params.get('from') || '').trim().toLowerCase()
    const openedFromAppointment =
      fromParam === 'appointment' ||
      fromParam === 'visits'
    const appointmentRoute = fromParam === 'visits' ? '/visits' : '/appointments'
    crumbs.push(
      openedFromAppointment
        ? { label: 'Appointment', to: appointmentRoute }
        : { label: 'Reports', to: '/reports' }
    )
    const fallbackLabel = first === 'echo-studies' ? 'Report' : formatSegmentLabel(first)
    crumbs.push({ label: reportPatientDisplayId || fallbackLabel })
    return crumbs
  }

  if (first === 'referral-doctors') {
    crumbs.push({ label: 'Referral Doctors', to: '/referral-doctors' })
    if (segments[1] === 'new') {
      crumbs.push({ label: 'New Referral Doctor' })
    } else if (segments[1] === 'edit') {
      crumbs.push({ label: 'Edit Referral Doctor' })
    }
    return crumbs
  }

  if (first === 'billing-insurance') {
    crumbs.push({ label: 'Billing & Insurance' })
    return crumbs
  }

  if (first === 'settings' && segments[1] === 'appearance') {
    const user = getCurrentUser()
    crumbs.push({ label: 'Settings', to: user.isFrontDesk ? undefined : '/settings' })
    crumbs.push({ label: 'Appearance' })
    return crumbs
  }

  // Default route-aware mapping for all current & future routes
  let accPath = ''
  segments.forEach((seg, idx) => {
    accPath += `/${seg}`
    // Skip raw numeric/ID segments as standalone labels if preceded by a named parent
    if (/^\d+$/.test(seg) && idx > 0) return
    const label = formatSegmentLabel(seg)
    if (crumbs[crumbs.length - 1]?.label !== label) {
      crumbs.push({
        label,
        to: idx < segments.length - 1 ? accPath : undefined,
      })
    }
  })

  return crumbs
}

function Layout({ children }) {
  const location = useLocation()
  const [reportPatientDisplayId, setReportPatientDisplayId] = useState('')
  const [breadcrumbExtra, setBreadcrumbExtra] = useState(null)

  useEffect(() => {
    const handleBreadcrumbOverride = (e) => {
      const detail = e?.detail
      if (detail && detail.label) {
        setBreadcrumbExtra({ label: String(detail.label) })
      } else {
        setBreadcrumbExtra(null)
      }
    }
    window.addEventListener('echoai_breadcrumb_override', handleBreadcrumbOverride)
    return () => window.removeEventListener('echoai_breadcrumb_override', handleBreadcrumbOverride)
  }, [])
  const normalizedPath = location.pathname.replace(/\/+$/, '')
  const isHomePage = normalizedPath === '/home'
  const isAppointmentPage =
    normalizedPath === '/visits' ||
    normalizedPath.startsWith('/visits/') ||
    normalizedPath === '/appointments' ||
    normalizedPath.startsWith('/appointments/')

  useEffect(() => {
    const segments = location.pathname.split('/').filter(Boolean)
    const first = segments[0]
    const isReportRoute =
      first === 'echo-studies' ||
      first === 'adult-echo-report' ||
      first === 'fetal-echo-report' ||
      first === 'pediatric-echo-report' ||
      first === 'consultation-report'

    if (!isReportRoute) {
      setReportPatientDisplayId('')
      return
    }

    const params = new URLSearchParams(location.search || '')
    const patientParam = String(
      params.get('patient') || params.get('patientId') || params.get('patient_id') || ''
    ).trim()
    const scanIdParam =
      first !== 'echo-studies' && segments[1] && /^\d+$/.test(segments[1])
        ? segments[1]
        : String(params.get('scan') || params.get('scanId') || '').trim()

    if (patientParam && !/^\d+$/.test(patientParam)) {
      setReportPatientDisplayId(patientParam)
      return
    }

    let cancelled = false
    const resolveId = async () => {
      try {
        if (patientParam) {
          const res = await patientService.getPatient(patientParam)
          const patient = res?.data
          if (!cancelled && patient) {
            const disp = resolvePatientDisplayId(patient)
            setReportPatientDisplayId(disp && disp !== '#' ? disp : '')
            return
          }
        }
        if (scanIdParam) {
          const scanRes = await scanService.getScan(scanIdParam)
          const scan = scanRes?.data
          if (!cancelled && scan) {
            if (scan.patient_display_id && scan.patient_display_id !== '#') {
              setReportPatientDisplayId(scan.patient_display_id)
              return
            }
            if (scan.patient_id) {
              const pRes = await patientService.getPatient(scan.patient_id)
              if (!cancelled && pRes?.data) {
                const disp = resolvePatientDisplayId(pRes.data, scan)
                setReportPatientDisplayId(disp && disp !== '#' ? disp : '')
                return
              }
            }
          }
        }
        if (!cancelled) setReportPatientDisplayId('')
      } catch {
        if (!cancelled) setReportPatientDisplayId('')
      }
    }

    resolveId()
    return () => {
      cancelled = true
    }
  }, [location.pathname, location.search])

  const baseBreadcrumbs = buildBreadcrumbs(location.pathname, location.search, reportPatientDisplayId)
  const breadcrumbs = breadcrumbExtra?.label
    ? [...baseBreadcrumbs, { label: breadcrumbExtra.label }]
    : baseBreadcrumbs

  return (
    <div className="flex h-screen overflow-hidden bg-white text-slate-900 font-sans">
      <Sidebar />
      <div className="flex h-full min-w-0 flex-1 flex-col px-4 pt-3 pb-4 lg:px-6">
        <header className="no-print mb-2.5 flex shrink-0 items-center justify-between gap-4 bg-transparent">
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold leading-snug text-slate-500 min-w-0">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1
              return (
                <span key={`${crumb.label}-${idx}`} className="inline-flex items-center gap-1.5 min-w-0">
                  {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                  {isLast || !crumb.to ? (
                    <span className="font-semibold text-slate-900 truncate">{crumb.label}</span>
                  ) : (
                    <Link
                      to={crumb.to}
                      onClick={() => {
                        if (crumb.to === '/reports') {
                          window.dispatchEvent(new CustomEvent('echoai_reset_reports_view'))
                        }
                      }}
                      className="hover:text-[#0b7a53] font-semibold transition truncate"
                    >
                      {crumb.label}
                    </Link>
                  )}
                </span>
              )
            })}
          </nav>

          <NotificationDropdown />
        </header>

        <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto no-scrollbar">
          {children}
        </main>
        <AppointmentReminderBanner />
      </div>
    </div>
  )
}

export default Layout
