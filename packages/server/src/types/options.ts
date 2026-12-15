/**
 * Configuration Options Type Definitions
 *
 * Types for configuring various aspects of the SDK including retry behavior,
 * payable protection, and framework adapters.
 */

import type { FreeLimit } from './client'
import type { RecoveryTools } from './paywall'

/**
 * Retry configuration options
 */
export interface RetryOptions {
  /**
   * Maximum number of retry attempts (default: 2)
   */
  maxRetries?: number

  /**
   * Initial delay between retries in milliseconds (default: 500)
   */
  initialDelay?: number

  /**
   * Backoff strategy for calculating delay between retries (default: 'fixed')
   * - 'fixed': Same delay between all retries
   * - 'linear': Delay increases linearly (initialDelay * attempt)
   * - 'exponential': Delay doubles each attempt (initialDelay * 2^(attempt-1))
   */
  backoffStrategy?: 'fixed' | 'linear' | 'exponential'

  /**
   * Optional function to determine if a retry should be attempted based on the error
   * @param error The error that was thrown
   * @param attempt The current attempt number (0-indexed)
   * @returns true if a retry should be attempted, false otherwise
   */
  shouldRetry?: (error: Error, attempt: number) => boolean

  /**
   * Optional callback invoked before each retry attempt
   * @param error The error that triggered the retry
   * @param attempt The current attempt number (0-indexed)
   */
  onRetry?: (error: Error, attempt: number) => void
}

/**
 * Extra context passed into MCP tool handlers — structural copy of
 * `McpToolExtra` from `@solvapay/mcp` kept here to avoid a build-time
 * circular dependency between `@solvapay/server` and `@solvapay/mcp`.
 *
 * The canonical version lives in `@solvapay/mcp/types.ts`. Keep the two
 * in lockstep — a `vitest` snapshot in `@solvapay/mcp` guards the
 * shape.
 */
export interface McpAuthInfo {
  token?: string
  clientId?: string
  scopes?: string[]
  expiresAt?: number
  extra?: Record<string, unknown>
}

export interface McpToolExtra {
  /** Official SDK v2 location — populated by HTTP transports only. */
  http?: {
    authInfo?: McpAuthInfo
  }
  /** Official SDK v1 location; still used by some third-party adapters. */
  authInfo?: McpAuthInfo
  [key: string]: unknown
}

/**
 * MCP adapter options — structural copy of `McpAdapterOptions` from
 * `@solvapay/mcp`.
 */
export interface McpAdapterOptions {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getCustomerRef?: (args: any, extra?: McpToolExtra) => string | Promise<string>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  transformResponse?: (result: any) => any
}

/**
 * Options for configuring payable protection
 */
export interface PayableOptions {
  /**
   * Product identifier
   */
  product?: string

  /**
   * Product reference (alias for product, preferred for consistency with backend API)
   */
  productRef?: string

  /**
   * SDK-only free-tool allowance. When set, `checkLimits` checks this meter
   * and sends a `freeAllowance` block. Once the allowance is spent, a call the
   * plan allows is recorded on `meterName` (or `requests`).
   */
  freeLimit?: FreeLimit

  /**
   * The recovery tools the MCP server registers (the `account` tool's views,
   * `activate_plan`), so refusal text names only tools that exist. Set by the
   * SDK's MCP server. Unset, the text names no tool.
   */
  recoveryTools?: RecoveryTools

  /**
   * Meter to charge against (defaults to `requests`).
   */
  meterName?: string

  /**
   * @deprecated Use `meterName`. Still accepted as an alias of the meter name.
   */
  usageType?: string

  /**
   * Optional function to extract customer reference from context
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getCustomerRef?: (context: any) => string | Promise<string>

  /**
   * Tool or handler name recorded on usage events so consumption is
   * attributable. `registerPayable` / `buildPayableHandler` set this
   * from the registered tool name.
   */
  toolName?: string
}

/**
 * HTTP adapter options for Express/Fastify
 */
export interface HttpAdapterOptions {
  /**
   * Extract arguments from HTTP request
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extractArgs?: (req: any) => any

  /**
   * Extract customer reference from HTTP request
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getCustomerRef?: (req: any) => string | Promise<string>

  /**
   * Transform the response before sending
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  transformResponse?: (result: any, reply: any) => any
}

/**
 * Next.js adapter options for App Router
 */
export interface NextAdapterOptions {
  /**
   * Extract arguments from Web Request
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extractArgs?: (request: Request, context?: any) => any | Promise<any>

  /**
   * Extract customer reference from Web Request
   */
  getCustomerRef?: (request: Request) => string | Promise<string>

  /**
   * Transform the response before returning
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  transformResponse?: (result: any) => any
}
