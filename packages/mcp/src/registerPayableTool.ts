/**
 * `registerPayableTool(server, name, options)` — one-liner for registering
 * a paywall-protected MCP tool on the official `@modelcontextprotocol/server`
 * `McpServer`.
 */

import type { McpServer, RegisteredTool } from '@modelcontextprotocol/server'
import type { CallToolResult } from '@modelcontextprotocol/server'
import { z, type ZodTypeAny } from 'zod'
import {
  buildPayableHandler,
  defaultGetCustomerRef,
  toolErrorResult,
  type BuildBootstrapPayloadFn,
  type McpToolExtra,
  type PayableHandler,
  type SolvaPayToolAnnotations,
  type SolvaPayToolIcon,
} from '@solvapay/mcp-core'
import type { RecoveryTools, SolvaPay } from '@solvapay/server'
import { PaywallStructuredContentSchema } from '@solvapay/server'
import { registerAppTool } from './internal/extAppsServer'

type ZodObjectSchema = ReturnType<typeof z.object>

/** Accepted `schema` forms: a `z.object()` schema or a raw `{ field: z.string() }` shape. */
export type InputSchemaOption = ZodObjectSchema | Record<string, z.ZodType> | undefined

/**
 * Projects the tool's `schema` (raw shape or already-constructed schema) into
 * the `args` type the handler receives. With no schema, falls back to
 * `Record<string, unknown>` so handlers can still destructure.
 */
export type InferHandlerArgs<InputSchema> = [InputSchema] extends [undefined]
  ? Record<string, unknown>
  : InputSchema extends ZodObjectSchema
    ? z.infer<InputSchema>
    : InputSchema extends Record<string, z.ZodType>
      ? z.infer<z.ZodObject<InputSchema>>
      : Record<string, unknown>

function wrapInputSchema(schema: InputSchemaOption): ZodObjectSchema | undefined {
  if (schema === undefined) return undefined
  if (typeof schema === 'object' && schema !== null && 'safeParse' in schema) {
    return schema as ZodObjectSchema
  }
  return z.object(schema)
}

export interface RegisterPayableToolOptions<
  InputSchema extends InputSchemaOption = undefined,
  TData = unknown,
> {
  solvaPay: SolvaPay
  schema?: InputSchema
  product: string
  title?: string
  description?: string
  handler: PayableHandler<InferHandlerArgs<InputSchema>, TData>
  /**
   * Opt-in structured-output schema. Declaring it converts a nicety
   * into a spec MUST — the server must then return conforming
   * `structuredContent`. Never auto-derived.
   */
  outputSchema?: ZodTypeAny
  buildBootstrap?: BuildBootstrapPayloadFn
  getCustomerRef?: (
    args: Record<string, unknown>,
    extra?: McpToolExtra,
  ) => string | Promise<string>
  meta?: Record<string, unknown>
  annotations?: SolvaPayToolAnnotations
  icons?: SolvaPayToolIcon[]
  /**
   * The recovery tools the server registers, so refusal text names only
   * those. `createSolvaPayMcpServer` sets it; unset, the text names no tool.
   */
  recoveryTools?: RecoveryTools
}

export function registerPayableTool<
  InputSchema extends InputSchemaOption = undefined,
  TData = unknown,
>(
  server: McpServer,
  name: string,
  options: RegisterPayableToolOptions<InputSchema, TData>,
): RegisteredTool {
  const {
    solvaPay,
    schema,
    product,
    title,
    description,
    handler,
    outputSchema,
    buildBootstrap,
    getCustomerRef,
    meta,
    annotations,
    icons,
    recoveryTools,
  } = options

  const protectedHandler = buildPayableHandler(
    solvaPay,
    {
      product,
      buildBootstrap,
      getCustomerRef,
      toolName: name,
      ...(recoveryTools ? { recoveryTools } : {}),
    },
    handler as unknown as Parameters<typeof buildPayableHandler>[2],
  )

  const baseMeta = meta ?? {}
  const baseUi = (baseMeta.ui as Record<string, unknown> | undefined) ?? {}
  const hasIcons = icons !== undefined && icons.length > 0
  const mergedUi: Record<string, unknown> = {
    ...baseUi,
    ...(hasIcons ? { icons } : {}),
  }
  const hasUi = Object.keys(mergedUi).length > 0
  const toolMeta: Record<string, unknown> = hasUi
    ? { ...baseMeta, ui: mergedUi }
    : { ...baseMeta }

  const effectiveAnnotations: SolvaPayToolAnnotations = {
    readOnlyHint: true,
    openWorldHint: true,
    ...annotations,
  }

  const hasUiResource =
    hasUi && typeof (mergedUi as { resourceUri?: unknown }).resourceUri === 'string'

  const registeredOutputSchema =
    outputSchema !== undefined
      ? z.union([outputSchema, PaywallStructuredContentSchema])
      : undefined

  // Names the `account` tool only when the server registers its account view.
  const accountHint = recoveryTools?.views?.includes('account')
    ? 'Paid tool — call `account` for current balance and cost per call.'
    : 'Paid tool.'
  const descriptionWithHint = description
    ? `${description.replace(/\s+$/, '')} ${accountHint}`
    : accountHint

  const toolConfig = {
    ...(title !== undefined ? { title } : {}),
    description: descriptionWithHint,
    ...(schema !== undefined ? { inputSchema: wrapInputSchema(schema) } : {}),
    ...(registeredOutputSchema !== undefined ? { outputSchema: registeredOutputSchema } : {}),
    ...(Object.keys(toolMeta).length > 0 ? { _meta: toolMeta } : {}),
    annotations: effectiveAnnotations,
    ...(icons !== undefined && icons.length > 0 ? { icons } : {}),
  }

  // Same refusal as `registerFree`: a call with no signed-in customer never
  // reaches SolvaPay (the API has no `anonymous` customer).
  const toolCallback = async (
    args: Record<string, unknown>,
    extra?: McpToolExtra,
  ): Promise<CallToolResult> => {
    const resolved = getCustomerRef
      ? await getCustomerRef(args, extra)
      : defaultGetCustomerRef(extra)
    if (!resolved?.trim() || resolved.trim() === 'anonymous') {
      return toolErrorResult({
        error: 'Unauthorized',
        status: 401,
        details: 'customer_ref missing from MCP auth context',
      }) as CallToolResult
    }
    return (await protectedHandler(args, extra)) as CallToolResult
  }

  if (hasUiResource) {
    return registerAppTool(server, name, toolConfig, toolCallback)
  }

  return server.registerTool(name, toolConfig, toolCallback)
}
