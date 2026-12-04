import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { run, UsageError } from '../util'

export type Classification = { all: boolean; modules: string[] }

/** Paths whose change affects every module. */
export function isGlobalPath(file: string): boolean {
  if (file.startsWith('packages/')) return false
  // Host dependencies feed every module's build; see hostPackageChangeIsWorkspaceOnly.
  if (file === 'apps/host/package.json') return true
  if (file.startsWith('tools/nv/') || file.startsWith('.github/')) return true
  if (/^apps\/host\/(ios|android)\//.test(file)) return true
  if (file.startsWith('apps/') || file.startsWith('docs/') || file.startsWith('tools/'))
    return false
  // Anything else at the repo root (package.json, bun.lock, tsconfig*, lint/format configs, ...).
  return !file.includes('/') && !file.endsWith('.md')
}

/**
 * `isBenign(file)` marks a changed file whose change is known not to affect other modules (see
 * the `*ChangeIsWorkspaceOnly` helpers), which lifts it out of the global set.
 */
export function classify(
  files: string[],
  isModule: (dir: string) => boolean,
  isBenign: (file: string) => boolean = () => false,
): Classification {
  const modules = new Set<string>()
  let all = false
  for (const file of files) {
    if (isGlobalPath(file) && !isBenign(file)) all = true
    const match = /^packages\/([^/]+)\//.exec(file)
    if (match && isModule(match[1]!)) modules.add(match[1]!)
  }
  return { all, modules: [...modules].sort() }
}

type Json = Record<string, any>

function parseJsonc(text: string): Json | null {
  try {
    return Bun.JSONC.parse(text) as Json
  } catch {
    return null
  }
}

const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
const isWorkspaceDep = (name: string, spec: unknown) =>
  name.startsWith('@nitroverse/') && typeof spec === 'string' && spec.startsWith('workspace:')

/** Removes `@nitroverse/*` workspace dependencies from a package.json-like object (in place). */
function stripWorkspaceDeps(pkg: Json): Json {
  for (const field of DEP_FIELDS) {
    const deps = pkg[field]
    if (!deps || typeof deps !== 'object') continue
    for (const name of Object.keys(deps)) if (isWorkspaceDep(name, deps[name])) delete deps[name]
    if (Object.keys(deps).length === 0) delete pkg[field]
  }
  return pkg
}

/** apps/host/package.json differs only by `@nitroverse/*` workspace dependencies. */
export function hostPackageChangeIsWorkspaceOnly(before: string | null, after: string | null) {
  if (before === null || after === null) return false
  const a = parseJsonc(before)
  const b = parseJsonc(after)
  if (!a || !b) return false
  return JSON.stringify(stripWorkspaceDeps(a)) === JSON.stringify(stripWorkspaceDeps(b))
}

/**
 * bun.lock differs only by the entries that adding or removing a `packages/*` module creates:
 * `workspaces` entries for packages/*, `@nitroverse/*` workspace package entries and the host's
 * `@nitroverse/*` workspace dependencies. Anything else (third-party packages, catalog, versions)
 * is a real dependency change.
 */
export function lockfileChangeIsWorkspaceOnly(before: string | null, after: string | null) {
  if (before === null || after === null) return false
  const a = parseJsonc(before)
  const b = parseJsonc(after)
  if (!a || !b) return false
  const normalize = (lock: Json): Json => {
    const workspaces: Json = {}
    for (const [path, entry] of Object.entries<Json>(lock.workspaces ?? {})) {
      if (path.startsWith('packages/')) continue
      workspaces[path] = entry && typeof entry === 'object' ? stripWorkspaceDeps(entry) : entry
    }
    const packages: Json = {}
    for (const [name, entry] of Object.entries<unknown>(lock.packages ?? {})) {
      const id = Array.isArray(entry) ? String(entry[0]) : ''
      if (name.startsWith('@nitroverse/') && /@workspace:packages\//.test(id)) continue
      packages[name] = entry
    }
    return { ...lock, workspaces, packages }
  }
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b))
}

async function git(root: string, args: string[]): Promise<string> {
  const result = await run(['git', ...args], root)
  if (result.code !== 0)
    throw new UsageError(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout
}

async function mergeBaseOf(root: string, base: string): Promise<string> {
  return (await git(root, ['merge-base', 'HEAD', base])).trim()
}

export async function changedFiles(root: string, base: string): Promise<string[]> {
  const mergeBase = await mergeBaseOf(root, base)
  const diff = await git(root, ['diff', '--name-only', mergeBase])
  const untracked = await git(root, ['ls-files', '--others', '--exclude-standard'])
  return [...new Set([...diff.split('\n'), ...untracked.split('\n')].filter(Boolean))].sort()
}

export async function affectedCommand(root: string, base: string, json: boolean): Promise<number> {
  const files = await changedFiles(root, base)
  const mergeBase = await mergeBaseOf(root, base)
  const read = {
    base: async (path: string) => {
      const out = await run(['git', 'show', `${mergeBase}:${path}`], root)
      return out.code === 0 ? out.stdout : null
    },
    now: (path: string) =>
      existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null,
  }
  const benign = new Set<string>()
  if (files.includes('bun.lock')) {
    if (lockfileChangeIsWorkspaceOnly(await read.base('bun.lock'), read.now('bun.lock')))
      benign.add('bun.lock')
  }
  if (files.includes('apps/host/package.json')) {
    const path = 'apps/host/package.json'
    if (hostPackageChangeIsWorkspaceOnly(await read.base(path), read.now(path))) benign.add(path)
  }
  const result = classify(
    files,
    (dir) => existsSync(join(root, 'packages', dir, 'nitro.json')),
    (file) => benign.has(file),
  )
  if (json) console.log(JSON.stringify({ base, ...result, files }, null, 2))
  else for (const m of result.modules) console.log(m)
  return 0
}
