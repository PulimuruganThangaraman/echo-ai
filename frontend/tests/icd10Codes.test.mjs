import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendUniqueIcdEntry,
  formatIcdEntriesText,
  isValidIcdCode,
  normalizeIcdEntries,
} from '../src/data/icd10Codes.js';

test('normalizeIcdEntries handles legacy newline strings and structured arrays', () => {
  const fromText = normalizeIcdEntries('Q21.0 - Ventricular septal defect\nCustom follow-up note');
  assert.equal(fromText.length, 2);
  assert.equal(fromText[0].code, 'Q21.0');
  assert.equal(fromText[0].source_type, 'master');
  assert.equal(fromText[1].code, '');
  assert.equal(fromText[1].source_type, 'custom');
  assert.equal(fromText[1].description, 'Custom follow-up note');

  const fromArray = normalizeIcdEntries([
    { code: 'i42.0', short_description: 'Dilated cardiomyopathy', fiscal_year: 'FY2026', is_billable: 1 },
  ]);
  assert.equal(fromArray[0].code, 'I42.0');
  assert.equal(fromArray[0].fiscal_year, 'FY2026');
  assert.equal(fromArray[0].is_billable, true);
  assert.equal(fromArray[0].source_type, 'master');
});

test('appendUniqueIcdEntry prevents duplicate master codes and preserves custom comments', () => {
  let entries = [];
  entries = appendUniqueIcdEntry(entries, {
    code: 'Q21.0',
    short_description: 'Ventricular septal defect',
    long_description: 'Ventricular septal defect',
    fiscal_year: 'FY2027',
    is_billable: true,
    source_type: 'master',
  });
  entries = appendUniqueIcdEntry(entries, {
    code: 'q21.0',
    short_description: 'Duplicate VSD',
    source_type: 'master',
  });
  assert.equal(entries.length, 1);

  entries = appendUniqueIcdEntry(entries, {
    code: '',
    description: 'Free-text clinical remark 1',
    source_type: 'custom',
  });
  entries = appendUniqueIcdEntry(entries, {
    code: '',
    description: 'Free-text clinical remark 2',
    source_type: 'custom',
  });
  assert.equal(entries.length, 3);
  assert.equal(entries[1].source_type, 'custom');
  assert.equal(entries[2].source_type, 'custom');
});

test('formatIcdEntriesText formats master and custom entries cleanly', () => {
  const formatted = formatIcdEntriesText([
    { code: 'Q21.0', description: 'Ventricular septal defect', source_type: 'master' },
    { code: '', description: 'Custom comment', source_type: 'custom' },
  ]);
  assert.equal(formatted, 'Q21.0 - Ventricular septal defect\nCustom comment');
});

test('supports WHO ICD-11 MMS 4-char alphanumeric codes alongside ICD-10-CM', () => {
  assert.equal(isValidIcdCode('Q21.0', 'ICD-10-CM'), true);
  assert.equal(isValidIcdCode('LA88.41', 'ICD-11-MMS'), true);
  assert.equal(isValidIcdCode('1A00', 'ICD-11-MMS'), true);

  let entries = [];
  entries = appendUniqueIcdEntry(entries, {
    code: 'Q21.0',
    short_description: 'Ventricular septal defect',
    coding_system: 'ICD-10-CM',
    source_type: 'master',
  });
  entries = appendUniqueIcdEntry(entries, {
    code: 'LA88.41',
    title: 'Perimembranous central ventricular septal defect',
    release_id: 'MMS-2026-01',
    is_leaf: true,
    browser_url: 'https://icd.who.int/browse/latestrelease/mms/en#123',
    coding_system: 'ICD-11-MMS',
    source_type: 'master',
  });
  entries = appendUniqueIcdEntry(entries, {
    code: 'la88.41',
    title: 'Duplicate ICD-11',
    coding_system: 'ICD-11-MMS',
    source_type: 'master',
  });
  assert.equal(entries.length, 2);
  assert.equal(entries[0].coding_system, 'ICD-10-CM');
  assert.equal(entries[1].coding_system, 'ICD-11-MMS');
  assert.equal(entries[1].fiscal_year, 'MMS-2026-01');
  assert.equal(entries[1].is_billable, true);
});
