#!/usr/bin/env bun
/**
 * Native build fingerprint: a sha256 over everything that can change a native build.
 *
 *   bun tools/guards/native-fingerprint.ts [--platform ios|android] [--list] [--root <dir>]
 *
 * Inputs: bun.lock, root package.json, apps/host/{app.json,package.json,ios/**,android/**} and,
 * per packages/* module, Package.swift, nitro.json, package.json, ios/**, android/**, cpp/** and
 * nitrogen/generated/**. `--platform` drops the other platform's files. `--list` prints the
 * hashed files instead of the digest.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

export type Platform = 'ios' | 'android'

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'build',
  'DerivedData',
  'Pods',
  'xcuserdata',
  '.build',
  '.swiftpm',
  '.gradle',
  '.cxx',
  '.idea',
  '.nitro',
])
const EXCLUDED_FILES = new Set(['.DS_Store', 'local.properties'])

/** Files under `dir` (sorted, relative to `root`, symlinks and build output skipped). */
function walk(root: string, dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )) {
    if (entry.isSymbolicLink()) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRS.has(entry.name)) out.push(...walk(root, full))
    } else if (entry.isFile() && !EXCLUDED_FILES.has(entry.name)) {
      out.push(relative(root, full))
    }
  }
  return out
}

function ifFile(root: string, rel: string): string[] {
  const full = join(root, rel)
  return existsSync(full) && statSync(full).isFile() ? [rel] : []
}

/** nitrogen/generated/<apple|android|ios|shared...> belongs to a platform (or both). */
function generatedFor(rel: string, platform: Platform | undefined): boolean {
  if (!platform) return true
  const segment = rel.split('/nitrogen/generated/')[1]?.split('/')[0]
  if (segment === 'android') return platform === 'android'
  if (segment === 'ios' || segment === 'apple') return platform === 'ios'
  return true
}

export function collectFiles(root: string, platform?: Platform): string[] {
  const files: string[] = []
  const wantIos = platform !== 'android'
  const wantAndroid = platform !== 'ios'

  files.push(...ifFile(root, 'bun.lock'), ...ifFile(root, 'package.json'))

  const host = 'apps/host'
  files.push(...ifFile(root, `${host}/app.json`), ...ifFile(root, `${host}/package.json`))
  if (wantIos) files.push(...walk(root, join(root, host, 'ios')))
  if (wantAndroid) files.push(...walk(root, join(root, host, 'android')))

  const packagesDir = join(root, 'packages')
  if (existsSync(packagesDir)) {
    const modules = readdirSync(packagesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    for (const name of modules) {
      const base = `packages/${name}`
      files.push(...ifFile(root, `${base}/nitro.json`), ...ifFile(root, `${base}/package.json`))
      if (wantIos) {
        files.push(...ifFile(root, `${base}/Package.swift`), ...walk(root, join(root, base, 'ios')))
      }
      if (wantAndroid) files.push(...walk(root, join(root, base, 'android')))
      files.push(...walk(root, join(root, base, 'cpp')))
      files.push(
        ...walk(root, join(root, base, 'nitrogen', 'generated')).filter((rel) =>
          generatedFor(rel, platform),
        ),
      )
    }
  }
  return [...new Set(files.map((file) => file.split('\\').join('/')))].sort()
}

export function computeFingerprint(root: string, platform?: Platform): string {
  const hash = createHash('sha256')
  hash.update(`platform:${platform ?? 'all'}\n`)
  for (const rel of collectFiles(root, platform)) {
    const content = createHash('sha256')
      .update(readFileSync(join(root, rel)))
      .digest('hex')
    hash.update(`${rel}\0${content}\n`)
  }
  return hash.digest('hex')
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const value = (name: string) => {
    const index = args.indexOf(`--${name}`)
    return index === -1 ? undefined : args[index + 1]
  }
  const platform = value('platform')
  if (platform !== undefined && platform !== 'ios' && platform !== 'android') {
    console.error('--platform must be "ios" or "android"')
    process.exit(2)
  }
  const root = resolve(value('root') ?? join(import.meta.dir, '..', '..'))
  if (args.includes('--list')) {
    console.log(collectFiles(root, platform).join('\n'))
  } else {
    console.log(computeFingerprint(root, platform))
  }
}
