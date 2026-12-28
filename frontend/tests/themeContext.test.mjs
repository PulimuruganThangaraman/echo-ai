import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BRAND_CATEGORIES,
  BRAND_THEMES,
  DEFAULT_APPEARANCE,
  resolveEffectiveMode,
} from '../src/utils/themePalettes.js'

test('BRAND_THEMES contains 35 unique colors across 5 categories (7 each)', () => {
  assert.equal(BRAND_THEMES.length, 35)
  assert.deepEqual(BRAND_CATEGORIES, ['All', 'Healthcare', 'Corporate', 'Natural', 'Warm', 'Premium'])

  const ids = new Set(BRAND_THEMES.map((t) => t.id))
  const names = new Set(BRAND_THEMES.map((t) => t.name))
  const primaries = new Set(BRAND_THEMES.map((t) => t.primary.toLowerCase()))
  assert.equal(ids.size, 35)
  assert.equal(names.size, 35)
  assert.equal(primaries.size, 35)

  for (const cat of BRAND_CATEGORIES.filter((c) => c !== 'All')) {
    const count = BRAND_THEMES.filter((t) => t.category === cat).length
    assert.equal(count, 7, `Expected 7 themes in ${cat}, got ${count}`)
  }

  assert.equal(DEFAULT_APPEARANCE.mode, 'light')
  assert.equal(DEFAULT_APPEARANCE.brand, 'echoai-green')
})

test('resolveEffectiveMode handles light, dark, and system', () => {
  assert.equal(resolveEffectiveMode('light'), 'light')
  assert.equal(resolveEffectiveMode('dark'), 'dark')
  assert.equal(resolveEffectiveMode('system'), 'light')
})
