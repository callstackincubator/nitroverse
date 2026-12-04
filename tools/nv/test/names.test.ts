import { describe, expect, test } from 'bun:test'
import { deriveNames, validateName, validateViewName, viewComponentName } from '../src/names'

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

  test.each([
    'std',
    'margelo',
    'nitro',
    'nitroverse',
    'facebook',
    'jni',
    'swift',
    'react',
    'hermes',
    'android',
    'ios',
    'objc',
    'foundation',
    'kotlin',
    'java',
    'sdk',
    'cli',
    'host',
    'nv',
  ])('rejects C++ / platform namespace clash %p', (name) => {
    expect(validateName(name)).toContain('reserved')
    expect(() => deriveNames(name)).toThrow()
  })

  test('reserved words are matched on the flattened name only', () => {
    expect(validateName('react-native')).toBeNull()
    expect(validateName('java-bridge')).toBeNull()
  })

  test('rejects reserved native words', () => {
    expect(validateName('class')).toContain('reserved')
    expect(() => deriveNames('default')).toThrow()
  })
})

describe('view component names', () => {
  test('the exported component is the stem plus View', () => {
    expect(viewComponentName('map')).toBe('MapView')
    expect(viewComponentName('map-view')).toBe('MapView')
  })

  test.each(['masked', 'masked-view', 'scroll', 'list', 'list-view'])(
    'rejects %p, which would shadow a renderer built-in',
    (name) => {
      expect(validateViewName(name)).toContain('built-in')
    },
  )

  test.each(['map', 'camera', 'text', 'image', 'text-input'])('accepts %p', (name) => {
    expect(validateViewName(name)).toBeNull()
  })
})
