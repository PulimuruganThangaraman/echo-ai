/**
 * Extracts a safe, human-readable string from Axios errors, FastAPI/Pydantic
 * validation error arrays ({ type, loc, msg, input }), or arbitrary error values.
 * Never returns a raw object or array so it is always safe to render in JSX.
 */
export function formatApiError(error, fallback = 'An unexpected error occurred. Please try again.') {
  if (error === null || error === undefined) return fallback
  if (typeof error === 'string') return error.trim() || fallback

  // Unwrap Axios-style error response payloads first
  const payload = error?.response?.data ?? error

  if (typeof payload === 'string') return payload.trim() || fallback

  const detail = payload?.detail ?? payload?.errors ?? payload?.error ?? payload?.message

  if (typeof detail === 'string') return detail.trim() || fallback

  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => extractValidationItemMessage(item))
      .filter(Boolean)
    if (messages.length > 0) return messages.join('; ')
    return fallback
  }

  if (detail && typeof detail === 'object') {
    const msg = extractValidationItemMessage(detail)
    if (msg) return msg
    return fallback
  }

  if (Array.isArray(payload)) {
    const messages = payload
      .map((item) => extractValidationItemMessage(item))
      .filter(Boolean)
    if (messages.length > 0) return messages.join('; ')
    return fallback
  }

  if (payload && typeof payload === 'object') {
    const direct = extractValidationItemMessage(payload)
    if (direct) return direct
  }

  if (typeof error?.message === 'string' && error.message.trim()) {
    return error.message.trim()
  }

  return fallback
}

function extractValidationItemMessage(item) {
  if (item === null || item === undefined) return ''
  if (typeof item === 'string') return item.trim()
  if (typeof item !== 'object') return String(item)

  const rawMsg = item.msg ?? item.message ?? item.detail ?? item.error
  if (typeof rawMsg !== 'string' || !rawMsg.trim()) return ''

  const cleanMsg = rawMsg.trim()
  if (Array.isArray(item.loc) && item.loc.length > 0) {
    const field = item.loc
      .filter((part) => part !== 'body' && part !== 'query' && part !== 'path')
      .join('.')
    if (field) {
      return `${field}: ${cleanMsg}`
    }
  }
  return cleanMsg
}
