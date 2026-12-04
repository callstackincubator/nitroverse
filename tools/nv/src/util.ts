import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

export type Problem = {
  code: string
  message: string
  file: string
  /** Warnings are printed but do not fail `nv check`. Defaults to `error`. */
  severity?: 'error' | 'warning'
}

/** Thrown for usage errors; the CLI exits with code 2. */
export class UsageError extends Error {}

export function repoRoot(): string {
  return process.env.NV_ROOT ? resolve(process.env.NV_ROOT) : resolve(import.meta.dir, '../../..')
}

export type RunResult = { code: number; stdout: string; stderr: string }

export async function run(cmd: string[], cwd: string, input?: string): Promise<RunResult> {
  const proc = Bun.spawn(cmd, {
    cwd,
    stdin: input === undefined ? 'ignore' : new Blob([input]),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { code, stdout, stderr }
}

/** Runs the root oxfmt over `content` as if it were the file `filepath` (relative to root). */
export async function format(root: string, filepath: string, content: string): Promise<string> {
  const bin = join(root, 'node_modules/.bin/oxfmt')
  if (!existsSync(bin)) return content
  const result = await run([bin, `--stdin-filepath=${filepath}`], root, content)
  if (result.code !== 0) throw new Error(`oxfmt failed for ${filepath}: ${result.stderr}`)
  return result.stdout
}

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** Lists files below `dir` as sorted posix paths relative to it. */
export function listFiles(dir: string): string[] {
  const out: string[] = []
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() || statSync(full).isFile()) {
        out.push(relative(dir, full).split('\\').join('/'))
      }
    }
  }
  if (existsSync(dir)) walk(dir)
  return out.sort()
}

/** Minimal line diff (LCS) rendered in a unified-like style with 2 lines of context. */
export function unifiedDiff(expected: string, actual: string): string {
  const a = expected.split('\n')
  const b = actual.split('\n')
  const n = a.length
  const m = b.length
  const lcs: number[][] = Array.from({ length: n + 1 }, () =>
    Array.from({ length: m + 1 }, () => 0),
  )
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] =
        a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
    }
  }
  const ops: { tag: ' ' | '-' | '+'; line: string }[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ tag: ' ', line: a[i]! })
      i++
      j++
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) ops.push({ tag: '-', line: a[i++]! })
    else ops.push({ tag: '+', line: b[j++]! })
  }
  while (i < n) ops.push({ tag: '-', line: a[i++]! })
  while (j < m) ops.push({ tag: '+', line: b[j++]! })
  const keep = new Set<number>()
  ops.forEach((op, index) => {
    if (op.tag === ' ') return
    for (let k = Math.max(0, index - 2); k <= Math.min(ops.length - 1, index + 2); k++) keep.add(k)
  })
  const lines: string[] = []
  let last = -1
  ops.forEach((op, index) => {
    if (!keep.has(index)) return
    if (last !== -1 && index !== last + 1) lines.push('...')
    lines.push(`${op.tag}${op.line}`)
    last = index
  })
  return lines.join('\n')
}
