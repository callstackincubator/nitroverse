#!/usr/bin/env bun
/**
 * guard/generated-files (hand-edit heuristic). Exact drift detection is done by
 * `bun nv codegen --check` and `bun nv catalog --check`, which the workflow runs next to this.
 *
 *   bun tools/guards/generated-files.ts --base <sha> --head <sha>
 */
import { formatAnnotation } from './src/annotate.ts'
import { checkGeneratedWithoutSource } from './src/generated-files.ts'

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index === -1 ? undefined : process.argv[index + 1]
}

const baseArg = arg('base')
const head = arg('head') ?? 'HEAD'
if (!baseArg) {
  console.error('usage: generated-files.ts --base <sha> --head <sha>')
  process.exit(2)
}

function git(...args: string[]) {
  const result = Bun.spawnSync(['git', ...args], { stdout: 'pipe', stderr: 'pipe' })
  return { ok: result.exitCode === 0, out: result.stdout.toString() }
}

let base = baseArg
if (/^0+$/.test(base) || !git('cat-file', '-e', `${base}^{commit}`).ok) {
  console.log('generated-files: base unavailable, skipping the hand-edit heuristic.')
  process.exit(0)
}
const mergeBase = git('merge-base', base, head)
if (mergeBase.ok && mergeBase.out.trim()) base = mergeBase.out.trim()

const changed = git('diff', '--name-only', base, head).out.split('\n').filter(Boolean)
for (const finding of checkGeneratedWithoutSource(changed)) console.log(formatAnnotation(finding))
console.log('generated-files: done')
