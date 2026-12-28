import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { workspaceService } from '../api/workspaceService'
import { Field } from './WorkspaceUI'

const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']
const MAX_FILE_SIZE_BYTES = 1024 * 1024 * 1024 // 1 GB (1024 MB)

// Extensible image source registry: prioritized to local computer uploads;
// future cloud storage or echocardiography machine adapters can register here.
export const REPORT_IMAGE_SOURCES = [
  { id: 'local', label: 'Local Computer Upload', enabled: true },
]

function formatFileSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

function validateImageFile(file) {
  const name = String(file?.name || '').toLowerCase()
  const ext = name.includes('.') ? `.${name.split('.').pop()}` : ''
  const mime = String(file?.type || '').toLowerCase()
  const extOk = ALLOWED_EXTENSIONS.includes(ext)
  const mimeOk = !mime || mime.startsWith('image/')
  if (!extOk || !mimeOk) {
    return `"${file.name}" is not a supported image format. Allowed: JPG, JPEG, PNG, WEBP, BMP, GIF.`
  }
  if (!file.size) {
    return `"${file.name}" is empty.`
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `"${file.name}" exceeds the 1 GB (1024 MB) maximum file size.`
  }
  return null
}

export function getReportImageKey(img) {
  return String(img?.id || img?.url || img?.data_url || img?.name || '')
}

export default function ReportImagesTab({
  patientId,
  visitId,
  images = [],
  setImages,
  selectedImageIds,
  onSelectedImageIdsChange,
  currentUser,
  loading = false,
  // Pass view options to collect a view, description and comments per image (saved with the report).
  viewOptions = null,
  imageMeta = {},
  onImageMetaChange,
  readOnly = false,
}) {
  const fileInputRef = useRef(null)
  const selectAllRef = useRef(null)
  const uploadingRef = useRef(false)
  const [isUploading, setIsUploading] = useState(false)
  const [pendingUploads, setPendingUploads] = useState([])
  const [uploadErrors, setUploadErrors] = useState([])
  const [previewImage, setPreviewImage] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const [isDragging, setIsDragging] = useState(false)

  const allImageKeys = useMemo(
    () => images.map((img) => getReportImageKey(img)).filter(Boolean),
    [images]
  )

  const selectedSet = useMemo(() => {
    if (selectedImageIds === undefined || selectedImageIds === null) {
      return new Set(allImageKeys)
    }
    return new Set(selectedImageIds.map(String))
  }, [selectedImageIds, allImageKeys])

  const selectedCount = useMemo(
    () => allImageKeys.filter((k) => selectedSet.has(k)).length,
    [allImageKeys, selectedSet]
  )
  const allSelected = allImageKeys.length > 0 && selectedCount === allImageKeys.length
  const someSelected = selectedCount > 0 && selectedCount < allImageKeys.length

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected
    }
  }, [someSelected])

  const handleToggleSelectAll = (checked) => {
    if (readOnly || !onSelectedImageIdsChange) return
    onSelectedImageIdsChange(checked ? allImageKeys : [])
  }

  const handleToggleImage = (img) => {
    if (readOnly || !onSelectedImageIdsChange) return
    const key = getReportImageKey(img)
    if (!key) return
    const next = new Set(selectedSet)
    if (next.has(key)) {
      next.delete(key)
    } else {
      next.add(key)
    }
    onSelectedImageIdsChange(allImageKeys.filter((k) => next.has(k)))
  }

  const handleFiles = async (fileList) => {
    if (readOnly || uploadingRef.current) return
    const files = Array.from(fileList || [])
    if (files.length === 0) return

    if (!patientId) {
      setUploadErrors(['Please select a patient before uploading images.'])
      return
    }

    const errors = []
    const validFiles = []
    for (const file of files) {
      const err = validateImageFile(file)
      if (err) {
        errors.push(err)
      } else {
        validFiles.push(file)
      }
    }
    setUploadErrors(errors)
    if (validFiles.length === 0) return

    uploadingRef.current = true
    setIsUploading(true)
    try {
      for (const file of validFiles) {
        const tempId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        setPendingUploads((prev) => [
          ...prev,
          { id: tempId, name: file.name, size: file.size, progress: 0, status: 'Uploading' },
        ])

        const formData = new FormData()
        formData.append('file', file)
        formData.append('patient_id', String(patientId || ''))
        formData.append('visit_id', String(visitId || ''))
        formData.append('source_type', 'local')

        try {
          const res = await workspaceService.uploadReportImage(formData, currentUser, (evt) => {
            if (evt.total) {
              const pct = Math.round((evt.loaded * 100) / evt.total)
              setPendingUploads((prev) =>
                prev.map((item) => (item.id === tempId ? { ...item, progress: pct } : item))
              )
            }
          })
          const saved = res?.data
          setPendingUploads((prev) => prev.filter((item) => item.id !== tempId))
          if (saved) {
            setImages((prev) => [...prev, saved])
            if (onSelectedImageIdsChange) {
              const savedKey = getReportImageKey(saved)
              if (savedKey) {
                const base = selectedImageIds === undefined || selectedImageIds === null
                  ? allImageKeys
                  : selectedImageIds.map(String)
                onSelectedImageIdsChange(Array.from(new Set([...base, savedKey])))
              }
            }
          }
        } catch (err) {
          const detail = err?.response?.data?.detail || err?.message || `Failed to upload "${file.name}".`
          setPendingUploads((prev) => prev.filter((item) => item.id !== tempId))
          setUploadErrors((prev) => [...prev, detail])
        }
      }
    } finally {
      uploadingRef.current = false
      setIsUploading(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const handleRemoveImage = async (img) => {
    if (readOnly || !img?.id) return
    setDeletingId(img.id)
    try {
      await workspaceService.deleteReportImage(img.id, currentUser)
      setImages((prev) => prev.filter((item) => item.id !== img.id))
      if (onSelectedImageIdsChange && Array.isArray(selectedImageIds)) {
        const deletedKey = getReportImageKey(img)
        onSelectedImageIdsChange(selectedImageIds.filter((id) => String(id) !== deletedKey))
      }
      onImageMetaChange?.((prev) => {
        const { [getReportImageKey(img)]: _removed, ...rest } = prev
        return rest
      })
      if (previewImage?.id === img.id) {
        setPreviewImage(null)
      }
    } catch (err) {
      setUploadErrors((prev) => [
        ...prev,
        err?.response?.data?.detail || err?.message || `Unable to remove "${img.name}".`,
      ])
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-teal-600" />
              <span>Study Images</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload echocardiography images from your local computer for this patient visit. Supported: JPG, JPEG, PNG, WEBP, BMP, GIF (max 1 GB / 1024 MB each).
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={!patientId || isUploading || readOnly}
            className="primary-button inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Upload className="h-4 w-4" />
            <span>{isUploading ? 'Uploading…' : 'Upload Images'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/jpg,image/png,image/webp,image/bmp,image/gif"
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>

        {/* Drag & Drop Upload Zone */}
        {!readOnly && (
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setIsDragging(true)
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setIsDragging(false)
            handleFiles(e.dataTransfer.files)
          }}
          className={`mt-4 rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
            isDragging
              ? 'border-teal-500 bg-teal-50/50'
              : 'border-slate-200 bg-slate-50/50 hover:border-teal-300'
          }`}
        >
          <Upload className="mx-auto h-6 w-6 text-teal-600 mb-2" />
          <p className="text-xs font-medium text-slate-700">
            Drag and drop medical images here, or{' '}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              browse from computer
            </button>
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Source: Local Computer Storage · Multiple images supported per visit
          </p>
        </div>
        )}

        {/* Validation / Upload Errors */}
        {uploadErrors.length > 0 && (
          <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 space-y-1">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-red-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Upload notice</span>
              </div>
              <button
                type="button"
                onClick={() => setUploadErrors([])}
                className="text-red-600 hover:text-red-800 cursor-pointer"
                aria-label="Dismiss upload errors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {uploadErrors.map((msg, idx) => (
              <p key={idx} className="text-xs text-red-700">
                {msg}
              </p>
            ))}
          </div>
        )}

        {/* Active Uploads Progress */}
        {pendingUploads.length > 0 && (
          <div className="mt-4 space-y-2">
            {pendingUploads.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50/40 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600 shrink-0" />
                  <span className="font-medium text-slate-800 truncate">{item.name}</span>
                  <span className="text-slate-500 shrink-0">({formatFileSize(item.size)})</span>
                </div>
                <span className="font-semibold text-teal-700 shrink-0">
                  Uploading {item.progress}%
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Select All Bar (below drag-and-drop upload zone) */}
        {!loading && images.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allSelected}
                onChange={(e) => handleToggleSelectAll(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-teal-600 cursor-pointer"
              />
              <span>Select All</span>
            </label>
            <span className="text-[11px] font-medium text-slate-500">
              {selectedCount} of {images.length} selected for report
            </span>
          </div>
        )}

        {/* Uploaded Images Grid */}
        <div className="mt-5">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-xs text-slate-500 gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
              <span>Loading study images…</span>
            </div>
          ) : images.length === 0 ? (
            <div className="rounded-lg border border-slate-100 bg-slate-50/50 py-8 text-center text-xs text-slate-500">
              No images uploaded for this visit yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {images.map((img) => {
                const imgSrc = img.url || img.data_url || ''
                const imgKey = getReportImageKey(img)
                const isSelected = selectedSet.has(imgKey)
                return (
                  <div
                    key={img.id || img.url}
                    className={`rounded-xl border bg-white overflow-hidden shadow-2xs flex flex-col transition ${
                      isSelected ? 'border-teal-400 ring-1 ring-teal-400/30' : 'border-slate-200'
                    }`}
                  >
                    <div
                      onClick={() => setPreviewImage(img)}
                      className="relative h-44 bg-slate-950/95 flex items-center justify-center cursor-pointer group overflow-hidden"
                    >
                      <img
                        src={imgSrc}
                        alt={img.name || 'Study image'}
                        className="max-h-full max-w-full object-contain transition-transform duration-150 group-hover:scale-[1.02]"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-slate-900/35 opacity-0 group-hover:opacity-100 transition-opacity text-white text-xs font-semibold gap-1.5">
                        <Eye className="h-4 w-4" />
                        <span>View Full Size</span>
                      </span>
                    </div>

                    <div className="p-3 flex items-start justify-between gap-2 border-t border-slate-100">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate" title={img.name}>
                          {img.name || 'Untitled Image'}
                        </p>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                          <span>{formatFileSize(img.size)}</span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            {img.status || 'Uploaded'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <label
                          title={readOnly ? 'Read-only (finalized report)' : isSelected ? 'Deselect from report' : 'Select for report'}
                          className={`inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 ${readOnly ? 'opacity-60 cursor-not-allowed' : 'hover:bg-slate-50 cursor-pointer'}`}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={readOnly}
                            onChange={() => handleToggleImage(img)}
                            aria-label={`Select ${img.name || 'image'} for report`}
                            className="h-3.5 w-3.5 rounded border-slate-300 accent-teal-600 cursor-pointer disabled:cursor-not-allowed"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setPreviewImage(img)}
                          title="Preview image"
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-teal-700 transition cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(img)}
                          disabled={deletingId === img.id || readOnly}
                          title={readOnly ? 'Read-only (finalized report)' : 'Remove image'}
                          className="rounded-lg border border-red-200 bg-red-50/50 p-1.5 text-red-600 hover:bg-red-100 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {deletingId === img.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    {viewOptions && (
                      <div className="space-y-2 border-t border-slate-100 p-3">
                        <fieldset disabled={readOnly} className="contents">
                        {[
                          { name: 'view', label: 'Image View', type: 'select', options: viewOptions, addable: true, optionField: 'imageView' },
                          { name: 'description', label: 'Image Description' },
                          { name: 'comments', label: 'Image Comments' },
                        ].map(({ name, ...field }) => (
                          <Field
                            key={name}
                            {...field}
                            value={imageMeta?.[imgKey]?.[name]}
                            onChange={(value) => {
                              if (readOnly) return
                              onImageMetaChange((prev) => ({ ...prev, [imgKey]: { ...prev[imgKey], [name]: value } }))
                            }}
                          />
                        ))}
                        </fieldset>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Full-size Image Preview Modal */}
      {previewImage &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
            onClick={() => setPreviewImage(null)}
          >
            <div
              className="relative max-w-4xl w-full rounded-2xl bg-white shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {previewImage.name}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {formatFileSize(previewImage.size)} · {previewImage.type || 'Image'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewImage(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                  aria-label="Close image preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="bg-slate-950 flex items-center justify-center p-4 max-h-[75vh]">
                <img
                  src={previewImage.url || previewImage.data_url || ''}
                  alt={previewImage.name || 'Study image'}
                  className="max-h-[68vh] max-w-full object-contain"
                />
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
