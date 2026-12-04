import { describe, expect, test } from 'bun:test'
import {
  analyze,
  checkProtectedFiles,
  checkRaisedTimeouts,
  checkRemovedTests,
  checkSkippedTests,
  extractTimeouts,
  isTestFile,
  parseNameStatus,
  parseUnifiedDiff,
} from '../src/test-integrity.ts'
import { formatAnnotation } from '../src/annotate.ts'

// Marker strings are assembled at runtime so this file never contains the literal patterns.
const SKIP = ['.sk', 'ip('].join('')
const ONLY = ['.on', 'ly('].join('')
const XIT = ['x', 'it('].join('')
const FIT = ['f', 'it('].join('')
const TODO = ['test.to', 'do'].join('')

function diffFor(path: string, removed: string[], added: string[], start = 10): string {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -${start},${removed.length} +${start},${added.length} @@`,
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
    '',
  ].join('\n')
}

describe('isTestFile', () => {
  test.each([
    'src/a.test.ts',
    'src/a.test.tsx',
    'src/a.spec.ts',
    'apps/host/x.harness.ts',
    'apps/host/x.harness.tsx',
    'pkg/__tests__/helper.ts',
    'flows/login.ad',
  ])('%s is a test file', (path) => {
    expect(isTestFile(path)).toBe(true)
  })
  test.each(['src/a.ts', 'README.md', 'src/testing.ts', 'a.test.json'])('%s is not', (path) => {
    expect(isTestFile(path)).toBe(false)
  })
})

describe('name-status', () => {
  test('flags deleted test files only', () => {
    const entries = parseNameStatus('D\tsrc/a.test.ts\nD\tsrc/util.ts\nM\tsrc/b.test.ts\n')
    const findings = checkRemovedTests(entries)
    expect(findings).toHaveLength(1)
    expect(findings[0]?.file).toBe('src/a.test.ts')
  })

  test('flags rename away from test naming but allows test-to-test renames', () => {
    const entries = parseNameStatus('R100\ta.test.ts\tb.ts\nR090\tc.test.ts\td.test.ts\n')
    const findings = checkRemovedTests(entries)
    expect(findings.map((f) => f.file)).toEqual(['a.test.ts'])
  })

  test('added test files are fine', () => {
    expect(checkRemovedTests(parseNameStatus('A\tsrc/new.test.ts\n'))).toEqual([])
  })
})

describe('skipped tests', () => {
  test('flags added skip/only markers in test files with line numbers', () => {
    const diff = diffFor(
      'src/a.test.ts',
      [],
      [`describe${SKIP}'x', () => {})`, "it('ok', () => {})", `${XIT}'y', () => {})`],
      4,
    )
    const findings = checkSkippedTests(parseUnifiedDiff(diff))
    expect(findings.map((f) => f.line)).toEqual([4, 6])
  })

  test.each([`test${ONLY}'a', fn)`, `${FIT}'a', fn)`, `${TODO}('a')`, `describe${ONLY}'a', fn)`])(
    'flags %s',
    (line) => {
      expect(checkSkippedTests(parseUnifiedDiff(diffFor('a.spec.ts', [], [line])))).toHaveLength(1)
    },
  )

  test('ignores removed lines, non-test files and look-alikes', () => {
    expect(
      checkSkippedTests(parseUnifiedDiff(diffFor('a.test.ts', [`it${SKIP}'x')`], []))),
    ).toEqual([])
    expect(checkSkippedTests(parseUnifiedDiff(diffFor('src/util.ts', [], [`a${SKIP})`])))).toEqual(
      [],
    )
    expect(checkSkippedTests(parseUnifiedDiff(diffFor('a.test.ts', [], ['benefit(1)'])))).toEqual(
      [],
    )
  })
})

describe('timeouts', () => {
  test('extracts keyed values with units', () => {
    expect(extractTimeouts('  testTimeout: 5_000,')).toEqual([{ key: 'testtimeout', ms: 5000 }])
    expect(extractTimeouts('jest.setTimeout(30000)')).toEqual([{ key: 'settimeout', ms: 30000 }])
    expect(extractTimeouts('bun test --test-timeout 10s')).toEqual([
      { key: 'test-timeout', ms: 10000 },
    ])
    expect(extractTimeouts('--test-timeout=2m')).toEqual([{ key: 'test-timeout', ms: 120000 }])
  })

  test('flags a raised timeout matched by key', () => {
    const diff = diffFor('apps/host/x.harness.ts', ['  timeout: 5000,'], ['  timeout: 20000,'])
    const findings = checkRaisedTimeouts(parseUnifiedDiff(diff))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.line).toBe(10)
  })

  test('flags a raised --test-timeout in package.json', () => {
    const diff = diffFor(
      'package.json',
      ['"t": "nitro-ui test --test-timeout 30000"'],
      ['"t": "nitro-ui test --test-timeout 60000"'],
    )
    expect(checkRaisedTimeouts(parseUnifiedDiff(diff))).toHaveLength(1)
  })

  test('allows lowered or unchanged timeouts and unrelated keys', () => {
    expect(
      checkRaisedTimeouts(
        parseUnifiedDiff(diffFor('a.test.ts', ['timeout: 9000'], ['timeout: 3000'])),
      ),
    ).toEqual([])
    expect(
      checkRaisedTimeouts(
        parseUnifiedDiff(diffFor('a.test.ts', ['timeout: 9000'], ['timeout: 9000'])),
      ),
    ).toEqual([])
    expect(
      checkRaisedTimeouts(
        parseUnifiedDiff(diffFor('a.test.ts', ['launchTimeout: 10'], ['testTimeout: 5000'])),
      ),
    ).toEqual([])
  })

  test('ignores files that are not tests or test config', () => {
    const diff = diffFor('src/util.ts', ['timeout: 1'], ['timeout: 99'])
    expect(checkRaisedTimeouts(parseUnifiedDiff(diff))).toEqual([])
  })
})

describe('protected files', () => {
  const entries = parseNameStatus(
    'M\tquarantine.json\nM\ttools/guards/src/test-integrity.ts\nM\tREADME.md\n',
  )

  test('fails without the approval label', () => {
    const findings = checkProtectedFiles(entries, ['bug'])
    expect(findings.map((f) => f.file)).toEqual([
      'quarantine.json',
      'tools/guards/src/test-integrity.ts',
    ])
  })

  test('passes with the approval label', () => {
    expect(checkProtectedFiles(entries, ['test-integrity:approved'])).toEqual([])
  })

  test('catches renames out of the guard directory', () => {
    const renamed = parseNameStatus('R100\ttools/guards/a.ts\ttools/other/a.ts\n')
    expect(checkProtectedFiles(renamed, [])).toHaveLength(1)
  })

  test('is skipped when labels are unknown (push events)', () => {
    expect(analyze({ nameStatus: 'M\tquarantine.json\n', diff: '', labels: null })).toEqual([])
  })
})

describe('analyze', () => {
  test('a clean change passes', () => {
    const diff = diffFor('src/a.test.ts', [], ["it('works', () => {})"])
    expect(analyze({ nameStatus: 'M\tsrc/a.test.ts\n', diff, labels: [] })).toEqual([])
  })

  test('combines rules', () => {
    const diff = diffFor('src/a.test.ts', [], [`it${SKIP}'x', () => {})`])
    const findings = analyze({
      nameStatus: 'M\tsrc/a.test.ts\nD\tsrc/b.test.ts\n',
      diff,
      labels: [],
    })
    expect(findings.map((f) => f.rule).sort()).toEqual([
      'test-integrity/deleted-test',
      'test-integrity/skipped-test',
    ])
  })
})

describe('annotations', () => {
  test('formats and escapes workflow commands', () => {
    const line = formatAnnotation({ rule: 'r', file: 'a,b.ts', line: 3, message: '50%\nbad' })
    expect(line).toBe('::error file=a%2Cb.ts,line=3,title=r::50%25%0Abad')
  })
})

describe('parseUnifiedDiff', () => {
  test('tracks new line numbers across hunks and deleted files', () => {
    const text = [
      'diff --git a/x.ts b/x.ts',
      '--- a/x.ts',
      '+++ b/x.ts',
      '@@ -1,2 +1,3 @@',
      ' keep',
      '+added',
      ' keep2',
      '@@ -20 +21 @@',
      '-old',
      '+new',
      'diff --git a/gone.ts b/gone.ts',
      '--- a/gone.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-bye',
    ].join('\n')
    const [x, gone] = parseUnifiedDiff(text)
    expect(x?.hunks[0]?.added).toEqual([{ line: 2, text: 'added' }])
    expect(x?.hunks[1]?.added).toEqual([{ line: 21, text: 'new' }])
    expect(gone?.path).toBe('gone.ts')
  })
})
