import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { STEPS } from '../../verify/verify'
import { copyRepo, smokeSteps } from '../scripts/template-smoke'

let repo: string
let dest: string

const git = (...args: string[]) => {
  const r = Bun.spawnSync(['git', ...args], { cwd: repo, stdout: 'pipe', stderr: 'pipe' })
  if (r.exitCode !== 0) throw new Error(r.stderr.toString())
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'smoke-src-'))
  dest = mkdtempSync(join(tmpdir(), 'smoke-dst-'))
  git('init', '-q', '-b', 'main')
  mkdirSync(join(repo, 'src'))
  mkdirSync(join(repo, 'node_modules/x'), { recursive: true })
  writeFileSync(join(repo, '.gitignore'), 'ignored.txt\n')
  writeFileSync(join(repo, 'src/tracked.ts'), 'export {}\n')
  writeFileSync(join(repo, 'gone.ts'), 'export {}\n')
  git('add', '.')
  rmSync(join(repo, 'gone.ts'))
  writeFileSync(join(repo, 'src/untracked.ts'), 'export {}\n')
  writeFileSync(join(repo, 'ignored.txt'), 'x')
  writeFileSync(join(repo, 'node_modules/x/index.js'), 'x')
})
afterAll(() => {
  rmSync(repo, { recursive: true, force: true })
  rmSync(dest, { recursive: true, force: true })
})

test('copyRepo copies tracked and untracked files, skipping ignored, deleted and node_modules', () => {
  copyRepo(repo, dest)
  expect(existsSync(join(dest, 'src/tracked.ts'))).toBe(true)
  expect(existsSync(join(dest, 'src/untracked.ts'))).toBe(true)
  expect(existsSync(join(dest, 'ignored.txt'))).toBe(false)
  expect(existsSync(join(dest, 'gone.ts'))).toBe(false)
  expect(existsSync(join(dest, 'node_modules'))).toBe(false)
})

test('smoke steps scaffold an api and a view module, then run every repo check', () => {
  const lines = smokeSteps().map((s) => s.argv.join(' '))
  expect(lines).toEqual([
    'bun install --ignore-scripts',
    'bun nv create-module ci-smoke --ignore-scripts',
    'bun nv create-module ci-smoke-view --kind view --ignore-scripts',
    'bun nv check',
    'bun nv codegen --check',
    'bun nv catalog --check',
    'bun run typecheck',
    'bun run lint',
    'bun run format:check',
  ])
})

test('verify runs the template smoke', () => {
  expect(STEPS.find((s) => s.name === 'template-smoke')?.argv).toEqual([
    'bun',
    'tools/nv/scripts/template-smoke.ts',
  ])
})
