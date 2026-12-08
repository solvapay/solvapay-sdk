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
 * value with a `.` or `..` piece, and the tool schema keeps the spec's
 * string constraints with JSON Schema's meaning.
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
    expect(pathSegment('%2e%2e')).toBe('%252e%252e')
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

    // The spec's constraints reach the tool schema. Patterns use Unicode
    // semantics (the `u` flag), as JSON Schema does. Lengths count characters,
    // not UTF-16 code units, and `.meta()` keeps them in the schema that
    // `tools/list` shows.
    // Length checks run first and stop validation when they fail, so a long
    // value never reaches the pattern.
    expect(tool).toContain(
      'itemId: z.string()' +
        '.refine(s => [...s].length >= 3, { error: "Must be at least 3 characters", abort: true })' +
        '.refine(s => [...s].length <= 40, { error: "Must be at most 40 characters", abort: true })' +
        '.regex(new RegExp("^[a-z0-9-]+$", "u"))' +
        '.meta({ minLength: 3, maxLength: 40 }),',
    )
    expect(tool).toContain(
      'q: z.string()' +
        '.refine(s => [...s].length <= 100, { error: "Must be at most 100 characters", abort: true })' +
        '.meta({ maxLength: 100 }).optional(),',
    )
    // Patterns with nested quantifiers, or a repeated group with alternatives,
    // can backtrack for exponential time on one crafted value, so they are
    // left out. The length check stays.
    expect(tool).toContain(
      'slug: z.string()' +
        '.refine(s => [...s].length <= 64, { error: "Must be at most 64 characters", abort: true })' +
        '.meta({ maxLength: 64 }).optional(),',
    )
    expect(tool).toContain('word: z.string().optional(),')
    // `?` is a quantifier too: `(\d?\d)+` can split a run of digits in
    // exponentially many ways.
    expect(tool).toContain('digits: z.string().optional(),')
    expect(tool).toContain('pair: z.string().optional(),')
    // `?` right after `(` opens a group form, not a quantifier.
    expect(tool).toContain('pairs: z.string().regex(new RegExp("^(?:ab)+$", "u")).optional(),')
    expect(tool).toContain(
      String.raw`city: z.string().regex(new RegExp("^\\p{L}+$", "u")).optional(),`,
    )
    // A pattern that only compiles without `u`, and uses nothing that `u`
    // changes, keeps its meaning without the flag.
    expect(tool).toContain(String.raw`code: z.string().regex(new RegExp("^a\\-b$")).optional(),`)
    // PCRE and Java read `\pL` as a Unicode property and `\u00e` as an
    // error. JavaScript refuses both with `u`, and without it reads them as
    // the letters `p` and `u`, so these patterns are left out instead.
    expect(tool).toContain('place: z.string().optional(),')
    expect(tool).toContain('mixed: z.string().optional(),')
    expect(tool).toContain('accent: z.string().optional(),')
    // A pattern that doesn't compile at all is left out rather than breaking
    // the module.
    expect(tool).toContain('tag: z.string().optional(),')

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
