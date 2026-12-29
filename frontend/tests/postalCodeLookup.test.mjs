import test from 'node:test'
import assert from 'node:assert/strict'
import {
  lookupPostalCode,
  lookupPostalCodesByLocation,
  validatePostalCodeFormat,
} from '../src/utils/postalCodeLookup.js'

test('validatePostalCodeFormat validates 6-digit Indian PIN codes', () => {
  assert.equal(validatePostalCodeFormat('625101', 'India').valid, true)
  assert.equal(validatePostalCodeFormat('62510', 'India').valid, false)
  assert.equal(validatePostalCodeFormat('ABC123', 'India').valid, false)
})

test('lookupPostalCode resolves forward PIN -> State, District, Taluk and handles not_found / error', async () => {
  const originalFetch = globalThis.fetch
  try {
    globalThis.fetch = async (url) => {
      if (String(url).includes('/pincode/625101')) {
        return {
          ok: true,
          json: async () => [{
            Status: 'Success',
            PostOffice: [{ Country: 'India', State: 'Tamil Nadu', District: 'Madurai', Block: 'Melur', Name: 'Kachirayanpatti', DeliveryStatus: 'Delivery' }],
          }],
        }
      }
      if (String(url).includes('/pincode/600042')) {
        return {
          ok: true,
          json: async () => [{
            Status: 'Success',
            PostOffice: [{ Country: 'India', State: 'Tamil Nadu', District: 'Chennai', Block: 'Velachery', Name: 'Velachery', DeliveryStatus: 'Delivery' }],
          }],
        }
      }
      if (String(url).includes('/pincode/999999')) {
        return { ok: true, json: async () => [{ Status: 'Error', PostOffice: null }] }
      }
      throw new Error('Network down')
    }

    const r1 = await lookupPostalCode({ postalCode: '625101', country: 'India' })
    assert.equal(r1.status, 'found')
    assert.equal(r1.data.state, 'Tamil Nadu')
    assert.equal(r1.data.district, 'Madurai')
    assert.equal(r1.data.taluk, 'Melur')

    const r2 = await lookupPostalCode({ postalCode: '600042', country: 'India' })
    assert.equal(r2.status, 'found')
    assert.equal(r2.data.district, 'Chennai')
    assert.equal(r2.data.taluk, 'Velachery')

    const rNotFound = await lookupPostalCode({ postalCode: '999999', country: 'India' })
    assert.equal(rNotFound.status, 'not_found')

    const rErr = await lookupPostalCode({ postalCode: '799999', country: 'India' })
    assert.equal(rErr.status, 'error')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('lookupPostalCodesByLocation handles unique, multiple, and error responses', async () => {
  const originalFetch = globalThis.fetch
  try {
    globalThis.fetch = async (url) => {
      if (String(url).includes('/postoffice/UniqueTaluk')) {
        return {
          ok: true,
          json: async () => [{
            Status: 'Success',
            PostOffice: [
              { State: 'Tamil Nadu', District: 'Madurai', Block: 'UniqueTaluk', Pincode: '625101' },
              { State: 'Tamil Nadu', District: 'Madurai', Block: 'UniqueTaluk', Pincode: '625101' },
            ],
          }],
        }
      }
      if (String(url).includes('/postoffice/MultiTaluk')) {
        return {
          ok: true,
          json: async () => [{
            Status: 'Success',
            PostOffice: [
              { State: 'Tamil Nadu', District: 'Madurai', Block: 'MultiTaluk', Pincode: '625101' },
              { State: 'Tamil Nadu', District: 'Madurai', Block: 'MultiTaluk', Pincode: '625102' },
            ],
          }],
        }
      }
      throw new Error('Network down')
    }

    const u = await lookupPostalCodesByLocation({ state: 'Tamil Nadu', district: 'Madurai', taluk: 'UniqueTaluk' })
    assert.equal(u.status, 'unique')
    assert.equal(u.pincode, '625101')

    const m = await lookupPostalCodesByLocation({ state: 'Tamil Nadu', district: 'Madurai', taluk: 'MultiTaluk' })
    assert.equal(m.status, 'multiple')
    assert.deepEqual(m.pincodes, ['625101', '625102'])

    const e = await lookupPostalCodesByLocation({ state: 'Tamil Nadu', district: 'Madurai', taluk: 'ErrorTaluk' })
    assert.equal(e.status, 'error')
  } finally {
    globalThis.fetch = originalFetch
  }
})
