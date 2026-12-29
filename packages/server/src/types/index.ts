/**
 * SolvaPay Server SDK - Type Definitions
 *
 * Shared types and interfaces for the SolvaPay server SDK.
 * These types are used across paywall protection and API client implementations.
 */

// Re-export generated types
export type { paths, components, operations } from './generated'

// Re-export client types from types/client.ts
export type {
  PurchaseInfo,
  LimitResponseWithPlan,
  CustomerResponseMapped,
  UsageMeterType,
  CheckLimitsRequest,
  FreeLimit,
  AttachBusinessDetailsParams,
  AttachBusinessDetailsResult,
  ActivatePlanResult,
  McpBootstrapRequest,
  McpBootstrapResponse,
  McpBootstrapPlanInput,
  ConfigureMcpPlansRequest,
  ConfigureMcpPlansResponse,
  McpToolPlanMappingInput,
  ToolPlanMappingInput,
  CreditDebitSkipReason,
  CreditDebitResult,
  TrackUsageRequest,
  TrackUsageResponse,
  TrackUsageBulkRequest,
  TrackUsageBulkResponse,
  AssignCreditsRequest,
  AssignCreditsResponse,
  CreditActivityType,
  CreditActivityEntry,
  CreditActivityResult,
  GetHistoryResult,
  SdkInvoice,
  SdkInvoicePayment,
  SdkInvoiceList,
  CreateInvoiceRequest,
  ListInvoicesQuery,
  RecordInvoicePaymentRequest,
  RecordInvoicePaymentResult,
  MarkInvoiceIssuedRequest,
  ReverseInvoicePaymentRequest,
  ReverseInvoicePaymentResult,
  SdkInvoiceAttempt,
  CreateInvoiceAttemptRequest,
  SdkInvoiceReminder,
  CreateInvoiceReminderRequest,
  MarkInvoiceReminderSentRequest,
  InvoiceReminderResult,
  PauseInvoiceChasingRequest,
} from './client'
// Re-export SolvaPayClient interface from types/client.ts
export type { SolvaPayClient } from './client'

// Re-export paywall types
export type {
  LimitActivationBalance,
  LimitActivationProduct,
  LimitAutoRechargeDto,
  LimitPlanSummary,
  PaywallArgs,
  PaywallDecision,
  PaywallMetadata,
  PaywallReason,
  PaywallStructuredContent,
  PaywallGateRecoveryFields,
  PaywallNextAction,
  PaywallToolResult,
  RecoveryTools,
} from './paywall'
export { isPaywallStructuredContent, PAYWALL_NEXT_ACTIONS, PAYWALL_REASONS } from './paywall'

// Re-export configuration options
export type {
  RetryOptions,
  PayableOptions,
  HttpAdapterOptions,
  NextAdapterOptions,
  McpAdapterOptions,
  McpToolExtra,
} from './options'

// Re-export webhook types
export type {
  WebhookEvent,
  WebhookEventType,
  WebhookEventForType,
  WebhookEventObjectMap,
  CustomerWebhookObject,
  InvoiceWebhookObject,
  WebhookEventDataExtrasMap,
  WebhookProduct,
} from './webhook'
