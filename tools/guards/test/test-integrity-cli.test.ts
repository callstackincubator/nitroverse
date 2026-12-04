import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CLI = join(import.meta.dir, '../test-integrity.ts')
let repo: string

function git(...args: string[]) {
  const r = Bun.spawnSync(['git', ...args], { cwd: repo, stdout: 'pipe', stderr: 'pipe' })
  if (r.exitCode !== 0) throw new Error(r.stderr.toString())
  return r.stdout.toString().trim()
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'guard-cli-'))
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@example.com')
  git('config', 'user.name', 't')
  git('config', 'commit.gpgsign', 'false')
  writeFileSync(join(repo, 'a.test.ts'), "it('a', f)\nit('b', f)\n")
  git('add', '.')
  git('commit', '-q', '-m', 'base')
})
afterAll(() => rmSync(repo, { recursive: true, force: true }))

test('end to end: a deleted test case in a modified file fails the guard', () => {
  const base = git('rev-parse', 'HEAD')
  writeFileSync(join(repo, 'a.test.ts'), "it('a', f)\n")
  git('commit', '-qam', 'drop a case')
  const run = Bun.spawnSync(['bun', CLI, '--base', base, '--head', 'HEAD'], {
    cwd: repo,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, GITHUB_EVENT_PATH: '', GITHUB_EVENT_NAME: '' },
  })
  expect(run.exitCode).toBe(1)
  expect(run.stdout.toString()).toContain('test-integrity/removed-test-cases')
})

function runWithEvent(base: string, event: object) {
  const eventPath = join(repo, '.event.json')
  writeFileSync(eventPath, JSON.stringify(event))
  return Bun.spawnSync(['bun', CLI, '--base', base, '--head', 'HEAD'], {
    cwd: repo,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, GITHUB_EVENT_PATH: eventPath, GITHUB_EVENT_NAME: 'pull_request' },
  })
}

test('end to end: protected files pass only on the labeled event of the approval label', () => {
  const base = git('rev-parse', 'HEAD')
  writeFileSync(join(repo, 'quarantine.json'), '{}\n')
  git('add', 'quarantine.json')
  git('commit', '-qm', 'touch quarantine')
  const labels = [{ name: 'test-integrity:approved' }]
  const approved = {
    action: 'labeled',
    label: { name: 'test-integrity:approved' },
    sender: { login: 'V3RON' },
    pull_request: { labels },
  }
  expect(runWithEvent(base, approved).exitCode).toBe(0)
  const stranger = { ...approved, sender: { login: 'mallory' } }
  expect(runWithEvent(base, stranger).exitCode).toBe(1)
  const synchronize = { ...approved, action: 'synchronize' }
  const denied = runWithEvent(base, synchronize)
  expect(denied.exitCode).toBe(1)
  expect(denied.stdout.toString()).toContain('test-integrity/protected-file')
})
