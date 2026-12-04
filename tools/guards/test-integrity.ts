#!/usr/bin/env bun
/**
 * guard/test-integrity: fails when a change weakens the test suite.
 *
 *   bun tools/guards/test-integrity.ts --base <sha> --head <sha>
 *
 * Checks: deleted / renamed-away test files, fewer test cases per modified test file, added
 * skip/only/skipIf markers, raised or newly added long timeouts, and
 * changes to quarantine.json or tools/guards/** (those need the `test-integrity:approved` PR
 * label, which only a CODEOWNER (@V3RON) should apply). The label is read from the pull_request
 * event payload at $GITHUB_EVENT_PATH; on push events the protected-file rule is skipped because
 * the change already passed the PR gate.
 */
import { readFileSync } from 'node:fs'
import { formatAnnotation } from './src/annotate.ts'
import { analyze } from './src/test-integrity.ts'

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index === -1 ? undefined : process.argv[index + 1]
}

function git(...args: string[]): { ok: boolean; out: string } {
  const result = Bun.spawnSync(['git', ...args], { stdout: 'pipe', stderr: 'pipe' })
  return { ok: result.exitCode === 0, out: result.stdout.toString() }
}

function readLabels(): string[] | null {
  const path = process.env.GITHUB_EVENT_PATH
  if (!path) return process.env.GITHUB_EVENT_NAME ? null : []
  try {
    const payload = JSON.parse(readFileSync(path, 'utf8'))
    if (!payload.pull_request) return null
    return (payload.pull_request.labels ?? []).map((label: { name: string }) => label.name)
  } catch {
    return []
  }
}

const baseArg = arg('base')
const head = arg('head') ?? 'HEAD'
if (!baseArg) {
  console.error('usage: test-integrity.ts --base <sha> --head <sha>')
  process.exit(2)
}

let base = baseArg
if (/^0+$/.test(base)) {
  // First push of a branch: compare against the empty tree.
  base = EMPTY_TREE
} else if (!git('cat-file', '-e', `${base}^{commit}`).ok) {
  console.log(
    `::warning title=test-integrity::Base ${base} is not available (force push?); skipping.`,
  )
  process.exit(0)
} else {
  const mergeBase = git('merge-base', base, head)
  if (mergeBase.ok && mergeBase.out.trim()) base = mergeBase.out.trim()
}

const nameStatus = git('diff', '--name-status', '-M', base, head)
const diff = git('diff', '-U0', '--no-color', '-M', base, head)
if (!nameStatus.ok || !diff.ok) {
  console.error(`::error title=test-integrity::git diff ${base}..${head} failed`)
  process.exit(2)
}

// Outside GitHub Actions (local runs) there is no label context: treat as a pull request without labels.
const labels = process.env.GITHUB_EVENT_PATH ? readLabels() : []
const show = (revision: string) => (path: string) => {
  const result = git('show', `${revision}:${path}`)
  return result.ok ? result.out : null
}
const read = { base: show(base), head: show(head) }
const findings = analyze({ nameStatus: nameStatus.out, diff: diff.out, labels, read })

for (const finding of findings) console.log(formatAnnotation(finding))
if (findings.length > 0) {
  console.error(`test-integrity: ${findings.length} problem(s) found`)
  process.exit(1)
}
console.log('test-integrity: ok')
