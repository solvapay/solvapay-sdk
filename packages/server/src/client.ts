/**
 * SolvaPay Server SDK - API Client
 *
 * This module provides the API client implementation for communicating with
 * the SolvaPay backend. The client handles all HTTP requests for paywall
 * protection, usage tracking, and resource management.
 */

import { SolvaPayError } from '@solvapay/core'
import type { PurchaseInfo, SolvaPayClient } from './types'

const API_ERROR_BODY_MAX = 240

function apiDebugLog(...args: unknown[]): void {
  if (process.env.SOLVAPAY_DEBUG === 'true') {
    // eslint-disable-next-line no-console
    console.log(...args)
  }
}

function isNonJsonResponseBody(body: string, contentType: string | null): boolean {
  const ct = contentType?.split(';')[0]?.trim().toLowerCase() ?? ''
  if (ct.includes('json')) return false
  const trimmed = body.trimStart()
  if (trimmed.startsWith('<')) return true
  if (ct && !ct.includes('json')) return true
  return false
}

/**
 * The stable code of an API failure, as every SolvaPay SDK reports it: the
 * API's own `code` when its JSON body carries a non-empty one, `http_<status>`
 * when it does not, and `non_json_response` when the body is not JSON.
 */
function apiErrorCode(body: string, status: number): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return 'non_json_response'
  }
  const code =
    parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as { code?: unknown }).code
      : undefined
  return typeof code === 'string' && code ? code : `http_${status}`
}

/** What a failed response says: its detail for the message, its status and its code. */
async function readApiError(
  res: Response,
): Promise<{ detail: string; status: number; code: string }> {
  const body = await res.text()
  const contentType = res.headers.get('content-type')
  const nonJson = isNonJsonResponseBody(body, contentType)
  const snippet = body.length > API_ERROR_BODY_MAX ? `${body.slice(0, API_ERROR_BODY_MAX)}…` : body
  const detail = nonJson
    ? `non-JSON response (${contentType ?? 'unknown content-type'}) — the API may not have been reached. Body: ${snippet}`
    : snippet
  apiDebugLog(`❌ API Error: ${res.status} - ${detail}`)
  return { detail, status: res.status, code: apiErrorCode(body, res.status) }
}

async function throwApiError(operation: string, res: Response): Promise<never> {
  const { detail, status, code } = await readApiError(res)
  throw new SolvaPayError(`${operation} failed (${status}): ${detail}`, { status, code })
}

/**
 * The purchase in a cancel or reactivate answer (`{ purchase, success }`, or the
 * purchase itself). Fails loudly on a body that is not a JSON object.
 */
async function readPurchaseResponse(res: Response, endpoint: string): Promise<PurchaseInfo> {
  const responseText = await res.text()

  let responseData
  try {
    responseData = JSON.parse(responseText)
  } catch (parseError) {
    apiDebugLog(`❌ Failed to parse response as JSON: ${parseError}`)
    throw new SolvaPayError(
      `Invalid JSON response from ${endpoint} endpoint: ${responseText.substring(0, 200)}`,
      { status: res.status, code: 'non_json_response' },
    )
  }

  if (!responseData || typeof responseData !== 'object') {
    apiDebugLog(`❌ Invalid response structure: ${JSON.stringify(responseData)}`)
    throw new SolvaPayError(`Invalid response structure from ${endpoint} endpoint`, {
      code: 'invalid_response',
    })
  }

  // Backend returns nested structure: { purchase: {...}, message: "..." }
  let result
  if (responseData.purchase && typeof responseData.purchase === 'object') {
    result = responseData.purchase
  } else if (responseData.reference) {
    result = responseData
  } else {
    result = responseData.purchase || responseData
  }

  if (!result || typeof result !== 'object') {
    apiDebugLog(`❌ Invalid purchase data in response. Full response:`, responseData)
    throw new SolvaPayError(`Invalid purchase data in ${endpoint} response`, {
      code: 'invalid_response',
    })
  }

  return result
}

/**
 * Configuration options for creating a SolvaPay API client
 */
export type ServerClientOptions = {
  /**
   * Your SolvaPay API key (required)
   */
  apiKey: string

  /**
   * Base URL for the SolvaPay API (optional)
   * Defaults to https://api.solvapay.com
   */
  apiBaseUrl?: string
}

/**
 * Creates a SolvaPay API client that implements the full SolvaPayClient interface.
 *
 * This function creates a low-level API client for direct communication with the
 * SolvaPay backend. For most use cases, use `createSolvaPay()` instead, which
 * provides a higher-level API with paywall protection.
 *
 * Use this function when you need:
 * - Direct API access for custom operations
 * - Testing with custom client implementations
 * - Advanced use cases not covered by the main API
 *
 * @param opts - Configuration options
 * @param opts.apiKey - Your SolvaPay API key (required)
 * @param opts.apiBaseUrl - Optional API base URL override
 * @returns A fully configured SolvaPayClient instance
 * @throws {SolvaPayError} If API key is missing
 *
 * @example
 * ```typescript
 * // Create API client directly
 * const client = createSolvaPayClient({
 *   apiKey: process.env.SOLVAPAY_SECRET_KEY!,
 *   apiBaseUrl: 'https://api.solvapay.com' // optional
 * });
 *
 * // Use client for custom operations
 * const products = await client.listProducts();
 * ```
 *
 * @see {@link createSolvaPay} for the recommended high-level API
 * @see {@link ServerClientOptions} for configuration options
 * @since 1.0.0
 */
export function createSolvaPayClient(opts: ServerClientOptions): SolvaPayClient {
  const base = opts.apiBaseUrl ?? 'https://api.solvapay.com'
  if (!opts.apiKey) throw new SolvaPayError('Missing apiKey', { code: 'missing_secret' })

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${opts.apiKey}`,
  }

  /** One JSON call. Undefined query and header values are left out. */
  async function call<T>(
    operation: string,
    method: 'GET' | 'POST',
    path: string,
    options: {
      query?: Record<string, string | number | undefined>
      body?: unknown
      headers?: Record<string, string | undefined>
    } = {},
  ): Promise<T> {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) query.set(key, String(value))
    }
    const search = query.toString()
    const extra: Record<string, string> = {}
    for (const [key, value] of Object.entries(options.headers ?? {})) {
      if (value) extra[key] = value
    }
    const res = await fetch(`${base}${path}${search ? `?${search}` : ''}`, {
      method,
      headers: { ...headers, ...extra },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    })
    if (!res.ok) await throwApiError(operation, res)
    return (await res.json()) as T
  }

  /**
   * A reference as one path segment: percent-encoded, so `/`, `?` and `#`
   * can't change the path. Empty values are refused, and so is any value with
   * a `.` or `..` piece (split on `/` and `\`): the URL parser reads those as
   * "this level" and "one level up", and a proxy that decodes `%2F` before
   * resolving the path would too.
   */
  const segment = (ref: string): string => {
    const value = String(ref ?? '')
    const dotPiece = value.split(/[\\/]/).find(isDotPiece)
    if (value === '' || dotPiece !== undefined) {
      throw new SolvaPayError(
        value === ''
          ? 'A path parameter is empty'
          : `A path parameter cannot contain "${dotPiece}" as a path step`,
        { code: 'invalid_argument' },
      )
    }
    try {
      return encodeURIComponent(value)
    } catch {
      // A lone surrogate has no UTF-8 form, so it can't be percent-encoded.
      throw new SolvaPayError('A path parameter is not well-formed text', {
        code: 'invalid_argument',
      })
    }
  }

  return {
    // POST: /v1/sdk/limits
    async checkLimits(params) {
      const url = `${base}/v1/sdk/limits`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Check limits', res)
      }

      const result = await res.json()
      return result
    },

    // POST: /v1/sdk/usages
    async trackUsage(params) {
      const url = `${base}/v1/sdk/usages`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Track usage', res)
      }

      return await res.json()
    },

    // POST: /v1/sdk/usages/bulk
    async trackUsageBulk(params) {
      const url = `${base}/v1/sdk/usages/bulk`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Track usage bulk', res)
      }

      return await res.json()
    },

    // POST: /v1/sdk/customers
    async createCustomer(params) {
      const url = `${base}/v1/sdk/customers`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Create customer', res)
      }

      const result = await res.json()
      return {
        customerRef: result.reference || result.customerRef,
      }
    },

    // PATCH: /v1/sdk/customers/{customerRef}
    async updateCustomer(customerRef, params) {
      const url = `${base}/v1/sdk/customers/${segment(customerRef)}`

      const res = await fetch(url, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Update customer', res)
      }

      const result = await res.json()
      return {
        customerRef: result.reference || result.customerRef || customerRef,
      }
    },

    // GET: /v1/sdk/customers/{reference} or /v1/sdk/customers?externalRef=|principalRef=|email=
    async getCustomer(params) {
      let url
      let lookup: string | undefined

      if (params.externalRef) {
        url = `${base}/v1/sdk/customers?externalRef=${encodeURIComponent(params.externalRef)}`
        lookup = `externalRef: ${params.externalRef}`
      } else if (params.principalRef) {
        url = `${base}/v1/sdk/customers?principalRef=${encodeURIComponent(params.principalRef)}`
        lookup = `principalRef: ${params.principalRef}`
      } else if (params.email) {
        url = `${base}/v1/sdk/customers?email=${encodeURIComponent(params.email)}`
        lookup = `email: ${params.email}`
      } else if (params.customerRef) {
        url = `${base}/v1/sdk/customers/${segment(params.customerRef)}`
      } else {
        throw new SolvaPayError(
          'One of customerRef, externalRef, principalRef, or email must be provided',
        )
      }

      const res = await fetch(url, {
        method: 'GET',
        headers,
      })

      if (!res.ok) {
        await throwApiError('Get customer', res)
      }

      const result = await res.json()

      // If getting by a query, support all backend response shapes:
      // - direct customer object
      // - array of customers
      // - wrapped object with `customers` or `customer`
      let customer = result
      if (lookup) {
        const directCustomer =
          result &&
          typeof result === 'object' &&
          (result.reference || result.customerRef || result.externalRef)
            ? result
            : undefined

        const wrappedCustomer =
          result && typeof result === 'object' && result.customer ? result.customer : undefined

        const customers = Array.isArray(result)
          ? result
          : result && typeof result === 'object' && Array.isArray(result.customers)
            ? result.customers
            : []

        customer = directCustomer || wrappedCustomer || customers[0]

        if (!customer) {
          throw new SolvaPayError(`No customer found with ${lookup}`)
        }
      }

      // Map response fields to expected format
      // Note: purchases may include additional fields like endDate, cancelledAt
      // even though they're not in the PurchaseInfo type definition
      return {
        customerRef: customer.reference || customer.customerRef,
        email: customer.email,
        name: customer.name,
        externalRef: customer.externalRef,
        principalRef: customer.principalRef,
        purchases: customer.purchases || [],
      }
    },

    // POST: /v1/sdk/customers/{reference}/credits
    async assignCredits(params) {
      const { customerRef, idempotencyKey, ...body } = params
      const url = `${base}/v1/sdk/customers/${segment(customerRef)}/credits`

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          ...headers,
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: JSON.stringify(body),
      })

      if (!res.ok) {
        await throwApiError('Assign credits', res)
      }

      return await res.json()
    },

    // GET: /v1/sdk/merchant
    async getMerchant() {
      return call('Get merchant', 'GET', '/v1/sdk/merchant')
    },

    // POST: /v1/sdk/invoices
    async createInvoice({ idempotencyKey, ...invoice }) {
      return call('Create invoice', 'POST', '/v1/sdk/invoices', {
        body: invoice,
        headers: { 'Idempotency-Key': idempotencyKey },
      })
    },

    // GET: /v1/sdk/invoices
    async listInvoices(params) {
      const { overdue, ...query } = params ?? {}
      return call('List invoices', 'GET', '/v1/sdk/invoices', {
        query: { ...query, overdue: overdue ? 'true' : undefined },
      })
    },

    // GET: /v1/sdk/invoices/{ref}
    async getInvoice({ ref }) {
      return call('Get invoice', 'GET', `/v1/sdk/invoices/${segment(ref)}`)
    },

    // POST: /v1/sdk/invoices/{ref}/issued
    async markInvoiceIssued({ ref, ...issued }) {
      return call('Mark invoice issued', 'POST', `/v1/sdk/invoices/${segment(ref)}/issued`, {
        body: issued,
      })
    },

    // POST: /v1/sdk/invoices/{ref}/viewed
    async markInvoiceViewed({ ref }) {
      return call('Mark invoice viewed', 'POST', `/v1/sdk/invoices/${segment(ref)}/viewed`)
    },

    // POST: /v1/sdk/invoices/{ref}/cancel
    async cancelInvoice({ ref }) {
      return call('Cancel invoice', 'POST', `/v1/sdk/invoices/${segment(ref)}/cancel`)
    },

    // POST: /v1/sdk/invoices/{ref}/payments
    async recordInvoicePayment({ ref, idempotencyKey, ...payment }) {
      return call('Record invoice payment', 'POST', `/v1/sdk/invoices/${segment(ref)}/payments`, {
        body: payment,
        headers: { 'Idempotency-Key': idempotencyKey },
      })
    },

    // POST: /v1/sdk/invoices/{ref}/payments/{paymentRef}/reverse
    async reverseInvoicePayment({ ref, paymentRef, ...reversal }) {
      return call(
        'Reverse invoice payment',
        'POST',
        `/v1/sdk/invoices/${segment(ref)}/payments/${segment(paymentRef)}/reverse`,
        { body: reversal },
      )
    },

    // POST: /v1/sdk/invoices/{ref}/attempts
    async createInvoiceAttempt({ ref, ...attempt }) {
      return call('Create invoice attempt', 'POST', `/v1/sdk/invoices/${segment(ref)}/attempts`, {
        body: attempt,
      })
    },

    // GET: /v1/sdk/invoices/{ref}/attempts/{attemptRef}
    async getInvoiceAttempt({ ref, attemptRef }) {
      return call(
        'Get invoice attempt',
        'GET',
        `/v1/sdk/invoices/${segment(ref)}/attempts/${segment(attemptRef)}`,
      )
    },

    // POST: /v1/sdk/invoices/{ref}/reminders
    async createInvoiceReminder({ ref, idempotencyKey, ...reminder }) {
      return call('Create invoice reminder', 'POST', `/v1/sdk/invoices/${segment(ref)}/reminders`, {
        body: reminder,
        headers: { 'Idempotency-Key': idempotencyKey },
      })
    },

    // POST: /v1/sdk/invoices/{ref}/reminders/{reminderRef}/sent
    async markInvoiceReminderSent({ ref, reminderRef, ...sent }) {
      return call(
        'Mark invoice reminder sent',
        'POST',
        `/v1/sdk/invoices/${segment(ref)}/reminders/${segment(reminderRef)}/sent`,
        { body: sent },
      )
    },

    // POST: /v1/sdk/invoices/{ref}/reminders/{reminderRef}/release
    async releaseInvoiceReminder({ ref, reminderRef }) {
      return call(
        'Release invoice reminder',
        'POST',
        `/v1/sdk/invoices/${segment(ref)}/reminders/${segment(reminderRef)}/release`,
      )
    },

    // POST: /v1/sdk/invoices/{ref}/pause-chasing
    async pauseInvoiceChasing({ ref, ...pause }) {
      return call(
        'Pause invoice chasing',
        'POST',
        `/v1/sdk/invoices/${segment(ref)}/pause-chasing`,
        {
          body: pause,
        },
      )
    },

    // POST: /v1/sdk/invoices/{ref}/resume-chasing
    async resumeInvoiceChasing({ ref }) {
      return call(
        'Resume invoice chasing',
        'POST',
        `/v1/sdk/invoices/${segment(ref)}/resume-chasing`,
      )
    },

    // GET: /v1/sdk/platform-config
    async getPlatformConfig() {
      const url = `${base}/v1/sdk/platform-config`

      const res = await fetch(url, {
        method: 'GET',
        headers,
      })

      if (!res.ok) {
        await throwApiError('Get platform config', res)
      }

      return res.json()
    },

    // GET: /v1/sdk/products/{productRef}
    async getProduct(productRef) {
      const url = `${base}/v1/sdk/products/${segment(productRef)}`

      const res = await fetch(url, {
        method: 'GET',
        headers,
      })

      if (!res.ok) {
        await throwApiError('Get product', res)
      }

      const result = await res.json()
      const data = (result.data as Record<string, unknown>) || {}
      return { ...data, ...result }
    },

    // Product management methods (primarily for integration tests)

    // GET: /v1/sdk/products
    async listProducts() {
      const url = `${base}/v1/sdk/products`

      const res = await fetch(url, {
        method: 'GET',
        headers,
      })

      if (!res.ok) {
        await throwApiError('List products', res)
      }

      const result = await res.json()
      // Handle both direct array and wrapped object formats
      const products = Array.isArray(result) ? result : result.products || []

      // Unwrap data field if present
      return products.map((product: Record<string, unknown>) => ({
        ...product,
        ...((product.data as Record<string, unknown>) || {}),
      }))
    },

    // POST: /v1/sdk/products
    async createProduct(params) {
      const url = `${base}/v1/sdk/products`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Create product', res)
      }

      const result = await res.json()
      return result
    },

    // POST: /v1/sdk/products/mcp/bootstrap
    async bootstrapMcpProduct(params) {
      const url = `${base}/v1/sdk/products/mcp/bootstrap`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Bootstrap MCP product', res)
      }

      return await res.json()
    },

    // PUT: /v1/sdk/products/{productRef}/mcp/plans
    async configureMcpPlans(productRef, params) {
      const url = `${base}/v1/sdk/products/${segment(productRef)}/mcp/plans`

      const res = await fetch(url, {
        method: 'PUT',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Configure MCP plans', res)
      }

      return await res.json()
    },

    // DELETE: /v1/sdk/products/{productRef}
    async deleteProduct(productRef) {
      const url = `${base}/v1/sdk/products/${segment(productRef)}`

      const res = await fetch(url, {
        method: 'DELETE',
        headers,
      })

      if (!res.ok && res.status !== 404) {
        await throwApiError('Delete product', res)
      }
    },

    // POST: /v1/sdk/products/{productRef}/clone
    async cloneProduct(productRef, overrides) {
      const url = `${base}/v1/sdk/products/${segment(productRef)}/clone`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(overrides || {}),
      })

      if (!res.ok) {
        await throwApiError('Clone product', res)
      }

      return await res.json()
    },

    // GET: /v1/sdk/products/{productRef}/plans
    async listPlans(productRef) {
      const url = `${base}/v1/sdk/products/${segment(productRef)}/plans`

      const res = await fetch(url, {
        method: 'GET',
        headers,
      })

      if (!res.ok) {
        await throwApiError('List plans', res)
      }

      const result = await res.json()

      // Handle both direct array and wrapped object formats
      const plans = Array.isArray(result) ? result : result.plans || []

      // Unwrap data field if present, preserving all plan properties
      // Spread plan.data first, then plan, so plan properties take precedence
      return plans.map((plan: Record<string, unknown>) => {
        const data = (plan.data as Record<string, unknown>) || {}
        const price = plan.price ?? data.price

        const unwrapped: Record<string, unknown> = {
          ...data,
          ...plan,
          ...(price !== undefined && { price }),
        }
        delete unwrapped.data

        return unwrapped
      })
    },

    // POST: /v1/sdk/products/{productRef}/plans
    async createPlan(params) {
      const url = `${base}/v1/sdk/products/${segment(params.productRef)}/plans`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Create plan', res)
      }

      const result = await res.json()
      return result
    },

    // PUT: /v1/sdk/products/{productRef}/plans/{planRef}
    async updatePlan(productRef, planRef, params) {
      const url = `${base}/v1/sdk/products/${segment(productRef)}/plans/${segment(planRef)}`

      const res = await fetch(url, {
        method: 'PUT',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Update plan', res)
      }

      return await res.json()
    },

    // DELETE: /v1/sdk/products/{productRef}/plans/{planRef}
    async deletePlan(productRef, planRef) {
      const url = `${base}/v1/sdk/products/${segment(productRef)}/plans/${segment(planRef)}`

      const res = await fetch(url, {
        method: 'DELETE',
        headers,
      })

      if (!res.ok && res.status !== 404) {
        await throwApiError('Delete plan', res)
      }
    },

    // POST: /payment-intents
    async createPaymentIntent(params) {
      const idempotencyKey =
        params.idempotencyKey ||
        `payment-${params.planRef}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`

      const url = `${base}/v1/sdk/payment-intents`

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          ...headers,
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          productRef: params.productRef,
          planRef: params.planRef,
          customerRef: params.customerRef,
          ...(params.currency && { currency: params.currency }),
        }),
      })

      if (!res.ok) {
        await throwApiError('Create payment intent', res)
      }

      return await res.json()
    },

    // POST: /v1/sdk/payment-intents (purpose: credit_topup)
    async createTopupPaymentIntent(params) {
      const idempotencyKey =
        params.idempotencyKey || `topup-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`

      const url = `${base}/v1/sdk/payment-intents`

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          ...headers,
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          customerRef: params.customerRef,
          purpose: 'credit_topup',
          amount: params.amount,
          currency: params.currency,
          description: params.description,
          ...(params.autoRecharge ? { autoRecharge: params.autoRecharge } : {}),
        }),
      })

      if (!res.ok) {
        await throwApiError('Create topup payment intent', res)
      }

      return await res.json()
    },

    // POST: /v1/sdk/payment-intents/{paymentIntentId}/process
    async processPaymentIntent(params) {
      const url = `${base}/v1/sdk/payment-intents/${segment(params.paymentIntentId)}/process`

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          productRef: params.productRef,
          customerRef: params.customerRef,
          planRef: params.planRef,
        }),
      })

      if (!res.ok) {
        await throwApiError('Process payment', res)
      }

      const result = await res.json()
      return result
    },

    // POST: /v1/sdk/payment-intents/{paymentIntentId}/business-details
    async attachBusinessDetails(params) {
      const url = `${base}/v1/sdk/payment-intents/${segment(params.paymentIntentId)}/business-details`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          isBusiness: params.isBusiness,
          ...(params.businessName !== undefined && { businessName: params.businessName }),
          ...(params.country !== undefined && { country: params.country }),
          ...(params.taxId !== undefined && { taxId: params.taxId }),
          ...(params.taxIdType !== undefined && { taxIdType: params.taxIdType }),
          ...(params.customerRef !== undefined && { customerRef: params.customerRef }),
        }),
      })

      if (!res.ok) {
        await throwApiError('Attach business details', res)
      }

      return await res.json()
    },

    // GET: /v1/sdk/purchases/{purchaseRef}
    async getPurchase(params) {
      const url = `${base}/v1/sdk/purchases/${segment(params.purchaseRef)}`

      const res = await fetch(url, { method: 'GET', headers })

      if (!res.ok) {
        const { detail, status, code } = await readApiError(res)
        if (status === 404) {
          throw new SolvaPayError(`Purchase not found: ${detail}`, { status, code })
        }
        throw new SolvaPayError(`Get purchase failed (${status}): ${detail}`, { status, code })
      }

      return await res.json()
    },

    // POST: /v1/sdk/purchases/{purchaseRef}/cancel
    async cancelPurchase(params) {
      const url = `${base}/v1/sdk/purchases/${segment(params.purchaseRef)}/cancel`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params.reason ? { reason: params.reason } : {}),
      })

      if (!res.ok) {
        const { detail, status, code } = await readApiError(res)
        if (status === 404) {
          throw new SolvaPayError(`Purchase not found: ${detail}`, { status, code })
        }
        if (status === 400) {
          throw new SolvaPayError(
            `Purchase cannot be cancelled or does not belong to provider: ${detail}`,
            { status, code },
          )
        }
        throw new SolvaPayError(`Cancel purchase failed (${status}): ${detail}`, { status, code })
      }

      return readPurchaseResponse(res, 'cancel purchase')
    },

    // POST: /v1/sdk/purchases/{purchaseRef}/reactivate
    async reactivatePurchase(params) {
      const url = `${base}/v1/sdk/purchases/${segment(params.purchaseRef)}/reactivate`

      const res = await fetch(url, {
        method: 'POST',
        headers,
      })

      if (!res.ok) {
        await throwApiError('Reactivate purchase', res)
      }

      return readPurchaseResponse(res, 'reactivate purchase')
    },

    // POST: /v1/sdk/user-info
    async getUserInfo(params) {
      const url = `${base}/v1/sdk/user-info`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Get user info', res)
      }

      return await res.json()
    },

    // GET: /v1/sdk/customers/:customerRef/balance
    async getCustomerBalance(params) {
      const url = `${base}/v1/sdk/customers/${segment(params.customerRef)}/balance`

      const res = await fetch(url, {
        method: 'GET',
        headers,
      })

      if (!res.ok) {
        await throwApiError('Get customer balance', res)
      }

      return await res.json()
    },

    // POST: /v1/sdk/checkout-sessions
    async createCheckoutSession(params) {
      const url = `${base}/v1/sdk/checkout-sessions`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Create checkout session', res)
      }

      const result = await res.json()
      return result
    },

    // POST: /v1/sdk/customers/customer-sessions
    async createCustomerSession(params) {
      const url = `${base}/v1/sdk/customers/customer-sessions`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Create customer session', res)
      }

      const result = await res.json()
      return result
    },

    // POST: /v1/sdk/activate
    async activatePlan(params) {
      const url = `${base}/v1/sdk/activate`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Activate plan', res)
      }

      return await res.json()
    },

    async getPaymentMethod(params) {
      const url = new URL(`${base}/v1/sdk/payment-method`)
      url.searchParams.set('customerRef', params.customerRef)

      const res = await fetch(url.toString(), { method: 'GET', headers })

      if (!res.ok) {
        await throwApiError('Get payment method', res)
      }

      return await res.json()
    },

    async getAutoRecharge(params) {
      const url = new URL(`${base}/v1/sdk/auto-recharge`)
      url.searchParams.set('customerRef', params.customerRef)

      const res = await fetch(url.toString(), { method: 'GET', headers })

      if (!res.ok) {
        await throwApiError('Get auto-recharge', res)
      }

      return await res.json()
    },

    async saveAutoRecharge(params) {
      const res = await fetch(`${base}/v1/sdk/auto-recharge`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(params),
      })

      if (!res.ok) {
        await throwApiError('Save auto-recharge', res)
      }

      return await res.json()
    },

    async disableAutoRecharge(params) {
      const url = new URL(`${base}/v1/sdk/auto-recharge`)
      url.searchParams.set('customerRef', params.customerRef)

      const res = await fetch(url.toString(), { method: 'DELETE', headers })

      if (!res.ok) {
        await throwApiError('Disable auto-recharge', res)
      }

      return await res.json()
    },

    async listPurchases(params) {
      const url = new URL(`${base}/v1/sdk/purchases`)
      if (params.customerRef) url.searchParams.set('customerRef', params.customerRef)
      if (params.productRef) url.searchParams.set('productRef', params.productRef)
      if (params.status) url.searchParams.set('status', params.status)
      if (params.includeFree !== undefined) {
        url.searchParams.set('includeFree', String(params.includeFree))
      }

      const res = await fetch(url.toString(), { method: 'GET', headers })

      if (!res.ok) {
        await throwApiError('List purchases', res)
      }

      const data = (await res.json()) as { purchases?: import('./types/client').PurchaseInfo[] }
      return { purchases: data.purchases ?? [] }
    },

    async getCreditActivity(params) {
      const url = new URL(`${base}/v1/sdk/credits/activity`)
      url.searchParams.set('customerRef', params.customerRef)
      if (params.limit !== undefined) url.searchParams.set('limit', String(params.limit))

      const res = await fetch(url.toString(), { method: 'GET', headers })

      if (!res.ok) {
        await throwApiError('Get credit activity', res)
      }

      return await res.json()
    },
  }
}

/**
 * True when a piece reads as `.` or `..` to the URL parser, or to an upstream
 * that decodes the path once: written plainly or with `%2e`, with tabs or
 * newlines inside (the URL parser drops them), or followed by `;` (`..;`,
 * which some servers also read as `..`), `?` or `#`, which end the path once
 * decoded.
 */
function isDotPiece(piece: string): boolean {
  const plain = piece
    .replace(/[\t\n\r]/g, '')
    .replace(/%2e/gi, '.')
    .replace(/[;?#][\s\S]*$/, '')
  return plain === '.' || plain === '..'
}
