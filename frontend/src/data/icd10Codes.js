// Pure helpers for ICD-10-CM and WHO ICD-11 MMS entries.
// Master datasets are served dynamically from the backend database
// (/api/icd10/search and /api/icd11/search) and are never bundled in the frontend.

const ICD10_CODE_RE = /^[A-Z][0-9A-Z]{2}(?:\.[0-9A-Z]{1,4})?$/i;
const ICD11_CODE_RE = /^[0-9A-Z]{4}(?:\.[0-9A-Z]{1,4})?(?:[&/][0-9A-Z.]+)*$/i;
const CODE_LINE_RE = /^([0-9A-Z][0-9A-Z]{2,3}(?:\.[0-9A-Z]{1,4})?)\s*[-–:]\s*(.+)$/i;

function normalizeCodingSystem(raw, code = '') {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'ICD-11-MMS' || s === 'ICD-11 MMS' || s === 'ICD-11' || s === 'ICD11') {
    return 'ICD-11-MMS';
  }
  if (s === 'ICD-10-CM' || s === 'ICD-10' || s === 'ICD10') {
    return 'ICD-10-CM';
  }
  if (code && ICD11_CODE_RE.test(code) && !ICD10_CODE_RE.test(code)) {
    return 'ICD-11-MMS';
  }
  return 'ICD-10-CM';
}

export function isValidIcdCode(code, system = 'ICD-10-CM') {
  const c = String(code || '').trim();
  if (!c) return false;
  return normalizeCodingSystem(system, c) === 'ICD-11-MMS'
    ? ICD11_CODE_RE.test(c)
    : ICD10_CODE_RE.test(c);
}

export function normalizeIcdEntries(value) {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item && (item.code || item.description || item.short_description || item.title))
      .map((item) => {
        const code = String(item.code || '').trim().toUpperCase();
        const shortDesc = String(item.short_description || item.description || item.title || '').trim();
        const longDesc = String(item.long_description || item.coding_note || shortDesc).trim();
        const rawSource = String(item.source_type || '').trim().toLowerCase();
        const sourceType = rawSource === 'custom' || !code ? 'custom' : 'master';
        const codingSystem = normalizeCodingSystem(item.coding_system, code);
        return {
          code,
          description: shortDesc,
          short_description: shortDesc,
          long_description: longDesc,
          fiscal_year: item.fiscal_year || item.release_id ? String(item.fiscal_year || item.release_id).trim().toUpperCase() : undefined,
          is_billable: typeof item.is_billable === 'boolean' ? item.is_billable : item.is_billable == null ? (typeof item.is_leaf === 'boolean' ? item.is_leaf : undefined) : Boolean(item.is_billable),
          browser_url: item.browser_url ? String(item.browser_url).trim() : undefined,
          coding_system: codingSystem,
          source_type: sourceType,
        };
      });
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const match = line.match(CODE_LINE_RE);
        if (match) {
          const code = match[1].toUpperCase();
          const desc = match[2].trim();
          return {
            code,
            description: desc,
            short_description: desc,
            long_description: desc,
            coding_system: normalizeCodingSystem('', code),
            source_type: 'master',
          };
        }
        return {
          code: '',
          description: line,
          short_description: line,
          long_description: line,
          coding_system: 'ICD-10-CM',
          source_type: 'custom',
        };
      });
  }
  return [];
}

export function formatIcdEntriesText(entries) {
  return normalizeIcdEntries(entries)
    .map((item) => (item.code ? `${item.code} - ${item.description}` : item.description))
    .filter(Boolean)
    .join('\n');
}

export function appendUniqueIcdEntry(entries, candidate) {
  const list = normalizeIcdEntries(entries);
  if (!candidate) return list;
  const code = String(candidate.code || '').trim().toUpperCase();
  const codingSystem = normalizeCodingSystem(candidate.coding_system, code);
  const isCustom = String(candidate.source_type || '').trim().toLowerCase() === 'custom' || !code;
  if (
    !isCustom &&
    list.some(
      (entry) =>
        entry.source_type === 'master' &&
        entry.coding_system === codingSystem &&
        entry.code.toUpperCase() === code
    )
  ) {
    return list;
  }
  const shortDesc = String(candidate.short_description || candidate.description || candidate.title || '').trim();
  const longDesc = String(candidate.long_description || candidate.coding_note || shortDesc).trim();
  return [
    ...list,
    {
      code,
      description: shortDesc,
      short_description: shortDesc,
      long_description: longDesc,
      fiscal_year: candidate.fiscal_year || candidate.release_id ? String(candidate.fiscal_year || candidate.release_id).trim().toUpperCase() : undefined,
      is_billable: typeof candidate.is_billable === 'boolean' ? candidate.is_billable : candidate.is_billable == null ? (typeof candidate.is_leaf === 'boolean' ? candidate.is_leaf : undefined) : Boolean(candidate.is_billable),
      browser_url: candidate.browser_url ? String(candidate.browser_url).trim() : undefined,
      coding_system: codingSystem,
      source_type: isCustom ? 'custom' : 'master',
    },
  ];
}
