import { describe, expect, test } from 'bun:test'
import {
  analyze,
  APPROVERS,
  checkCommentedTests,
  checkProtectedFiles,
  checkRaisedTimeouts,
  checkRemovedTests,
  checkSkippedTests,
  checkTestCaseCounts,
  PROTECTED_PATTERNS,
  extractTimeouts,
  isTestFile,
  labelsFromEvent,
  parseNameStatus,
  parseUnifiedDiff,
} from '../src/test-integrity.ts'
import { formatAnnotation } from '../src/annotate.ts'
import { countSkipMarkers, countTestCases, stripComments } from '../src/test-patterns.ts'

// Marker strings are assembled at runtime so this file never contains the literal patterns.
const SKIP = ['.sk', 'ip('].join('')
const ONLY = ['.on', 'ly('].join('')
const XIT = ['x', 'it('].join('')
const FIT = ['f', 'it('].join('')
const TODO = ['test.to', 'do'].join('')
const SKIP_IF = ['.skip', 'If('].join('')
const ONLY_IF = ['.only', 'If('].join('')
const TODO_IF = ['.todo', 'If('].join('')
const IF = ['.i', 'f('].join('')
// Timeout fixtures are assembled so this file never contains a literal long timeout either.
const ms = (key: string, value: number) => `${key}${value}`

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
    expect(extractTimeouts(ms('jest.setTimeout(', 30000) + ')')).toEqual([
      { key: 'settimeout', ms: 30000 },
    ])
    expect(extractTimeouts(ms('bun test --test-timeout 1', 0) + 's')).toEqual([
      { key: 'test-timeout', ms: 10000 },
    ])
    expect(extractTimeouts(ms('--test-timeout=', 2) + 'm')).toEqual([
      { key: 'test-timeout', ms: 120000 },
    ])
  })

  test('flags a raised timeout matched by key', () => {
    const diff = diffFor(
      'apps/host/x.harness.ts',
      ['  timeout: 5000,'],
      [ms('  timeout: ', 20000) + ','],
    )
    const findings = checkRaisedTimeouts(parseUnifiedDiff(diff))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.line).toBe(10)
  })

  test('flags a raised --test-timeout in package.json', () => {
    const diff = diffFor(
      'package.json',
      ['"t": "nitro-ui test --test-timeout 3' + '0000"'],
      [ms('"t": "nitro-ui test --test-timeout ', 60000) + '"'],
    )
    expect(checkRaisedTimeouts(parseUnifiedDiff(diff))).toHaveLength(1)
  })

  test('allows lowered or unchanged timeouts and unrelated keys', () => {
    expect(
      checkRaisedTimeouts(
        parseUnifiedDiff(diffFor('a.test.ts', [ms('timeout: ', 9000)], ['timeout: 3000'])),
      ),
    ).toEqual([])
    expect(
      checkRaisedTimeouts(
        parseUnifiedDiff(diffFor('a.test.ts', [ms('timeout: ', 9000)], [ms('timeout: ', 9000)])),
      ),
    ).toEqual([])
    expect(
      checkRaisedTimeouts(
        parseUnifiedDiff(diffFor('a.test.ts', ['launchTimeout: 10'], ['testTimeout: 5000'])),
      ),
    ).toEqual([])
  })

  test('matches quoted JSON keys', () => {
    expect(extractTimeouts(ms('  "testTimeout": ', 60000) + ',')).toEqual([
      { key: 'testtimeout', ms: 60000 },
    ])
    expect(extractTimeouts(ms('{ "timeout": ', 60000) + ' }')).toEqual([
      { key: 'timeout', ms: 60000 },
    ])
    const diff = diffFor(
      'package.json',
      ['  "testTimeout": 5000,'],
      [ms('  "testTimeout": ', 60000) + ','],
    )
    expect(checkRaisedTimeouts(parseUnifiedDiff(diff))).toHaveLength(1)
  })

  test('only known runner keys count', () => {
    for (const line of [
      ms('connectTimeout: ', 10000),
      ms('const requestTimeout = ', 30000),
      ms('  "idleTimeout": ', 30000),
      ms('client.timeoutMs = ', 30000),
      ms('await sleep(', 30000) + ')',
    ]) {
      expect(extractTimeouts(line)).toEqual([])
    }
    expect(
      checkRaisedTimeouts(
        parseUnifiedDiff(diffFor('a.test.ts', [], [ms('connectTimeout: ', 10000)])),
      ),
    ).toEqual([])
  })

  test('does not flag a bare multi-line closing }, N)', () => {
    expect(extractTimeouts(ms('  }, ', 60000) + ')')).toEqual([])
    expect(extractTimeouts(ms('  }, ', 6000) + ');')).toEqual([])
  })

  test('still flags a same-line positional timeout and setters', () => {
    expect(extractTimeouts(ms("test('a', async () => {}, ", 60000) + ')')).toEqual([
      { key: 'timeout-arg', ms: 60000 },
    ])
    expect(extractTimeouts(ms('setDefaultTimeout(', 60000) + ')')).toEqual([
      { key: 'setdefaulttimeout', ms: 60000 },
    ])
  })

  test('ignores files that are not tests or test config', () => {
    const diff = diffFor('src/util.ts', ['timeout: 1'], [ms('timeout: ', 99999)])
    expect(checkRaisedTimeouts(parseUnifiedDiff(diff))).toEqual([])
  })
})

describe('conditional skips', () => {
  test.each([
    `test${SKIP_IF}isCI)('a', fn)`,
    `describe${SKIP_IF}process.platform === 'linux')('a', fn)`,
    `it${ONLY_IF}flag)('a', fn)`,
    `test${TODO_IF}flag)('a')`,
    `describe${IF}flag)('a', fn)`,
    `test${IF}flag)('a', fn)`,
    `it${IF}flag)('a', fn)`,
  ])('flags %s', (line) => {
    expect(checkSkippedTests(parseUnifiedDiff(diffFor('a.test.ts', [], [line])))).toHaveLength(1)
  })

  test('counts conditional markers and still counts the cases', () => {
    expect(countSkipMarkers(`test${SKIP_IF}x)('a', f)\nit${IF}y)('b', f)`)).toBe(2)
    expect(countTestCases(`test${SKIP_IF}isCI())('a', f)\nit${IF}y)('b', f)\nit('c', f)`)).toBe(3)
  })
})

describe('test case counts', () => {
  const files: Record<string, string> = {}
  const read = (revision: 'base' | 'head') => (path: string) => files[`${revision}:${path}`] ?? null
  const reader = { base: read('base'), head: read('head') }
  const entries = (text: string) => parseNameStatus(text)

  test('flags a modified test file that lost a case', () => {
    files['base:a.test.ts'] = "it('a', f)\nit('b', f)\n"
    files['head:a.test.ts'] = "it('a', f)\n"
    const findings = checkTestCaseCounts(entries('M\ta.test.ts\n'), reader)
    expect(findings.map((f) => f.rule)).toEqual(['test-integrity/removed-test-cases'])
    expect(findings[0]?.message).toContain('2 test case(s)')
  })

  test('flags an emptied test file', () => {
    files['base:b.test.ts'] = "test('a', f)\n"
    files['head:b.test.ts'] = ''
    expect(checkTestCaseCounts(entries('M\tb.test.ts\n'), reader)).toHaveLength(1)
  })

  test('flags a rename that drops cases and follows the old path', () => {
    files['base:old.test.ts'] = "it('a', f)\nit('b', f)"
    files['head:new.test.ts'] = "it('a', f)"
    expect(checkTestCaseCounts(entries('R090\told.test.ts\tnew.test.ts\n'), reader)).toHaveLength(1)
  })

  test('allows growth, equal counts, new files and non-test files', () => {
    files['base:c.test.ts'] = "it('a', f)"
    files['head:c.test.ts'] = "it('a', f)\nit('b', f)"
    files['base:d.test.ts'] = "it('a', f)"
    files['head:d.test.ts'] = "it('renamed', f)"
    files['base:src.ts'] = "it('a', f)"
    files['head:src.ts'] = ''
    const text = 'M\tc.test.ts\nM\td.test.ts\nM\tsrc.ts\nA\te.test.ts\n'
    expect(checkTestCaseCounts(entries(text), reader)).toEqual([])
  })

  test('analyze applies the rule only when a reader is given', () => {
    files['base:f.test.ts'] = "it('a', f)\nit('b', f)"
    files['head:f.test.ts'] = "it('a', f)"
    const nameStatus = 'M\tf.test.ts\n'
    expect(analyze({ nameStatus, diff: '', labels: [] })).toEqual([])
    expect(analyze({ nameStatus, diff: '', labels: [], read: reader })).toHaveLength(1)
  })
})

describe('new long timeouts', () => {
  const flagged = (path: string, added: string, removed: string[] = []) =>
    checkRaisedTimeouts(parseUnifiedDiff(diffFor(path, removed, [added])))

  test('flags a new positional timeout above the default', () => {
    expect(flagged('a.test.ts', ms("test('a', fn, ", 600000) + ')')).toHaveLength(1)
    expect(flagged('a.test.ts', ms("  it('a', async () => {}, ", 600000) + ')')).toHaveLength(1)
  })

  test('flags a new bunfig or config timeout above the default', () => {
    expect(flagged('bunfig.toml', ms('timeout = ', 600000))).toHaveLength(1)
    expect(flagged('vitest.config.ts', ms('  testTimeout: ', 60000) + ',')).toHaveLength(1)
  })

  test('allows new timeouts at or below the default and unchanged moved lines', () => {
    expect(flagged('a.test.ts', "test('a', fn, 5000)")).toEqual([])
    expect(flagged('bunfig.toml', 'timeout = 1000')).toEqual([])
    expect(flagged('bunfig.toml', ms('timeout = ', 60000), [ms('timeout = ', 60000)])).toEqual([])
  })

  test('flags a raised positional timeout', () => {
    expect(
      flagged('a.test.ts', ms("it('a', fn, ", 20000) + ')', ["it('a', fn, 10000)"]),
    ).toHaveLength(1)
  })
})

describe('protected guard wiring', () => {
  test.each([
    '.github/workflows/guards.yml',
    '.github/workflows/guard-generated-files.yml',
    '.github/actions/setup-bun/action.yml',
    '.github/CODEOWNERS',
    '.claude/settings.json',
    '.claude/hooks/guard-tests.ts',
    'tools/guards/src/test-patterns.ts',
    'quarantine.json',
  ])('%s is protected', (path) => {
    expect(PROTECTED_PATTERNS.some((p) => p.test(path))).toBe(true)
  })

  test('ordinary workflows are not protected', () => {
    expect(PROTECTED_PATTERNS.some((p) => p.test('.github/workflows/ci.yml'))).toBe(false)
  })
})

describe('labelsFromEvent', () => {
  const labels = [{ name: 'test-integrity:approved' }, { name: 'bug' }]
  const entries = parseNameStatus('M\tquarantine.json\n')

  test('approves only on the labeled event for the approval label', () => {
    const payload = {
      action: 'labeled',
      label: { name: 'test-integrity:approved' },
      sender: { login: 'V3RON' },
      pull_request: { labels },
    }
    expect(labelsFromEvent(payload)).toEqual(['test-integrity:approved'])
    expect(checkProtectedFiles(entries, labelsFromEvent(payload)!)).toEqual([])
  })

  test.each(['opened', 'reopened', 'synchronize', 'unlabeled', 'edited'])(
    'the %s action never approves, even with the label present',
    (action) => {
      const payload = {
        action,
        label: { name: 'test-integrity:approved' },
        sender: { login: 'V3RON' },
        pull_request: { labels },
      }
      expect(labelsFromEvent(payload)).toEqual([])
      expect(checkProtectedFiles(entries, labelsFromEvent(payload)!)).toHaveLength(1)
    },
  )

  test('labeling with another label does not approve', () => {
    const payload = { action: 'labeled', label: { name: 'bug' }, pull_request: { labels } }
    expect(labelsFromEvent(payload)).toEqual([])
    expect(labelsFromEvent({ action: 'labeled', pull_request: { labels } })).toEqual([])
  })

  test.each([undefined, 'someone-else', 'v3ron-fan'])(
    'the approval label applied by %p does not approve',
    (login) => {
      const payload = {
        action: 'labeled',
        label: { name: 'test-integrity:approved' },
        sender: login === undefined ? undefined : { login },
        pull_request: { labels },
      }
      expect(labelsFromEvent(payload)).toEqual([])
      expect(checkProtectedFiles(entries, labelsFromEvent(payload)!)).toHaveLength(1)
    },
  )

  test('APPROVERS lists the CODEOWNER and matches case-insensitively', () => {
    expect(APPROVERS).toEqual(['V3RON'])
    const payload = {
      action: 'labeled',
      label: { name: 'test-integrity:approved' },
      sender: { login: 'v3ron' },
      pull_request: { labels },
    }
    expect(labelsFromEvent(payload)).toEqual(['test-integrity:approved'])
  })

  test('returns null for non pull request events', () => {
    expect(labelsFromEvent({})).toBeNull()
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

describe('comments', () => {
  test('stripComments removes line and block comments but keeps strings', () => {
    expect(stripComments('a // b\nc')).toBe('a \nc')
    expect(stripComments('a /* b */ c').replace(/\s+/g, ' ')).toBe('a c')
    expect(stripComments("const u = 'http://x.test' // tail")).toBe("const u = 'http://x.test' ")
    expect(stripComments('const t = `a // b`')).toBe('const t = `a // b`')
  })

  test('commented-out tests no longer count as test cases or markers', () => {
    expect(countTestCases("it('a', f)\n// it('b', f)\n/* test('c', f) */")).toBe(1)
    expect(countTestCases("/*\nit('a', f)\nit('b', f)\n*/\nit('c', f)")).toBe(1)
    expect(countSkipMarkers(`// it${SKIP}'a', f)\n/* ${XIT}'b', f) */`)).toBe(0)
    expect(countTestCases("const u = 'http://x'; it('a', f)")).toBe(1)
  })

  test('commenting a test out in a modified file is a removed test case', () => {
    const files: Record<string, string> = {
      'base:a.test.ts': "it('a', f)\nit('b', f)\n",
      'head:a.test.ts': "it('a', f)\n// it('b', f)\n",
      'base:b.test.ts': "it('a', f)\nit('b', f)\n",
      'head:b.test.ts': "it('a', f)\n/*\nit('b', f)\n*/\n",
    }
    const reader = {
      base: (p: string) => files[`base:${p}`] ?? null,
      head: (p: string) => files[`head:${p}`] ?? null,
    }
    for (const path of ['a.test.ts', 'b.test.ts']) {
      const findings = checkTestCaseCounts(parseNameStatus(`M\t${path}\n`), reader)
      expect(findings.map((f) => f.rule)).toEqual(['test-integrity/removed-test-cases'])
    }
  })

  test('flags added commented-out tests and block-wrapped tests', () => {
    const line = checkCommentedTests(
      parseUnifiedDiff(diffFor('a.test.ts', ["it('a', f)"], ["// it('a', f)"], 7)),
    )
    expect(line.map((f) => [f.rule, f.line])).toEqual([['test-integrity/commented-test', 7]])
    const block = checkCommentedTests(
      parseUnifiedDiff(diffFor('a.test.ts', [], ['/*', "it('a', f)", '*/'], 3)),
    )
    expect(block.map((f) => f.rule)).toEqual(['test-integrity/commented-test'])
    expect(block[0]?.line).toBe(3)
    const inline = checkCommentedTests(
      parseUnifiedDiff(diffFor('a.test.ts', [], ["/* test.each([1])('a', f) */"])),
    )
    expect(inline).toHaveLength(1)
  })

  test('a glob or path with a slash-star inside a string is not a block comment', () => {
    const lines = ["const glob = 'src/*'", "it('a', f)", "const other = '**/x/*.ts'"]
    expect(checkCommentedTests(parseUnifiedDiff(diffFor('a.test.ts', [], lines)))).toEqual([])
  })

  test('ignores URLs, prose comments and non-test files', () => {
    const ok = (path: string, lines: string[]) =>
      checkCommentedTests(parseUnifiedDiff(diffFor(path, [], lines)))
    expect(ok('a.test.ts', ["const u = 'http://x.test'", '// explains the case below'])).toEqual([])
    expect(ok('a.test.ts', ['/* helper for the suite */'])).toEqual([])
    expect(ok('src/util.ts', ["// it('a', f)"])).toEqual([])
  })

  test('analyze reports the commented test', () => {
    const findings = analyze({
      nameStatus: 'M\ta.test.ts\n',
      diff: diffFor('a.test.ts', ["it('a', f)"], ["// it('a', f)"]),
      labels: [],
    })
    expect(findings.map((f) => f.rule)).toContain('test-integrity/commented-test')
  })
})
