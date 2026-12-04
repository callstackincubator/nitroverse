import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runChecks } from '../src/commands/check'
import { createModuleCommand } from '../src/commands/create-module'
import { namespaceKey, viewStem } from '../src/names'
import { UsageError } from '../src/util'
import { renderModule } from '../src/template'

let root: string
const HOST =
  '{\n  "name": "@nitroverse/host",\n  "dependencies": {\n    "react": "catalog:"\n  }\n}\n'
const CATALOG = '// catalog before\n'

function writeModule(name: string, kind: 'api' | 'view' = 'api') {
  for (const [rel, content] of renderModule(name, kind)) {
    const path = join(root, 'packages', name, rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, content)
  }
  mkdirSync(join(root, 'packages', name, 'nitrogen/generated'), { recursive: true })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'nv-create-'))
  mkdirSync(join(root, 'apps/host/src'), { recursive: true })
  writeFileSync(join(root, 'apps/host/package.json'), HOST)
  writeFileSync(join(root, 'apps/host/src/catalog.generated.ts'), CATALOG)
  writeFileSync(join(root, 'bun.lock'), '{}\n')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('namespace uniqueness', () => {
  test('names that differ only by dashes or case share a namespace', () => {
    expect(namespaceKey('zz-review')).toBe('zzreview')
    expect(namespaceKey('zz-re-view')).toBe('zzreview')
    expect(namespaceKey('zzreview')).toBe('zzreview')
  })

  test('create-module rejects a colliding name before writing anything', async () => {
    writeModule('zz-review')
    for (const name of ['zzreview', 'zz-re-view']) {
      const error = await createModuleCommand(root, name, {
        kind: 'api',
        dryRun: false,
        install: false,
      }).catch((e) => e)
      expect(error).toBeInstanceOf(UsageError)
      expect(String(error.message)).toContain('zz-review')
      expect(existsSync(join(root, 'packages', name))).toBe(false)
    }
    expect(readFileSync(join(root, 'apps/host/package.json'), 'utf8')).toBe(HOST)
  })

  test('check reports namespace-collision on every colliding module', async () => {
    writeModule('zz-review')
    writeModule('zzreview')
    writeModule('other')
    const report = await runChecks(root, [])
    const collisions = (name: string) =>
      report.modules.find((m) => m.name === name)?.problems.map((p) => p.code) ?? []
    expect(collisions('zz-review')).toContain('namespace-collision')
    expect(collisions('zzreview')).toContain('namespace-collision')
    expect(collisions('other')).not.toContain('namespace-collision')
  })
})

describe('create-module rollback', () => {
  test('removes the scaffold and restores host and catalog when codegen fails', async () => {
    // The temp root has no nitrogen, so the codegen step fails after the files were written.
    const error = await createModuleCommand(root, 'alpha', {
      kind: 'api',
      dryRun: false,
      install: false,
    }).catch((e) => e)
    expect(error).toBeInstanceOf(Error)
    expect(existsSync(join(root, 'packages/alpha'))).toBe(false)
    expect(readFileSync(join(root, 'apps/host/package.json'), 'utf8')).toBe(HOST)
    expect(readFileSync(join(root, 'apps/host/src/catalog.generated.ts'), 'utf8')).toBe(CATALOG)
    expect(readFileSync(join(root, 'bun.lock'), 'utf8')).toBe('{}\n')
  })
})

describe('view module naming', () => {
  test('a trailing View in the name is not doubled', () => {
    expect(viewStem('MapView')).toBe('Map')
    expect(viewStem('Map')).toBe('Map')
    expect(viewStem('View')).toBe('View')
    const files = [...renderModule('map-view', 'view').keys()]
    expect(files).toContain('src/MapView.ts')
    expect(files).toContain('ios/HybridMapView.swift')
    expect(files.some((f) => f.includes('ViewView'))).toBe(false)
    const sources = [...renderModule('map-view', 'view').values()].join('\n')
    expect(sources).not.toContain('ViewView')
    expect(sources).toContain('class MapView extends View')
  })

  test('other view names keep their stem plus View', () => {
    const files = [...renderModule('map', 'view').keys()]
    expect(files).toContain('src/MapView.ts')
    expect(files).toContain('ios/HybridMapView.swift')
  })
})

describe('view registry names', () => {
  test('the view registers under a unique Nitroverse-prefixed key', () => {
    const source = renderModule('map', 'view').get('src/MapView.ts')!
    expect(source).toContain("registerView('NitroverseMapView'")
    expect(source).toContain('NitroverseMapView: { view:')
    expect(source).toContain('export const MapView = registerView(')
    expect(source).not.toContain("registerView('MapView'")
  })

  test('create-module rejects names that clash with renderer built-ins', async () => {
    for (const name of ['masked', 'scroll', 'list-view']) {
      const error = await createModuleCommand(root, name, {
        kind: 'view',
        dryRun: false,
        install: false,
      }).catch((e) => e)
      expect(error).toBeInstanceOf(UsageError)
      expect(String(error.message)).toContain('built-in')
      expect(existsSync(join(root, 'packages', name))).toBe(false)
    }
  })

  test('create-module rejects a component name another module already exports', async () => {
    writeModule('map', 'view')
    const error = await createModuleCommand(root, 'map-view', {
      kind: 'view',
      dryRun: false,
      install: false,
    }).catch((e) => e)
    expect(error).toBeInstanceOf(UsageError)
    expect(String(error.message)).toContain('MapView')
    expect(existsSync(join(root, 'packages/map-view'))).toBe(false)
  })

  test('check flags built-in clashes and duplicate components', async () => {
    writeModule('masked', 'view')
    writeModule('map', 'view')
    writeModule('map-view', 'view')
    writeModule('plain')
    const report = await runChecks(root, [])
    const codes = (name: string) =>
      report.modules.find((m) => m.name === name)?.problems.map((p) => p.code) ?? []
    expect(codes('masked')).toContain('view-name-reserved')
    expect(codes('map')).toContain('view-name-collision')
    expect(codes('map-view')).toContain('view-name-collision')
    expect(codes('plain')).not.toContain('view-name-collision')
  })
})

describe('template contents', () => {
  test('package files include the shared cpp directory', () => {
    for (const kind of ['api', 'view'] as const) {
      const pkg = JSON.parse(renderModule('demo', kind).get('package.json')!)
      expect(pkg.files).toContain('cpp')
    }
  })

  test('the Android view applies enabled to the native view', () => {
    const path = 'android/src/main/java/com/margelo/nitro/nitroverse/map/HybridMapView.kt'
    expect(renderModule('map', 'view').get(path)).toContain('nativeState.view.isEnabled = value')
  })
})
