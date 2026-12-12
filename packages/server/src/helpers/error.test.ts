import { describe, expect, it, vi } from 'vitest'
import { SolvaPayError } from '@solvapay/core'
import { handleRouteError } from './error'

describe('handleRouteError', () => {
  it('returns 500 for a plain Error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = handleRouteError(new Error('boom'), 'Get something')
    expect(result.status).toBe(500)
    expect(result.error).toBe('Get something failed')
    expect(result.details).toBe('boom')
  })

  it('preserves status when SolvaPayError carries an upstream HTTP status', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const err = new SolvaPayError('Get merchant failed (404): not found', {
      status: 404,
    })
    const result = handleRouteError(err, 'Get merchant')
    expect(result.status).toBe(404)
    expect(result.error).toBe('Get merchant failed (404): not found')
    expect(result.details).toBe('Get merchant failed (404): not found')
  })

  it('returns 400 for a SolvaPayError the SDK refused as an invalid argument', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const err = new SolvaPayError('A path parameter cannot contain ".." as a path step', {
      code: 'invalid_argument',
    })
    const result = handleRouteError(err, 'Process payment')
    expect(result.status).toBe(400)
    expect(result.error).toBe('A path parameter cannot contain ".." as a path step')
  })

  it('keeps an upstream status over the invalid-argument default', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const err = new SolvaPayError('Bad request (422)', { status: 422, code: 'invalid_argument' })
    expect(handleRouteError(err, 'Process payment').status).toBe(422)
  })

  it('defaults to 500 for a SolvaPayError without a status', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const err = new SolvaPayError('Missing apiKey')
    const result = handleRouteError(err, 'Create client')
    expect(result.status).toBe(500)
  })
})
