import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  FileText,
  Search,
  Filter,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Printer,
  X,
} from 'lucide-react'
import { getCurrentUser } from '../api/authService'
import { patientService } from '../api/patientService'
import { resolvePatientDisplayId } from '../utils/patientId'
import { scanService } from '../api/scanService'
import { workspaceService } from '../api/workspaceService'
import CustomSelect from '../components/CustomSelect'
import { ReportPreview } from './ClinicalWorkspace'

export default function Reports() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [currentUser, setCurrentUser] = useState(() => getCurrentUser())
  const isFrontDesk = Boolean(currentUser?.isFrontDesk)
  const [scans, setScans] = useState([])
  const [patients, setPatients] = useState([])
  const [clinicalReports, setClinicalReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedScanType, setSelectedScanType] = useState('All')
  const [selectedStatus, setSelectedStatus] = useState(() => searchParams.get('status') || 'All')
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [navigationError, setNavigationError] = useState('')
  const [printPreviewState, setPrintPreviewState] = useState(null)
  const [loadingPrintPreview, setLoadingPrintPreview] = useState(false)

  useEffect(() => {
    const handleUserUpdate = () => setCurrentUser(getCurrentUser())
    window.addEventListener('echoai_user_updated', handleUserUpdate)
    return () => window.removeEventListener('echoai_user_updated', handleUserUpdate)
  }, [])

  const fetchRegisteredReports = useCallback(() => {
    Promise.all([
      patientService.getPatients({ registered_only: true }),
      scanService.getScans({ registered_only: true }),
      workspaceService.getReports({ registered_only: true }).catch(() => ({ data: [] })),
    ])
      .then(([p, s, cr]) => {
        setPatients(p.data || [])
        setScans(s.data || [])
        setClinicalReports(cr.data || [])
      })
      .catch((err) => console.error(err))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    fetchRegisteredReports()
    const handleSync = () => fetchRegisteredReports()
    window.addEventListener('echoai_patients_updated', handleSync)
    window.addEventListener('echoai_visits_updated', handleSync)
    window.addEventListener('focus', handleSync)
    return () => {
      window.removeEventListener('echoai_patients_updated', handleSync)
      window.removeEventListener('echoai_visits_updated', handleSync)
      window.removeEventListener('focus', handleSync)
    }
  }, [fetchRegisteredReports])

  // Keep selectedStatus synced with URL query param when navigating from Home cards
  useEffect(() => {
    const paramStatus = searchParams.get('status')
    if (paramStatus !== null) {
      setSelectedStatus(paramStatus || 'All')
    }
  }, [searchParams])

  // Reset to page 1 on filter or search changes
  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, selectedScanType, selectedStatus])

  const patientMap = useMemo(() => {
    const map = new Map()
    patients.forEach((p) => map.set(p.id, p))
    return map
  }, [patients])

  const clinicalReportMap = useMemo(() => {
    const byScanId = new Map()
    const byPatientAndType = new Map()
    clinicalReports.forEach((cr) => {
      if (cr.scan_id !== null && cr.scan_id !== undefined && cr.scan_id !== '') {
        byScanId.set(String(cr.scan_id), cr)
      }
      const key = `${cr.patient_id}::${String(cr.scan_type || '').trim().toLowerCase()}`
      byPatientAndType.set(key, cr)
    })
    return { byScanId, byPatientAndType }
  }, [clinicalReports])

  const getMatchedClinicalReport = (scan) => {
    return (
      (scan?.id && clinicalReportMap.byScanId.get(String(scan.id))) ||
      clinicalReportMap.byPatientAndType.get(
        `${scan?.patient_id}::${String(scan?.scan_type || '').trim().toLowerCase()}`,
      ) ||
      null
    )
  }

  const normalizeReportStatus = (rawStatus) => {
    const norm = String(rawStatus || '').trim().toLowerCase()
    if (norm === 'report dispatch' || norm === 'report dispatched') return 'Report dispatch'
    if (norm === 'report finalized') return 'Report finalized'
    if (norm === 'report completed' || norm === 'completed') return 'Report completed'
    if (
      norm === 'pending sign-off' ||
      norm === 'pending signoff' ||
      norm === 'waiting for doctor sign' ||
      norm === 'waiting for signature' ||
      norm === 'pending'
    ) {
      return 'Waiting for Doctor Sign'
    }
    if (norm === 'report in progress') return 'Report in progress'
    if (norm === 'in progress' || norm === 'in-progress') return 'Report in progress'
    if (norm === 'scan completed') return 'Scan completed'
    if (norm === 'scan pending') return 'Scan pending'
    if (norm === 'scan in progress') return 'Scan In Progress'
    if (norm === 'scan not started' || norm === 'not started' || norm === 'scheduled') return 'Scan not started'
    return 'Draft'
  }

  const isReportPrintableStatus = (status) =>
    status === 'Report completed' || status === 'Report finalized' || status === 'Report dispatch'

  const getEffectiveReportStatus = (scan) => {
    const matchedReport = getMatchedClinicalReport(scan)
    return normalizeReportStatus(matchedReport?.status || scan?.status || 'Draft')
  }

  const isReportCompleteChecked = (scan) => {
    if (scan?.is_finalized === 1 || scan?.is_finalized === true) return true
    if (scan?.isConsultationReport && isReportPrintableStatus(getEffectiveReportStatus(scan))) return true
    const matchedReport = getMatchedClinicalReport(scan)

    if (matchedReport) {
      if (matchedReport.is_finalized === 1 || matchedReport.is_finalized === true) return true
      let parsed = matchedReport.data || {}
      if (typeof matchedReport.findings === 'string' && matchedReport.findings.trim().startsWith('{')) {
        try {
          parsed = { ...parsed, ...JSON.parse(matchedReport.findings) }
        } catch {}
      }
      return parsed.reportCompleted === true || parsed.isFinalized === true
    }

    if (typeof scan?.findings === 'string' && scan.findings.trim().startsWith('{')) {
      try {
        const parsedScan = JSON.parse(scan.findings)
        return parsedScan.reportCompleted === true || parsedScan.isFinalized === true
      } catch {}
    }

    return false
  }

  const SCAN_COMPLETED_AND_LATER_STATUSES = new Set([
    'Scan completed',
    'Report in progress',
    'Waiting for Doctor Sign',
    'Report completed',
    'Report finalized',
    'Report dispatch',
  ])

  const filteredReports = useMemo(() => {
    const consultationRows = clinicalReports
      .filter((cr) => {
        const typeStr = String(cr.scan_type || '').toLowerCase()
        if (!typeStr.includes('consultation')) return false
        const statusNorm = normalizeReportStatus(cr.status || (cr.is_finalized ? 'Report finalized' : 'Draft'))
        return statusNorm === 'Report finalized' || statusNorm === 'Report completed' || statusNorm === 'Report dispatch'
      })
      .map((cr) => ({
        id: `consult-report-${cr.id}`,
        report_id: cr.id,
        patient_id: cr.patient_id,
        visit_id: cr.visit_id,
        scan_type: 'Doctor Consultation',
        status: cr.status || (cr.is_finalized ? 'Report finalized' : 'Report completed'),
        diagnosis: cr.diagnosis || 'Consultation Report',
        impression: cr.diagnosis || 'Consultation Report',
        findings: cr.findings,
        is_finalized: cr.is_finalized,
        print_options_confirmed: true,
        created_at: cr.updated_at || cr.created_at,
        isConsultationReport: true,
      }))

    const combined = [...scans, ...consultationRows]
    return combined.filter((scan) => {
      const rowStatus = getEffectiveReportStatus(scan)
      // Only show reports once the scan has been completed (or finalized consultation report)
      if (!SCAN_COMPLETED_AND_LATER_STATUSES.has(rowStatus)) {
        return false
      }
      const p = patientMap.get(scan.patient_id) || {}
      const name = `${p.first_name || ''} ${p.last_name || ''}`.toLowerCase()
      const pid = String(p.patient_id || '').toLowerCase()
      const query = searchQuery.toLowerCase()
      const matchesSearch = !query || name.includes(query) || pid.includes(query)
      const matchesType = selectedScanType === 'All' || scan.scan_type === selectedScanType
      const matchesStatus =
        selectedStatus === 'All' ||
        (selectedStatus === 'Unfinished'
          ? !isReportPrintableStatus(rowStatus)
          : selectedStatus === 'Pending'
            ? rowStatus === 'Waiting for Doctor Sign'
            : rowStatus === selectedStatus)
      return matchesSearch && matchesType && matchesStatus
    })
  }, [scans, clinicalReports, patientMap, searchQuery, selectedScanType, selectedStatus])

  const totalItems = filteredReports.length
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const startIndex = (currentPage - 1) * pageSize
  const endIndex = Math.min(startIndex + pageSize, totalItems)
  const paginatedReports = useMemo(() => {
    return filteredReports.slice(startIndex, endIndex)
  }, [filteredReports, startIndex, endIndex])

  const getPageNumbers = () => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1)
    }
    if (currentPage <= 3) {
      return [1, 2, 3, 4, '...', totalPages]
    }
    if (currentPage >= totalPages - 2) {
      return [1, '...', totalPages - 3, totalPages - 2, totalPages - 1, totalPages]
    }
    return [1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages]
  }

  const resolveStudyType = (scan) => {
    const raw = String(scan?.scan_type || scan?.study_type || scan?.report_type || '')
      .trim()
      .toLowerCase()
    if (raw === 'adult echo') return 'Adult Echo'
    if (raw === 'pediatric echo') return 'Pediatric Echo'
    if (raw === 'fetal echo') return 'Fetal Echo'
    return null
  }

  const openReport = (scan, { preview = false } = {}) => {
    if (isFrontDesk) return
    if (scan?.isConsultationReport || String(scan?.scan_type || '').toLowerCase() === 'doctor consultation') {
      navigate(
        `/consultation-report?patient=${encodeURIComponent(String(scan.patient_id || ''))}&visit=${encodeURIComponent(String(scan.visit_id || ''))}${preview ? '&print=1' : ''}`
      )
      return
    }
    const studyType = resolveStudyType(scan)
    if (!studyType) {
      setNavigationError(
        `Unable to open report${scan?.id ? ` #${scan.id}` : ''}: missing or unrecognized study type (${scan?.scan_type || 'none'}).`,
      )
      return
    }
    setNavigationError('')
    const query = new URLSearchParams({
      patient: String(scan.patient_id || ''),
      visit: String(scan.visit_id || ''),
      type: studyType,
      from: 'reports',
    })
    if (scan.id) {
      query.set('scanId', String(scan.id))
    }
    if (scan.report_id) {
      query.set('reportId', String(scan.report_id))
    }
    const isCompleted =
      getEffectiveReportStatus(scan) === 'Completed' || isReportCompleteChecked(scan)
    if (preview || isCompleted) {
      query.set('tab', 'Preview')
    }
    navigate(`/echo-studies?${query.toString()}`)
  }

  const openFrontDeskPrintPreview = async (scan) => {
    if (!isReportPrintableStatus(getEffectiveReportStatus(scan))) return
    if (scan?.isConsultationReport || String(scan?.scan_type || '').toLowerCase() === 'doctor consultation') {
      navigate(
        `/consultation-report?patient=${encodeURIComponent(String(scan.patient_id || ''))}&visit=${encodeURIComponent(String(scan.visit_id || ''))}&print=1`
      )
      return
    }
    const studyType = resolveStudyType(scan)
    if (!studyType) {
      setNavigationError(
        `Unable to open print preview${scan?.id ? ` #${scan.id}` : ''}: unrecognized study type (${scan?.scan_type || 'none'}).`,
      )
      return
    }
    setNavigationError('')
    setLoadingPrintPreview(true)
    try {
      const matchedReport = getMatchedClinicalReport(scan)
      const [visitsRes, usersRes, settingsRes, imagesRes, scanDetailRes] = await Promise.all([
        patientService.getVisits(scan.patient_id).catch(() => ({ data: [] })),
        workspaceService.list('users').catch(() => ({ data: [] })),
        workspaceService.getSettings().catch(() => ({ data: null })),
        workspaceService.getReportImages(scan.patient_id, scan.visit_id || '', currentUser).catch(() => ({ data: [] })),
        scan.id ? scanService.getScan(scan.id).catch(() => null) : Promise.resolve(null),
      ])
      const latestScan = scanDetailRes?.data || scan
      const isPrintConfirmed = Boolean(latestScan?.print_options_confirmed)
      const confirmedSections = latestScan?.print_options || null

      let parsedData = {}
      const parseFindings = (raw) => {
        if (typeof raw === 'string' && raw.trim().startsWith('{')) {
          try {
            return JSON.parse(raw)
          } catch {}
        }
        return {}
      }
      parsedData = {
        ...parseFindings(scan.findings),
        ...(scan.adult_echo_report || {}),
        ...(scan.pediatric_echo_report || {}),
        ...(scan.fetal_echo_report || {}),
        ...parseFindings(latestScan?.findings),
        ...(latestScan?.adult_echo_report || {}),
        ...(latestScan?.pediatric_echo_report || {}),
        ...(latestScan?.fetal_echo_report || {}),
        ...parseFindings(matchedReport?.findings),
        ...(matchedReport?.data || {}),
      }

      const visitList = Array.isArray(visitsRes?.data) ? visitsRes.data : []
      const visitObj = visitList.find((v) => String(v.id) === String(scan.visit_id)) || null
      const p = patientMap.get(scan.patient_id) || null
      const docs = (Array.isArray(usersRes?.data) ? usersRes.data : []).filter(
        (u) => !String(u.user_type || u.role || '').toLowerCase().includes('front'),
      )

      setPrintPreviewState({
        scanType: studyType,
        scanId: latestScan?.id || scan.id || null,
        printOptionsConfirmed: isPrintConfirmed,
        confirmedPrintSections: confirmedSections,
        data: {
          ...parsedData,
          ...(confirmedSections ? { printSections: confirmedSections } : {}),
          isFinalized: true,
          finalized: true,
          is_finalized: true,
          reportCompleted: true,
        },
        patient: p,
        patientId: scan.patient_id,
        visit: visitObj,
        doctors: docs,
        facilitySettings: settingsRes?.data || settingsRes || null,
        images: Array.isArray(imagesRes?.data) ? imagesRes.data : [],
      })
    } finally {
      setLoadingPrintPreview(false)
    }
  }

  useEffect(() => {
    if (printPreviewState) {
      const p = printPreviewState.patient || {}
      const label =
        [p.salutation, p.first_name, p.middle_name, p.last_name].filter(Boolean).join(' ').trim() ||
        p.patient_id ||
        printPreviewState.scanType ||
        'Report Preview'
      window.dispatchEvent(
        new CustomEvent('echoai_breadcrumb_override', {
          detail: { label },
        })
      )
    } else {
      window.dispatchEvent(new CustomEvent('echoai_breadcrumb_override', { detail: null }))
    }
    return () => {
      window.dispatchEvent(new CustomEvent('echoai_breadcrumb_override', { detail: null }))
    }
  }, [printPreviewState])

  if (printPreviewState) {
    return (
      <div className="w-full space-y-4 print:space-y-0">
        <div className="no-print print:hidden flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {printPreviewState.scanType} — Print Preview
            </h1>
            <p className="text-xs text-slate-500">
              Read-only completed report output
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!printPreviewState.printOptionsConfirmed && (
              <span className="text-xs font-semibold text-amber-700">
                Print options are pending Doctor confirmation.
              </span>
            )}
            <button
              type="button"
              disabled={!printPreviewState.printOptionsConfirmed}
              onClick={() => printPreviewState.printOptionsConfirmed && window.print()}
              title={
                printPreviewState.printOptionsConfirmed
                  ? 'Print report'
                  : 'Print options are pending Doctor confirmation.'
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                printPreviewState.printOptionsConfirmed
                  ? 'bg-[#0b7a53] hover:bg-[#096444] text-white cursor-pointer'
                  : 'bg-slate-200 text-slate-400 cursor-not-allowed opacity-60'
              }`}
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={() => setPrintPreviewState(null)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              aria-label="Close print preview"
            >
              <X className="h-3.5 w-3.5" />
              <span>Close</span>
            </button>
          </div>
        </div>

        <div className="w-full print:p-0">
          <ReportPreview
            scanType={printPreviewState.scanType}
            data={printPreviewState.data}
            setData={() => {}}
            patient={printPreviewState.patient}
            patientId={printPreviewState.patientId}
            patients={patients}
            visit={printPreviewState.visit}
            doctors={printPreviewState.doctors}
            facilitySettings={printPreviewState.facilitySettings}
            images={printPreviewState.images}
            scanId={printPreviewState.scanId}
            printOptionsConfirmed={printPreviewState.printOptionsConfirmed}
            confirmedPrintSections={printPreviewState.confirmedPrintSections}
            onNavigateTab={null}
            onPrevious={null}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="w-full space-y-5">
      {/* Header section */}
      <div>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Echocardiography Reports</h1>
      </div>

      {navigationError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
          {navigationError}
        </div>
      )}

      {/* Search & Filters Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <input
            type="text"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-10 pr-4 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
            placeholder="Search report by Patient Name or ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <CustomSelect
            className="h-9 min-w-[165px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
            value={selectedScanType}
            onChange={(e) => setSelectedScanType(e.target.value)}
          >
            <option value="All">All Study Types</option>
            <option value="Fetal Echo">Fetal Echo</option>
            <option value="Pediatric Echo">Pediatric Echo</option>
            <option value="Adult Echo">Adult Echo</option>
          </CustomSelect>

          <CustomSelect
            className="h-9 min-w-[185px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
          >
            <option value="All">All Statuses</option>
            <option value="Unfinished">Unfinished (In Progress / Scan Completed)</option>
            <option value="Scan completed">Scan completed</option>
            <option value="Report in progress">Report in progress</option>
            <option value="Waiting for Doctor Sign">Waiting for Doctor Sign</option>
            <option value="Report completed">Report completed</option>
            <option value="Report finalized">Report finalized</option>
            <option value="Report dispatch">Report dispatch</option>
            <option value="Draft">Draft</option>
          </CustomSelect>
        </div>
      </div>

      {/* Reports Table */}
      <div className="w-full overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-600 border-y border-slate-200">
              <tr>
                <th className="px-4 py-3 w-16">S.No</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Report Type</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Impression Summary</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {paginatedReports.map((report, index) => {
                const p = patientMap.get(report.patient_id) || {}
                const isCompleteChecked = isReportCompleteChecked(report)
                const serialNumber = startIndex + index + 1
                const name = `${p.salutation || ''} ${p.first_name || ''} ${p.last_name || ''}`.trim() || p.patient_id || 'Unknown'
                const effectiveStatus = getEffectiveReportStatus(report)
                const isComplete = isReportPrintableStatus(effectiveStatus)
                const isPendingSignOff = effectiveStatus === 'Waiting for Doctor Sign'
                const isInProgress = effectiveStatus === 'Report in progress' || effectiveStatus === 'Scan In Progress'
                const isScanCompleted = effectiveStatus === 'Scan completed'
                const dateStr = report.created_at ? new Date(report.created_at).toLocaleDateString() : '—'

                return (
                  <tr
                    key={report.id}
                    className={`hover:bg-slate-50 transition ${isFrontDesk ? '' : 'cursor-pointer'}`}
                    onClick={() => {
                      if (!isFrontDesk) openReport(report)
                    }}
                  >
                    <td className="px-4 py-3.5 text-xs font-semibold text-slate-500 tabular-nums">
                      {serialNumber}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-slate-900">
                      <div>{name}</div>
                      <div className="text-xs text-slate-500">{resolvePatientDisplayId(p, report)}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={`inline-flex items-center text-xs font-bold ${
                        report.scan_type === 'Fetal Echo'
                          ? 'text-teal-700'
                          : report.scan_type === 'Pediatric Echo'
                          ? 'text-blue-700'
                          : 'text-purple-700'
                      }`}>
                        {report.scan_type || 'Echo Report'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={`inline-flex items-center text-xs font-semibold whitespace-nowrap ${
                        isComplete
                          ? 'text-emerald-700'
                          : isPendingSignOff
                          ? 'text-indigo-700'
                          : isScanCompleted
                          ? 'text-teal-700'
                          : isInProgress
                          ? 'text-amber-700'
                          : 'text-slate-600'
                      }`}>
                        {effectiveStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700 max-w-xs truncate">
                      {report.diagnosis || report.impression || 'NORMAL SCAN AND SEGMENTAL ANATOMY.'}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">{dateStr}</td>
                    <td className="px-4 py-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-center">
                        {isFrontDesk ? (
                          <button
                            type="button"
                            disabled={!isComplete || !report.print_options_confirmed || loadingPrintPreview}
                            onClick={() => {
                              if (!isComplete || !report.print_options_confirmed) return
                              openFrontDeskPrintPreview(report)
                            }}
                            title={
                              !isComplete
                                ? `Print available after report completion (Current: ${effectiveStatus})`
                                : !report.print_options_confirmed
                                  ? 'Print options are pending Doctor confirmation.'
                                  : 'Open print preview'
                            }
                            className={`inline-flex items-center gap-1.5 justify-center rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                              isComplete && report.print_options_confirmed
                                ? 'text-white bg-[#0b7a53] hover:bg-[#096444] cursor-pointer disabled:opacity-60'
                                : 'text-slate-400 bg-slate-100 cursor-not-allowed opacity-70'
                            }`}
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>
                              {isComplete && !report.print_options_confirmed ? 'Pending Confirmation' : 'Print'}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!(isCompleteChecked || isComplete)}
                            onClick={() => {
                              if (!(isCompleteChecked || isComplete)) return
                              openReport(report, { preview: true })
                            }}
                            title={
                              isCompleteChecked || isComplete
                                ? 'Open report preview to print'
                                : 'Mark Complete in Final Impression to enable printing'
                            }
                            className={`inline-flex items-center gap-1.5 justify-center rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                              isCompleteChecked || isComplete
                                ? 'text-white bg-[#0b7a53] hover:bg-[#096444] cursor-pointer'
                                : 'text-slate-400 bg-slate-100 cursor-not-allowed opacity-70'
                            }`}
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Print</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {!loading && filteredReports.length === 0 && (
                <tr>
                  <td colSpan="7" className="px-4 py-10 text-center text-slate-500">
                    No clinical reports match your search criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-col gap-3 border-t border-slate-200 py-3 sm:flex-row sm:items-center sm:justify-between text-xs text-slate-600">
          <div className="flex items-center gap-3">
            <div>
              Showing <span className="font-bold text-slate-900">{totalItems > 0 ? startIndex + 1 : 0}</span> to{' '}
              <span className="font-bold text-slate-900">{endIndex}</span> of{' '}
              <span className="font-bold text-slate-900">{totalItems}</span> reports
            </div>
            <div className="flex items-center gap-1.5 border-l border-slate-200 pl-3">
              <span className="text-slate-500">Rows:</span>
              <CustomSelect
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value))
                  setCurrentPage(1)
                }}
                minWidth={72}
                className="h-8 w-[68px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </CustomSelect>
            </div>
          </div>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-2xs hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
                title="First Page"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="flex h-8 items-center gap-1 px-2.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-600 shadow-2xs hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
                title="Previous Page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Prev</span>
              </button>

              {getPageNumbers().map((pNum, idx) => {
                if (pNum === '...') {
                  return (
                    <span key={`ell-${idx}`} className="flex h-8 w-7 items-center justify-center text-slate-400 font-bold select-none">
                      …
                    </span>
                  )
                }
                const isActive = pNum === currentPage
                return (
                  <button
                    key={pNum}
                    type="button"
                    onClick={() => setCurrentPage(pNum)}
                    className={`flex h-8 min-w-8 items-center justify-center rounded-lg text-xs font-bold transition px-2 ${
                      isActive
                        ? 'bg-teal-600 text-white shadow-2xs'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {pNum}
                  </button>
                )
              })}

              <button
                type="button"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="flex h-8 items-center gap-1 px-2.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-600 shadow-2xs hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
                title="Next Page"
              >
                <span className="hidden sm:inline">Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(totalPages)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-2xs hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
                title="Last Page"
              >
                <ChevronsRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
    </div>
  )
}
