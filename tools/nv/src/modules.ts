import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { manifestSchema, type Manifest } from './manifest'
import { viewComponentName } from './names'
import { format, readJson } from './util'

/** Directories below packages/ that contain a nitro.json (non-module packages are skipped). */
export function listModuleNames(root: string): string[] {
  const dir = join(root, 'packages')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'nitro.json')))
    .map((e) => e.name)
    .sort()
}

export type PackageJson = Record<string, unknown> & {
  name?: string
  version?: string
  description?: string
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  nitroverse?: unknown
}

export function readPackageJson(root: string, name: string): PackageJson {
  return readJson(join(root, 'packages', name, 'package.json')) as PackageJson
}

export type CatalogEntry = {
  name: string
  packageName: string
  version: string
  description: string
  status: Manifest['status']
  kind: Manifest['kind']
  platforms: Manifest['platforms']
  expoEquivalent: string | null
}

export function catalogEntries(root: string): CatalogEntry[] {
  return listModuleNames(root).map((name) => {
    const pkg = readPackageJson(root, name)
    const parsed = manifestSchema.safeParse(pkg.nitroverse)
    if (!parsed.success) {
      throw new Error(`packages/${name}: invalid "nitroverse" manifest (run \`nv check ${name}\`)`)
    }
    const manifest = parsed.data
    return {
      name,
      packageName: String(pkg.name),
      version: String(pkg.version ?? '0.0.0'),
      description: typeof pkg.description === 'string' ? pkg.description : '',
      status: manifest.status,
      kind: manifest.kind,
      platforms: manifest.platforms,
      expoEquivalent: manifest.expoEquivalent,
    }
  })
}

/** Packages under packages/ that are intentionally not native modules (no nitro.json). */
export const NON_MODULE_PACKAGES = ['sdk', 'cli']

/** Directories below packages/ without a nitro.json that are not known non-module packages. */
export function listStrayPackageDirs(root: string): string[] {
  const dir = join(root, 'packages')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter(
      (e) =>
        e.isDirectory() &&
        !e.name.startsWith('.') &&
        e.name !== 'node_modules' &&
        !NON_MODULE_PACKAGES.includes(e.name) &&
        !existsSync(join(dir, e.name, 'nitro.json')),
    )
    .map((e) => e.name)
    .sort()
}

export const HOST_PACKAGE_JSON = 'apps/host/package.json'

export type HostPackageJson = Record<string, unknown> & { dependencies?: Record<string, string> }

export function readHostPackageJson(root: string): HostPackageJson | null {
  const path = join(root, HOST_PACKAGE_JSON)
  return existsSync(path) ? (readJson(path) as HostPackageJson) : null
}

/** Adds `@nitroverse/<name>: workspace:*` to the host's dependencies (sorted); returns whether it changed. */
export async function addHostDependency(root: string, name: string): Promise<boolean> {
  const host = readHostPackageJson(root)
  if (!host) return false
  const dependencies = { ...host.dependencies }
  const key = `@nitroverse/${name}`
  if (dependencies[key] === 'workspace:*') return false
  dependencies[key] = 'workspace:*'
  host.dependencies = Object.fromEntries(
    Object.entries(dependencies).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  )
  const text = await format(root, HOST_PACKAGE_JSON, JSON.stringify(host, null, 2) + '\n')
  writeFileSync(join(root, HOST_PACKAGE_JSON), text)
  return true
}

/** Module name -> exported view component name, for the view modules of the repo (invalid manifests are skipped). */
export function viewComponentNames(root: string): Map<string, string> {
  const result = new Map<string, string>()
  for (const name of listModuleNames(root)) {
    try {
      const parsed = manifestSchema.safeParse(readPackageJson(root, name).nitroverse)
      if (parsed.success && parsed.data.kind === 'view') result.set(name, viewComponentName(name))
    } catch {
      // unreadable package.json is reported by `nv check`
    }
  }
  return result
}
