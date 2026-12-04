import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { run, UsageError } from '../util'

export type Classification = { all: boolean; modules: string[] }

/** Paths whose change affects every module. */
export function isGlobalPath(file: string): boolean {
  if (file.startsWith('packages/')) return false
  if (file.startsWith('tools/nv/') || file.startsWith('.github/')) return true
  if (/^apps\/host\/(ios|android)\//.test(file)) return true
  if (file.startsWith('apps/') || file.startsWith('docs/') || file.startsWith('tools/'))
    return false
  // Anything else at the repo root (package.json, bun.lock, tsconfig*, lint/format configs, ...).
  return !file.includes('/') && !file.endsWith('.md')
}

export function classify(files: string[], isModule: (dir: string) => boolean): Classification {
  const modules = new Set<string>()
  let all = false
  for (const file of files) {
    if (isGlobalPath(file)) all = true
    const match = /^packages\/([^/]+)\//.exec(file)
    if (match && isModule(match[1]!)) modules.add(match[1]!)
  }
  return { all, modules: [...modules].sort() }
}

async function git(root: string, args: string[]): Promise<string> {
  const result = await run(['git', ...args], root)
  if (result.code !== 0)
    throw new UsageError(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout
}

export async function changedFiles(root: string, base: string): Promise<string[]> {
  const mergeBase = (await git(root, ['merge-base', 'HEAD', base])).trim()
  const diff = await git(root, ['diff', '--name-only', mergeBase])
  const untracked = await git(root, ['ls-files', '--others', '--exclude-standard'])
  return [...new Set([...diff.split('\n'), ...untracked.split('\n')].filter(Boolean))].sort()
}

export async function affectedCommand(root: string, base: string, json: boolean): Promise<number> {
  const files = await changedFiles(root, base)
  const result = classify(files, (dir) => existsSync(join(root, 'packages', dir, 'nitro.json')))
  if (json) console.log(JSON.stringify({ base, ...result, files }, null, 2))
  else for (const m of result.modules) console.log(m)
  return 0
}
