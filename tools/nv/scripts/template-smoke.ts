#!/usr/bin/env bun
/**
 * Exercises the module template end to end, even when packages/ is empty: copies the repo to a
 * temp dir, scaffolds an api and a view module there, and runs the repo checks over the result.
 *
 *   bun tools/nv/scripts/template-smoke.ts [--keep]
 *
 * Exits non-zero on the first failing step. Runs in CI (check job) and as a `bun run verify` step.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export const SMOKE_MODULES = [
  { name: 'ci-smoke', args: [] as string[] },
  { name: 'ci-smoke-view', args: ['--kind', 'view'] },
]

export type SmokeStep = { name: string; argv: string[] }

/** The commands run inside the copy, in order. */
export function smokeSteps(): SmokeStep[] {
  return [
    { name: 'install', argv: ['bun', 'install', '--ignore-scripts'] },
    ...SMOKE_MODULES.map((m) => ({
      name: `create-module ${m.name}`,
      argv: ['bun', 'nv', 'create-module', m.name, ...m.args, '--ignore-scripts'],
    })),
    { name: 'nv check', argv: ['bun', 'nv', 'check'] },
    { name: 'nv codegen --check', argv: ['bun', 'nv', 'codegen', '--check'] },
    { name: 'nv catalog --check', argv: ['bun', 'nv', 'catalog', '--check'] },
    { name: 'typecheck', argv: ['bun', 'run', 'typecheck'] },
    { name: 'lint', argv: ['bun', 'run', 'lint'] },
    { name: 'format:check', argv: ['bun', 'run', 'format:check'] },
  ]
}

/** Copies tracked and untracked-but-not-ignored files (never node_modules) from `root` to `dest`. */
export function copyRepo(root: string, dest: string): number {
  const listed = Bun.spawnSync(
    ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, stdout: 'pipe', stderr: 'pipe' },
  )
  if (listed.exitCode !== 0) throw new Error(`git ls-files failed: ${listed.stderr.toString()}`)
  const files = new Set(listed.stdout.toString().split('\0').filter(Boolean))
  let copied = 0
  for (const rel of files) {
    if (rel.split('/').includes('node_modules')) continue
    const source = join(root, rel)
    if (!existsSync(source)) continue // tracked but deleted in the working tree
    mkdirSync(dirname(join(dest, rel)), { recursive: true })
    cpSync(source, join(dest, rel), { dereference: false })
    copied++
  }
  return copied
}

async function exec(step: SmokeStep, cwd: string): Promise<{ ok: boolean; output: string }> {
  const proc = Bun.spawn(step.argv, {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, FORCE_COLOR: '0', CI: process.env.CI ?? '1' },
  })
  const chunks: string[] = []
  const pump = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder()
    for await (const chunk of stream) chunks.push(decoder.decode(chunk, { stream: true }))
  }
  await Promise.all([pump(proc.stdout), pump(proc.stderr)])
  return { ok: (await proc.exited) === 0, output: chunks.join('') }
}

export async function main(argv: string[], root = resolve(import.meta.dir, '../../..')) {
  const keep = argv.includes('--keep') || process.env.NV_SMOKE_KEEP === '1'
  const dir = mkdtempSync(join(tmpdir(), 'nv-template-smoke-'))
  const started = performance.now()
  try {
    console.log(`template-smoke: copying repo to ${dir}`)
    console.log(`template-smoke: copied ${copyRepo(root, dir)} files`)
    for (const step of smokeSteps()) {
      const stepStart = performance.now()
      const { ok, output } = await exec(step, dir)
      const seconds = ((performance.now() - stepStart) / 1000).toFixed(1)
      if (!ok) {
        console.error(
          `template-smoke: FAILED at "${step.name}" ($ ${step.argv.join(' ')})\n${output}`,
        )
        return 1
      }
      console.log(`template-smoke: ok   ${step.name} (${seconds}s)`)
    }
    console.log(`template-smoke: passed in ${((performance.now() - started) / 1000).toFixed(1)}s`)
    return 0
  } finally {
    if (keep) console.log(`template-smoke: kept ${dir}`)
    else rmSync(dir, { recursive: true, force: true })
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)))
