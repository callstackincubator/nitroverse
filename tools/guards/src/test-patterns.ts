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

/**
 * Removes `//` and block comments so commented-out tests do not count as tests (or as skip
 * markers). String and template literals are left alone, so `'http://x'` survives. Quoted
 * strings end at a newline, which keeps a stray quote in a regex literal from swallowing the file.
 */
export function stripComments(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    const next = text[i + 1]
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++
    } else if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end + 2
      // Keep newlines so line structure is preserved.
      out += text.slice(i, stop).replace(/[^\n]/g, '')
      out += ' '
      i = stop
    } else if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1
      while (j < text.length && text[j] !== ch && (ch === '`' || text[j] !== '\n')) {
        if (text[j] === '\\') j++
        j++
      }
      out += text.slice(i, j + 1)
      i = j + 1
    } else {
      out += ch
      i++
    }
  }
  return out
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
