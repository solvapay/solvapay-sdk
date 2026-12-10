/**
 * Upstream HTTP helper for generated tools.
 *
 * `upstreamFetchJson(url, init)` is what every `scaffold.mjs`-emitted
 * tool calls instead of `fetch().json()`. Differences from raw fetch:
 *
 *  - Sends `Accept: application/json` by default. Caller can override.
 *  - Reads the body as text first, then attempts `JSON.parse`. This
 *    lets us surface non-JSON error bodies (XML 404s from Swagger-
 *    style demos, HTML auth walls, plaintext rate-limit pages) with
 *    full diagnostics instead of a bare "Unexpected token '<'".
 *  - Throws `UpstreamError` on non-2xx OR JSON parse failure. The
 *    error message names the method, URL, status, content-type, and
 *    a body snippet so the LLM has enough context to recover or stop.
 *  - Keeps integers beyond `Number.MAX_SAFE_INTEGER` (int64 IDs,
 *    snowflakes) as their exact decimal string instead of silently
 *    rounding them. Send them back with `stringifyLossless`.
 *
 * The free-tool path (`ctx.server.registerTool`), the free-capped path
 * (`ctx.registerFree`), and the paid-tool path (`ctx.registerPayable`)
 * all propagate this throw — the MCP
 * SDK and SolvaPay's `formatError` respectively convert it into a
 * `{ isError: true, content[0].text: <message> }` envelope.
 *
 * `UpstreamError`'s structured fields (`status`, `contentType`,
 * `bodySnippet`, `parseError`) are kept on the instance so
 * hand-tuned tools can `catch` and branch (e.g. treat 404 as
 * "not found" silently, surface 429 as a nudge).
 */

const BODY_SNIPPET_MAX_CHARS = 500

/**
 * `JSON.parse` reviver that returns the exact source text for integers
 * `JSON.parse` would round. Relies on JSON.parse source access (V8 11.4+:
 * workerd, Node 21+); on older runtimes `context` is undefined and values
 * pass through unchanged.
 */
function losslessIntReviver(_key: string, value: unknown, context?: { source?: string }): unknown {
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    !Number.isSafeInteger(value) &&
    context?.source &&
    /^-?\d+$/.test(context.source)
  ) {
    return context.source
  }
  return value
}

const rawJSON = (JSON as unknown as { rawJSON?: (text: string) => unknown }).rawJSON

/**
 * `JSON.stringify` that writes digit strings back as bare JSON numbers for
 * the given keys (the spec's integer properties), so int64 values returned
 * as strings by `upstreamFetchJson` round-trip exactly. Keys not listed are
 * left alone, so digit-only strings such as phone numbers stay strings.
 */
export function stringifyLossless(body: unknown, integerKeys: ReadonlySet<string>): string {
  return JSON.stringify(body, (key, value) =>
    integerKeys.has(key) && typeof value === 'string' && /^-?\d+$/.test(value) && rawJSON
      ? rawJSON(value)
      : value,
  )
}

export interface UpstreamErrorInit {
  method: string
  url: string
  status: number
  contentType: string
  bodySnippet: string
  parseError?: string
}

export class UpstreamError extends Error {
  readonly status: number
  readonly contentType: string
  readonly bodySnippet: string
  readonly parseError?: string
  readonly method: string
  readonly url: string

  constructor(init: UpstreamErrorInit) {
    super(formatUpstreamErrorMessage(init))
    this.name = 'UpstreamError'
    this.method = init.method
    this.url = init.url
    this.status = init.status
    this.contentType = init.contentType
    this.bodySnippet = init.bodySnippet
    this.parseError = init.parseError
  }
}

function formatUpstreamErrorMessage(init: UpstreamErrorInit): string {
  const contentType = init.contentType || '(no content-type)'
  const head = init.parseError
    ? `Upstream ${init.method} ${init.url} returned ${init.status} ${contentType}; JSON parse failed: ${init.parseError}`
    : `Upstream ${init.method} ${init.url} returned ${init.status} ${contentType}`
  return init.bodySnippet ? `${head}\nBody snippet: ${init.bodySnippet}` : head
}

/**
 * Fetch an upstream JSON resource. Throws `UpstreamError` when the
 * response is not 2xx or the body isn't valid JSON.
 *
 * Returns the parsed body cast to `T`. The generator does not generate
 * runtime validation against the OpenAPI response schema — that's a
 * follow-up. Treat `T` as a shape hint, not a guarantee.
 */
export async function upstreamFetchJson<T = unknown>(
  url: string | URL,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  if (!headers.has('accept')) headers.set('accept', 'application/json')
  const method = (init.method ?? 'GET').toUpperCase()
  const urlStr = url.toString()

  const res = await fetch(urlStr, { ...init, headers })
  const contentType = res.headers.get('content-type') ?? ''
  const text = await res.text()

  if (!res.ok) {
    throw new UpstreamError({
      method,
      url: urlStr,
      status: res.status,
      contentType,
      bodySnippet: text.slice(0, BODY_SNIPPET_MAX_CHARS),
    })
  }

  if (text.length === 0) {
    return undefined as T
  }

  try {
    return JSON.parse(text, losslessIntReviver as Parameters<typeof JSON.parse>[1]) as T
  } catch (err) {
    throw new UpstreamError({
      method,
      url: urlStr,
      status: res.status,
      contentType,
      bodySnippet: text.slice(0, BODY_SNIPPET_MAX_CHARS),
      parseError: err instanceof Error ? err.message : String(err),
    })
  }
}

/**
 * Encodes one path parameter value for a generated tool's upstream URL.
 *
 * `encodeURIComponent` turns `/`, `?`, `#` and `%` into escapes, so the
 * value stays inside its own path segment and can't add a query string.
 * It leaves `.` alone, and the URL parser reads a segment of `.` or `..`
 * as "this folder" or "the parent folder". Some upstreams, or proxies in
 * front of them, decode the path once before resolving those segments, so
 * a value is refused when any of its pieces, split on `/` and `\`, is `.`
 * or `..` written plainly or with `%2e` (`%2e%2e`, `.%2E`), with tabs or
 * newlines inside (the URL parser drops them), or followed by `;` (`..;`,
 * which some servers also read as `..`), `?` or `#`, which end the path
 * once decoded. This covers one decode, not two. An empty value, which would drop the segment, is
 * refused too.
 */
export function pathSegment(value: unknown): string {
  const text = String(value)
  if (text === '' || text.split(/[\\/]/).some(isDotPiece)) {
    throw new Error(`Invalid path parameter value: ${JSON.stringify(text)}`)
  }
  return encodeURIComponent(text)
}

function isDotPiece(piece: string): boolean {
  const plain = piece
    .replace(/[\t\n\r]/g, '')
    .replace(/%2e/gi, '.')
    .replace(/[;?#][\s\S]*$/, '')
  return plain === '.' || plain === '..'
}
