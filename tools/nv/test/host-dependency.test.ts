import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkModule, repoProblems, runChecks } from '../src/commands/check'
import { makeScratchDir } from '../src/commands/codegen'
import { addHostDependency, listStrayPackageDirs } from '../src/modules'
import { renderModule } from '../src/template'

let root: string

function writeModule(name: string) {
  for (const [rel, content] of renderModule(name, 'api')) {
    const path = join(root, 'packages', name, rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, content)
  }
  mkdirSync(join(root, 'packages', name, 'nitrogen/generated'), { recursive: true })
}

function writeHost(dependencies: Record<string, string>) {
  mkdirSync(join(root, 'apps/host'), { recursive: true })
  writeFileSync(
    join(root, 'apps/host/package.json'),
    JSON.stringify({ name: '@nitroverse/host', dependencies }, null, 2),
  )
}

const hostDeps = () =>
  JSON.parse(readFileSync(join(root, 'apps/host/package.json'), 'utf8')).dependencies

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'nv-host-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('host dependency', () => {
  test('addHostDependency inserts a sorted workspace dependency and is idempotent', async () => {
    writeHost({ react: 'catalog:', '@nitroverse/zeta': 'workspace:*' })
    expect(await addHostDependency(root, 'alpha')).toBe(true)
    expect(Object.keys(hostDeps())).toEqual(['@nitroverse/alpha', '@nitroverse/zeta', 'react'])
    expect(hostDeps()['@nitroverse/alpha']).toBe('workspace:*')
    expect(await addHostDependency(root, 'alpha')).toBe(false)
  })

  test('addHostDependency is a no-op without a host package', async () => {
    expect(await addHostDependency(root, 'alpha')).toBe(false)
  })

  test('check reports host-dependency-missing for a module the host does not depend on', () => {
    writeHost({ react: 'catalog:' })
    writeModule('alpha')
    const codes = checkModule(root, 'alpha').map((p) => p.code)
    expect(codes).toContain('host-dependency-missing')
  })

  test('check passes once the host depends on the module', async () => {
    writeHost({})
    writeModule('alpha')
    await addHostDependency(root, 'alpha')
    expect(checkModule(root, 'alpha').map((p) => p.code)).not.toContain('host-dependency-missing')
  })

  test('check reports stale @nitroverse host dependencies for deleted modules', () => {
    writeHost({ '@nitroverse/gone': 'workspace:*', react: 'catalog:' })
    writeModule('alpha')
    const problems = repoProblems(root)
    expect(problems.map((p) => p.code)).toEqual(['host-dependency-stale'])
    expect(problems[0]!.message).toContain('@nitroverse/gone')
  })

  test('non-module packages that exist are not stale', () => {
    writeHost({ '@nitroverse/sdk': 'workspace:*' })
    mkdirSync(join(root, 'packages/sdk'), { recursive: true })
    writeFileSync(join(root, 'packages/sdk/package.json'), '{}')
    expect(repoProblems(root)).toEqual([])
  })

  test('runChecks fails on the missing dependency', async () => {
    writeHost({})
    writeModule('alpha')
    const report = await runChecks(root, ['alpha'])
    expect(report.ok).toBe(false)
  })
})

describe('not-a-module warning', () => {
  test('warns for packages without nitro.json but not for sdk and cli', () => {
    writeHost({})
    for (const dir of ['stray', 'sdk', 'cli'])
      mkdirSync(join(root, 'packages', dir), { recursive: true })
    writeModule('alpha')
    expect(listStrayPackageDirs(root)).toEqual(['stray'])
    const problems = repoProblems(root)
    expect(problems).toHaveLength(1)
    expect(problems[0]!.code).toBe('not-a-module')
    expect(problems[0]!.severity).toBe('warning')
  })

  test('a warning does not fail the check', async () => {
    writeHost({})
    mkdirSync(join(root, 'packages/stray'), { recursive: true })
    const report = await runChecks(root, [])
    const repo = report.modules.find((m) => m.name === '(repo)')
    expect(repo?.problems.map((p) => p.code)).toContain('not-a-module')
    const errors = report.modules.flatMap((m) => m.problems).filter((p) => p.severity !== 'warning')
    expect(errors.map((p) => p.code)).not.toContain('not-a-module')
  })
})

describe('codegen scratch directory', () => {
  test('is unique per call and cleaning one does not touch another', () => {
    const moduleDir = join(root, 'packages/alpha')
    mkdirSync(moduleDir, { recursive: true })
    const a = makeScratchDir(moduleDir)
    const b = makeScratchDir(moduleDir)
    expect(a).not.toBe(b)
    expect(a.startsWith(join(moduleDir, '.nitro'))).toBe(true)
    rmSync(a, { recursive: true })
    expect(existsSync(a)).toBe(false)
    writeFileSync(join(b, 'marker'), 'x')
    expect(readFileSync(join(b, 'marker'), 'utf8')).toBe('x')
  })
})
