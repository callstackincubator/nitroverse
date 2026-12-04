import { describe, expect, test } from 'bun:test'
import { checkGeneratedWithoutSource, nitrogenModuleOf } from '../src/generated-files.ts'

describe('generated-files', () => {
  test('finds the owning module', () => {
    expect(nitrogenModuleOf('packages/a/nitrogen/generated/shared/x.hpp')).toBe('packages/a')
    expect(nitrogenModuleOf('packages/a/src/x.ts')).toBeUndefined()
  })

  test('warns once per module when generated changed without sources', () => {
    const findings = checkGeneratedWithoutSource([
      'packages/a/nitrogen/generated/x.cpp',
      'packages/a/nitrogen/generated/y.cpp',
    ])
    expect(findings).toHaveLength(1)
    expect(findings[0]?.severity).toBe('warning')
  })

  test('is quiet when the spec or manifest changed in the same module', () => {
    expect(
      checkGeneratedWithoutSource([
        'packages/a/nitrogen/generated/x.cpp',
        'packages/a/src/specs/A.nitro.ts',
      ]),
    ).toEqual([])
    expect(
      checkGeneratedWithoutSource(['packages/a/nitrogen/generated/x.cpp', 'packages/a/nitro.json']),
    ).toEqual([])
  })

  test('a change in another module does not excuse this one', () => {
    const findings = checkGeneratedWithoutSource([
      'packages/a/nitrogen/generated/x.cpp',
      'packages/b/src/specs/B.nitro.ts',
    ])
    expect(findings).toHaveLength(1)
  })

  test('catalog needs a manifest change', () => {
    expect(checkGeneratedWithoutSource(['apps/host/src/catalog.generated.ts'])).toHaveLength(1)
    expect(
      checkGeneratedWithoutSource([
        'apps/host/src/catalog.generated.ts',
        'packages/a/package.json',
      ]),
    ).toEqual([])
  })
})
