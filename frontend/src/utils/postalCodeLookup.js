import { lookupPincode, resolveCountryIsoCode } from '../data/locationData'

const POSTAL_CODE_PATTERNS = {
  IN: /^\d{6}$/,
  US: /^\d{5}(?:-\d{4})?$/,
  CA: /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/,
  GB: /^[A-Za-z]{1,2}\d[A-Za-z\d]?\s*\d[A-Za-z]{2}$/,
  AU: /^\d{4}$/,
  CH: /^\d{4}$/,
  AT: /^\d{4}$/,
  BE: /^\d{4}$/,
  DK: /^\d{4}$/,
  NO: /^\d{4}$/,
  NZ: /^\d{4}$/,
  DE: /^\d{5}$/,
  FR: /^\d{5}$/,
  ES: /^\d{5}$/,
  IT: /^\d{5}$/,
  MY: /^\d{5}$/,
  TH: /^\d{5}$/,
  TR: /^\d{5}$/,
  SG: /^\d{6}$/,
  CN: /^\d{6}$/,
  LK: /^\d{5}$/,
  BD: /^\d{4}$/,
  PK: /^\d{5}$/,
  JP: /^\d{3}-?\d{4}$/,
}

const COUNTRIES_WITHOUT_POSTAL_CODES = new Set(['AE'])

const DEFAULT_POSTAL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\s-]{2,9}$/

const LOCATION_ALIASES = {
  tamilnadu: 'tamil nadu',
  orissa: 'odisha',
  pondicherry: 'puducherry',
  uttaranchal: 'uttarakhand',
  bangalore: 'bengaluru',
  'bangalore urban': 'bengaluru',
  'bengaluru urban': 'bengaluru',
  'bangalore rural': 'bengaluru rural',
  mysore: 'mysuru',
  mangalore: 'mangaluru',
  trivandrum: 'thiruvananthapuram',
  cochin: 'kochi',
  calcutta: 'kolkata',
  bombay: 'mumbai',
  madras: 'chennai',
  poona: 'pune',
  'nct of delhi': 'delhi',
  'new delhi': 'delhi',
  usa: 'united states',
  'united states of america': 'united states',
  uk: 'united kingdom',
  uae: 'united arab emirates',
}

const lookupCache = new Map()

export function normalizeLocationName(value) {
  if (!value) return ''
  let normalized = String(value)
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  normalized = normalized
    .replace(/^nct of\s+/i, '')
    .replace(/\s+(district|city|urban|rural)$/i, '')
    .trim()

  return LOCATION_ALIASES[normalized] || normalized
}

export function doLocationsMatch(selected, returned) {
  if (!selected || !returned) return true
  const a = normalizeLocationName(selected)
  const b = normalizeLocationName(returned)
  if (!a || !b) return true
  if (a === b) return true
  return a.includes(b) || b.includes(a)
}

export function findMatchingOption(options, target) {
  if (!Array.isArray(options) || !target) return ''
  const exact = options.find((opt) => opt.toLowerCase() === String(target).trim().toLowerCase())
  if (exact) return exact
  return options.find((opt) => doLocationsMatch(opt, target)) || ''
}

export function validatePostalCodeFormat(postalCode, country) {
  const normalized = String(postalCode || '').trim()
  const isoCode = resolveCountryIsoCode(country)

  if (!normalized) {
    return { valid: false, normalized: '', isoCode, supported: true }
  }

  if (isoCode && COUNTRIES_WITHOUT_POSTAL_CODES.has(isoCode)) {
    return { valid: false, normalized, isoCode, supported: false }
  }

  const pattern = (isoCode && POSTAL_CODE_PATTERNS[isoCode]) || DEFAULT_POSTAL_PATTERN
  return {
    valid: pattern.test(normalized),
    normalized,
    isoCode,
    supported: true,
  }
}

function formatZippopotamKey(isoCode, normalized) {
  if (isoCode === 'US') {
    return normalized.slice(0, 5)
  }
  if (isoCode === 'CA') {
    return normalized.replace(/\s+/g, '').slice(0, 3).toUpperCase()
  }
  if (isoCode === 'GB') {
    const compact = normalized.replace(/\s+/g, '').toUpperCase()
    return compact.length > 3 ? compact.slice(0, -3) : compact
  }
  return normalized
}

async function fetchIndiaPostPincode(pincode, signal) {
  const res = await fetch(`https://api.postalpincode.in/pincode/${encodeURIComponent(pincode)}`, {
    signal,
  })
  if (!res.ok) {
    throw new Error(`India Post API error: ${res.status}`)
  }
  const json = await res.json()
  const entry = Array.isArray(json) ? json[0] : null
  if (!entry || entry.Status !== 'Success' || !Array.isArray(entry.PostOffice) || entry.PostOffice.length === 0) {
    return { status: 'not_found', data: null }
  }

  const postOffice =
    entry.PostOffice.find((po) => po.DeliveryStatus === 'Delivery') || entry.PostOffice[0]
  const rawBlock = postOffice.Block && postOffice.Block !== 'NA' ? postOffice.Block : ''
  const rawTaluk = postOffice.Taluk && postOffice.Taluk !== 'NA' ? postOffice.Taluk : ''
  const taluk = rawBlock || rawTaluk || postOffice.Division || ''

  return {
    status: 'found',
    data: {
      country: postOffice.Country || 'India',
      countryCode: 'IN',
      state: postOffice.State || '',
      district: postOffice.District || '',
      taluk,
      area: postOffice.Name || '',
    },
  }
}

async function fetchZippopotamPostalCode(isoCode, normalized, countryName, signal) {
  const key = formatZippopotamKey(isoCode, normalized)
  const res = await fetch(
    `https://api.zippopotam.us/${encodeURIComponent(isoCode.toLowerCase())}/${encodeURIComponent(key)}`,
    { signal },
  )
  if (res.status === 404) {
    return { status: 'not_found', data: null }
  }
  if (!res.ok) {
    throw new Error(`Zippopotam API error: ${res.status}`)
  }
  const json = await res.json()
  const place = Array.isArray(json?.places) ? json.places[0] : null
  if (!place) {
    return { status: 'not_found', data: null }
  }

  return {
    status: 'found',
    data: {
      country: json.country || countryName,
      countryCode: json['country abbreviation'] || isoCode,
      state: place.state || '',
      district: place['place name'] || '',
      taluk: '',
      area: place['place name'] || '',
    },
  }
}

export async function lookupPostalCode({ postalCode, country, signal }) {
  const check = validatePostalCodeFormat(postalCode, country)
  if (!check.supported || !check.valid || !check.isoCode) {
    return { status: 'invalid_format', data: null }
  }

  const cacheKey = `${check.isoCode}:${check.normalized.toUpperCase()}`
  if (lookupCache.has(cacheKey)) {
    return lookupCache.get(cacheKey)
  }

  let result = null

  if (check.isoCode === 'IN') {
    try {
      result = await fetchIndiaPostPincode(check.normalized, signal)
    } catch (err) {
      if (err?.name === 'AbortError') throw err
      try {
        result = await fetchZippopotamPostalCode('IN', check.normalized, country, signal)
      } catch (fallbackErr) {
        if (fallbackErr?.name === 'AbortError') throw fallbackErr
        const localInfo = lookupPincode(check.normalized)
        if (localInfo) {
          result = {
            status: 'found',
            data: {
              country: 'India',
              countryCode: 'IN',
              state: '',
              district: localInfo.district || '',
              taluk: localInfo.taluk || '',
              area: localInfo.post || '',
            },
          }
        } else {
          return { status: 'error', data: null }
        }
      }
    }
  } else {
    try {
      result = await fetchZippopotamPostalCode(check.isoCode, check.normalized, country, signal)
    } catch (err) {
      if (err?.name === 'AbortError') throw err
      return { status: 'error', data: null }
    }
  }

  if (result && (result.status === 'found' || result.status === 'not_found')) {
    lookupCache.set(cacheKey, result)
  }
  return result || { status: 'not_found', data: null }
}

export function validatePostalMatch({ selectedCountry, selectedState, selectedDistrict, lookupData }) {
  if (!lookupData) return { matched: false, reason: 'missing', expectedValue: '' }

  const selectedIso = resolveCountryIsoCode(selectedCountry)
  if (
    selectedCountry &&
    lookupData.countryCode &&
    selectedIso &&
    selectedIso.toUpperCase() !== String(lookupData.countryCode).toUpperCase()
  ) {
    return {
      matched: false,
      reason: 'country',
      expectedValue: lookupData.country || lookupData.countryCode,
    }
  }

  if (selectedState && lookupData.state && !doLocationsMatch(selectedState, lookupData.state)) {
    return {
      matched: false,
      reason: 'state',
      expectedValue: lookupData.state,
    }
  }

  if (
    selectedDistrict &&
    lookupData.district &&
    !doLocationsMatch(selectedDistrict, lookupData.district)
  ) {
    return {
      matched: false,
      reason: 'district',
      expectedValue: lookupData.district,
    }
  }

  return { matched: true }
}
