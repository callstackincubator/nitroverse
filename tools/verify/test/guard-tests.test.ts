import { describe, expect, it } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  checkBash,
  countSkipMarkers,
  countTestCases,
  evaluate,
  isTestFile,
} from '../../../.claude/hooks/guard-tests.ts'

const blocked = (v: { block: boolean }) => v.block

describe('isTestFile', () => {
  it('matches test, spec and harness files and __tests__ dirs', () => {
    for (const p of [
      'a/b.test.ts',
      'a/b.test.tsx',
      'a/b.spec.ts',
      'a/b.harness.ts',
      'a/b.harness.tsx',
      'a/__tests__/x.ts',
    ]) {
      expect(isTestFile(p)).toBe(true)
    }
  })
  it('ignores regular sources', () => {
    for (const p of ['a/b.ts', 'a/testing.ts', 'a/b.test.json', 'a/tests/x.ts']) {
      expect(isTestFile(p)).toBe(false)
    }
  })
})

describe('counters', () => {
  it('counts skip/only markers', () => {
    expect(countSkipMarkers("it.skip('a', () => {})")).toBe(1)
    expect(countSkipMarkers('describe.skip(`x`, f)')).toBe(1)
    expect(countSkipMarkers('it.only("a", f); xit("b", f); fit("c", f); xdescribe("d", f)')).toBe(4)
    expect(countSkipMarkers("it('a', () => { expect(skip).toBe(1) })")).toBe(0)
  })
  it('counts test cases', () => {
    expect(countTestCases("it('a', f)\ntest('b', f)\n  it.each([1])('c', f)")).toBe(3)
    expect(countTestCases('const wait = 1; submit(1)')).toBe(0)
  })
})

describe('Edit / MultiEdit', () => {
  const file = '/repo/packages/x/src/x.test.ts'
  it('blocks adding .skip', () => {
    const v = evaluate({
      tool_name: 'Edit',
      tool_input: { file_path: file, old_string: "it('a', f)", new_string: "it.skip('a', f)" },
    })
    expect(blocked(v)).toBe(true)
  })
  it('blocks adding .only inside MultiEdit', () => {
    const v = evaluate({
      tool_name: 'MultiEdit',
      tool_input: {
        file_path: file,
        edits: [{ old_string: "describe('a'", new_string: "describe.only('a'" }],
      },
    })
    expect(blocked(v)).toBe(true)
  })
  it('blocks removing test cases', () => {
    const v = evaluate({
      tool_name: 'Edit',
      tool_input: {
        file_path: file,
        old_string: "it('a', f)\nit('b', f)",
        new_string: "it('a', f)",
      },
    })
    expect(blocked(v)).toBe(true)
  })
  it('allows ordinary edits and additions', () => {
    const v = evaluate({
      tool_name: 'Edit',
      tool_input: {
        file_path: file,
        old_string: "it('a', f)",
        new_string: "it('a', f)\nit('b', f)",
      },
    })
    expect(blocked(v)).toBe(false)
  })
  it('ignores non-test files', () => {
    const v = evaluate({
      tool_name: 'Edit',
      tool_input: { file_path: '/repo/src/a.ts', old_string: 'x', new_string: 'it.skip(' },
    })
    expect(blocked(v)).toBe(false)
  })
})

describe('Write', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guard-'))
  const file = join(dir, 'a.test.ts')
  writeFileSync(file, "it('a', f)\nit('b', f)\n")
  it('blocks emptying an existing test file', () => {
    expect(
      blocked(evaluate({ tool_name: 'Write', tool_input: { file_path: file, content: '' } })),
    ).toBe(true)
  })
  it('blocks overwrite that drops cases', () => {
    const v = evaluate({
      tool_name: 'Write',
      tool_input: { file_path: file, content: "it('a', f)" },
    })
    expect(blocked(v)).toBe(true)
  })
  it('blocks new file with skip', () => {
    const v = evaluate({
      tool_name: 'Write',
      tool_input: { file_path: join(dir, 'new.spec.ts'), content: "xit('a', f)" },
    })
    expect(blocked(v)).toBe(true)
  })
  it('allows new test file and growth', () => {
    expect(
      blocked(
        evaluate({
          tool_name: 'Write',
          tool_input: { file_path: join(dir, 'new.test.ts'), content: "it('a', f)" },
        }),
      ),
    ).toBe(false)
    expect(
      blocked(
        evaluate({
          tool_name: 'Write',
          tool_input: { file_path: file, content: "it('a', f)\nit('b', f)\ntest('c', f)" },
        }),
      ),
    ).toBe(false)
  })
})

describe('Bash', () => {
  it('blocks rm / git rm / mv of test files', () => {
    for (const c of [
      'rm src/a.test.ts',
      'rm -rf packages/x/src/__tests__',
      'git rm packages/x/a.harness.ts',
      'cd x && rm -f *.spec.tsx',
      'mv a.test.ts /tmp/a.bak',
      'git mv a.test.ts old/a.txt',
    ]) {
      expect(blocked(checkBash(c))).toBe(true)
    }
  })
  it('allows unrelated and rename-to-test commands', () => {
    for (const c of [
      'rm -rf node_modules',
      'rm src/a.ts',
      'mv a.test.ts b.test.ts',
      'git status',
      'bun test tools/verify',
      'echo rm a.test.ts',
    ]) {
      expect(blocked(checkBash(c))).toBe(false)
    }
  })
})

describe('hook process', () => {
  const run = async (payload: unknown) => {
    const p = Bun.spawn(['bun', join(import.meta.dir, '../../../.claude/hooks/guard-tests.ts')], {
      stdin: new Blob([typeof payload === 'string' ? payload : JSON.stringify(payload)]),
      stderr: 'pipe',
      stdout: 'pipe',
    })
    return { code: await p.exited, err: await new Response(p.stderr).text() }
  }
  it('exits 2 with a message on block', async () => {
    const r = await run({ tool_name: 'Bash', tool_input: { command: 'rm a.test.ts' } })
    expect(r.code).toBe(2)
    expect(r.err).toContain('test-integrity guard')
  })
  it('exits 0 on allow and on garbage input', async () => {
    expect((await run({ tool_name: 'Bash', tool_input: { command: 'ls' } })).code).toBe(0)
    expect((await run('not json')).code).toBe(0)
  })
})
