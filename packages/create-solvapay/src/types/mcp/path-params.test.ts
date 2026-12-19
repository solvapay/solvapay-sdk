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
 * `pathSegment`, which percent-encodes it and refuses empty values and any
 * value with a `.` or `..` piece, written plainly or with `%2e`. The tool
 * schema keeps the spec's `minLength` and `maxLength`. It does not enforce
 * `pattern`: a spec pattern can backtrack for seconds on one crafted value
 * in JavaScript's regex engine, or mean something else there than in the
 * flavour it was written for.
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
    expect(pathSegment('a/b?include=keys')).toBe('a%2Fb%3Finclude%3Dkeys')
    expect(pathSegment('a#b')).toBe('a%23b')
    expect(pathSegment('100%')).toBe('100%25')
    expect(pathSegment('a%20b')).toBe('a%2520b')
    expect(pathSegment('v1.2..3')).toBe('v1.2..3')
    expect(pathSegment(42)).toBe('42')
  })

  it('refuses empty values and any `.` or `..` piece, split on / and \\', () => {
    // Some upstreams decode %2F (or a backslash) before resolving dot
    // segments, so `..%2Fadmin` would still climb there.
    for (const value of ['', '.', '..', '../admin', 'a/../b', 'a\\..\\b', 'x/.', './x']) {
      expect(() => pathSegment(value), value).toThrow(/path parameter/)
    }
  })

  it('refuses `%2e` forms of `.` and `..`, and `..;`', () => {
    // An upstream that decodes the path once sees `%2e%2e` as `..`, and
    // some servers read `..;` as `..` too.
    for (const value of [
      '%2e',
      '%2e%2e',
      '%2E%2E',
      '.%2e',
      '%2e.',
      'a/%2e%2e/b',
      '%2e%2e\\admin',
      '..;',
      '..;jsessionid=1',
      '.;x',
      // After one decode, `?` and `#` end the path, leaving `..` as a step.
      '..?x',
      '..#x',
      '%2e%2e?x=1',
      'a/.?/b',
      // The URL parser drops tabs and newlines before it resolves the path.
      '.\t.',
      '%2e\n%2e',
      'a/.\r./b',
    ]) {
      expect(() => pathSegment(value), value).toThrow(/path parameter/)
    }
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

    // Lengths reach the tool schema. They count characters, not UTF-16
    // code units, stop validation when they fail, and `.meta()` keeps them in
    // the schema that `tools/list` shows.
    expect(tool).toContain(
      'itemId: z.string()' +
        '.refine(s => [...s].length >= 3, { error: "Must be at least 3 characters", abort: true })' +
        '.refine(s => [...s].length <= 40, { error: "Must be at most 40 characters", abort: true })' +
        '.meta({ minLength: 3, maxLength: 40 }),',
    )
    expect(tool).toContain(
      'q: z.string()' +
        '.refine(s => [...s].length <= 100, { error: "Must be at most 100 characters", abort: true })' +
        '.meta({ maxLength: 100 }).optional(),',
    )
    expect(tool).toContain(
      'slug: z.string()' +
        '.refine(s => [...s].length <= 64, { error: "Must be at most 64 characters", abort: true })' +
        '.meta({ maxLength: 64 }).optional(),',
    )
    // Spec patterns are not enforced, in the schema or in `tools/list`.
    // `\d+\d+\d+x` takes about 380 ms on 256 characters and 5 s on 512,
    // and each extra quantifier raises the power, so no length cap makes
    // every pattern safe. Patterns written for PCRE or Java (`\z`, `\pL`,
    // `[[:alpha:]]`) or as `/.../` literals mean something else in
    // JavaScript and would refuse valid values.
    for (const name of [
      'tag',
      'city',
      'code',
      'word',
      'place',
      'mixed',
      'accent',
      'digits',
      'pair',
      'pairs',
      'slow',
      'anchor',
      'posix',
      'wrapped',
    ]) {
      expect(tool, name).toContain(`${name}: z.string().optional(),`)
    }
    expect(tool).not.toContain('new RegExp(')
    expect(tool).not.toContain('.regex(')
    expect(tool).not.toContain('pattern')

    // The generated URL expression keeps a hostile value inside /v1/items/.
    const urlExpr = tool.match(/const url = new URL\((`[^`]*`)\)/)?.[1]
    expect(urlExpr).toBeDefined()
    const build = new Function('input', 'pathSegment', `return new URL(${urlExpr})`) as (
      input: Record<string, unknown>,
      segment: typeof pathSegment,
    ) => URL
    expect(() => build({ itemId: '../../admin/secrets?include=keys' }, pathSegment)).toThrow(
      /path parameter/,
    )
    expect(() => build({ itemId: '..' }, pathSegment)).toThrow(/path parameter/)
    const url = build({ itemId: 'team/item?x=1' }, pathSegment)
    expect(url.origin).toBe('https://api.example.com')
    expect(url.pathname).toBe('/v1/items/team%2Fitem%3Fx%3D1')
    expect(url.search).toBe('')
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
