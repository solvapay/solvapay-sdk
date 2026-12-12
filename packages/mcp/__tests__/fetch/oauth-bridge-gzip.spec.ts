/**
 * The fetch bridge on Node: SolvaPay gzips `/v1/customer/auth/token`, Node's
 * fetch (undici) decodes the body but keeps `content-encoding: gzip` and the
 * compressed `content-length`. A Node adapter that copies every header of
 * the bridge's Response then sends plain JSON labelled gzip, and the MCP
 * client can't read the token. These tests run the whole path over real
 * sockets: a gzipping upstream, the bridge with the real global fetch, a
 * header-copying `node:http` adapter, and a client fetch.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOAuthRevokeHandler, createOAuthTokenHandler } from '../../src/fetch/oauth-bridge'

const tokenBody = { access_token: 'AT_gzip', token_type: 'Bearer', expires_in: 3600 }

function listen(server: Server): Promise<string> {
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      resolve(`http://127.0.0.1:${port}`)
    })
  })
}

function close(server: Server): Promise<void> {
  return new Promise(resolve => server.close(() => resolve()))
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

/** A Node adapter that copies every header of the Web Response, as most do. */
async function sendWeb(res: ServerResponse, web: Response): Promise<void> {
  res.statusCode = web.status
  web.headers.forEach((value, name) => res.setHeader(name, value))
  res.end(Buffer.from(await web.arrayBuffer()))
}

let upstream: Server
let upstreamUrl: string
let bridge: Server
let bridgeUrl: string
let lastBridgeResponse: Response | undefined

beforeAll(async () => {
  upstream = createServer((req, res) => {
    void readBody(req).then(() => {
      if (req.url?.endsWith('/revoke')) {
        res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
        res.end(gzipSync(JSON.stringify({ revoked: true })))
        return
      }
      const gz = gzipSync(JSON.stringify(tokenBody))
      res.writeHead(200, {
        'content-type': 'application/json',
        'content-encoding': 'gzip',
        'content-length': String(gz.length),
      })
      res.end(gz)
    })
  })
  upstreamUrl = await listen(upstream)

  const token = createOAuthTokenHandler({ apiBaseUrl: upstreamUrl })
  const revoke = createOAuthRevokeHandler({ apiBaseUrl: upstreamUrl })
  bridge = createServer((req, res) => {
    void readBody(req).then(async body => {
      const webReq = new Request(`http://127.0.0.1${req.url}`, {
        method: req.method,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
      })
      const webRes = (await token(webReq)) ?? (await revoke(webReq))
      if (!webRes) {
        res.statusCode = 404
        res.end()
        return
      }
      lastBridgeResponse = webRes.clone()
      await sendWeb(res, webRes)
    })
  })
  bridgeUrl = await listen(bridge)
})

afterAll(async () => {
  await Promise.all([close(bridge), close(upstream)])
})

describe('fetch OAuth bridge behind a Node adapter, gzipped upstream', () => {
  it('drops upstream encoding headers so the client can read the token', async () => {
    const res = await fetch(`${bridgeUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=authorization_code&code=abc&code_verifier=v',
    })

    expect(res.status).toBe(200)
    expect(lastBridgeResponse!.headers.get('content-encoding')).toBeNull()
    expect(lastBridgeResponse!.headers.get('content-length')).toBeNull()
    expect(lastBridgeResponse!.headers.get('transfer-encoding')).toBeNull()
    expect(lastBridgeResponse!.headers.get('connection')).toBeNull()
    expect(lastBridgeResponse!.headers.get('content-type')).toBe('application/json')
    expect(res.headers.get('content-encoding')).toBeNull()
    expect(await res.json()).toEqual(tokenBody)
  })

  it('does the same for /oauth/revoke', async () => {
    const res = await fetch(`${bridgeUrl}/oauth/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'token=AT_gzip',
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('content-encoding')).toBeNull()
    expect(await res.json()).toEqual({ revoked: true })
  })
})
