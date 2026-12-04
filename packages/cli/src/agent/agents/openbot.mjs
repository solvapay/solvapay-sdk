// OpenBot (CopilotKit's self-hosted assistant) in Docker, every model call
// paid with the agent key. The key lives only in the container's environment:
// nothing is written to OpenBot's own settings. What a launch keeps is the
// database volume and, beside it, the two random values OpenBot needs to read
// that database again (`~/.solvapay/openbot/<volume>.json`, mode 600).
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { solvapayHome } from '../key-store.mjs'

/**
 * The OpenBot image, pinned: v1.2.3, the release the launch was checked on.
 * `SOLVAPAY_OPENBOT_IMAGE` runs another.
 */
export const OPENBOT_IMAGE =
  'ghcr.io/copilotkit/openbot@sha256:dc918677149efd478bd0761dd2ddee2db9b3ba2bbf521c0e9e5af91a045541f0'
export const DEFAULT_PORT = 3001
export const DEFAULT_VOLUME = 'openbot-data'
/** How long OpenBot may take to answer on its port after it starts, its database included. */
const READY_WITHIN_MS = 180_000

/** Passed to Docker by name only, so their values never show in the process list. */
const SECRETS = ['ANTHROPIC_API_KEY', 'KEY_ENCRYPTION_KEY', 'OPENBOT_INSTALL_TOKEN', 'CPK_INTELLIGENCE_API_KEY']

const INTELLIGENCE_HELP = [
  'OpenBot needs CopilotKit Intelligence. Either:',
  '  local: run `npx copilotkit@latest local setup`, then `npx copilotkit@latest local connect` in this folder (it writes .env here), and launch again from it;',
  '  managed: set INTELLIGENCE_API_URL=https://api.intelligence.copilotkit.ai, INTELLIGENCE_GATEWAY_WS_URL=wss://realtime.intelligence.copilotkit.ai and CPK_INTELLIGENCE_API_KEY (from `npx copilotkit@latest project select`).',
].join('\n')

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** An address on this machine as the container reaches it; any other as it is. */
export function fromContainer(address) {
  const url = new URL(address)
  if (!LOOPBACK.has(url.hostname)) return address
  url.hostname = 'host.docker.internal'
  // URL keeps a path of "/" the caller did not write; give back what they wrote.
  const out = url.toString()
  return address.endsWith('/') || url.pathname !== '/' ? out : out.replace(/\/$/, '')
}

/**
 * CopilotKit Intelligence, from the environment or the `.env` that `local
 * connect` writes in the current folder; the environment wins. Local
 * Intelligence runs on this machine, so the container reaches it at
 * host.docker.internal, through OpenBot's gateway proxy.
 */
export async function intelligenceSettings(env, cwd) {
  const file = join(cwd, '.env')
  const fromFile = existsSync(file) ? parseEnv(await readFile(file, 'utf8')) : {}
  const read = name => env[name]?.trim() || fromFile[name]?.trim() || ''
  const apiUrl = read('INTELLIGENCE_API_URL')
  const wsUrl = read('INTELLIGENCE_GATEWAY_WS_URL')
  const key = read('CPK_INTELLIGENCE_API_KEY') || read('INTELLIGENCE_API_KEY')
  const missing = [
    !apiUrl && 'INTELLIGENCE_API_URL',
    !wsUrl && 'INTELLIGENCE_GATEWAY_WS_URL',
    !key && 'CPK_INTELLIGENCE_API_KEY',
  ].filter(Boolean)
  if (missing.length) throw new Error(`${missing.join(', ')} not set.\n${INTELLIGENCE_HELP}`)
  for (const [name, value] of [['INTELLIGENCE_API_URL', apiUrl], ['INTELLIGENCE_GATEWAY_WS_URL', wsUrl]]) {
    if (!URL.canParse(value)) throw new Error(`${name} is not an address: ${value}`)
  }
  const local = LOOPBACK.has(new URL(apiUrl).hostname)
  return {
    mode: local ? 'local' : 'managed',
    values: {
      INTELLIGENCE_API_URL: fromContainer(apiUrl),
      INTELLIGENCE_GATEWAY_WS_URL: fromContainer(wsUrl),
      ...(local ? { INTELLIGENCE_GATEWAY_PROXY: 'on' } : {}),
    },
    key,
  }
}

/** The values OpenBot needs to open its database again: made with the volume, kept beside it. */
export function secretsPath(env, volume) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(volume)) throw new Error(`Not a Docker volume name: ${volume}`)
  return join(solvapayHome(env), 'openbot', `${volume}.json`)
}

export async function openbotSecrets(env, volume) {
  const path = secretsPath(env, volume)
  if (existsSync(path)) {
    const kept = JSON.parse(await readFile(path, 'utf8'))
    if (typeof kept.keyEncryptionKey !== 'string' || typeof kept.installToken !== 'string') {
      throw new Error(`${path} is missing OpenBot's keys. It goes with the Docker volume ${volume}: remove both to start afresh.`)
    }
    return { path, ...kept }
  }
  const made = {
    volume,
    keyEncryptionKey: randomBytes(32).toString('base64'),
    installToken: randomBytes(24).toString('base64url'),
    createdAt: new Date().toISOString(),
  }
  await mkdir(join(path, '..'), { recursive: true, mode: 0o700 })
  await writeFile(path, `${JSON.stringify(made, null, 2)}\n`, { mode: 0o600 })
  await chmod(path, 0o600)
  return { path, ...made }
}

/** Resolves when nothing on this machine listens on the port; rejects naming --port otherwise. */
function portFree(port) {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', error =>
      reject(
        error.code === 'EADDRINUSE'
          ? new Error(`Port ${port} is taken. Launch with --port <another> to run OpenBot there.`)
          : error,
      ),
    )
    server.listen(port, '127.0.0.1', () => server.close(() => resolve()))
  })
}

function readPort(flags) {
  if (flags.port === undefined) return DEFAULT_PORT
  const port = Number(flags.port)
  if (!/^\d+$/.test(flags.port) || port < 1 || port > 65535) throw new Error(`--port must be a port number, got ${flags.port}`)
  return port
}

/** OpenBot's one organization in single-user mode. */
const ORGANIZATION = 'default'

/**
 * Signs in to the OpenBot on `port` with its install token, as the browser
 * does, and gives back the headers its API takes from that session.
 */
async function openbotSession(port, installToken, fetchImpl) {
  const signIn = await fetchImpl(
    `http://127.0.0.1:${port}/api/install/enter?token=${encodeURIComponent(installToken)}&to=/`,
    { redirect: 'manual' },
  )
  const cookie = signIn.headers
    .getSetCookie()
    .map(line => line.split(';')[0])
    .join('; ')
  if (!cookie) throw new Error(`OpenBot did not sign in with its install token (${signIn.status})`)
  return { cookie, origin: `http://localhost:${port}` }
}

/** What OpenBot said when it refused, without anything this launch sent. */
async function refusal(response) {
  const text = await response.text()
  let message
  try {
    const body = JSON.parse(text)
    message = body?.error?.message ?? body?.message
  } catch {
    // Not JSON: the status says enough.
  }
  return `${response.status}${typeof message === 'string' ? `: ${message.slice(0, 300)}` : ''}`
}

/**
 * Adds the merchant's agent to OpenBot as a private Bot at its AG-UI address,
 * with `Bearer <agent key>` as the header OpenBot sends on every run. The key
 * goes only in this request's body, to OpenBot on this machine, which stores
 * it encrypted. A Bot of that name the user already has is changed instead,
 * so launching again keeps one Bot with the current key.
 */
export async function addPaidBot({ port, installToken, bot, fetchImpl = fetch }) {
  const session = await openbotSession(port, installToken, fetchImpl)
  const base = `http://127.0.0.1:${port}/api/v2/organizations/${ORGANIZATION}/bots`
  const headers = { cookie: session.cookie, origin: session.origin }

  let existing
  let cursor
  do {
    const page = await fetchImpl(`${base}?limit=100${cursor ? `&cursor=${cursor}` : ''}`, { headers })
    if (!page.ok) throw new Error(`OpenBot did not list its Bots (${await refusal(page)})`)
    const { bots, nextCursor } = await page.json()
    existing = bots.find(b => b.mine && b.name === bot.merchantName)
    cursor = nextCursor
  } while (!existing && cursor)

  const fields = {
    name: bot.merchantName,
    title: bot.title ?? 'Paid with SolvaPay',
    roleDescription: `${bot.merchantName}'s own agent. Each answer is paid with your SolvaPay agent key, within the budget you set.`,
    visibility: 'private',
    endpoint: fromContainer(bot.url),
    auth: { value: `Bearer ${bot.agentKey}` },
  }
  const write = await fetchImpl(existing ? `${base}/${encodeURIComponent(existing.id)}` : base, {
    method: existing ? 'PATCH' : 'POST',
    headers: { ...headers, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(fields),
  })
  if (!write.ok) {
    throw new Error(`OpenBot refused the Bot at ${fields.endpoint} (${await refusal(write)}). Is ${bot.merchantName}'s agent running?`)
  }
  return { changed: Boolean(existing), endpoint: fields.endpoint }
}

/** The command that opens the default browser at `url` on this system. */
function browserCommand(url) {
  if (process.platform === 'darwin') return ['open', [url]]
  // Not `cmd /c start`: cmd would split the address at its `&`.
  if (process.platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler', url]]
  return ['xdg-open', [url]]
}

export const openbot = {
  name: 'openbot',
  client: 'openbot',
  displayName: 'OpenBot',
  /** Once `connect` is approved: the key is saved; OpenBot is started with launch. */
  async connected(_env, _state, answer, { npx }) {
    return [`Start OpenBot paying with it (needs Docker): ${npx} launch openbot ${answer.providerRef}`]
  },
  /**
   * `docker run` with OpenBot's settings: the merchant's model API for every
   * Bot and built-in agent, Intelligence, and its own two keys. Checks first
   * what it cannot supply (Docker, Intelligence, a free port).
   */
  async launch({ env, modelUrl, model, agentKey, args, flags, exec, bot, cwd = process.cwd() }) {
    const port = readPort(flags)
    const volume = flags.data ?? DEFAULT_VOLUME
    const docker = await exec('docker', ['info', '--format', '{{.ServerVersion}}'], env).catch(error => ({
      code: 1,
      output: error.message,
    }))
    if (docker.code !== 0) {
      throw new Error(`Docker is not running (${docker.output.trim().split('\n')[0]}). Start Docker Desktop, then run the command again.`)
    }
    const intelligence = await intelligenceSettings(env, cwd)
    await portFree(port)
    const secrets = await openbotSecrets(env, volume)
    const local = `http://localhost:${port}`

    const settings = {
      BOT_PROVIDER: 'anthropic',
      ANTHROPIC_BASE_URL: fromContainer(modelUrl),
      BOT_MODEL: model,
      ROUTER_MODEL: model,
      OPENBOT_SINGLE_USER: 'true',
      EMBEDDED_POSTGRES: 'on',
      OPENBOT_LEARNING_AUTO_ASSIGN: 'false',
      OPENBOT_PUBLIC_URL: local,
      ...intelligence.values,
    }
    const dockerArgs = [
      'run',
      '--rm',
      '--name',
      `solvapay-openbot-${port}`,
      // A single-user OpenBot has no sign-in: reachable from this machine only.
      '-p',
      `127.0.0.1:${port}:3001`,
      // Linux has no host.docker.internal unless asked for.
      '--add-host',
      'host.docker.internal:host-gateway',
      '-v',
      `${volume}:/var/lib/postgresql`,
      ...Object.entries(settings).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
      ...SECRETS.flatMap(name => ['-e', name]),
      ...args,
      env.SOLVAPAY_OPENBOT_IMAGE || OPENBOT_IMAGE,
    ]
    const childEnv = {
      ...env,
      ANTHROPIC_API_KEY: agentKey,
      KEY_ENCRYPTION_KEY: secrets.keyEncryptionKey,
      OPENBOT_INSTALL_TOKEN: secrets.installToken,
      CPK_INTELLIGENCE_API_KEY: intelligence.key,
    }
    // Signs the browser in: OpenBot v1.2.3 admits its single user with the install token.
    const enter = `${local}/api/install/enter?token=${encodeURIComponent(secrets.installToken)}&to=/`
    return {
      command: 'docker',
      args: dockerArgs,
      env: childEnv,
      notes: [
        `OpenBot uses ${intelligence.mode} CopilotKit Intelligence; its database is the Docker volume ${volume}. Ctrl-C stops it.`,
      ],
      /** Once OpenBot answers on its port, opens the browser signed in, unless --no-browser. */
      async whenStarted({ say, signal, fetchImpl = fetch, sleep, open }) {
        const until = Date.now() + READY_WITHIN_MS
        for (;;) {
          if (signal.aborted) return
          const ok = await fetchImpl(`http://127.0.0.1:${port}/health`, { signal }).then(
            r => r.ok,
            () => false,
          )
          if (ok) break
          if (Date.now() >= until) {
            say(`OpenBot did not answer on port ${port} within ${READY_WITHIN_MS / 1000} s; its log is above.`)
            return
          }
          await sleep(1000)
        }
        if (bot) {
          // Said, not thrown: OpenBot is running, and the launch still shows the spend when it stops.
          try {
            const added = await addPaidBot({ port, installToken: secrets.installToken, bot, fetchImpl })
            say(
              `${added.changed ? 'Updated' : 'Added'} the Bot "${bot.merchantName}" in OpenBot at ${added.endpoint}, paid by agent ${bot.agentRef} through SolvaPay.`,
            )
          } catch (error) {
            say(`Could not add the Bot "${bot.merchantName}" to OpenBot: ${error.message}`)
          }
        }
        if (flags['no-browser']) {
          say(`OpenBot is ready at ${local}. Its sign-in link holds the install token in ${secrets.path}.`)
          return
        }
        say(`OpenBot is ready at ${local}. Opening it in your browser…`)
        const [command, commandArgs] = browserCommand(enter)
        const opened = await open(command, commandArgs)
        if (!opened) {
          say(`Could not open a browser. Open ${local}/api/install/enter?token=<installToken>&to=/ with the install token in ${secrets.path}.`)
        }
      },
    }
  },
}
