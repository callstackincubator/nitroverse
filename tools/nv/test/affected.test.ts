import { describe, expect, test } from 'bun:test'
import { classify, isGlobalPath } from '../src/commands/affected'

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
