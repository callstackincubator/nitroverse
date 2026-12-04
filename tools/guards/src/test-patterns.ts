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

export function isTestFile(path: string): boolean {
  return TEST_FILE.test(path.replaceAll('\\', '/'))
}

/** Whether a single line disables, focuses or conditionally runs tests. */
export function hasSkipMarker(line: string): boolean {
  return new RegExp(SKIP_SOURCE).test(line)
}

export function countSkipMarkers(text: string): number {
  return (text.match(new RegExp(SKIP_SOURCE, 'g')) ?? []).length
}

export function countTestCases(text: string): number {
  return (text.match(new RegExp(CASE_SOURCE, 'g')) ?? []).length
}
