import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { main } from '../connect.mjs'
import { keyPath, readKey, saveKey } from '../key-store.mjs'
import { fromContainer, intelligenceSettings, OPENBOT_IMAGE, secretsPath } from '../agents/openbot.mjs'

const API = 'https://api.example.test/v1'
const MODEL_URL = 'https://models.example.test/v3/compat'
const PROV = 'prov_E4YWS8H8'

interface Started {
  command: string
  args: string[]
  env: Record<string, string>
}

let env: Record<string, string>
let said: string[]
let started: Started[]
let opened: unknown[]
let claims: unknown[]
let revoked: boolean
let spendReads: number
let listing: Record<string, unknown>
let lookups: string[]
let handles: Record<string, string>

const MODEL_FLAGS = ['--model-url', MODEL_URL, '--model', 'aws/claude-sonnet-4-6-eu']

function launch(argv: string[]) {
  return main(['launch', ...argv], {
    env,
    out: () => undefined,
    say: (text: string) => said.push(text),
    sleep: async () => undefined,
    run: async (s: Started) => {
      started.push(s)
      return 0
    },
  }) as Promise<number>
}

beforeEach(async () => {
  const home = await mkdtemp(join(tmpdir(), 'launch-home-'))
  env = {
    SOLVAPAY_HOME: join(home, '.solvapay'),
    PATH: '/usr/bin',
    ANTHROPIC_API_KEY: 'sk-ant-users-own',
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
  }
  said = []
  started = []
  opened = []
  revoked = false
  spendReads = 0
  lookups = []
  handles = { opper: PROV, 'opper.ai': PROV }
  listing = { providerRef: PROV, anthropicBaseUrl: MODEL_URL, defaultModel: 'claude-haiku-4-5' }
  claims = [
    { status: 'pending', retryAfterSeconds: 3 },
    { status: 'approved', agentKey: 'agk_SECRET', agentRef: 'agt_CLAUDE01', providerRef: PROV, merchantName: 'Opper' },
  ]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.slice(API.length)
    if (path.startsWith('/agent/spend?since=')) {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer agk_SECRET')
      spendReads++
      return revoked
        ? Response.json({ message: 'Unknown or revoked agent key' }, { status: 401 })
        : Response.json({
            agentRef: 'agt_CLAUDE01',
            providerRef: PROV,
            since: 'x',
            // The check before launch, then one read while the last call is still settling.
            calls: spendReads === 2 ? 1 : 2,
            inFlight: spendReads === 2 ? 1 : 0,
            spent: { amount: spendReads === 2 ? '0.0012' : '0.0042', currency: 'USD' },
          })
    }
    if (path.startsWith('/catalog/merchants/')) {
      const handle = decodeURIComponent(path.slice('/catalog/merchants/'.length))
      lookups.push(handle)
      return handles[handle]
        ? Response.json({ ...listing, providerRef: handles[handle], handle })
        : Response.json({ message: `No merchant in the catalog is called ${handle}` }, { status: 404 })
    }
    if (path === `/catalog/listings/${PROV}`) {
      return Response.json(listing)
    }
    if (path === '/agent/connect-requests' && init?.method === 'POST') {
      opened.push(JSON.parse(String(init.body)))
      return Response.json(
        {
          userCode: 'KQ7M-RX4D',
          verificationUrl: 'https://account.example.test/c/KQ7M-RX4D',
          pollSecret: 'poll-secret-0123456789',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        },
        { status: 201 },
      )
    }
    if (path === '/agent/connect-requests/claims') return Response.json(claims.shift() ?? { status: 'claimed' })
    return new Response('not found', { status: 404 })
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('launch claude', () => {
  it('connects when no key is saved, then starts Claude Code paying with the key', async () => {
    expect(await launch(['claude', PROV, '--api', API, ...MODEL_FLAGS, '--', '-p', 'say hi'])).toBe(0)

    expect(opened).toEqual([{ providerRef: PROV, name: 'Claude Code', client: 'claude' }])
    expect(said.join('\n')).toContain('https://account.example.test/c/KQ7M-RX4D')
    expect(said.join('\n')).not.toContain('agk_SECRET')
    expect((await stat(keyPath(env, PROV))).mode & 0o777).toBe(0o600)

    const [claude] = started
    expect(claude.command).toBe('claude')
    expect(claude.args).toEqual([
      '--setting-sources',
      'project,local',
      '--settings',
      '{"env":{"ANTHROPIC_API_KEY":""}}',
      '-p',
      'say hi',
    ])
    expect(claude.env).toMatchObject({
      PATH: '/usr/bin',
      ANTHROPIC_BASE_URL: MODEL_URL,
      ANTHROPIC_AUTH_TOKEN: 'agk_SECRET',
      ANTHROPIC_MODEL: 'aws/claude-sonnet-4-6-eu',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      CLAUDE_CONFIG_DIR: join(env.SOLVAPAY_HOME, 'agents', 'claude', PROV),
    })
    expect(claude.env).not.toHaveProperty('ANTHROPIC_API_KEY')
    expect(said.join('\n')).toContain('Approve this connection on your phone or in a browser:')
    expect(spendReads).toBe(3)
    expect(said.at(-1)).toBe('This session: 2 paid calls, 0.0042 USD, paid by agent agt_CLAUDE01 through SolvaPay.')
  })

  it("takes the model API and model from the merchant's catalog listing", async () => {
    expect(await launch(['claude', PROV, '--api', API])).toBe(0)
    expect(started[0].env).toMatchObject({ ANTHROPIC_BASE_URL: MODEL_URL, ANTHROPIC_MODEL: 'claude-haiku-4-5' })
    expect(await launch(['claude', PROV, '--api', API, '--model', 'claude-sonnet-4-6'])).toBe(0)
    expect(started[1].env.ANTHROPIC_MODEL).toBe('claude-sonnet-4-6')
  })

  it("marks Claude Code's first-run setup done in its own config, keeping what Claude Code saved", async () => {
    const configDir = join(env.SOLVAPAY_HOME, 'agents', 'claude', PROV)
    await launch(['claude', PROV, '--api', API, ...MODEL_FLAGS])
    const file = join(configDir, '.claude.json')
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ hasCompletedOnboarding: true })
    expect((await stat(file)).mode & 0o777).toBe(0o600)

    await writeFile(file, JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark', projects: { '/x': {} } }))
    await launch(['claude', PROV, '--api', API, ...MODEL_FLAGS])
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ hasCompletedOnboarding: true, theme: 'dark', projects: { '/x': {} } })
  })

  it('launches straight away with a saved key, without connecting again', async () => {
    await saveKey(env, { providerRef: PROV, agentKey: 'agk_SECRET', agentRef: 'agt_A', merchantName: 'Opper', api: API })
    expect(await launch(['claude', PROV, ...MODEL_FLAGS])).toBe(0)
    expect(opened).toEqual([])
    expect(started).toHaveLength(1)
  })

  it('fails before Claude Code starts when the key was revoked', async () => {
    await saveKey(env, { providerRef: PROV, agentKey: 'agk_SECRET', agentRef: 'agt_A', merchantName: 'Opper', api: API })
    revoked = true
    await expect(launch(['claude', PROV, ...MODEL_FLAGS])).rejects.toThrow(/SolvaPay refused this machine's agent key \(401/)
    expect(started).toEqual([])
    expect((await readKey(env, PROV)).agentKey).toBe('agk_SECRET')
  })

  it('says to launch again when the connection expires', async () => {
    claims = [{ status: 'expired' }]
    await expect(launch(['claude', PROV, '--api', API, ...MODEL_FLAGS])).rejects.toThrow(
      'The connection expired before it was approved. Launch again for a new link.',
    )
    expect(started).toEqual([])
  })

  it('stops when the owner turns the connection down', async () => {
    claims = [{ status: 'denied' }]
    await expect(launch(['claude', PROV, '--api', API, ...MODEL_FLAGS])).rejects.toThrow(
      'You turned this connection down, so nothing was started. Launch again to ask once more.',
    )
    expect(started).toEqual([])
    expect(await readKey(env, PROV)).toBeNull()
  })

  it('fails when neither the flags nor the listing name a model API and model, or the agent is unknown', async () => {
    listing = { providerRef: PROV }
    await expect(launch(['claude', PROV, '--api', API])).rejects.toThrow("listing names no model API: pass --model-url")
    await expect(launch(['claude', PROV, '--api', API, '--model-url', MODEL_URL])).rejects.toThrow('listing names no default model')
    await expect(launch(['cursor', PROV, ...MODEL_FLAGS])).rejects.toThrow('launch needs the agent, one of: claude, hermes')
    expect(opened).toEqual([])
  })
})

describe('the merchant by its launch name', () => {
  it('finds the merchant whose launch name it is, exactly', async () => {
    expect(await launch(['claude', 'opper', '--api', API])).toBe(0)
    expect(lookups).toEqual(['opper'])
    expect(opened).toEqual([{ providerRef: PROV, name: 'Claude Code', client: 'claude' }])
    expect(await readKey(env, PROV)).not.toBeNull()

    expect(await launch(['claude', 'Opper.AI', '--api', API])).toBe(0)
    expect(lookups).toEqual(['opper', 'opper.ai'])
    expect(opened).toHaveLength(1)
  })

  it('takes a providerRef as it is, without a lookup', async () => {
    expect(await launch(['claude', PROV, '--api', API])).toBe(0)
    expect(lookups).toEqual([])
  })

  it('refuses a name no merchant claimed, even one that starts like it', async () => {
    await expect(launch(['claude', 'opp', '--api', API])).rejects.toThrow(
      'No merchant in the SolvaPay catalog is called "opp". Use its launch name or its prov_… reference.',
    )
    expect(opened).toEqual([])
  })
})

describe('the spend on exit', () => {
  it('says how many calls had not settled when it stopped waiting', async () => {
    await saveKey(env, { providerRef: PROV, agentKey: 'agk_SECRET', agentRef: 'agt_A', merchantName: 'Opper', api: API })
    vi.stubGlobal('fetch', async (url: string) =>
      Response.json({ agentRef: 'agt_A', providerRef: PROV, since: url, calls: 1, inFlight: 2, spent: { amount: '0.001', currency: 'USD' } }),
    )
    const now = vi.spyOn(Date, 'now')
    let clock = 0
    now.mockImplementation(() => (clock += 1_000))
    expect(await launch(['claude', PROV, ...MODEL_FLAGS])).toBe(0)
    now.mockRestore()
    expect(said.at(-1)).toBe(
      'This session: 1 paid call, 0.001 USD, paid by agent agt_A through SolvaPay. 2 more not settled yet, so not in this total.',
    )
  })
})

describe('plain refusals', () => {
  it("says plainly that live agent payments aren't open yet when the key is refused for it", async () => {
    await saveKey(env, { providerRef: PROV, agentKey: 'agk_SECRET', agentRef: 'agt_A', merchantName: 'Opper', api: API })
    vi.stubGlobal('fetch', async () =>
      Response.json({ code: 'agent_live_disabled', message: 'Live agent payments are switched off' }, { status: 403 }),
    )
    await expect(launch(['claude', PROV, ...MODEL_FLAGS])).rejects.toThrow("Live agent payments aren't open yet. Use sandbox")
  })
})

describe('launch hermes', () => {
  it("puts the key and the merchant's model provider in Hermes's home, then starts a chat on it", async () => {
    env.HERMES_HOME = join(env.SOLVAPAY_HOME, '..', '.hermes')
    expect(await launch(['hermes', PROV, '--api', API, '--', '-q', 'say hi'])).toBe(0)

    expect(opened).toEqual([{ providerRef: PROV, name: 'Hermes', client: 'hermes' }])
    const [hermes] = started
    expect(hermes.command).toBe('hermes')
    expect(hermes.args).toEqual(['chat', '--model', 'custom:opper:claude-haiku-4-5', '-q', 'say hi'])
    expect(await readFile(join(env.HERMES_HOME, '.env'), 'utf8')).toBe('SOLVAPAY_KEY_PROV_E4YWS8H8=agk_SECRET\n')
    expect(await readFile(join(env.HERMES_HOME, 'config.yaml'), 'utf8')).toContain(
      `providers:\n  opper:\n    api: ${MODEL_URL}\n    transport: anthropic_messages\n    key_env: SOLVAPAY_KEY_PROV_E4YWS8H8`,
    )
    expect(said.join('\n')).not.toContain('agk_SECRET')
  })

  it('runs another command in place of the agent when SOLVAPAY_AGENT_BIN is set', async () => {
    env.HERMES_HOME = join(env.SOLVAPAY_HOME, '..', '.hermes')
    env.SOLVAPAY_AGENT_BIN = '/lab/hermes-sandbox.sh'
    await launch(['hermes', PROV, '--api', API])
    expect(started[0].command).toBe('/lab/hermes-sandbox.sh')
    expect(started[0].args[0]).toBe('chat')
  })
})

describe('launch openbot', () => {
  let execs: string[][]
  let browsed: string[][]
  let dockerUp: boolean
  let port: string

  /** A port nothing listens on, found by listening and letting go. */
  async function freePort() {
    const server = createServer()
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    await new Promise(resolve => server.close(resolve))
    return String(port)
  }

  function launchOpenbot(argv: string[]) {
    return main(['launch', 'openbot', PROV, '--api', API, '--port', port, ...argv], {
      env,
      out: () => undefined,
      say: (text: string) => said.push(text),
      sleep: async () => undefined,
      // OpenBot runs until Ctrl-C; long enough here for it to answer on its port.
      run: async (s: Started) => {
        started.push(s)
        await new Promise(resolve => setTimeout(resolve, 30))
        return 0
      },
      exec: async (command: string, args: string[]) => {
        execs.push([command, ...args])
        return dockerUp ? { code: 0, output: '27.3.1\n' } : { code: 1, output: 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock.\n' }
      },
      open: async (command: string, args: string[]) => {
        browsed.push([command, ...args])
        return true
      },
    }) as Promise<number>
  }

  beforeEach(async () => {
    execs = []
    browsed = []
    dockerUp = true
    port = await freePort()
    listing = { providerRef: PROV, anthropicBaseUrl: 'http://localhost:3040/v3/compat', defaultModel: 'vertexai/claude-sonnet-5-5-eu' }
    Object.assign(env, {
      INTELLIGENCE_API_URL: 'http://localhost:62804',
      INTELLIGENCE_GATEWAY_WS_URL: 'ws://127.0.0.1:62806/socket',
      CPK_INTELLIGENCE_API_KEY: 'cpk-SECRET',
    })
    const api = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
      String(url) === `http://127.0.0.1:${port}/health` ? new Response('ok') : api(url, init),
    )
  })

  it('runs OpenBot in Docker on the merchant\'s model API, secrets by name only, then opens it signed in', async () => {
    expect(await launchOpenbot([])).toBe(0)

    expect(opened).toEqual([{ providerRef: PROV, name: 'OpenBot', client: 'openbot' }])
    expect(execs).toEqual([['docker', 'info', '--format', '{{.ServerVersion}}']])
    const [docker] = started
    expect(docker.command).toBe('docker')
    expect(docker.args.slice(0, 10)).toEqual([
      'run', '--rm', '--name', `solvapay-openbot-${port}`,
      '-p', `127.0.0.1:${port}:3001`,
      '--add-host', 'host.docker.internal:host-gateway',
      '-v', 'openbot-data:/var/lib/postgresql',
    ])
    expect(docker.args.at(-1)).toBe(OPENBOT_IMAGE)
    const settings = docker.args.filter((_, i) => docker.args[i - 1] === '-e')
    expect(settings).toEqual([
      'BOT_PROVIDER=anthropic',
      // The clone on this machine, as the container reaches it.
      'ANTHROPIC_BASE_URL=http://host.docker.internal:3040/v3/compat',
      'BOT_MODEL=vertexai/claude-sonnet-5-5-eu',
      'ROUTER_MODEL=vertexai/claude-sonnet-5-5-eu',
      'OPENBOT_SINGLE_USER=true',
      'EMBEDDED_POSTGRES=on',
      'OPENBOT_LEARNING_AUTO_ASSIGN=false',
      `OPENBOT_PUBLIC_URL=http://localhost:${port}`,
      'INTELLIGENCE_API_URL=http://host.docker.internal:62804',
      'INTELLIGENCE_GATEWAY_WS_URL=ws://host.docker.internal:62806/socket',
      'INTELLIGENCE_GATEWAY_PROXY=on',
      'ANTHROPIC_API_KEY',
      'KEY_ENCRYPTION_KEY',
      'OPENBOT_INSTALL_TOKEN',
      'CPK_INTELLIGENCE_API_KEY',
    ])
    // The values Docker reads by name: never in argv, never said.
    const kept = JSON.parse(await readFile(secretsPath(env, 'openbot-data'), 'utf8'))
    expect(docker.env).toMatchObject({
      ANTHROPIC_API_KEY: 'agk_SECRET',
      KEY_ENCRYPTION_KEY: kept.keyEncryptionKey,
      OPENBOT_INSTALL_TOKEN: kept.installToken,
      CPK_INTELLIGENCE_API_KEY: 'cpk-SECRET',
    })
    expect(Buffer.from(kept.keyEncryptionKey, 'base64')).toHaveLength(32)
    expect((await stat(secretsPath(env, 'openbot-data'))).mode & 0o777).toBe(0o600)
    for (const secret of ['agk_SECRET', 'cpk-SECRET', kept.keyEncryptionKey, kept.installToken]) {
      expect(docker.args.join(' ')).not.toContain(secret)
      expect(said.join('\n')).not.toContain(secret)
    }

    expect(browsed).toHaveLength(1)
    expect(browsed[0].at(-1)).toBe(
      `http://localhost:${port}/api/install/enter?token=${encodeURIComponent(kept.installToken)}&to=/`,
    )
    expect(said.join('\n')).toContain('local CopilotKit Intelligence')
    expect(said.at(-1)).toBe('This session: 2 paid calls, 0.0042 USD, paid by agent agt_CLAUDE01 through SolvaPay.')
  })

  it('keeps the same database keys from one launch to the next, per volume', async () => {
    await launchOpenbot([])
    await launchOpenbot(['--no-browser'])
    await launchOpenbot(['--data', 'openbot-demo', '--no-browser'])
    const keyOf = (s: Started) => s.env.KEY_ENCRYPTION_KEY
    expect(keyOf(started[1])).toBe(keyOf(started[0]))
    expect(keyOf(started[2])).not.toBe(keyOf(started[0]))
    expect(started[2].args).toContain('openbot-demo:/var/lib/postgresql')
    // --no-browser says where the sign-in token is, without it.
    expect(browsed).toHaveLength(1)
    expect(said.join('\n')).toContain(`Its sign-in link holds the install token in ${secretsPath(env, 'openbot-demo')}`)
  })

  it('passes managed Intelligence as it is, without the gateway proxy', async () => {
    Object.assign(env, {
      INTELLIGENCE_API_URL: 'https://api.intelligence.copilotkit.ai',
      INTELLIGENCE_GATEWAY_WS_URL: 'wss://realtime.intelligence.copilotkit.ai',
    })
    await launchOpenbot(['--no-browser'])
    expect(started[0].args).toContain('INTELLIGENCE_API_URL=https://api.intelligence.copilotkit.ai')
    expect(started[0].args.some(a => a.startsWith('INTELLIGENCE_GATEWAY_PROXY'))).toBe(false)
  })

  it('stops before starting anything when Docker, Intelligence or the port is missing', async () => {
    dockerUp = false
    await expect(launchOpenbot([])).rejects.toThrow('Docker is not running (Cannot connect to the Docker daemon')
    dockerUp = true

    delete env.CPK_INTELLIGENCE_API_KEY
    await expect(launchOpenbot([])).rejects.toThrow(/CPK_INTELLIGENCE_API_KEY not set\.\nOpenBot needs CopilotKit Intelligence/)
    env.CPK_INTELLIGENCE_API_KEY = 'cpk-SECRET'

    const taken = createServer()
    await new Promise<void>(resolve => taken.listen(Number(port), '127.0.0.1', resolve))
    try {
      await expect(launchOpenbot([])).rejects.toThrow(`Port ${port} is taken. Launch with --port <another>`)
    } finally {
      await new Promise(resolve => taken.close(resolve))
    }
    await expect(launchOpenbot(['--port', 'abc'])).rejects.toThrow('--port must be a port number')
    expect(started).toHaveLength(0)
  })

  it('reads Intelligence from the .env that local connect writes, the environment winning', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'openbot-cwd-'))
    await writeFile(
      join(dir, '.env'),
      'INTELLIGENCE_API_URL=http://localhost:1111\nINTELLIGENCE_GATEWAY_WS_URL=ws://localhost:2222\nCPK_INTELLIGENCE_API_KEY=cpk-from-file\n',
    )
    const read = await intelligenceSettings({ INTELLIGENCE_API_URL: 'http://127.0.0.1:3333' }, dir)
    expect(read).toEqual({
      mode: 'local',
      values: {
        INTELLIGENCE_API_URL: 'http://host.docker.internal:3333',
        INTELLIGENCE_GATEWAY_WS_URL: 'ws://host.docker.internal:2222',
        INTELLIGENCE_GATEWAY_PROXY: 'on',
      },
      key: 'cpk-from-file',
    })
  })

  describe('--bot', () => {
    const BOT_PROV = 'prov_SKARGARD1'
    const BOT_URL = 'http://localhost:3160/agent'
    let openbotCalls: { method: string; path: string; headers: Headers; body?: Record<string, unknown> }[]
    let botsInOpenBot: Record<string, unknown>[]
    let refuseWrite: boolean

    beforeEach(() => {
      openbotCalls = []
      botsInOpenBot = []
      refuseWrite = false
      // The Bot's merchant is connected second, with a key of its own.
      claims.push(
        { status: 'approved', agentKey: 'agk_BOT_SECRET', agentRef: 'agt_BOT01', providerRef: BOT_PROV, merchantName: 'Skärgård Guide' },
      )
      const solvapay = globalThis.fetch
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const address = new URL(String(url))
        if (address.host === `127.0.0.1:${port}` && address.pathname !== '/health') {
          const call = {
            method: init?.method ?? 'GET',
            path: `${address.pathname}${address.search}`,
            headers: new Headers(init?.headers),
            ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}),
          }
          openbotCalls.push(call)
          if (address.pathname === '/api/install/enter') {
            return new Response(null, { status: 302, headers: [['location', '/'], ['set-cookie', 'openbot_session=s3ss10n; Path=/; HttpOnly']] })
          }
          if (call.headers.get('cookie') !== 'openbot_session=s3ss10n') return Response.json({ error: { message: 'Sign in first.' } }, { status: 401 })
          if (address.pathname === '/api/v2/organizations/default/bots' && call.method === 'GET') {
            return Response.json({ bots: botsInOpenBot, nextCursor: null })
          }
          if (refuseWrite) return Response.json({ error: { message: 'The address did not answer.' } }, { status: 422 })
          return Response.json({ id: 'agent_new' }, { status: call.method === 'POST' ? 201 : 200 })
        }
        if (address.pathname.endsWith('/agent/spend') && new Headers(init?.headers).get('authorization') === 'Bearer agk_BOT_SECRET') {
          return Response.json({ agentRef: 'agt_BOT01', providerRef: BOT_PROV, since: 'x', calls: 3, inFlight: 0, spent: { amount: '0.15', currency: 'USD' } })
        }
        return solvapay(url, init)
      })
    })

    const BOT_FLAGS = ['--bot', BOT_PROV, '--bot-url', BOT_URL, '--bot-title', '$0.05 an answer, paid with SolvaPay', '--no-browser']

    it("connects the Bot's merchant too, then adds its agent to OpenBot with that key as the Bot's header", async () => {
      expect(await launchOpenbot(BOT_FLAGS)).toBe(0)

      expect(opened).toEqual([
        { providerRef: PROV, name: 'OpenBot', client: 'openbot' },
        { providerRef: BOT_PROV, name: 'OpenBot', client: 'openbot' },
      ])
      const kept = JSON.parse(await readFile(secretsPath(env, 'openbot-data'), 'utf8'))
      expect(openbotCalls.map(c => `${c.method} ${c.path.split('?')[0]}`)).toEqual([
        'GET /api/install/enter',
        'GET /api/v2/organizations/default/bots',
        'POST /api/v2/organizations/default/bots',
      ])
      expect(openbotCalls[0].path).toBe(`/api/install/enter?token=${encodeURIComponent(kept.installToken)}&to=/`)
      const create = openbotCalls[2]
      expect(create.body).toEqual({
        name: 'Skärgård Guide',
        title: '$0.05 an answer, paid with SolvaPay',
        roleDescription: "Skärgård Guide's own agent. Each answer is paid with your SolvaPay agent key, within the budget you set.",
        visibility: 'private',
        // The Bot on this machine, as OpenBot's container reaches it.
        endpoint: 'http://host.docker.internal:3160/agent',
        auth: { value: 'Bearer agk_BOT_SECRET' },
      })
      expect(create.headers.get('origin')).toBe(`http://localhost:${port}`)
      expect(create.headers.get('idempotency-key')).toMatch(/^[0-9a-f-]{36}$/)

      // The Bot's key goes only in that request: not to Docker, not on screen.
      const [docker] = started
      expect(JSON.stringify(docker)).not.toContain('agk_BOT_SECRET')
      expect(said.join('\n')).not.toContain('agk_BOT_SECRET')
      expect(said.join('\n')).toContain(
        'Added the Bot "Skärgård Guide" in OpenBot at http://host.docker.internal:3160/agent, paid by agent agt_BOT01 through SolvaPay.',
      )
      expect(said.slice(-2)).toEqual([
        'This session: 2 paid calls, 0.0042 USD, paid by agent agt_CLAUDE01 through SolvaPay.',
        "Skärgård Guide's Bot: 3 paid calls, 0.15 USD, paid by agent agt_BOT01 through SolvaPay.",
      ])
    })

    it('changes the Bot it added before, so launching again keeps one Bot with the current key', async () => {
      botsInOpenBot = [
        { id: 'agent_other', name: 'Skärgård Guide', mine: false },
        { id: 'agent_ours', name: 'Skärgård Guide', mine: true },
      ]
      await launchOpenbot(BOT_FLAGS)
      const write = openbotCalls.at(-1)!
      expect(`${write.method} ${write.path}`).toBe('PATCH /api/v2/organizations/default/bots/agent_ours')
      expect(write.body?.auth).toEqual({ value: 'Bearer agk_BOT_SECRET' })
      expect(said.join('\n')).toContain('Updated the Bot "Skärgård Guide" in OpenBot')
    })

    it('says so when OpenBot refuses the Bot, and keeps OpenBot running', async () => {
      refuseWrite = true
      expect(await launchOpenbot(BOT_FLAGS)).toBe(0)
      expect(said.join('\n')).toContain(
        'Could not add the Bot "Skärgård Guide" to OpenBot: OpenBot refused the Bot at http://host.docker.internal:3160/agent (422: The address did not answer.). Is Skärgård Guide\'s agent running?',
      )
      expect(said.join('\n')).not.toContain('agk_BOT_SECRET')
      expect(said.at(-1)).toContain("Skärgård Guide's Bot: 3 paid calls")
    })

    it('refuses a --bot it cannot carry out before connecting or starting anything', async () => {
      await expect(launchOpenbot(['--bot', BOT_PROV])).rejects.toThrow(`--bot needs --bot-url <the Bot's AG-UI address>: ${BOT_PROV}'s agent is not in the catalog`)
      await expect(launchOpenbot(['--bot-url', BOT_URL])).rejects.toThrow('--bot-url goes with --bot')
      await expect(launchOpenbot(['--bot', BOT_PROV, '--bot-url', 'ftp://host/agent'])).rejects.toThrow('--bot-url must be an http or https address')
      await expect(
        main(['launch', 'claude', PROV, '--api', API, '--bot', BOT_PROV, '--bot-url', BOT_URL], { env, say: () => undefined }),
      ).rejects.toThrow('--bot adds a paid Bot to OpenBot, so it goes with launch openbot (got launch claude)')
      expect(opened).toEqual([])
      expect(started).toEqual([])
    })

    it('refuses the merchant OpenBot already pays as the Bot', async () => {
      await expect(launchOpenbot(['--bot', PROV, '--bot-url', BOT_URL])).rejects.toThrow(
        `--bot names ${PROV}, the merchant OpenBot already pays for its model`,
      )
      expect(started).toEqual([])
    })
  })

  it('rewrites only addresses on this machine for the container', () => {
    expect(fromContainer('http://localhost:3040/v3/compat')).toBe('http://host.docker.internal:3040/v3/compat')
    expect(fromContainer('http://127.0.0.1:62804')).toBe('http://host.docker.internal:62804')
    expect(fromContainer('https://opper-api.example.test/v3/compat')).toBe('https://opper-api.example.test/v3/compat')
  })
})

describe('connect --client claude', () => {
  it('saves the key and says how to launch', async () => {
    const out: string[] = []
    const deps = { env, out: (t: string) => out.push(t), sleep: async () => undefined }
    await main(['connect', PROV, '--client', 'claude', '--api', API, ...MODEL_FLAGS], deps)
    expect(await main(['connect', PROV], deps)).toBe(0)
    expect((await readKey(env, PROV)).agentKey).toBe('agk_SECRET')
    expect(out.at(-1)).toContain(`npx solvapay launch claude ${PROV} --model-url ${MODEL_URL}`)
    expect(out.join('\n')).not.toContain('agk_SECRET')
  })
})
