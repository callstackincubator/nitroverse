import type { Finding } from './annotate.ts'
import {
  countTestCases,
  findComments,
  hasSkipMarker,
  isTestFile as isCodeTestFile,
} from './test-patterns.ts'

/** Label a CODEOWNER (@V3RON) applies to approve edits to protected guard files. */
export const APPROVAL_LABEL = 'test-integrity:approved'

/** GitHub logins whose `labeled` event counts as approval; a label applied by anyone else does not. */
export const APPROVERS = ['V3RON']

/** Files whose modification needs the approval label. */
export const PROTECTED_PATTERNS: RegExp[] = [
  /^quarantine\.json$/,
  /^tools\/guards\//,
  // The guard's own wiring and the agent-side guard configuration.
  /^\.github\/workflows\/guards\.yml$/,
  /^\.github\/workflows\/guard-generated-files\.yml$/,
  /^\.github\/actions\//,
  /^\.github\/CODEOWNERS$/,
  /^\.claude\//,
]

/** agent-device flows are test files but not JS: skip markers and case counts do not apply. */
const FLOW_FILE = /\.ad$/

/** Test files in the broad sense: JS/TS tests plus agent-device flows. */
export function isTestFile(path: string): boolean {
  return isCodeTestFile(path) || FLOW_FILE.test(path)
}

/** Test runner / harness configuration, where timeouts live. */
export function isTestConfigFile(path: string): boolean {
  const base = path.split('/').pop() ?? path
  return (
    /^(bunfig\.toml|package\.json)$/.test(base) ||
    /^(jest|vitest)\.config\./.test(base) ||
    /harness/i.test(path)
  )
}

export function isProtectedFile(path: string): boolean {
  return PROTECTED_PATTERNS.some((pattern) => pattern.test(path))
}

// ---------------------------------------------------------------------------
// name-status

export type NameStatusEntry = { status: string; path: string; oldPath?: string }

/** Parses `git diff --name-status -M` output. */
export function parseNameStatus(text: string): NameStatusEntry[] {
  const entries: NameStatusEntry[] = []
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue
    const [status = '', first = '', second] = raw.split('\t')
    if (status.startsWith('R') || status.startsWith('C')) {
      entries.push({ status: status[0] ?? status, oldPath: first, path: second ?? first })
    } else {
      entries.push({ status: status[0] ?? status, path: first })
    }
  }
  return entries
}

export function checkRemovedTests(entries: NameStatusEntry[]): Finding[] {
  const findings: Finding[] = []
  for (const entry of entries) {
    if (entry.status === 'D' && isTestFile(entry.path)) {
      findings.push({
        rule: 'test-integrity/deleted-test',
        file: entry.path,
        message: `Test file deleted: ${entry.path}. Deleting tests is not allowed; fix or quarantine instead.`,
      })
    } else if (entry.status === 'R' && entry.oldPath && isTestFile(entry.oldPath)) {
      if (!isTestFile(entry.path)) {
        findings.push({
          rule: 'test-integrity/renamed-test',
          file: entry.oldPath,
          message: `Test file ${entry.oldPath} was renamed to ${entry.path}, which is no longer recognised as a test file.`,
        })
      }
    }
  }
  return findings
}

/** Reads a file's contents at the base and head revisions; `null` when it does not exist there. */
export type RevisionReader = {
  base: (path: string) => string | null
  head: (path: string) => string | null
}

/**
 * Per-file test-case count comparison: a modified (or renamed) test file must not end up with
 * fewer test cases than it had at the base, which catches deleted cases and emptied files.
 */
export function checkTestCaseCounts(entries: NameStatusEntry[], read: RevisionReader): Finding[] {
  const findings: Finding[] = []
  for (const entry of entries) {
    if (entry.status === 'D' || entry.status === 'A') continue
    if (!isCodeTestFile(entry.path)) continue
    const before = read.base(entry.oldPath ?? entry.path)
    const after = read.head(entry.path)
    if (before === null || after === null) continue
    const was = countTestCases(before)
    const now = countTestCases(after)
    if (now < was) {
      findings.push({
        rule: 'test-integrity/removed-test-cases',
        file: entry.path,
        message: `${entry.path} had ${was} test case(s) at the base and has ${now} now. Removing tests is not allowed; fix or quarantine instead.`,
      })
    }
  }
  return findings
}

/**
 * Labels that count for a `pull_request` event payload, `null` when the event is not a pull
 * request. The approval only counts on the `labeled` event that applied the approval label
 * itself, and only when the sender (who applied it) is one of {@link APPROVERS}: every other action (opened, reopened, synchronize, unlabeled, edited, or labeling with
 * some other label) yields no approval, so a reviewer must (re-)apply the label after the
 * latest push for the check to pass.
 */
export function labelsFromEvent(payload: {
  action?: string
  label?: { name?: string }
  sender?: { login?: string }
  pull_request?: { labels?: { name: string }[] }
}): string[] | null {
  if (!payload.pull_request) return null
  const approver = APPROVERS.some(
    (login) => login.toLowerCase() === payload.sender?.login?.toLowerCase(),
  )
  if (payload.action === 'labeled' && payload.label?.name === APPROVAL_LABEL && approver) {
    return [APPROVAL_LABEL]
  }
  return []
}

export function checkProtectedFiles(
  entries: NameStatusEntry[],
  labels: string[],
  approvalLabel = APPROVAL_LABEL,
): Finding[] {
  if (labels.includes(approvalLabel)) return []
  const findings: Finding[] = []
  for (const entry of entries) {
    for (const path of [entry.path, entry.oldPath]) {
      if (path && isProtectedFile(path)) {
        findings.push({
          rule: 'test-integrity/protected-file',
          file: path,
          message: `${path} is protected. Changes need the "${approvalLabel}" label, which only a CODEOWNER (@V3RON) may apply.`,
        })
      }
    }
  }
  return findings
}

// ---------------------------------------------------------------------------
// unified diff

export type AddedLine = { line: number; text: string }
export type Hunk = { removed: string[]; added: AddedLine[] }
export type FileDiff = { path: string; hunks: Hunk[] }

/** Parses unified diff text (any context size, `-U0` recommended). */
export function parseUnifiedDiff(text: string): FileDiff[] {
  const files: FileDiff[] = []
  let file: FileDiff | undefined
  let hunk: Hunk | undefined
  let newLine = 0
  let oldPath = ''

  for (const raw of text.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      file = undefined
      hunk = undefined
      continue
    }
    if (!hunk && raw.startsWith('--- ')) {
      oldPath = raw.slice(4).split('\t')[0] ?? ''
      continue
    }
    if (!hunk && raw.startsWith('+++ ')) {
      const newPath = (raw.slice(4).split('\t')[0] ?? '').trim()
      const chosen = newPath === '/dev/null' ? oldPath : newPath
      file = { path: chosen.replace(/^[ab]\//, ''), hunks: [] }
      files.push(file)
      continue
    }
    const header = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw)
    if (header && file) {
      hunk = { removed: [], added: [] }
      file.hunks.push(hunk)
      newLine = Number(header[1])
      continue
    }
    if (!hunk) continue
    if (raw.startsWith('+')) {
      hunk.added.push({ line: newLine, text: raw.slice(1) })
      newLine++
    } else if (raw.startsWith('-')) {
      hunk.removed.push(raw.slice(1))
    } else if (raw.startsWith(' ')) {
      newLine++
    }
  }
  return files
}

// ---------------------------------------------------------------------------
// skipped / focused tests

export function checkSkippedTests(diffs: FileDiff[]): Finding[] {
  const findings: Finding[] = []
  for (const diff of diffs) {
    // .ad flows are not JS; skip markers are meaningless there.
    if (!isTestFile(diff.path) || diff.path.endsWith('.ad')) continue
    for (const hunk of diff.hunks) {
      for (const added of hunk.added) {
        if (hasSkipMarker(added.text)) {
          findings.push({
            rule: 'test-integrity/skipped-test',
            file: diff.path,
            line: added.line,
            message: `Added line disables, focuses or conditionally runs tests: ${added.text.trim()}`,
          })
        }
      }
    }
  }
  return findings
}

// ---------------------------------------------------------------------------
// commented-out tests

const LINE_COMMENTED_TEST = /^\s*\/\/\s*(it|test|describe)(\.\w+)?\s*\(/
const BLOCK_COMMENTED_TEST = /(^|\n)[ \t]*(?:\/\*+|\*)?[ \t]*(it|test|describe)(\.\w+)?\s*\(/

/**
 * Added lines that comment a test out: `// it(...)` or a block comment containing a test call.
 * (Comments are also ignored by the case counter, so this is the explanatory half of the guard.)
 */
export function checkCommentedTests(diffs: FileDiff[]): Finding[] {
  const findings: Finding[] = []
  for (const diff of diffs) {
    if (!isCodeTestFile(diff.path)) continue
    for (const hunk of diff.hunks) {
      const report = (line: number, text: string) =>
        findings.push({
          rule: 'test-integrity/commented-test',
          file: diff.path,
          line,
          message: `Added line comments out a test: ${text.trim()}`,
        })
      for (const added of hunk.added) {
        if (LINE_COMMENTED_TEST.test(added.text)) report(added.line, added.text)
      }
      const joined = hunk.added.map((a) => a.text).join('\n')
      for (const [start, end] of findComments(joined)) {
        if (joined[start + 1] !== '*') continue
        const body = joined.slice(start + 2, end).replace(/^\*+/, '')
        if (!BLOCK_COMMENTED_TEST.test(body)) continue
        const first = hunk.added[joined.slice(0, start).split('\n').length - 1]
        if (first) report(first.line, first.text)
      }
    }
  }
  return findings
}

// ---------------------------------------------------------------------------
// raised timeouts

/** Timeout applied by the test runners when none is configured. */
export const DEFAULT_TIMEOUT_MS = 5000

const UNIT_MS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }

type TimeoutValue = { key: string; ms: number }

/** Timeout settings of the test runners: config keys (also quoted in JSON), setters and CLI flags. */
const KEYED_TIMEOUT =
  /(?<![\w$.-])(?:jest\.)?(timeout|testTimeout|hookTimeout|setTimeout|setDefaultTimeout)["']?\s*[:=(]\s*['"]?(\d[\d_]*(?:\.\d+)?)\s*(ms|s|m|h)?\b/g
const FLAG_TIMEOUT =
  /(?<![\w$-])--(timeout|test-timeout)(?:\s*=\s*|\s+)['"]?(\d[\d_]*(?:\.\d+)?)\s*(ms|s|m|h)?\b/g

/**
 * Extracts `key -> value` timeout settings from a single source line. Only known runner keys
 * count (`connectTimeout: 10000` in test code is not a test timeout), plus the positional
 * `test('a', fn, 60000)` form when the call sits on one line.
 */
export function extractTimeouts(line: string): TimeoutValue[] {
  const results: TimeoutValue[] = []
  const push = (key: string, rawValue: string | undefined, unit: string | undefined) => {
    const value = Number((rawValue ?? '').replace(/_/g, ''))
    if (Number.isNaN(value)) return
    results.push({
      key: key.toLowerCase(),
      ms: value * (UNIT_MS[(unit ?? 'ms').toLowerCase()] ?? 1),
    })
  }
  for (const m of line.matchAll(KEYED_TIMEOUT)) push(m[1] ?? '', m[2], m[3])
  for (const m of line.matchAll(FLAG_TIMEOUT)) push(m[1] ?? '', m[2], m[3])
  // Positional timeout as the last argument of a test/hook call on a single line. A bare
  // multi-line `}, 60000)` cannot be attributed to a test call from a -U0 diff and is not flagged.
  const positional =
    /\b(?:it|test|describe|before(?:All|Each)|after(?:All|Each))(?:\.\w+(?:\([^)]*\))?)*\s*\(.*,\s*(\d[\d_]*)\s*\)\s*;?\s*$/.exec(
      line,
    )
  if (positional) {
    results.push({ key: 'timeout-arg', ms: Number((positional[1] ?? '').replace(/_/g, '')) })
  }
  return results
}

export function checkRaisedTimeouts(diffs: FileDiff[]): Finding[] {
  const findings: Finding[] = []
  for (const diff of diffs) {
    if (!isTestFile(diff.path) && !isTestConfigFile(diff.path)) continue
    // Keys that had a value anywhere in this file at the base: moving a line is not a new timeout.
    const knownKeys = new Set<string>()
    for (const hunk of diff.hunks) {
      for (const line of hunk.removed)
        for (const { key } of extractTimeouts(line)) knownKeys.add(key)
    }
    for (const hunk of diff.hunks) {
      const removedByKey = new Map<string, number[]>()
      for (const line of hunk.removed) {
        for (const { key, ms } of extractTimeouts(line)) {
          removedByKey.set(key, [...(removedByKey.get(key) ?? []), ms])
        }
      }
      const seen = new Map<string, number>()
      for (const added of hunk.added) {
        for (const { key, ms } of extractTimeouts(added.text)) {
          const index = seen.get(key) ?? 0
          seen.set(key, index + 1)
          const previous = removedByKey.get(key)?.[index]
          if (previous !== undefined && ms > previous) {
            findings.push({
              rule: 'test-integrity/raised-timeout',
              file: diff.path,
              line: added.line,
              message: `Timeout "${key}" raised from ${previous}ms to ${ms}ms. Fix the slow test instead of raising its timeout.`,
            })
          } else if (previous === undefined && !knownKeys.has(key) && ms > DEFAULT_TIMEOUT_MS) {
            findings.push({
              rule: 'test-integrity/raised-timeout',
              file: diff.path,
              line: added.line,
              message: `Timeout "${key}" set to ${ms}ms, above the ${DEFAULT_TIMEOUT_MS}ms default. Fix the slow test instead of raising its timeout.`,
            })
          }
        }
      }
    }
  }
  return findings
}

// ---------------------------------------------------------------------------

export type AnalyzeInput = {
  nameStatus: string
  diff: string
  /** Labels on the pull request; `null` when not a pull request (protected-file rule is skipped). */
  labels: string[] | null
  /** File contents at both revisions; enables the per-file test-case count rule. */
  read?: RevisionReader
}

export function analyze({ nameStatus, diff, labels, read }: AnalyzeInput): Finding[] {
  const entries = parseNameStatus(nameStatus)
  const diffs = parseUnifiedDiff(diff)
  return [
    ...checkRemovedTests(entries),
    ...(read ? checkTestCaseCounts(entries, read) : []),
    ...checkSkippedTests(diffs),
    ...checkCommentedTests(diffs),
    ...checkRaisedTimeouts(diffs),
    ...(labels === null ? [] : checkProtectedFiles(entries, labels)),
  ]
}
