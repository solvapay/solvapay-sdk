import type { components } from './generated'

/**
 * The set of webhook event types, generated from the backend OpenAPI spec
 * (`components.schemas.WebhookEventType`). New events flow in automatically
 * whenever the SDK types are regenerated — do not hand-edit this union.
 */
export type WebhookEventType = components['schemas']['WebhookEventType']

export interface WebhookProduct {
  reference: string
}

export interface CustomerWebhookObject {
  id: string
  created: number
  product: WebhookProduct | null
  reference?: string
  name?: string
  email?: string
  telephone?: string
  status?: string
  /**
   * Your own ID for this customer, set through the customer create or update API.
   * `null` when you have not set one. Absent on payloads sent before the field existed.
   */
  externalRef?: string | null
}

type WebhookPayloadObject = Record<string, unknown>

/** The invoice in an `invoice.*` event: the same shape the invoice routes return. */
export type InvoiceWebhookObject = components['schemas']['SdkInvoiceResponse']

/**
 * Richly-typed payloads for the events whose `data.object` shape is known and
 * stable. Any event type not listed here falls back to a generic object, so the
 * map never needs to be kept exhaustive against {@link WebhookEventType}.
 */
export type WebhookEventObjectMap = {
  'customer.created': CustomerWebhookObject
  'customer.updated': CustomerWebhookObject
  'customer.deleted': CustomerWebhookObject
  'invoice.created': InvoiceWebhookObject
  'invoice.issued': InvoiceWebhookObject
  'invoice.partially_paid': InvoiceWebhookObject
  'invoice.paid': InvoiceWebhookObject
  'invoice.cancelled': InvoiceWebhookObject
}

/**
 * What an event carries in `data` beside `object`, for the events that carry more.
 * An invoice payment event names the payment that changed the invoice, when one did.
 */
export type WebhookEventDataExtrasMap = {
  'invoice.partially_paid': { payment?: components['schemas']['SdkInvoicePayment'] }
  'invoice.paid': { payment?: components['schemas']['SdkInvoicePayment'] }
}

type WebhookDataExtrasForType<TType extends WebhookEventType> =
  TType extends keyof WebhookEventDataExtrasMap ? WebhookEventDataExtrasMap[TType] : unknown

type WebhookObjectForType<TType extends WebhookEventType> =
  TType extends keyof WebhookEventObjectMap ? WebhookEventObjectMap[TType] : WebhookPayloadObject

export type WebhookEventForType<TType extends WebhookEventType> = {
  id: string
  type: TType
  created: number
  api_version: string
  data: {
    object: WebhookObjectForType<TType>
    previous_attributes: Record<string, unknown> | null
  } & WebhookDataExtrasForType<TType>
  livemode: boolean
  /**
   * Set only on an event delivered to a manager: the merchant you manage that the
   * event happened to (`prov_…`). The merchant's own endpoints receive the same
   * event, with the same `id`, without it.
   */
  merchant?: components['schemas']['WebhookEventDto']['merchant']
  request: {
    id: string | null
    idempotency_key: string | null
  }
}

export type WebhookEvent = {
  [TType in WebhookEventType]: WebhookEventForType<TType>
}[WebhookEventType]
