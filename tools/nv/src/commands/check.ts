import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { manifestJsonSchema, manifestSchema, type Kind } from '../manifest'
import {
  HOST_PACKAGE_JSON,
  listModuleNames,
  listStrayPackageDirs,
  viewComponentNames,
  readHostPackageJson,
  readPackageJson,
} from '../modules'
import { namespaceKey, validateViewName } from '../names'
import { BOILERPLATE_FILES, BOILERPLATE_PACKAGE_FIELDS, renderModule } from '../template'
import { format, readJson, unifiedDiff, UsageError, type Problem } from '../util'
import { catalogIsCurrent, CATALOG_PATH } from './catalog'

export const SCHEMA_PATH = 'tools/nv/schema/manifest.schema.json'

export async function renderSchemaFile(root: string): Promise<string> {
  return format(root, SCHEMA_PATH, JSON.stringify(manifestJsonSchema(), null, 2) + '\n')
}

export async function writeSchemaFile(root: string): Promise<void> {
  writeFileSync(join(root, SCHEMA_PATH), await renderSchemaFile(root))
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2)

function pick(obj: Record<string, unknown>, keys: readonly string[]) {
  return Object.fromEntries(keys.map((k) => [k, obj[k]]))
}

/** Compares boilerplate-owned files of a module against a fresh render of the template. */
export function boilerplateDrift(moduleDir: string, name: string, kind: Kind): Problem[] {
  const problems: Problem[] = []
  const rendered = renderModule(name, kind)
  const report = (file: string, expected: string, actual: string) => {
    problems.push({
      code: 'boilerplate-drift',
      file,
      message: `${file} differs from the template (- expected, + actual)\n${unifiedDiff(expected, actual)}`,
    })
  }
  for (const file of BOILERPLATE_FILES) {
    const path = join(moduleDir, file)
    if (!existsSync(path)) {
      problems.push({ code: 'boilerplate-missing', file, message: `${file} is missing` })
      continue
    }
    const expected = rendered.get(file)!
    const actual = readFileSync(path, 'utf8')
    if (file.endsWith('.json')) {
      let parsed: unknown
      try {
        parsed = JSON.parse(actual)
      } catch {
        problems.push({ code: 'boilerplate-drift', file, message: `${file} is not valid JSON` })
        continue
      }
      const e = pretty(JSON.parse(expected))
      const a = pretty(parsed)
      if (e !== a) report(file, e, a)
    } else if (expected !== actual) report(file, expected, actual)
  }
  const pkgPath = join(moduleDir, 'package.json')
  const expectedPkg = JSON.parse(rendered.get('package.json')!) as Record<string, unknown>
  const actualPkg = readJson(pkgPath) as Record<string, unknown>
  const e = pretty(pick(expectedPkg, BOILERPLATE_PACKAGE_FIELDS))
  const a = pretty(pick(actualPkg, BOILERPLATE_PACKAGE_FIELDS))
  if (e !== a) report('package.json', e, a)
  return problems
}

export function checkModule(root: string, name: string): Problem[] {
  const problems: Problem[] = []
  const add = (code: string, file: string, message: string) =>
    problems.push({ code, file, message })
  const dir = join(root, 'packages', name)
  const pkgFile = 'package.json'
  if (!existsSync(join(dir, pkgFile))) {
    add('package-json-missing', pkgFile, 'package.json is missing')
    return problems
  }
  const pkg = readPackageJson(root, name)

  let kind: Kind | undefined
  const manifest = manifestSchema.safeParse(pkg.nitroverse)
  if (manifest.success) kind = manifest.data.kind
  else {
    for (const issue of manifest.error.issues) {
      add(
        'manifest-invalid',
        pkgFile,
        `nitroverse.${issue.path.join('.') || '(root)'}: ${issue.message}`,
      )
    }
  }

  if (pkg.name !== `@nitroverse/${name}`) {
    add(
      'name-mismatch',
      pkgFile,
      `package name is "${String(pkg.name)}", expected "@nitroverse/${name}"`,
    )
  }
  if (pkg.peerDependencies?.['nitro-core'] !== '>=1.0.0-0') {
    add('peer-dependency', pkgFile, 'peerDependencies["nitro-core"] must be exactly ">=1.0.0-0"')
  }
  if (pkg.dependencies && 'nitro-core' in pkg.dependencies) {
    add('nitro-core-dependency', pkgFile, 'nitro-core must not be in dependencies (use peer + dev)')
  }

  const host = readHostPackageJson(root)
  if (host && !host.dependencies?.[`@nitroverse/${name}`]) {
    add(
      'host-dependency-missing',
      HOST_PACKAGE_JSON,
      `apps/host must depend on "@nitroverse/${name}": add "@nitroverse/${name}": "workspace:*" to its dependencies so the host can import the module`,
    )
  }

  const swiftPath = join(dir, 'Package.swift')
  if (existsSync(swiftPath) && /\.macOS\b/.test(readFileSync(swiftPath, 'utf8'))) {
    add('macos-platform', 'Package.swift', 'Package.swift must not declare .macOS (iOS only)')
  }

  if (kind === 'view') {
    const viewError = validateViewName(name)
    if (viewError) add('view-name-reserved', 'package.json', viewError)
  }

  if (kind && /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) {
    problems.push(...boilerplateDrift(dir, name, kind))
  }

  if (!existsSync(join(dir, 'nitrogen/generated'))) {
    add('codegen-missing', 'nitrogen/generated', 'nitrogen/generated is missing (run `nv codegen`)')
  }
  return problems
}

/** Repo-level problems: stale host dependencies and packages that are not modules. */
export function repoProblems(root: string): Problem[] {
  const problems: Problem[] = []
  const host = readHostPackageJson(root)
  for (const dep of Object.keys(host?.dependencies ?? {})) {
    const match = /^@nitroverse\/(.+)$/.exec(dep)
    if (match && !existsSync(join(root, 'packages', match[1]!, 'package.json'))) {
      problems.push({
        code: 'host-dependency-stale',
        file: HOST_PACKAGE_JSON,
        message: `apps/host depends on "${dep}" but packages/${match[1]} does not exist; remove the dependency`,
      })
    }
  }
  for (const dir of listStrayPackageDirs(root)) {
    problems.push({
      code: 'not-a-module',
      file: `packages/${dir}`,
      severity: 'warning',
      message: `packages/${dir} has no nitro.json, so it is not linked as a native module (remove it, or add it to NON_MODULE_PACKAGES in tools/nv/src/modules.ts if it is intentional)`,
    })
  }
  return problems
}

export type CheckReport = { ok: boolean; modules: { name: string; problems: Problem[] }[] }

export async function runChecks(root: string, only: string[]): Promise<CheckReport> {
  const all = listModuleNames(root)
  for (const n of only) if (!all.includes(n)) throw new UsageError(`unknown module "${n}"`)
  const targets = only.length ? only : all
  const modules = targets.map((name) => ({ name, problems: checkModule(root, name) }))

  // Cross-module uniqueness on the flat, lowercased namespace (zz-review vs zzreview collide).
  const byNamespace = new Map<string, string[]>()
  for (const name of all) {
    if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) continue
    const key = namespaceKey(name)
    byNamespace.set(key, [...(byNamespace.get(key) ?? []), name])
  }
  for (const [key, names] of byNamespace) {
    if (names.length < 2) continue
    for (const name of names) {
      modules
        .find((m) => m.name === name)
        ?.problems.push({
          code: 'namespace-collision',
          file: 'nitro.json',
          message: `native namespace "${key}" is shared by ${names.join(', ')}; module names must be unique once dashes are removed and case is ignored`,
        })
    }
  }

  // View components share one import namespace in the host: two modules must not export the same one.
  const byComponent = new Map<string, string[]>()
  for (const [name, component] of viewComponentNames(root)) {
    byComponent.set(component, [...(byComponent.get(component) ?? []), name])
  }
  for (const [component, names] of byComponent) {
    if (names.length < 2) continue
    for (const name of names) {
      modules
        .find((m) => m.name === name)
        ?.problems.push({
          code: 'view-name-collision',
          file: 'package.json',
          message: `view component ${component} is exported by ${names.join(', ')}; view names must be unique`,
        })
    }
  }

  const repo: Problem[] = []
  if (!only.length) {
    repo.push(...repoProblems(root))
    // An invalid manifest is already reported per module; the catalog cannot be built from it.
    if (!(await catalogIsCurrent(root).catch(() => true))) {
      repo.push({
        code: 'catalog-stale',
        file: CATALOG_PATH,
        message: 'out of date (run `nv catalog`)',
      })
    }
    const schemaFile = join(root, SCHEMA_PATH)
    if (
      !existsSync(schemaFile) ||
      readFileSync(schemaFile, 'utf8') !== (await renderSchemaFile(root))
    ) {
      repo.push({
        code: 'schema-stale',
        file: SCHEMA_PATH,
        message: 'manifest JSON Schema is out of sync with src/manifest.ts (run `nv schema`)',
      })
    }
  }
  if (repo.length) modules.push({ name: '(repo)', problems: repo })
  return {
    ok: modules.every((m) => m.problems.every((p) => p.severity === 'warning')),
    modules,
  }
}

export async function checkCommand(root: string, only: string[], json: boolean): Promise<number> {
  const report = await runChecks(root, only)
  if (json) console.log(JSON.stringify(report, null, 2))
  else {
    for (const m of report.modules) {
      if (!m.problems.length) console.log(`ok    ${m.name}`)
      else {
        const failed = m.problems.some((p) => p.severity !== 'warning')
        console.log(`${failed ? 'FAIL' : 'warn'}  ${m.name}`)
        for (const p of m.problems) {
          const level = p.severity === 'warning' ? 'warning ' : ''
          console.log(`  ${level}[${p.code}] ${p.message.split('\n').join('\n    ')}`)
        }
      }
    }
    if (!report.modules.length) console.log('no modules found')
    console.log(report.ok ? 'check passed' : 'check failed')
  }
  return report.ok ? 0 : 1
}
