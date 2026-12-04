import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { manifestSchema, type Manifest } from './manifest'
import { readJson } from './util'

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
