#!/usr/bin/env bun
/**
 * `bun run verify` — runs every repo check, keeps going after failures, and writes
 * .verify/report.json + .verify/summary.md. Exit 1 if any step failed.
 *
 *   bun run verify [--only lint,format] [--json]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export type StepStatus = 'pass' | 'fail' | 'skipped'

export type StepDef = { name: string; argv: string[]; skip?: string }

export type StepResult = {
  name: string
  command: string
  status: StepStatus
  exitCode: number | null
  durationMs: number
  outputTail: string
  reason?: string
}

export type Report = {
  schemaVersion: 1
  ok: boolean
  startedAt: string
  finishedAt: string
  durationMs: number
  git: { head: string | null; branch: string | null; dirty: boolean | null }
  steps: StepResult[]
}

export const STEPS: StepDef[] = [
  { name: 'lint', argv: ['bun', 'run', 'lint'] },
  { name: 'format', argv: ['bun', 'run', 'format:check'] },
  { name: 'typecheck', argv: ['bun', 'run', 'typecheck'] },
  { name: 'unit-tests', argv: ['bun', 'test', 'tools', 'packages'] },
  { name: 'nv-check', argv: ['bun', 'nv', 'check'] },
  { name: 'codegen', argv: ['bun', 'nv', 'codegen', '--check'] },
  { name: 'catalog', argv: ['bun', 'nv', 'catalog', '--check'] },
  { name: 'template-smoke', argv: ['bun', 'tools/nv/scripts/template-smoke.ts'] },
  { name: 'nv-test', argv: ['bun', 'nv', 'test', '--changed'], skip: 'M2' },
]

export function tail(text: string, lines = 40): string {
  const all = text
    // oxlint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
    .trimEnd()
    .split('\n')
  return all.slice(-lines).join('\n')
}

/** Failure excerpt: the command line first, then the last lines of the interleaved output. */
export function outputExcerpt(command: string, output: string): string {
  return `$ ${command}\n${tail(output)}`
}

export function parseArgs(argv: string[]): { only: string[] | null; json: boolean } {
  let only: string[] | null = null
  let json = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === '--json') json = true
    else if (a === '--only') only = (argv[++i] ?? '').split(',').filter(Boolean)
    else if (a.startsWith('--only=')) only = a.slice(7).split(',').filter(Boolean)
    else throw new Error(`Unknown argument: ${a}`)
  }
  return { only, json }
}

export function renderSummary(report: Report): string {
  const icon = { pass: 'pass', fail: 'FAIL', skipped: 'skipped' } as const
  const rows = report.steps.map((s) => {
    const note = s.reason ? ` (${s.reason})` : ''
    return `| ${s.name} | ${icon[s.status]}${note} | ${(s.durationMs / 1000).toFixed(1)}s |`
  })
  const g = report.git
  return [
    `**verify: ${report.ok ? 'PASS' : 'FAIL'}** — ${report.finishedAt} — ${g.branch ?? '?'}@${g.head?.slice(0, 8) ?? '?'}${g.dirty ? ' (dirty)' : ''} — ${(report.durationMs / 1000).toFixed(1)}s`,
    '',
    '| Step | Status | Time |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ].join('\n')
}

async function sh(argv: string[], cwd: string): Promise<string | null> {
  try {
    const p = Bun.spawn(argv, { cwd, stdout: 'pipe', stderr: 'ignore' })
    const out = await new Response(p.stdout).text()
    return (await p.exited) === 0 ? out.trim() : null
  } catch {
    return null
  }
}

export async function runStep(def: StepDef, cwd: string): Promise<StepResult> {
  const command = def.argv.join(' ')
  if (def.skip) {
    return {
      name: def.name,
      command,
      status: 'skipped',
      exitCode: null,
      durationMs: 0,
      outputTail: '',
      reason: def.skip,
    }
  }
  const start = performance.now()
  let output = ''
  let exitCode: number | null
  try {
    const p = Bun.spawn(def.argv, {
      cwd,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, FORCE_COLOR: '0' },
    })
    // stdout and stderr share one buffer so lines keep their relative order.
    const chunks: string[] = []
    const pump = async (stream: ReadableStream<Uint8Array>) => {
      const decoder = new TextDecoder()
      for await (const chunk of stream) chunks.push(decoder.decode(chunk, { stream: true }))
    }
    await Promise.all([pump(p.stdout), pump(p.stderr)])
    exitCode = await p.exited
    output = chunks.join('')
  } catch (e) {
    exitCode = 127
    output = String(e)
  }
  return {
    name: def.name,
    command,
    status: exitCode === 0 ? 'pass' : 'fail',
    exitCode,
    durationMs: Math.round(performance.now() - start),
    outputTail: outputExcerpt(command, output),
  }
}

export async function main(
  argv: string[],
  root = resolve(import.meta.dir, '../..'),
): Promise<number> {
  const { only, json } = parseArgs(argv)
  const defs = only ? STEPS.filter((s) => only.includes(s.name)) : STEPS
  if (only) {
    const unknown = only.filter((n) => !STEPS.some((s) => s.name === n))
    if (unknown.length) {
      console.error(
        `Unknown step(s): ${unknown.join(', ')}. Known: ${STEPS.map((s) => s.name).join(', ')}`,
      )
      return 2
    }
  }
  const started = new Date()
  const steps: StepResult[] = []
  for (const def of defs) {
    if (!json)
      console.error(`> ${def.name}: ${def.skip ? `skipped (${def.skip})` : def.argv.join(' ')}`)
    steps.push(await runStep(def, root))
  }
  const finished = new Date()
  const report: Report = {
    schemaVersion: 1,
    ok: steps.every((s) => s.status !== 'fail'),
    startedAt: started.toISOString(),
    finishedAt: finished.toISOString(),
    durationMs: finished.getTime() - started.getTime(),
    git: {
      head: await sh(['git', 'rev-parse', 'HEAD'], root),
      branch: await sh(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], root),
      dirty: (await sh(['git', 'status', '--porcelain'], root))?.length ? true : false,
    },
    steps,
  }
  const dir = join(root, '.verify')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
  const summary = renderSummary(report)
  writeFileSync(join(dir, 'summary.md'), summary)
  if (json) console.log(JSON.stringify(report, null, 2))
  else {
    console.log(summary)
    for (const s of steps.filter((x) => x.status === 'fail')) {
      console.log(`--- ${s.name} (exit ${s.exitCode}) ---\n${s.outputTail}\n`)
    }
  }
  return report.ok ? 0 : 1
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)))
  } catch (e) {
    console.error(String(e instanceof Error ? e.message : e))
    process.exit(2)
  }
}
