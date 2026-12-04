/**
 * Pure helpers shared by the CI guard (tools/guards/src/test-integrity.ts) and the agent hook
 * (.claude/hooks/guard-tests.ts): what counts as a test file, a skip marker and a test case.
 * Keep this file dependency-free.
 */

export const TEST_FILE = /(\.(test|spec|harness)\.tsx?$)|((^|\/)__tests__(\/|$))/

/** Skip / focus / todo markers, including conditional ones (`.skipIf(`, `.onlyIf(`, `describe.if(`). */
const SKIP_SOURCE =
  '\\.(skip|only|todo|skipIf|onlyIf|todoIf)\\s*[(`.]' +
  '|\\b(describe|it|test)\\.(skip|only|todo|skipIf|onlyIf|todoIf)\\b' +
  '|\\b(describe|it|test)\\.if\\s*\\(' +
  '|(^|[^\\w.$])(xit|xdescribe|xtest|fit|fdescribe)\\s*\\('

/** Matches test-case calls: `it(`, `test.each([..])(`, `test.skipIf(cond)(` ... (one paren nesting level). */
const CASE_SOURCE =
  '(^|[^\\w.$])(it|test)(\\.(each|concurrent|serial|failing|skip|only|todo|skipIf|onlyIf|todoIf|if)' +
  '(\\((?:[^()]|\\([^()]*\\))*\\))?)*\\s*\\('

/** Comment ranges `[start, end)` of `text`; string and template literals are skipped over. */
export function findComments(text: string): [number, number][] {
  const ranges: [number, number][] = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    const next = text[i + 1]
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i)
      const stop = end === -1 ? text.length : end
      ranges.push([i, stop])
      i = stop
    } else if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end + 2
      ranges.push([i, stop])
      i = stop
    } else if (ch === '"' || ch === "'" || ch === '`') {
      // Quoted strings end at a newline, which keeps a stray quote in a regex literal from
      // swallowing the rest of the file.
      let j = i + 1
      while (j < text.length && text[j] !== ch && (ch === '`' || text[j] !== '\n')) {
        if (text[j] === '\\') j++
        j++
      }
      i = j + 1
    } else {
      i++
    }
  }
  return ranges
}

/**
 * Removes `//` and block comments so commented-out tests do not count as tests (or as skip
 * markers). String and template literals are left alone, so `'http://x'` survives.
 */
export function stripComments(text: string): string {
  let out = ''
  let last = 0
  for (const [start, end] of findComments(text)) {
    out += text.slice(last, start)
    // Keep newlines so line structure is preserved; a block comment acts as whitespace.
    out += text.slice(start, end).replace(/[^\n]/g, '') || ''
    if (text[start + 1] === '*') out += ' '
    last = end
  }
  return out + text.slice(last)
}

export function isTestFile(path: string): boolean {
  return TEST_FILE.test(path.replaceAll('\\', '/'))
}

/** Whether a single line disables, focuses or conditionally runs tests. */
export function hasSkipMarker(line: string): boolean {
  return new RegExp(SKIP_SOURCE).test(stripComments(line))
}

export function countSkipMarkers(text: string): number {
  return (stripComments(text).match(new RegExp(SKIP_SOURCE, 'g')) ?? []).length
}

export function countTestCases(text: string): number {
  return (stripComments(text).match(new RegExp(CASE_SOURCE, 'g')) ?? []).length
}
