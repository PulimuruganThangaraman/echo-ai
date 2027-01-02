import { useCallback, useEffect, useState, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import CustomSelect from '../components/CustomSelect'
import CustomDatePicker from '../components/CustomDatePicker'
import {
  Activity,
  Baby,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  FileText,
  Filter,
  Heart,
  Search,
  Smile,
  Users,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { scanService } from '../api/scanService'
import { patientService } from '../api/patientService'
import { workspaceService } from '../api/workspaceService'
import { getCurrentUser } from '../api/authService'
import { buildConsultationReportRows } from '../utils/reportsList'
import { formatPatientAge } from '../data/locationData'
import { formatISTDate, formatISTTime, parseTimestamp } from '../utils/dateTime'
import { resolvePatientDisplayId } from '../utils/patientId'
import {
  getScanStatusOptionsForUser,
  COMPLETED_STAGE_STATUSES,
  getNormalizedScanStatus,
  getScanStatusMeta,
  getScanPriority,
} from '../utils/scanStatus'
import { formatApiError } from '../utils/apiError'

const scanRoutes = {
  'Adult Echo': '/adult-echo-report',
  'Fetal Echo': '/fetal-echo-report',
  'Pediatric Echo': '/pediatric-echo-report',
}

const asList = (result) => {
  if (Array.isArray(result?.data)) return result.data
  if (Array.isArray(result?.patients)) return result.patients
  if (Array.isArray(result?.scans)) return result.scans
  return []
}

const normalizeLookupId = (value) => String(value ?? '').trim()

const addPatientLookup = (map, key, patient) => {
  const normalized = normalizeLookupId(key)
  if (normalized) map.set(normalized, patient)
}

const buildPatientLookup = (patients) => {
  const map = new Map()

  patients.forEach((patient) => {
    addPatientLookup(map, patient.id, patient)
    addPatientLookup(map, patient.patient_id, patient)

    const numericFromDisplayId = String(patient.patient_id || '').match(/\d+$/)?.[0]
    if (numericFromDisplayId) {
      addPatientLookup(map, Number(numericFromDisplayId), patient)
      addPatientLookup(map, numericFromDisplayId, patient)
    }
  })

  return map
}

const findPatientForScan = (scan, patientLookup) => (
  patientLookup.get(normalizeLookupId(scan.patient_id)) ||
  patientLookup.get(normalizeLookupId(scan.patient_display_id)) ||
  patientLookup.get(normalizeLookupId(scan.patientDisplayId)) ||
  null
)

const formatPatientName = (patient) => {
  if (!patient) return 'Unknown patient'
  return [patient.salutation, patient.first_name, patient.middle_name, patient.last_name]
    .filter(Boolean)
    .join(' ')
    .trim() || patient.patient_id || 'Unknown patient'
}

const formatDemographics = (patient) => {
  if (!patient) return '—'
  const age = formatPatientAge(patient)
  const gender = String(patient.gender || '').trim().charAt(0).toUpperCase()
  if (age && gender) return `${age} · ${gender}`
  return age || gender || '—'
}

const formatScanDate = (value) => {
  const { date } = parseTimestamp(value)
  if (!date) return { dateTime: 'Date not recorded', timeStr: '—', rawDate: null }
  return {
    dateTime: formatISTDate(value),
    timeStr: formatISTTime(value).toLowerCase(),
    rawDate: date,
  }
}

const getClinicalImportance = (scan) => {
  if (scan.abnormal) return 'High'
  if (scan.ambiguity || scan.growthAbnormality || scan.normalVariant) return 'Medium'
  return 'Low'
}

export default function Dashboard() {
  const navigate = useNavigate()
  const [currentUser, setCurrentUser] = useState(getCurrentUser())
  const [stats, setStats] = useState({
    total_patients: 0,
    total_scans: 0,
    total_visits: 0,
    todays_visits: 0,
    upcoming_visits: 0,
    adult_echo: 0,
    fetal_echo: 0,
    pediatric_echo: 0,
  })

  const [searchQuery, setSearchQuery] = useState('')
  const [selectedScanType, setSelectedScanType] = useState('All')
  const [dateFilter, setDateFilter] = useState('All')
  const [customStartDate, setCustomStartDate] = useState('')
  const [customEndDate, setCustomEndDate] = useState('')
  const [isDateMenuOpen, setIsDateMenuOpen] = useState(false)
  const [recentScans, setRecentScans] = useState([])
  const [isLoadingScans, setIsLoadingScans] = useState(true)
  const [priorityUpdating, setPriorityUpdating] = useState(null)
  const [statusUpdating, setStatusUpdating] = useState(null)
  const statusUpdatingRef = useRef(null)
  const [statusMenuState, setStatusMenuState] = useState(null)
  const statusMenuRef = useRef(null)
  const [statusToast, setStatusToast] = useState(null)
  const toastTimerRef = useRef(null)

  useEffect(() => {
    const handleUserUpdate = () => setCurrentUser(getCurrentUser())
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    return () => window.removeEventListener('echoai_user_updated', handleUserUpdate)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!statusMenuState) return
    const closeMenu = () => setStatusMenuState(null)
    const handleScroll = (e) => {
      if (statusMenuRef.current && e?.target instanceof Node && statusMenuRef.current.contains(e.target)) {
        return
      }
      closeMenu()
    }
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') closeMenu()
    }
    document.addEventListener('click', closeMenu)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', handleScroll, true)
    return () => {
      document.removeEventListener('click', closeMenu)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [statusMenuState])

  const fetchDashboardData = useCallback(() => {
    Promise.all([
      scanService.getDashboardStats(),
      scanService.getScans(),
      patientService.getPatients(),
      patientService.getAllVisits({ registered_only: true }).catch(() => ({ data: [] })),
      workspaceService.getReports({ registered_only: true }).catch(() => ({ data: [] })),
    ])
      .then(([statsResult, scansResult, patientsResult, visitsResult, reportsResult]) => {
        if (statsResult.success && statsResult.data) {
          setStats((prev) => ({
            ...prev,
            total_patients: statsResult.data.total_patients ?? prev.total_patients,
            total_scans: statsResult.data.total_scans ?? prev.total_scans,
            total_visits: statsResult.data.total_visits ?? prev.total_visits,
            todays_visits: statsResult.data.todays_visits ?? prev.todays_visits,
            upcoming_visits: statsResult.data.upcoming_visits ?? prev.upcoming_visits,
            adult_echo: statsResult.data.adult_echo ?? prev.adult_echo,
            fetal_echo: statsResult.data.fetal_echo ?? prev.fetal_echo,
            pediatric_echo: statsResult.data.pediatric_echo ?? prev.pediatric_echo,
          }))
        }

        const patients = asList(patientsResult)
        const patientLookup = buildPatientLookup(patients)
        const uniqueScansById = new Map()
        asList(scansResult).forEach((scan) => {
          if (scan && scan.id !== undefined && scan.id !== null) {
            const key = String(scan.id)
            if (!uniqueScansById.has(key)) {
              uniqueScansById.set(key, scan)
            }
          }
        })
        const echoRows = Array.from(uniqueScansById.values()).map((scan) => {
          const patient = findPatientForScan(scan, patientLookup)
          const { dateTime, timeStr, rawDate } = formatScanDate(scan.scan_date || scan.created_at)
          const patientName = formatPatientName(patient)
          const initials = [patient?.first_name, patient?.last_name]
            .filter(Boolean)
            .map((part) => part.charAt(0).toUpperCase())
            .join('')
            .slice(0, 2) || 'AB'

          return {
            id: scan.id,
            isConsultation: false,
            patientId: patient?.id || scan.patient_id || scan.patient_display_id,
            visitId: scan.visit_id,
            patientName,
            patientCode: resolvePatientDisplayId(patient, scan),
            demographics: formatDemographics(patient),
            initials,
            scanType: scan.scan_type || 'Echo',
            scanRoute: scanRoutes[scan.scan_type] || '/echo-studies',
            dateTime,
            timeStr,
            rawDate,
            aiSummary: scan.conclusion || scan.findings || 'No findings recorded.',
            importance: getClinicalImportance(scan),
            priority: scan.priority,
            priority_set_by: scan.priority_set_by,
            abnormal: scan.abnormal,
            status: scan.status,
            completed_at: scan.completed_at || '',
          }
        })

        const visits = asList(visitsResult)
        const clinicalReports = asList(reportsResult)

        // Index latest clinical report status per (visit_id, scan_type) so Dashboard reflects completed/finalized reports
        const reportStatusByVisitAndType = new Map()
        const parseReportMeta = (r) => {
          if (typeof r?.findings === 'string' && r.findings.trim().startsWith('{')) {
            try {
              return JSON.parse(r.findings) || {}
            } catch {}
          }
          return {}
        }
        clinicalReports.forEach((r) => {
          const parsed = parseReportMeta(r)
          const rVisitId = r.visit_id ?? parsed.visitId ?? null
          if (rVisitId === null || rVisitId === undefined || rVisitId === '') return
          const rType = String(r.scan_type || '').trim().toLowerCase()
          const isFinal = Boolean(
            r.is_finalized ||
            parsed.isFinalized ||
            parsed.finalized ||
            String(r.status || '').toLowerCase() === 'report finalized' ||
            String(r.status || '').toLowerCase() === 'completed'
          )
          const rStatus = isFinal ? 'Report finalized' : String(r.status || '').trim()
          if (rStatus) {
            const key = `${String(rVisitId)}::${rType.includes('consult') ? 'consultation' : 'echo'}`
            const existing = reportStatusByVisitAndType.get(key)
            if (!existing || isFinal) {
              reportStatusByVisitAndType.set(key, { status: rStatus, isFinalized: isFinal })
            }
          }
        })

        const visitById = new Map()
        visits.forEach((v) => {
          if (v && v.id !== undefined && v.id !== null) visitById.set(String(v.id), v)
        })

        const consultRows = buildConsultationReportRows({ visits, clinicalReports }).map((row) => {
          const patient = findPatientForScan(row, patientLookup)
          const { dateTime, timeStr, rawDate } = formatScanDate(row.visit_date || row.created_at)
          const patientName = formatPatientName(patient)
          const initials = [patient?.first_name, patient?.last_name]
            .filter(Boolean)
            .map((part) => part.charAt(0).toUpperCase())
            .join('')
            .slice(0, 2) || 'AB'
          const visitObj = row.visit_id !== undefined && row.visit_id !== null ? visitById.get(String(row.visit_id)) : null
          const consultReportMeta = row.visit_id !== undefined && row.visit_id !== null
            ? reportStatusByVisitAndType.get(`${String(row.visit_id)}::consultation`)
            : null
          const syncedConsultStatus = consultReportMeta?.isFinalized
            ? 'Report finalized'
            : (row.status || visitObj?.appointment_status || 'Consultation Not Started')

          return {
            id: row.id,
            isConsultation: true,
            isCombined: false,
            patientId: patient?.id || row.patient_id,
            visitId: row.visit_id,
            patientName,
            patientCode: resolvePatientDisplayId(patient, row),
            demographics: formatDemographics(patient),
            initials,
            scanType: 'Doctor Consultation',
            scanRoute: '/consultation-report',
            dateTime,
            timeStr,
            rawDate,
            aiSummary: row.hasSavedContent
              ? row.impression
              : row.consultant_doctor
                ? `Consultant: ${row.consultant_doctor}`
                : 'No consultation details saved.',
            hasSavedContent: row.hasSavedContent,
            isPrintable: row.isPrintable,
            importance: '—',
            priority: visitObj?.priority || 'normal',
            priority_set_by: visitObj?.priority_set_by || '',
            abnormal: false,
            status: syncedConsultStatus,
            completed_at: '',
          }
        })

        // Sync Echo row statuses from finalized/saved clinical reports
        const syncedEchoRows = echoRows.map((echo) => {
          const echoReportMeta = echo.visitId !== undefined && echo.visitId !== null
            ? reportStatusByVisitAndType.get(`${String(echo.visitId)}::echo`)
            : null
          const visitObj = echo.visitId !== undefined && echo.visitId !== null ? visitById.get(String(echo.visitId)) : null
          const scanHasConsult = String(echo.scanType || '').toLowerCase().includes('consult')
          const visitHasConsult = [visitObj?.appointment_type, visitObj?.visit_type, visitObj?.scan_type]
            .some((t) => String(t || '').toLowerCase().includes('consult') || String(t || '').toLowerCase().includes('both'))
          return {
            ...echo,
            isCombined: scanHasConsult || visitHasConsult,
            status: echoReportMeta?.isFinalized ? 'Report finalized' : (echoReportMeta?.status || echo.status),
          }
        })

        // Combine Echo + Consultation sharing the same visit_id into a single row
        const consultByVisitId = new Map()
        consultRows.forEach((c) => {
          if (c.visitId !== undefined && c.visitId !== null && String(c.visitId) !== '') {
            consultByVisitId.set(String(c.visitId), c)
          }
        })

        const mergedVisitIds = new Set()
        const mergedRows = syncedEchoRows.map((echo) => {
          const vKey = echo.visitId !== undefined && echo.visitId !== null ? String(echo.visitId) : ''
          const matchingConsult = vKey ? consultByVisitId.get(vKey) : null
          if (!matchingConsult) return echo
          mergedVisitIds.add(vKey)
          const hasConsultLabel = String(echo.scanType || '').toLowerCase().includes('consult')
          const combinedLabel = hasConsultLabel
            ? echo.scanType
            : `${echo.scanType}, Doctor Consultation`
          const echoDone = COMPLETED_STAGE_STATUSES.has(getNormalizedScanStatus(echo))
          const consultDone = COMPLETED_STAGE_STATUSES.has(getNormalizedScanStatus(matchingConsult))
          const combinedStatus =
            echoDone && consultDone
              ? (matchingConsult.status === 'Report finalized' || echo.status === 'Report finalized'
                  ? 'Report finalized'
                  : 'Consultation Completed')
              : echoDone && !consultDone
                ? (matchingConsult.status || 'Consultation Not Started')
                : echo.status
          return {
            ...echo,
            isCombined: true,
            scanType: combinedLabel,
            status: combinedStatus,
            consultStatus: matchingConsult.status,
            hasConsultRow: true,
          }
        })

        const standaloneConsultRows = consultRows.filter((c) => {
          const vKey = c.visitId !== undefined && c.visitId !== null ? String(c.visitId) : ''
          return !vKey || !mergedVisitIds.has(vKey)
        })

        const combined = [...mergedRows, ...standaloneConsultRows].sort((left, right) => {
          const rightDate = right.rawDate ? right.rawDate.getTime() : 0
          const leftDate = left.rawDate ? left.rawDate.getTime() : 0
          if (rightDate !== leftDate) return rightDate - leftDate
          return (Number(right.id) || 0) - (Number(left.id) || 0)
        })

        setRecentScans(combined)
      })
      .catch(() => setRecentScans([]))
      .finally(() => setIsLoadingScans(false))
  }, [])

  useEffect(() => {
    fetchDashboardData()
    const handleSync = () => fetchDashboardData()
    window.addEventListener('focus', handleSync)
    window.addEventListener('echoai_scans_updated', handleSync)
    window.addEventListener('echoai_visits_updated', handleSync)
    window.addEventListener('echoai_patients_updated', handleSync)
    return () => {
      window.removeEventListener('focus', handleSync)
      window.removeEventListener('echoai_scans_updated', handleSync)
      window.removeEventListener('echoai_visits_updated', handleSync)
      window.removeEventListener('echoai_patients_updated', handleSync)
    }
  }, [fetchDashboardData])

  const showStatusToast = useCallback((type, message) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    const safeMessage =
      typeof message === 'string'
        ? message
        : formatApiError(message, 'Could not complete action. Please try again.')
    setStatusToast({ type, message: safeMessage })
    toastTimerRef.current = window.setTimeout(() => {
      setStatusToast(null)
    }, 3000)
  }, [])

  const canChangePriority = (scan) => {
    if (currentUser?.isFrontDesk) return scan.priority_set_by !== 'doctor'
    return true
  }

  const handleTogglePriority = async (scan) => {
    if (!canChangePriority(scan) || priorityUpdating === scan.id) return
    const next = getScanPriority(scan).value === 'urgent' ? 'normal' : 'urgent'
    const setBy = currentUser?.isFrontDesk ? 'frontdesk' : 'doctor'
    const previous = { priority: scan.priority, priority_set_by: scan.priority_set_by }

    setRecentScans((list) =>
      list.map((s) => (s.id === scan.id ? { ...s, priority: next, priority_set_by: setBy } : s))
    )
    setPriorityUpdating(scan.id)
    try {
      const res = scan.isConsultation && scan.visitId
        ? await scanService.updateVisitPriority(scan.visitId, next, currentUser?.role)
        : await scanService.updateScanPriority(scan.id, next, currentUser?.role)
      if (res?.data && !scan.isConsultation) {
        setRecentScans((list) =>
          list.map((s) =>
            s.id === res.data.id
              ? { ...s, priority: res.data.priority, priority_set_by: res.data.priority_set_by }
              : s
          )
        )
      }
    } catch (err) {
      setRecentScans((list) =>
        list.map((s) => (s.id === scan.id ? { ...s, ...previous } : s))
      )
      showStatusToast('error', formatApiError(err, 'Could not update priority. Please try again.'))
    } finally {
      setPriorityUpdating(null)
    }
  }

  const handleSelectScanStatus = async (scan, targetStatus) => {
    setStatusMenuState(null)
    if (!scan || statusUpdatingRef.current === scan.id) return
    const currentStatus = getNormalizedScanStatus(scan)
    if (currentStatus === targetStatus) return

    statusUpdatingRef.current = scan.id
    setStatusUpdating(scan.id)
    const previousStatus = scan.status

    setRecentScans((list) =>
      list.map((s) => (String(s.id) === String(scan.id) ? { ...s, status: targetStatus } : s))
    )

    try {
      if (scan.isConsultation && scan.visitId) {
        await patientService.updateVisit(scan.patientId, scan.visitId, {
          appointment_status: targetStatus,
        })
        showStatusToast('success', `Consultation marked as ${targetStatus}.`)
      } else {
        const res = await scanService.updateScanStatus(scan.id, targetStatus, currentUser?.role)
        const updatedCompletedAt = res?.data?.completed_at || (targetStatus === 'Scan completed' ? new Date().toISOString() : scan.completed_at)
        if (updatedCompletedAt) {
          setRecentScans((list) =>
            list.map((s) => (String(s.id) === String(scan.id) ? { ...s, completed_at: updatedCompletedAt } : s))
          )
        }
        showStatusToast('success', `Scan marked as ${targetStatus}.`)
      }
    } catch (err) {
      setRecentScans((list) =>
        list.map((s) => (String(s.id) === String(scan.id) ? { ...s, status: previousStatus } : s))
      )
      showStatusToast('error', formatApiError(err, scan.isConsultation ? 'Could not update consultation status. Please try again.' : 'Could not update scan status. Please try again.'))
    } finally {
      statusUpdatingRef.current = null
      setStatusUpdating(null)
    }
  }

  // 8 KPI Cards (Design 1 – Clean Cards)
  const statCards = [
    {
      title: 'Total Patients',
      value: stats.total_patients,
      change: 'Registered patients',
      isPositive: false,
      icon: Users,
      link: '/patients',
    },
    {
      title: 'Total Scans',
      value: stats.total_scans,
      change: 'Active echo scans',
      isPositive: false,
      icon: Activity,
      link: '/visits?filter=scans',
    },
    {
      title: 'Total Visits',
      value: stats.total_visits,
      change: 'All active visits',
      isPositive: false,
      icon: CalendarCheck,
      link: '/visits?filter=all',
    },
    {
      title: "Today's Visits",
      value: stats.todays_visits,
      change: 'Scheduled today',
      isPositive: false,
      icon: Clock,
      link: '/visits?filter=today',
    },
    {
      title: 'Upcoming Visits',
      value: stats.upcoming_visits,
      change: 'Scheduled',
      isPositive: false,
      icon: Calendar,
      link: '/visits?filter=upcoming',
    },
    {
      title: 'Adult Echo',
      value: stats.adult_echo,
      change: 'Adult studies',
      isPositive: false,
      icon: Heart,
      link: '/visits?filter=Adult Echo',
    },
    {
      title: 'Fetal Echo',
      value: stats.fetal_echo,
      change: 'Fetal studies',
      isPositive: false,
      icon: Baby,
      link: '/visits?filter=Fetal Echo',
    },
    {
      title: 'Pediatric Echo',
      value: stats.pediatric_echo,
      change: 'Pediatric studies',
      isPositive: false,
      icon: Smile,
      link: '/visits?filter=Pediatric Echo',
    },
  ]

  // Datewise Filtering Logic
  const dateFilteredScans = useMemo(() => {
    return recentScans.filter((scan) => {
      // 1. Scan Type Filter
      if (selectedScanType !== 'All' && scan.scanType !== selectedScanType) {
        return false
      }

      // 2. Search Query Filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchName = scan.patientName.toLowerCase().includes(q)
        const matchCode = scan.patientCode.toLowerCase().includes(q)
        const matchSummary = scan.aiSummary.toLowerCase().includes(q)
        if (!matchName && !matchCode && !matchSummary) return false
      }

      // 3. Date Filter
      if (dateFilter === 'All') return true
      if (!scan.rawDate) return false

      const scanDate = scan.rawDate
      const now = new Date()
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())

      if (dateFilter === 'Today') {
        const scanDay = new Date(scanDate.getFullYear(), scanDate.getMonth(), scanDate.getDate())
        return scanDay.getTime() === startOfToday.getTime()
      }

      if (dateFilter === 'Yesterday') {
        const yesterday = new Date(startOfToday)
        yesterday.setDate(yesterday.getDate() - 1)
        const scanDay = new Date(scanDate.getFullYear(), scanDate.getMonth(), scanDate.getDate())
        return scanDay.getTime() === yesterday.getTime()
      }

      if (dateFilter === 'Last 7 Days') {
        const sevenDaysAgo = new Date(startOfToday)
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)
        return scanDate >= sevenDaysAgo && scanDate <= now
      }

      if (dateFilter === 'Last 30 Days') {
        const thirtyDaysAgo = new Date(startOfToday)
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
        return scanDate >= thirtyDaysAgo && scanDate <= now
      }

      if (dateFilter === 'This Month') {
        return (
          scanDate.getMonth() === now.getMonth() &&
          scanDate.getFullYear() === now.getFullYear()
        )
      }

      if (dateFilter === 'Custom') {
        if (customStartDate) {
          const from = new Date(customStartDate)
          from.setHours(0, 0, 0, 0)
          if (scanDate < from) return false
        }
        if (customEndDate) {
          const to = new Date(customEndDate)
          to.setHours(23, 59, 59, 999)
          if (scanDate > to) return false
        }
        return true
      }

      return true
    })
  }, [recentScans, selectedScanType, searchQuery, dateFilter, customStartDate, customEndDate])

  // Limit to Top 10 Recent Scans
  const top10Scans = useMemo(() => dateFilteredScans.slice(0, 10), [dateFilteredScans])

  // Export Filtered Scans as CSV
  const handleExport = () => {
    const headers = ['#', 'Patient Name', 'Patient ID', 'Scan Type', 'Date', 'Time', 'AI Findings', 'Importance', 'Priority', 'Status']
    const rows = top10Scans.map((s, idx) => {
      const { value: priority, byAi } = getScanPriority(s)
      const priorityLabel = priority === 'urgent' ? (byAi ? 'Urgent by AI' : 'Urgent') : 'Normal'
      const statusLabel = getNormalizedScanStatus(s)
      return [
        idx + 1,
        `"${s.patientName}"`,
        `"${s.patientCode}"`,
        `"${s.scanType}"`,
        `"${s.dateTime}"`,
        `"${s.timeStr}"`,
        `"${s.aiSummary.replace(/"/g, '""')}"`,
        `"${s.importance}"`,
        `"${priorityLabel}"`,
        `"${statusLabel}"`,
      ]
    })

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.setAttribute('href', url)
    link.setAttribute('download', `recent_scans_${new Date().toISOString().slice(0, 10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  return (
    <div className="space-y-5 select-none">
      {/* 8 Clean KPI Cards Grid (4 columns x 2 rows) */}
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((card) => {
          const Icon = card.icon
          return (
            <div
              key={card.title}
              tabIndex={0}
              role="button"
              onClick={() => navigate(card.link)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  navigate(card.link)
                }
              }}
              title={`View ${card.title}`}
              className="flex h-full cursor-pointer items-center gap-4 rounded-2xl border border-slate-200/85 bg-white px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-[#0b7a53]/45 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b7a53]"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#eaf5f0] text-[#1f6b58]">
                <Icon className="h-5 w-5" />
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-600 truncate">{card.title}</p>
                <h3 className="mt-1 text-2xl sm:text-[26px] font-bold tracking-tight text-[#0f172a] leading-none">
                  {card.value}
                </h3>
                <p
                  className={`mt-1.5 text-xs truncate ${
                    card.isPositive ? 'font-semibold text-[#0b7a53]' : 'font-medium text-slate-500'
                  }`}
                >
                  {card.change}
                </p>
              </div>
            </div>
          )
        })}
      </div>

      {/* Top 10 Recent Scans Main Section */}
      <div className="rounded-2xl border border-slate-200/85 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        {/* Section Header & Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200/80 p-4 xl:flex-row xl:items-center xl:justify-between bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-slate-900">Top 10 Recent Scans</h3>
              <span className="rounded-full bg-[#e6f4f1] px-2 py-0.5 text-xs font-semibold text-[#0f5449]">
                {top10Scans.length} Scans
              </span>
            </div>
          </div>

          {/* Right Side Controls Toolbar */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            {/* Search Input */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search patient, ID, findings..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 w-52 sm:w-56 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-medium text-slate-800 placeholder-slate-400 outline-none transition focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/20"
              />
            </div>

            {/* Scan Type Dropdown */}
            <CustomSelect
              aria-label="Filter by scan type"
              value={selectedScanType}
              onChange={(e) => setSelectedScanType(e.target.value)}
              minWidth={150}
              className="h-9 min-w-[140px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800"
            >
              <option value="All">All Scans</option>
              <option value="Adult Echo">Adult Echo</option>
              <option value="Fetal Echo">Fetal Echo</option>
              <option value="Pediatric Echo">Pediatric Echo</option>
              <option value="Doctor Consultation">Doctor Consultation</option>
            </CustomSelect>

            {/* Datewise Filter Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsDateMenuOpen(!isDateMenuOpen)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold shadow-2xs transition cursor-pointer whitespace-nowrap ${
                  dateFilter !== 'All'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                <span>Date: {dateFilter}</span>
                <ChevronDown className="h-3 w-3 text-slate-400" />
              </button>

              {/* Datewise Filter Dropdown Popover */}
              {isDateMenuOpen && (
                <div className="absolute right-0 top-full z-40 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                  <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-100 text-xs font-bold text-slate-700">
                    <span className="flex items-center gap-1.5">
                      <Filter className="h-3.5 w-3.5 text-emerald-600" />
                      Date Filter
                    </span>
                    {dateFilter !== 'All' && (
                      <button
                        type="button"
                        onClick={() => {
                          setDateFilter('All')
                          setIsDateMenuOpen(false)
                        }}
                        className="text-[11px] text-emerald-600 hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="py-1 space-y-0.5">
                    {[
                      { label: 'All Dates', value: 'All' },
                      { label: 'Today', value: 'Today' },
                      { label: 'Yesterday', value: 'Yesterday' },
                      { label: 'Last 7 Days', value: 'Last 7 Days' },
                      { label: 'Last 30 Days', value: 'Last 30 Days' },
                      { label: 'This Month', value: 'This Month' },
                      { label: 'Custom Date Range', value: 'Custom' },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setDateFilter(opt.value)
                          if (opt.value !== 'Custom') setIsDateMenuOpen(false)
                        }}
                        className={`w-full text-left rounded-lg px-3 py-1.5 text-xs font-medium transition flex items-center justify-between ${
                          dateFilter === opt.value
                            ? 'bg-emerald-50 text-emerald-800 font-bold'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {dateFilter === opt.value && <span className="h-1.5 w-1.5 rounded-full bg-emerald-600"></span>}
                      </button>
                    ))}
                  </div>

                  {dateFilter === 'Custom' && (
                    <div className="border-t border-slate-100 p-2 space-y-2 bg-slate-50 rounded-xl mt-1">
                      <div>
                        <label className="text-[10px] font-semibold text-slate-500">From Date</label>
                        <CustomDatePicker
                          value={customStartDate}
                          onChange={(e) => setCustomStartDate(e.target.value)}
                          className="h-8 rounded-lg border-slate-300 px-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-slate-500">To Date</label>
                        <CustomDatePicker
                          value={customEndDate}
                          onChange={(e) => setCustomEndDate(e.target.value)}
                          className="h-8 rounded-lg border-slate-300 px-2 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsDateMenuOpen(false)}
                        className="w-full rounded-lg bg-emerald-600 py-1 text-xs font-semibold text-white shadow-2xs hover:bg-emerald-700"
                      >
                        Apply Filter
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Export Button (Icon Only) */}
            <button
              type="button"
              onClick={handleExport}
              title="Export scans"
              aria-label="Export scans"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs hover:bg-slate-50 hover:text-slate-900 transition cursor-pointer"
            >
              <Download className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/50 text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4 w-10">#</th>
                <th className="py-3 px-4">PATIENT DETAILS</th>
                <th className="py-3 px-4">SCAN TYPE</th>
                <th className="py-3 px-4">DATE & TIME</th>
                <th className="py-3 px-4">PRIORITY</th>
                <th className="py-3 px-4">STATUS</th>
                <th className="py-3 px-4 text-center">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {top10Scans.map((scan, idx) => {
                const { value: priority, byAi } = getScanPriority(scan)
                const isUrgent = priority === 'urgent'
                const editable = canChangePriority(scan)
                const lockedTitle = scan.isConsultation
                  ? 'Doctor consultation — no scan priority'
                  : 'Priority set by doctor; front desk cannot change it'
                const scanStatus = getNormalizedScanStatus(scan)
                const statusMeta = getScanStatusMeta(scanStatus)
                const StatusIcon = statusMeta.icon

                const openDoctorScan = () => {
                  if (currentUser?.isFrontDesk) return
                  const isConsultOnly = String(scan.scanType || '').toLowerCase() === 'doctor consultation'
                  if (isConsultOnly) {
                    navigate(
                      `/consultation-report?patient=${encodeURIComponent(String(scan.patientId || ''))}&visit=${encodeURIComponent(String(scan.visitId || ''))}`
                    )
                    return
                  }
                  const normalized = getNormalizedScanStatus(scan)
                  const query = new URLSearchParams({
                    patient: String(scan.patientId || ''),
                    visit: String(scan.visitId || ''),
                    type: String(scan.scanType || 'Adult Echo'),
                    from: 'dashboard',
                  })
                  if (scan.id) query.set('scanId', String(scan.id))
                  if (
                    normalized === 'Report completed' ||
                    normalized === 'Report finalized' ||
                    normalized === 'Report dispatch'
                  ) {
                    query.set('tab', 'Preview')
                  } else if (normalized === 'Waiting for Doctor Sign') {
                    query.set('tab', 'Final Impression')
                  }
                  navigate(`/echo-studies?${query.toString()}`)
                }

                return (
                <tr
                  key={scan.id}
                  onClick={openDoctorScan}
                  className={`${currentUser?.isFrontDesk ? 'cursor-default' : 'cursor-pointer'} transition hover:bg-slate-50/80`}
                >
                  {/* Row # */}
                  <td className="py-3.5 px-4 text-slate-400 font-semibold">{idx + 1}</td>

                  {/* Patient Info */}
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3">
                      <div
                        aria-hidden="true"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0b7a53] text-xs font-bold text-white shadow-2xs"
                      >
                        {scan.initials}
                      </div>
                      <div>
                        <p className="font-bold text-slate-900">
                          {scan.patientName}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {scan.patientCode} · {scan.demographics}
                        </p>
                      </div>
                    </div>
                  </td>

                  {/* Scan Type Text (no background box) */}
                  <td className="py-3.5 px-4">
                    <span
                      className={`inline-flex items-center text-[11px] font-bold ${
                        scan.isConsultation
                          ? 'text-emerald-700'
                          : scan.scanType === 'Adult Echo'
                          ? 'text-purple-700'
                          : scan.scanType === 'Fetal Echo'
                          ? 'text-pink-700'
                          : 'text-orange-700'
                      }`}
                    >
                      {scan.scanType}
                    </span>
                  </td>

                  {/* Date & Time */}
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <p className="font-bold text-slate-900">{scan.dateTime}</p>
                    <p className="text-[11px] text-slate-400">{scan.timeStr}</p>
                  </td>

                  {/* Priority */}
                  <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => handleTogglePriority(scan)}
                      disabled={!editable || priorityUpdating === scan.id}
                      title={editable ? `Click to mark as ${isUrgent ? 'Normal' : 'Urgent'}` : lockedTitle}
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs transition whitespace-nowrap ${isUrgent
                        ? 'border-rose-200/70 bg-rose-50 font-semibold text-rose-700'
                        : 'border-transparent bg-slate-100 font-medium text-slate-600'
                        } ${editable
                          ? isUrgent
                            ? 'cursor-pointer hover:bg-rose-100'
                            : 'cursor-pointer hover:bg-slate-200'
                          : 'cursor-not-allowed opacity-70'
                        }`}
                    >
                      {isUrgent ? (byAi ? 'Urgent by AI' : 'Urgent') : 'Normal'}
                    </button>
                  </td>

                  {/* Status (Read-only display) */}
                  <td className="py-3.5 px-4">
                    {(() => {
                      const isStatusLocked = COMPLETED_STAGE_STATUSES.has(scanStatus)
                      const completedTimeText = scan.completed_at
                        ? formatISTTime(scan.completed_at).toLowerCase()
                        : ''
                      return (
                        <div className="inline-flex flex-col items-start gap-0.5">
                          <span
                            className={`echo-status-tone-${statusMeta.tone} inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
                              statusMeta.tone === 'green' || statusMeta.tone === 'green-strong'
                                ? 'text-emerald-700'
                                : statusMeta.tone === 'blue'
                                  ? 'text-blue-700'
                                  : statusMeta.tone === 'neutral'
                                    ? 'text-slate-600'
                                    : 'text-slate-700'
                            }`}
                          >
                            <StatusIcon className="h-3.5 w-3.5 shrink-0" />
                            <span>{scanStatus}</span>
                          </span>
                          {isStatusLocked && completedTimeText && (
                            <span className="pl-1 text-[10px] font-medium text-slate-400">
                              Completed {completedTimeText}
                            </span>
                          )}
                        </div>
                      )
                    })()}
                  </td>

                  {/* Actions: Report only */}
                  <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(currentUser?.isFrontDesk) && !COMPLETED_STAGE_STATUSES.has(scanStatus)}
                        onClick={() => {
                          if (currentUser?.isFrontDesk) {
                            if (!COMPLETED_STAGE_STATUSES.has(scanStatus)) return
                            navigate('/reports')
                            return
                          }
                          if (scan.isConsultation) {
                            navigate(
                              `/consultation-report?patient=${encodeURIComponent(String(scan.patientId || ''))}&visit=${encodeURIComponent(String(scan.visitId || ''))}`
                            )
                            return
                          }
                          const normalized = getNormalizedScanStatus(scan)
                          const query = new URLSearchParams({
                            patient: String(scan.patientId || ''),
                            visit: String(scan.visitId || ''),
                            type: String(scan.scanType || 'Adult Echo'),
                            from: 'dashboard',
                          })
                          if (scan.id) query.set('scanId', String(scan.id))
                          if (
                            normalized === 'Report completed' ||
                            normalized === 'Report finalized' ||
                            normalized === 'Report dispatch'
                          ) {
                            query.set('tab', 'Preview')
                          } else if (normalized === 'Waiting for Doctor Sign') {
                            query.set('tab', 'Final Impression')
                          }
                          navigate(`/echo-studies?${query.toString()}`)
                        }}
                        className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition whitespace-nowrap ${
                          currentUser?.isFrontDesk && !COMPLETED_STAGE_STATUSES.has(scanStatus)
                            ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-70'
                            : 'border-emerald-200/80 bg-emerald-50/80 text-[#1f6b58] hover:bg-emerald-100/80 cursor-pointer'
                        }`}
                        title={
                          currentUser?.isFrontDesk
                            ? (COMPLETED_STAGE_STATUSES.has(scanStatus) ? 'Open Reports Page' : 'Report available after scan is completed')
                            : (scan.isConsultation ? 'Open Consultation Report' : 'Open Echo Report')
                        }
                      >
                        <FileText className={`h-3.5 w-3.5 shrink-0 ${currentUser?.isFrontDesk && !COMPLETED_STAGE_STATUSES.has(scanStatus) ? 'text-slate-400' : 'text-[#1f6b58]'}`} />
                        <span>Report</span>
                      </button>
                    </div>
                  </td>
                </tr>
                )
              })}

              {!isLoadingScans && top10Scans.length === 0 && (
                <tr>
                  <td colSpan="7" className="px-4 py-10 text-center text-xs text-slate-500">
                    No scans match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer & Pagination */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-white px-4 py-3 text-xs text-slate-400">
          <div>
            Showing <span className="font-semibold text-slate-700">1</span> to{' '}
            <span className="font-semibold text-slate-700">{top10Scans.length}</span> of{' '}
            <span className="font-semibold text-slate-700">{top10Scans.length}</span> results
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled
              className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-300 disabled:opacity-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-emerald-500 bg-emerald-50 text-xs font-bold text-emerald-700"
            >
              1
            </button>
            <button
              type="button"
              disabled
              className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-300 disabled:opacity-50"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {statusMenuState && statusMenuState.scan && (() => {
        const menuScan = statusMenuState.scan
        const currentMenuStatus = getNormalizedScanStatus(menuScan)
        return (
          <div
            ref={statusMenuRef}
            role="listbox"
            aria-label="Change scan status"
            style={{ top: `${statusMenuState.top}px`, left: `${statusMenuState.left}px` }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-48 max-h-[calc(100vh-24px)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl text-xs space-y-0.5"
          >
            {getScanStatusOptionsForUser(
              currentUser,
              String(menuScan.scanType || '').toLowerCase() === 'doctor consultation'
            ).map((opt) => {
              const Icon = opt.icon
              const isSelected = currentMenuStatus === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleSelectScanStatus(menuScan, opt.value)}
                  className={`echo-status-option echo-status-tone-${opt.tone} ${isSelected ? 'is-selected font-semibold' : 'font-medium'} flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{opt.label}</span>
                </button>
              )
            })}
          </div>
        )
      })()}

      {statusToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg transition ${statusToast.type === 'error'
            ? 'border-red-200 bg-red-50 text-red-700'
            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
        >
          {statusToast.type !== 'error' && (
            <CheckCircle2 className="h-4 w-4 fill-emerald-600 text-white shrink-0" />
          )}
          <span>{statusToast.message}</span>
        </div>
      )}
    </div>
  )
}
