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

function writeModule(name: string) {
  for (const [rel, content] of renderModule(name, 'api')) {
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
