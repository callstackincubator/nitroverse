import type { Finding } from './annotate.ts'

/** Label a CODEOWNER (@V3RON) applies to approve edits to protected guard files. */
export const APPROVAL_LABEL = 'test-integrity:approved'

/** Files whose modification needs the approval label. */
export const PROTECTED_PATTERNS: RegExp[] = [/^quarantine\.json$/, /^tools\/guards\//]

const TEST_FILE_PATTERNS: RegExp[] = [
  /\.(test|spec|harness)\.tsx?$/,
  /(^|\/)__tests__\//,
  // agent-device flows
  /\.ad$/,
]

export function isTestFile(path: string): boolean {
  return TEST_FILE_PATTERNS.some((pattern) => pattern.test(path))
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

const SKIP_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\.(skip|only)\s*\(/, label: '.skip(/.only(' },
  {
    pattern: /\b(describe|it|test)\.(skip|only|todo)\b/,
    label: 'describe/it/test .skip/.only/.todo',
  },
  { pattern: /\b(xit|xdescribe|fit|fdescribe)\s*\(/, label: 'xit/xdescribe/fit/fdescribe' },
]

export function checkSkippedTests(diffs: FileDiff[]): Finding[] {
  const findings: Finding[] = []
  for (const diff of diffs) {
    // .ad flows are not JS; skip markers are meaningless there.
    if (!isTestFile(diff.path) || diff.path.endsWith('.ad')) continue
    for (const hunk of diff.hunks) {
      for (const added of hunk.added) {
        const hit = SKIP_PATTERNS.find(({ pattern }) => pattern.test(added.text))
        if (hit) {
          findings.push({
            rule: 'test-integrity/skipped-test',
            file: diff.path,
            line: added.line,
            message: `Added line disables or focuses tests (${hit.label}): ${added.text.trim()}`,
          })
        }
      }
    }
  }
  return findings
}

// ---------------------------------------------------------------------------
// raised timeouts

const UNIT_MS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }

type TimeoutValue = { key: string; ms: number }

/** Extracts `key -> value` timeout settings from a single source line. */
export function extractTimeouts(line: string): TimeoutValue[] {
  const results: TimeoutValue[] = []
  // key containing "timeout", followed by `:`/`=`/whitespace/`(`, then a number with optional unit.
  const re = /([\w.-]*timeout[\w-]*)\s*(?:[:=(]|\s)\s*['"]?(\d[\d_]*(?:\.\d+)?)\s*(ms|s|m|h)?\b/gi
  for (const match of line.matchAll(re)) {
    const rawKey = match[1] ?? ''
    const key = (rawKey.split('.').pop() ?? rawKey).replace(/^-+/, '').toLowerCase()
    const value = Number((match[2] ?? '').replace(/_/g, ''))
    if (Number.isNaN(value)) continue
    results.push({ key, ms: value * (UNIT_MS[(match[3] ?? 'ms').toLowerCase()] ?? 1) })
  }
  return results
}

export function checkRaisedTimeouts(diffs: FileDiff[]): Finding[] {
  const findings: Finding[] = []
  for (const diff of diffs) {
    if (!isTestFile(diff.path) && !isTestConfigFile(diff.path)) continue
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
}

export function analyze({ nameStatus, diff, labels }: AnalyzeInput): Finding[] {
  const entries = parseNameStatus(nameStatus)
  const diffs = parseUnifiedDiff(diff)
  return [
    ...checkRemovedTests(entries),
    ...checkSkippedTests(diffs),
    ...checkRaisedTimeouts(diffs),
    ...(labels === null ? [] : checkProtectedFiles(entries, labels)),
  ]
}
