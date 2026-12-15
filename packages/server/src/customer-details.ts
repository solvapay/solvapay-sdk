/**
 * The details the SDK sends when it creates a customer for a merchant's user.
 *
 * - With no email, the customer gets one made up from the user id: the same
 *   address every time for the same id, so two first calls at once can't
 *   create two customers (the API keeps emails unique per merchant), and an
 *   id with characters an address can't hold (`auth0|…`) still gives a valid
 *   one.
 * - A name is sent only when the API would accept it. Identity providers
 *   often set the name to the email address or a username; the API takes
 *   letters, numbers, spaces and `. , ' " & / ( ) + : -`, up to 100
 *   characters. Another name is left out, and the customer is created
 *   without one.
 */

const MADE_UP_EMAIL_DOMAIN = 'auto-created.local'

/** Same character set as the API's customer name (platform `nameText`). */
const ACCEPTED_NAME = /^[\p{L}\p{N} .,'"&/()+:-]*$/u
const NAME_MAX_LENGTH = 100

/**
 * `user-<first 32 hex characters of sha256(id)>@auto-created.local`. With a
 * `unique` number (the clock), `user-<hex>.<unique>@…`: for the one case where
 * another user's customer holds the plain address.
 */
export async function madeUpEmail(id: string, unique?: number): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(id))
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join(
    '',
  )
  const local =
    unique === undefined ? `user-${hex.slice(0, 32)}` : `user-${hex.slice(0, 32)}.${unique}`
  return `${local}@${MADE_UP_EMAIL_DOMAIN}`
}

/** The name trimmed, or undefined when there is none or the API would refuse it. */
export function acceptedName(name: string | undefined): string | undefined {
  const trimmed = name?.trim()
  if (!trimmed) return undefined
  if (trimmed.length > NAME_MAX_LENGTH || !ACCEPTED_NAME.test(trimmed)) return undefined
  return trimmed
}
