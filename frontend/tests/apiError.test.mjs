import test from 'node:test'
import assert from 'node:assert/strict'
import { formatApiError } from '../src/utils/apiError.js'

test('formatApiError converts FastAPI 422 {type, loc, msg, input} arrays and objects into strings', () => {
  const err422Array = {
    response: {
      data: {
        detail: [
          {
            type: 'int_parsing',
            loc: ['path', 'scan_id'],
            msg: 'Input should be a valid integer, unable to parse string as an integer',
            input: 'visit-12',
          },
        ],
      },
    },
  }
  const result = formatApiError(err422Array)
  assert.equal(typeof result, 'string')
  assert.equal(result, 'scan_id: Input should be a valid integer, unable to parse string as an integer')

  const singleObj = {
    type: 'value_error',
    loc: ['body', 'status'],
    msg: 'Invalid scan status',
    input: 'bad',
  }
  assert.equal(formatApiError(singleObj), 'status: Invalid scan status')
})

test('formatApiError handles strings, null/undefined, nested error objects, and fallbacks safely', () => {
  assert.equal(formatApiError('Simple error'), 'Simple error')
  assert.equal(formatApiError({ response: { data: { detail: 'Already exists' } } }), 'Already exists')
  assert.equal(formatApiError({ response: { data: { message: 'Server busy' } } }), 'Server busy')
  assert.equal(formatApiError(null, 'Fallback'), 'Fallback')
  assert.equal(formatApiError({}, 'Fallback'), 'Fallback')
  assert.equal(typeof formatApiError({ foo: 'bar' }, 'Fallback'), 'string')
})
