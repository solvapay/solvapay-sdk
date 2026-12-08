/**
 * Path parameters in generated tools (DEV-1388).
 *
 * Path parameter values went into the upstream URL as they were, so a value
 * such as `../../admin/secrets?include=keys` resolved to a different
 * endpoint on the same origin, with the tool's upstream credentials. The
 * spec's `pattern`, `minLength` and `maxLength` were also dropped, leaving a
 * bare `z.string()` that could not stop it.
 *
 * Generated tools now pass every path value through the template's
 * `pathSegment`, which percent-encodes it and refuses `.`, `..` and empty
 * values, and the tool schema keeps the spec's string constraints.
 */

import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { pathSegment } from '../../../templates/mcp/_base/src/lib/upstreamFetch'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FIXTURES_DIR = path.join(HERE, '__fixtures__')
const SCRIPTS_DIR = path.resolve(HERE, '..', '..', '..', 'scripts', 'mcp')

const SPEC = path.join(FIXTURES_DIR, 'path-params.spec.json')
const SELECTIONS = path.join(FIXTURES_DIR, 'path-params.selections.json')

describe('template pathSegment', () => {
  it('percent-encodes separators, query and fragment characters', () => {
    expect(pathSegment('../../admin/secrets?include=keys')).toBe(
      '..%2F..%2Fadmin%2Fsecrets%3Finclude%3Dkeys',
    )
    expect(pathSegment('a#b')).toBe('a%23b')
    expect(pathSegment('%2e%2e')).toBe('%252e%252e')
    expect(pathSegment(42)).toBe('42')
  })

  it('refuses values that would be read as a dot segment or an empty segment', () => {
    expect(() => pathSegment('..')).toThrow(/path parameter/)
    expect(() => pathSegment('.')).toThrow(/path parameter/)
    expect(() => pathSegment('')).toThrow(/path parameter/)
  })
})

describe('scaffold.mjs — path parameters', () => {
  const cleanup: string[] = []

  afterEach(async () => {
    while (cleanup.length) {
      const target = cleanup.pop()
      if (target) await rm(target, { recursive: true, force: true })
    }
  })

  it('encodes path values and keeps string constraints in the tool schema', async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), 'create-solvapay-path-params-'))
    cleanup.push(parent)
    const target = path.join(parent, 'path-params-smoke')

    const result = await spawnScript('scaffold.mjs', [SPEC, target, '--selections', SELECTIONS])
    expect(result.exitCode, `scaffold.mjs failed:\n--stderr--\n${result.stderr}`).toBe(0)

    const tool = await readFile(path.join(target, 'src', 'tools', 'getItem.ts'), 'utf8')

    expect(tool).toContain("import { upstreamFetchJson, pathSegment } from '../lib/upstreamFetch'")
    expect(tool).toContain(
      'const url = new URL(`https://api.example.com/v1/items/${pathSegment(input.itemId)}`)',
    )

    // The spec's constraints reach the tool schema.
    expect(tool).toContain('itemId: z.string().min(3).max(40).regex(new RegExp("^[a-z0-9-]+$")),')
    expect(tool).toContain('q: z.string().max(100).optional(),')
    // A pattern JavaScript cannot compile is left out rather than breaking the module.
    expect(tool).toContain('tag: z.string().optional(),')

    // The generated URL expression keeps a hostile value inside /v1/items/.
    const urlExpr = tool.match(/const url = new URL\((`[^`]*`)\)/)?.[1]
    expect(urlExpr).toBeDefined()
    const build = new Function('input', 'pathSegment', `return new URL(${urlExpr})`) as (
      input: Record<string, unknown>,
      segment: typeof pathSegment,
    ) => URL
    const url = build({ itemId: '../../admin/secrets?include=keys' }, pathSegment)
    expect(url.origin).toBe('https://api.example.com')
    expect(url.pathname).toBe('/v1/items/..%2F..%2Fadmin%2Fsecrets%3Finclude%3Dkeys')
    expect(url.search).toBe('')
    expect(() => build({ itemId: '..' }, pathSegment)).toThrow(/path parameter/)
  })
})

async function spawnScript(
  scriptName: string,
  args: string[],
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(SCRIPTS_DIR, scriptName), ...args], {
      cwd: SCRIPTS_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', chunk => {
      stderr += chunk.toString('utf8')
    })
    child.once('error', reject)
    child.once('close', code => {
      resolve({ exitCode: code ?? -1, stdout, stderr })
    })
  })
}
