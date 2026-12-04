import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { boilerplateDrift } from '../src/commands/check'
import { renderModule } from '../src/template'

let dir: string
const moduleDir = () => join(dir, 'secure-store')

function write(kind: 'api' | 'view') {
  rmSync(moduleDir(), { recursive: true, force: true })
  for (const [rel, content] of renderModule('secure-store', kind)) {
    const path = join(moduleDir(), rel)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'nv-drift-'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('renderModule', () => {
  test('api and view kinds render the expected files', () => {
    expect([...renderModule('secure-store', 'api').keys()].sort()).toEqual([
      'Package.swift',
      'README.md',
      'android/src/main/java/com/margelo/nitro/nitroverse/securestore/HybridSecureStore.kt',
      'ios/HybridSecureStore.swift',
      'nitro.json',
      'package.json',
      'src/index.ts',
      'src/specs/SecureStore.nitro.ts',
      'tsconfig.json',
    ])
    const view = renderModule('secure-store', 'view')
    expect(view.has('ios/HybridSecureStoreView.swift')).toBe(true)
    expect(view.get('Package.swift')).toContain('NitroUIRenderer')
    expect(renderModule('secure-store', 'api').get('Package.swift')).not.toContain(
      'NitroUIRenderer',
    )
  })

  test('uses derived identifiers and no leftover placeholders', () => {
    for (const kind of ['api', 'view'] as const) {
      const files = renderModule('secure-store', kind)
      for (const content of files.values()) expect(content).not.toMatch(/__[A-Z_]+__/)
      const nitro = JSON.parse(files.get('nitro.json')!)
      expect(nitro.cxxNamespace).toEqual(['nitroverse', 'securestore'])
      expect(nitro.apple.moduleName).toBe('NitroverseSecureStore')
      expect(nitro.android).toEqual({
        namespace: ['nitroverse', 'securestore'],
        cxxLibName: 'NitroverseSecureStore',
      })
      expect(files.get('Package.swift')).not.toContain('.macOS')
    }
  })
})

describe('boilerplateDrift', () => {
  test('a pristine module has no drift', () => {
    write('api')
    expect(boilerplateDrift(moduleDir(), 'secure-store', 'api')).toEqual([])
    write('view')
    expect(boilerplateDrift(moduleDir(), 'secure-store', 'view')).toEqual([])
  })

  test('editing user-owned fields is not drift', () => {
    write('api')
    const path = join(moduleDir(), 'package.json')
    const pkg = JSON.parse(readFileSync(path, 'utf8'))
    pkg.description = 'Secrets'
    pkg.version = '1.2.3'
    pkg.nitroverse.status = 'beta'
    writeFileSync(path, JSON.stringify(pkg))
    expect(boilerplateDrift(moduleDir(), 'secure-store', 'api')).toEqual([])
  })

  test('reports a diff for Package.swift edits', () => {
    write('api')
    const path = join(moduleDir(), 'Package.swift')
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace('[.iOS(.v16)]', '[.iOS(.v16), .macOS(.v13)]'),
    )
    const problems = boilerplateDrift(moduleDir(), 'secure-store', 'api')
    expect(problems).toHaveLength(1)
    expect(problems[0]!.code).toBe('boilerplate-drift')
    expect(problems[0]!.file).toBe('Package.swift')
    expect(problems[0]!.message).toContain('-  platforms: [.iOS(.v16)],')
    expect(problems[0]!.message).toContain('+  platforms: [.iOS(.v16), .macOS(.v13)],')
  })

  test('reports drift in boilerplate package.json fields and nitro.json', () => {
    write('api')
    const pkgPath = join(moduleDir(), 'package.json')
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    pkg.scripts.specs = 'nitrogen'
    writeFileSync(pkgPath, JSON.stringify(pkg))
    const nitroPath = join(moduleDir(), 'nitro.json')
    const nitro = JSON.parse(readFileSync(nitroPath, 'utf8'))
    nitro.android.cxxLibName = 'Other'
    writeFileSync(nitroPath, JSON.stringify(nitro))
    const files = boilerplateDrift(moduleDir(), 'secure-store', 'api').map((p) => p.file)
    expect(files.sort()).toEqual(['nitro.json', 'package.json'])
  })

  test('reports missing boilerplate files', () => {
    write('api')
    rmSync(join(moduleDir(), 'tsconfig.json'))
    const problems = boilerplateDrift(moduleDir(), 'secure-store', 'api')
    expect(problems.map((p) => p.code)).toEqual(['boilerplate-missing'])
  })
})
