import { describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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

// Skip markers are assembled at runtime so this file never contains the literal patterns
// (the CI guard flags added lines that do).
const IT_SKIP = ['it.', 'skip('].join('')
const DESCRIBE_SKIP = ['describe.', 'skip('].join('')
const IT_ONLY = ['it.', 'only('].join('')
const DESCRIBE_ONLY = ['describe.', 'only('].join('')
const XIT = ['x', 'it('].join('')
const FIT = ['f', 'it('].join('')
const XDESCRIBE = ['x', 'describe('].join('')
const SKIP_IF = ['test.sk', 'ipIf(isCI)'].join('')
const ONLY_IF = ['it.on', 'lyIf(flag)'].join('')
const DESCRIBE_IF = ['describe.', 'if(flag)'].join('')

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
    expect(countSkipMarkers(`${IT_SKIP}'a', () => {})`)).toBe(1)
    expect(countSkipMarkers(`${DESCRIBE_SKIP}\`x\`, f)`)).toBe(1)
    expect(
      countSkipMarkers(`${IT_ONLY}"a", f); ${XIT}"b", f); ${FIT}"c", f); ${XDESCRIBE}"d", f)`),
    ).toBe(4)
    expect(countSkipMarkers(`${SKIP_IF}('a', f); ${ONLY_IF}('b', f); ${DESCRIBE_IF}('c', f)`)).toBe(
      3,
    )
    expect(countSkipMarkers("it('a', () => { expect(skip).toBe(1) })")).toBe(0)
  })
  it('counts test cases', () => {
    expect(countTestCases("it('a', f)\ntest('b', f)\n  it.each([1])('c', f)")).toBe(3)
    expect(countTestCases('const wait = 1; submit(1)')).toBe(0)
    expect(countTestCases(`${SKIP_IF}('a', f)\n${IT_SKIP}'b', f)`)).toBe(2)
  })
})

describe('Edit / MultiEdit', () => {
  const file = '/repo/packages/x/src/x.test.ts'
  it('blocks adding .skip', () => {
    const v = evaluate({
      tool_name: 'Edit',
      tool_input: { file_path: file, old_string: "it('a', f)", new_string: `${IT_SKIP}'a', f)` },
    })
    expect(blocked(v)).toBe(true)
  })
  it('blocks adding .only inside MultiEdit', () => {
    const v = evaluate({
      tool_name: 'MultiEdit',
      tool_input: {
        file_path: file,
        edits: [{ old_string: "describe('a'", new_string: `${DESCRIBE_ONLY}'a'` }],
      },
    })
    expect(blocked(v)).toBe(true)
  })
  it('blocks adding conditional skips', () => {
    for (const marker of [SKIP_IF, ONLY_IF, DESCRIBE_IF]) {
      const v = evaluate({
        tool_name: 'Edit',
        tool_input: { file_path: file, old_string: "it('a', f)", new_string: `${marker}('a', f)` },
      })
      expect(blocked(v)).toBe(true)
    }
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
      tool_input: { file_path: '/repo/src/a.ts', old_string: 'x', new_string: IT_SKIP },
    })
    expect(blocked(v)).toBe(false)
  })
})

describe('commented-out tests', () => {
  const file = '/repo/src/x.test.ts'
  it('blocks commenting a test out with Edit', () => {
    for (const next of ["// it('a', f)", "/* it('a', f) */"]) {
      const v = evaluate({
        tool_name: 'Edit',
        tool_input: { file_path: file, old_string: "it('a', f)", new_string: next },
      })
      expect(blocked(v)).toBe(true)
    }
  })
  it('does not treat URLs or trailing comments as removal', () => {
    const v = evaluate({
      tool_name: 'Edit',
      tool_input: {
        file_path: file,
        old_string: "it('a', f)",
        new_string: "it('a', f) // see http://x.test",
      },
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
      tool_input: { file_path: join(dir, 'new.spec.ts'), content: `${XIT}'a', f)` },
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

describe('Bash (filesystem aware)', () => {
  const root = mkdtempSync(join(tmpdir(), 'guard-bash-'))
  mkdirSync(join(root, 'pkg/src'), { recursive: true })
  mkdirSync(join(root, 'other'), { recursive: true })
  writeFileSync(join(root, 'pkg/a.test.ts'), "it('a', f)\n")
  writeFileSync(join(root, 'pkg/src/x.ts'), 'export {}\n')
  writeFileSync(join(root, 'other/y.ts'), 'export {}\n')
  const check = (command: string) => checkBash(command, { cwd: root, root })
  const blockedAll = (commands: string[]) => {
    for (const c of commands) expect([c, blocked(check(c))]).toEqual([c, true])
  }
  const allowedAll = (commands: string[]) => {
    for (const c of commands) expect([c, blocked(check(c))]).toEqual([c, false])
  }

  it('blocks recursive rm of a directory that contains test files', () => {
    blockedAll([
      'rm -rf pkg',
      'rm -r pkg/',
      'git rm -r pkg',
      'rm -rf pkg/*',
      'cd pkg && rm -rf ../pkg',
    ])
  })
  it('allows recursive rm of scratch directories outside the repo', () => {
    const outside = mkdtempSync(join(tmpdir(), 'guard-outside-'))
    writeFileSync(join(outside, 'z.test.ts'), "it('z', f)\n")
    allowedAll([`rm -rf ${outside}`])
  })
  it('allows recursive rm of directories without tests', () => {
    allowedAll(['rm -rf other', 'rm -rf pkg/src', 'rm -rf node_modules', 'rm -rf pkg/src/x.ts'])
  })
  it('blocks find -delete with test-ish patterns or over test directories', () => {
    blockedAll([
      "find . -name '*.test.ts' -delete",
      'find pkg -iname "*spec*" -delete',
      'find . -path "*/__tests__/*" -exec rm {} +',
      'find pkg -type f -delete',
    ])
  })
  it('allows unrelated find usage', () => {
    allowedAll([
      "find other -name '*.log' -delete",
      "find . -name '*.test.ts'",
      "find . -name '*.tmp' -exec rm {} \\;",
      'find other -type f -delete',
    ])
  })
  it('blocks git -C <dir> rm of test files', () => {
    blockedAll(['git -C pkg rm a.test.ts', 'git -c core.x=1 -C pkg rm -f a.test.ts'])
    allowedAll(['git -C pkg rm src/x.ts', 'git -C pkg status'])
  })
  it('blocks moving tests outside the repo or to non-test names', () => {
    blockedAll([
      'mv pkg/a.test.ts /elsewhere/b.test.ts',
      'mv pkg/a.test.ts ../b.test.ts',
      'mv pkg/a.test.ts pkg/a.txt',
      'git mv pkg/a.test.ts pkg/a.bak',
      'mv pkg /tmp/pkg-backup',
    ])
    allowedAll([
      'mv pkg/a.test.ts pkg/b.test.ts',
      'mv pkg/a.test.ts other/',
      'mv other/y.ts other/z.ts',
    ])
  })
  it('blocks truncating or overwriting existing test files', () => {
    blockedAll([
      ': > pkg/a.test.ts',
      '> pkg/a.test.ts',
      'echo hi >pkg/a.test.ts',
      'cat /dev/null > pkg/a.test.ts',
      'tee pkg/a.test.ts',
      'truncate -s 0 pkg/a.test.ts',
    ])
  })
  it('allows appending, new test files and non-test redirects', () => {
    allowedAll([
      'echo x >> pkg/a.test.ts',
      'echo x > pkg/new.test.ts',
      'echo x > pkg/src/x.ts',
      'bun test 2>&1 | tail -3',
      'echo ok 2> /dev/null',
    ])
  })
  it('looks inside sh -c', () => {
    blockedAll(['bash -c "rm pkg/a.test.ts"'])
  })
  it('does not block when the test path is only inside a quoted message', () => {
    allowedAll([
      'git commit -m "x; rm pkg/a.test.ts"',
      "git commit -m 'fix: rm -rf pkg && mv pkg/a.test.ts /tmp'",
      'git commit -m "$(cat <<\'EOF\'\nfeat: x\n\nrm pkg/a.test.ts\nEOF\n)"',
      'echo "> pkg/a.test.ts"',
      'git log --grep "rm pkg/a.test.ts"',
    ])
  })
  it('still blocks a real rm that follows a quoted message', () => {
    blockedAll(['git commit -m "x" && rm pkg/a.test.ts', 'echo "hi"; rm -rf pkg'])
  })
})

describe('Bash (overwrite, in-place edit, stash, git -C push)', () => {
  const root = mkdtempSync(join(tmpdir(), 'guard-more-'))
  mkdirSync(join(root, 'pkg'), { recursive: true })
  writeFileSync(join(root, 'pkg/a.test.ts'), "it('a', f)\n")
  writeFileSync(join(root, 'pkg/new.ts'), 'export {}\n')
  const check = (command: string) => checkBash(command, { cwd: root, root })
  const blockedAll = (commands: string[]) => {
    for (const c of commands) expect([c, blocked(check(c))]).toEqual([c, true])
  }
  const allowedAll = (commands: string[]) => {
    for (const c of commands) expect([c, blocked(check(c))]).toEqual([c, false])
  }

  it('blocks unlink of a test file', () => {
    blockedAll(['unlink pkg/a.test.ts'])
    allowedAll(['unlink pkg/new.ts'])
  })
  it('blocks cp or mv over an existing test file but not onto a new one', () => {
    blockedAll([
      'cp pkg/new.ts pkg/a.test.ts',
      'cp -f /tmp/x pkg/a.test.ts',
      'cp pkg/a.test.ts pkg/',
      'mv pkg/new.ts pkg/a.test.ts',
    ])
    allowedAll([
      'cp pkg/a.test.ts pkg/b.test.ts',
      'cp -n pkg/new.ts pkg/a.test.ts',
      'cp pkg/new.ts pkg/other.ts',
    ])
  })
  it('blocks in-place sed and perl on test files', () => {
    blockedAll([
      "sed -i 's/a/b/' pkg/a.test.ts",
      "sed -i.bak 's/a/b/' pkg/a.test.ts",
      "sed -ni 's/a/b/p' pkg/a.test.ts",
      "sed --in-place 's/a/b/' pkg/a.test.ts",
      "perl -i -pe 's/a/b/' pkg/a.test.ts",
      "perl -pi -e 's/a/b/' pkg/a.test.ts",
    ])
    allowedAll([
      "sed -i 's/a/b/' pkg/new.ts",
      'sed -n 1,5p pkg/a.test.ts',
      "sed 's/a/b/' pkg/a.test.ts",
      "perl -pe 's/a/b/' pkg/a.test.ts",
    ])
  })
  it('blocks git stash push of test paths', () => {
    blockedAll([
      'git stash push -- pkg/a.test.ts',
      'git stash push -m wip pkg/a.test.ts',
      'git stash push -- pkg',
    ])
    allowedAll(['git stash push -- pkg/new.ts', 'git stash list'])
  })
  it('blocks force-pushing through git -C and global options', () => {
    blockedAll([
      'git -C /repo push --force origin main',
      'git -C /repo push -f',
      'git -C /repo push origin +main',
      'git -C /repo push --force-with-lease',
      'git -c user.name=x push -fu origin HEAD',
      'git push origin HEAD:+main',
    ])
    allowedAll(['git -C /repo push origin main', 'git -C /repo push -u origin feat/x'])
  })
  it('resolves relative paths against the cwd from the hook input', () => {
    const verdict = evaluate(
      { cwd: join(root, 'pkg'), tool_name: 'Bash', tool_input: { command: 'cp new.ts a.test.ts' } },
      root,
    )
    expect(verdict.block).toBe(true)
    const write = evaluate({
      cwd: join(root, 'pkg'),
      tool_name: 'Write',
      tool_input: { file_path: 'a.test.ts', content: '' },
    })
    expect(write.block).toBe(true)
    expect(
      evaluate(
        { cwd: root, tool_name: 'Bash', tool_input: { command: 'cp new.ts a.test.ts' } },
        root,
      ).block,
    ).toBe(false)
  })
})

describe('paths outside the repository', () => {
  const repo = mkdtempSync(join(tmpdir(), 'guard-repo-'))
  const outside = mkdtempSync(join(tmpdir(), 'guard-outside-'))
  writeFileSync(join(repo, 'a.test.ts'), "it('a', f)\n")
  writeFileSync(join(outside, 'b.test.ts'), "it('b', f)\n")
  const run = (command: string, cwd = repo) =>
    evaluate({ cwd, tool_name: 'Bash', tool_input: { command } }, repo).block

  it('still blocks sed -i, redirects, tee and cp onto tests inside the repo', () => {
    expect(run("sed -i 's/a/b/' a.test.ts")).toBe(true)
    expect(run('echo > a.test.ts')).toBe(true)
    expect(run('echo x | tee a.test.ts')).toBe(true)
    expect(run(`cp ${join(outside, 'b.test.ts')} a.test.ts`)).toBe(true)
    expect(run("sed -i 's/a/b/' b.test.ts", outside)).toBe(false)
  })

  it('allows the same operations on tests outside the repo', () => {
    const target = join(outside, 'b.test.ts')
    expect(run(`sed -i 's/a/b/' ${target}`)).toBe(false)
    expect(run(`echo > ${target}`)).toBe(false)
    expect(run(`echo x | tee ${target}`)).toBe(false)
    expect(run(`cp a.test.ts ${target}`)).toBe(false)
    expect(run('truncate -s 0 b.test.ts', outside)).toBe(false)
  })
})

describe('.claude/settings.json', () => {
  const settings = JSON.parse(
    readFileSync(join(import.meta.dir, '../../../.claude/settings.json'), 'utf8'),
  ) as { permissions: { deny: string[] } }
  const deny = settings.permissions.deny

  it('denies editing guard, CI and agent configuration', () => {
    // Edit(path) rules cover every built-in file-writing tool (Write, NotebookEdit); a
    // Write(path) rule never matches, so none is configured.
    for (const path of [
      '/.claude/**',
      '/.github/**',
      '/quarantine.json',
      '/tools/guards/**',
      '**/nitrogen/generated/**',
    ]) {
      expect(deny).toContain(`Edit(${path})`)
    }
    expect(deny.filter((rule) => rule.startsWith('Write('))).toEqual([])
  })
  it('denies force-push variants and publishing', () => {
    for (const rule of [
      'Bash(git push --force *)',
      'Bash(git push -f*)',
      'Bash(git push * -f*)',
      'Bash(git push --force-with-lease*)',
      'Bash(git push * +*)',
      'Bash(npm publish *)',
      'Bash(gh pr edit *--add-label*)',
      'Bash(gh issue edit *--add-label*)',
      'Bash(gh label *)',
      'Bash(gh api *labels*)',
    ]) {
      expect(deny).toContain(rule)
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
