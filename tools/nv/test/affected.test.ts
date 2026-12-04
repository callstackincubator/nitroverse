import { describe, expect, test } from 'bun:test'
import {
  classify,
  hostPackageChangeIsWorkspaceOnly,
  isGlobalPath,
  lockfileChangeIsWorkspaceOnly,
} from '../src/commands/affected'

const isModule = (dir: string) => ['alpha', 'beta'].includes(dir)

describe('classify', () => {
  test('maps changed files to modules', () => {
    expect(classify(['packages/beta/src/a.ts', 'packages/alpha/ios/X.swift'], isModule)).toEqual({
      all: false,
      modules: ['alpha', 'beta'],
    })
  })

  test('ignores non-module packages and docs', () => {
    expect(classify(['packages/sdk/src/a.ts', 'docs/x.md', 'README.md'], isModule)).toEqual({
      all: false,
      modules: [],
    })
  })

  test('root config, tooling and host native projects affect everything', () => {
    for (const file of [
      'package.json',
      'bun.lock',
      'tsconfig.base.json',
      '.oxlintrc.json',
      'tools/nv/src/cli.ts',
      '.github/workflows/ci.yml',
      'apps/host/ios/NitroUI.xcodeproj/project.pbxproj',
      'apps/host/android/build.gradle',
    ]) {
      expect(classify([file], isModule).all).toBe(true)
    }
  })

  test('host JS sources do not', () => {
    expect(isGlobalPath('apps/host/src/App.tsx')).toBe(false)
    expect(isGlobalPath('packages/alpha/package.json')).toBe(false)
  })
})

const lock = (opts: { module?: boolean; extra?: boolean; version?: string } = {}) => `{
  "lockfileVersion": 2,
  "workspaces": {
    "": { "name": "root", "devDependencies": { "zod": "catalog:", }, },
    "apps/host": {
      "name": "@nitroverse/host",
      "dependencies": {
        ${opts.module ? '"@nitroverse/alpha": "workspace:*",' : ''}
        "react": "catalog:",
      },
    },
    ${opts.module ? '"packages/alpha": { "name": "@nitroverse/alpha", "devDependencies": { "nitro-core": "catalog:", }, },' : ''}
  },
  "packages": {
    ${opts.module ? '"@nitroverse/alpha": ["@nitroverse/alpha@workspace:packages/alpha"],' : ''}
    "@nitroverse/host": ["@nitroverse/host@workspace:apps/host"],
    "react": ["react@${opts.version ?? '19.3.0'}", "", {}, "sha512-x"],
    ${opts.extra ? '"left-pad": ["left-pad@1.3.0", "", {}, "sha512-y"],' : ''}
  },
}
`

describe('lockfileChangeIsWorkspaceOnly', () => {
  test('adding or removing a packages/* module is workspace-only', () => {
    expect(lockfileChangeIsWorkspaceOnly(lock(), lock({ module: true }))).toBe(true)
    expect(lockfileChangeIsWorkspaceOnly(lock({ module: true }), lock())).toBe(true)
    expect(lockfileChangeIsWorkspaceOnly(lock(), lock())).toBe(true)
  })

  test('a third-party package or version change is not', () => {
    expect(lockfileChangeIsWorkspaceOnly(lock(), lock({ extra: true }))).toBe(false)
    expect(lockfileChangeIsWorkspaceOnly(lock(), lock({ module: true, extra: true }))).toBe(false)
    expect(lockfileChangeIsWorkspaceOnly(lock(), lock({ version: '19.4.0' }))).toBe(false)
  })

  test('missing or unparsable lockfiles are not benign', () => {
    expect(lockfileChangeIsWorkspaceOnly(null, lock())).toBe(false)
    expect(lockfileChangeIsWorkspaceOnly(lock(), '{ nope')).toBe(false)
  })
})

describe('hostPackageChangeIsWorkspaceOnly', () => {
  const host = (deps: Record<string, string>) => JSON.stringify({ name: 'h', dependencies: deps })

  test('adding or removing @nitroverse workspace deps is workspace-only', () => {
    const base = { react: 'catalog:' }
    const withModule = { ...base, '@nitroverse/alpha': 'workspace:*' }
    expect(hostPackageChangeIsWorkspaceOnly(host(base), host(withModule))).toBe(true)
    expect(hostPackageChangeIsWorkspaceOnly(host(withModule), host(base))).toBe(true)
  })

  test('other dependency changes are not', () => {
    const base = { react: 'catalog:' }
    expect(hostPackageChangeIsWorkspaceOnly(host(base), host({ ...base, lodash: '4.0.0' }))).toBe(
      false,
    )
    expect(
      hostPackageChangeIsWorkspaceOnly(host(base), host({ ...base, '@nitroverse/x': '1.0.0' })),
    ).toBe(false)
  })
})

describe('classify with benign lockfile and host changes', () => {
  const benign = (file: string) => file === 'bun.lock' || file === 'apps/host/package.json'

  test('benign changes are not global, others still are', () => {
    expect(classify(['bun.lock', 'apps/host/package.json'], isModule, benign).all).toBe(false)
    expect(classify(['bun.lock', 'apps/host/package.json'], isModule).all).toBe(true)
    expect(classify(['bun.lock', 'package.json'], isModule, benign).all).toBe(true)
  })
})
