import { describe, expect, test } from 'bun:test'
import { deriveNames, validateName } from '../src/names'

describe('deriveNames', () => {
  test('derives identifiers from a kebab-case name', () => {
    expect(deriveNames('secure-store')).toEqual({
      name: 'secure-store',
      pascal: 'SecureStore',
      flat: 'securestore',
      moduleId: 'NitroverseSecureStore',
      packageName: '@nitroverse/secure-store',
    })
  })

  test('handles single words and digits', () => {
    expect(deriveNames('demo').pascal).toBe('Demo')
    expect(deriveNames('x-3d-view').pascal).toBe('X3dView')
    expect(deriveNames('a1').flat).toBe('a1')
  })

  test('module ids never start with the reserved framework prefixes', () => {
    for (const name of ['ui', 'nitro-ui', 'modules', 'nitro-modules']) {
      const { moduleId } = deriveNames(name)
      expect(moduleId.startsWith('NitroUI')).toBe(false)
      expect(moduleId.startsWith('NitroModules')).toBe(false)
    }
  })
})

describe('validateName', () => {
  test.each(['Demo', 'a_b', '-a', 'a-', 'a--b', '1a', 'a b', ''])('rejects %p', (name) => {
    expect(validateName(name)).not.toBeNull()
  })

  test.each(['a', 'demo', 'secure-store', 'a1-b2'])('accepts %p', (name) => {
    expect(validateName(name)).toBeNull()
  })

  test('rejects reserved native words', () => {
    expect(validateName('class')).toContain('reserved')
    expect(() => deriveNames('default')).toThrow()
  })
})
