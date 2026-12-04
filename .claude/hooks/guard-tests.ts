#!/usr/bin/env bun
/**
 * PreToolUse hook: test-integrity guard for agents.
 *
 * Reads the hook JSON from stdin. Exits 2 (block, reason on stderr) when a tool call would
 * - add skip/only markers to a test file,
 * - remove test cases from a test file (net decrease, or emptying/overwriting it),
 * - delete / move away test files via Bash (rm, git rm, mv).
 * Exits 0 otherwise. Dependency-free and fast on purpose.
 */
import { existsSync, readFileSync } from 'node:fs'

export type HookInput = {
  tool_name?: string
  tool_input?: Record<string, unknown>
}

export type Verdict = { block: false } | { block: true; reason: string }

const ALLOW: Verdict = { block: false }
const block = (reason: string): Verdict => ({
  block: true,
  reason: `Blocked by test-integrity guard: ${reason}`,
})

const TEST_FILE = /(\.(test|spec|harness)\.tsx?$)|((^|\/)__tests__(\/|$))/
const SKIP_MARKER = /\.(skip|only)\s*[(`.]|(^|[^\w.$])(xit|xdescribe|xtest|fit|fdescribe)\s*\(/g
const TEST_CASE = /(^|[^\w.$])(it|test)(\.(each|concurrent|serial|failing)(\([^)]*\))?)?\s*\(/g

export function isTestFile(path: string): boolean {
  return TEST_FILE.test(path.replaceAll('\\', '/'))
}

export function countSkipMarkers(text: string): number {
  return (text.match(SKIP_MARKER) ?? []).length
}

export function countTestCases(text: string): number {
  return (text.match(TEST_CASE) ?? []).length
}

const MSG_ASK =
  'This is a stop-and-ask item (see AGENTS.md). Fix the test or the code instead, or ask a human.'

function checkTextChange(path: string, before: string, after: string): Verdict {
  if (countSkipMarkers(after) > countSkipMarkers(before)) {
    return block(
      `${path}: adding .skip/.only/xit/fit/xdescribe to a test file is not allowed. ${MSG_ASK}`,
    )
  }
  if (countTestCases(after) < countTestCases(before)) {
    return block(`${path}: this change removes test cases. ${MSG_ASK}`)
  }
  return ALLOW
}

function readExisting(path: string): string {
  try {
    return existsSync(path) ? readFileSync(path, 'utf8') : ''
  } catch {
    return ''
  }
}

type Edit = { old_string?: string; new_string?: string }

/** Split a shell command into simple-command segments, then tokens (naive but sufficient). */
function segments(command: string): string[][] {
  return command
    .split(/&&|\|\||;|\||\n/)
    .map((seg) =>
      (seg.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((t) => t.replace(/^["']|["']$/g, '')),
    )
    .filter((tokens) => tokens.length > 0)
}

export function checkBash(command: string): Verdict {
  for (const tokens of segments(command)) {
    let i = 0
    while (i < tokens.length && /^(sudo|command|env|\w+=\S*)$/.test(tokens[i]!)) i++
    const cmd = tokens[i]
    const isGit = cmd === 'git'
    const verb = isGit ? tokens[i + 1] : cmd
    if (verb !== 'rm' && verb !== 'mv' && !(isGit && verb === 'mv')) continue
    const args = tokens.slice(i + (isGit ? 2 : 1)).filter((t) => !t.startsWith('-'))
    const victims = verb === 'mv' ? args.slice(0, -1) : args
    const dest = verb === 'mv' ? args[args.length - 1] : undefined
    for (const victim of victims) {
      if (!isTestFile(victim) && !/(^|\/)__tests__\/?$/.test(victim)) continue
      // Renaming a test file to another test-file path keeps the tests alive.
      if (dest && isTestFile(dest) && !dest.endsWith('/')) continue
      return block(
        `\`${verb}\` on test file ${victim}. Deleting or moving tests away is not allowed. ${MSG_ASK}`,
      )
    }
  }
  return ALLOW
}

export function evaluate(input: HookInput): Verdict {
  const tool = input.tool_name ?? ''
  const ti = input.tool_input ?? {}
  if (tool === 'Bash') {
    return typeof ti.command === 'string' ? checkBash(ti.command) : ALLOW
  }
  const path = typeof ti.file_path === 'string' ? ti.file_path : ''
  if (!path || !isTestFile(path)) return ALLOW
  if (tool === 'Write') {
    const content = typeof ti.content === 'string' ? ti.content : ''
    return checkTextChange(path, readExisting(path), content)
  }
  if (tool === 'Edit') {
    return checkTextChange(
      path,
      typeof ti.old_string === 'string' ? ti.old_string : '',
      typeof ti.new_string === 'string' ? ti.new_string : '',
    )
  }
  if (tool === 'MultiEdit') {
    const edits = (Array.isArray(ti.edits) ? ti.edits : []) as Edit[]
    return checkTextChange(
      path,
      edits.map((e) => e.old_string ?? '').join('\n'),
      edits.map((e) => e.new_string ?? '').join('\n'),
    )
  }
  return ALLOW
}

if (import.meta.main) {
  let verdict: Verdict = ALLOW
  try {
    const raw = await Bun.stdin.text()
    verdict = evaluate(JSON.parse(raw) as HookInput)
  } catch {
    // Malformed input: never wedge the session; permissions in settings.json still apply.
  }
  if (verdict.block) {
    console.error(verdict.reason)
    process.exit(2)
  }
}
