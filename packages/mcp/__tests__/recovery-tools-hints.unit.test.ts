/**
 * The paid and free tool descriptions name the `account` tool only when the
 * server registers its account view. `createSolvaPayMcpServer` passes its
 * views; a merchant's own server that registers these tools by hand, without
 * the `account` tool, gets descriptions that name none.
 */
import { describe, expect, it, vi } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/server'
import { createSolvaPay } from '@solvapay/server'
import type { SolvaPayClient } from '@solvapay/server'
import { registerFreeTool, registerPayableTool } from '../src'

const solvaPay = createSolvaPay({ apiClient: {} as unknown as SolvaPayClient })

function descriptionOf(register: (server: McpServer) => void): string {
  const registerTool = vi.fn()
  register({ registerTool } as unknown as McpServer)
  return (registerTool.mock.calls[0][1] as { description: string }).description
}

const handler = async () => ({}) as never
const all = { views: ['checkout', 'account', 'topup'] as const, activatePlan: true }

describe('tool description hints', () => {
  it('a paid tool names account only when the server has the account view', () => {
    const bare = descriptionOf(server =>
      registerPayableTool(server, 'search', {
        solvaPay,
        product: 'prd_x',
        description: 'Search.',
        handler,
      }),
    )
    expect(bare).toBe('Search. Paid tool.')
    const full = descriptionOf(server =>
      registerPayableTool(server, 'search', {
        solvaPay,
        product: 'prd_x',
        description: 'Search.',
        handler,
        recoveryTools: all,
      }),
    )
    expect(full).toBe('Search. Paid tool — call `account` for current balance and cost per call.')
  })

  it('a free tool names account only when the server has the account view', () => {
    const limit = { cap: 3, scope: 'lifetime' as const, meter: 'free-search' }
    const bare = descriptionOf(server =>
      registerFreeTool(server, 'search', { solvaPay, product: 'prd_x', limit, handler }),
    )
    expect(bare).toBe('Free tool — 3 calls per lifetime, then a plan is required.')
    const full = descriptionOf(server =>
      registerFreeTool(server, 'search', {
        solvaPay,
        product: 'prd_x',
        limit,
        handler,
        recoveryTools: all,
      }),
    )
    expect(full).toBe(
      'Free tool — 3 calls per lifetime, then a plan is required. Call `account` for remaining usage.',
    )
  })
})
