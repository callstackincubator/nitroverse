import { createRequire } from 'node:module'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { listModuleNames } from '../modules'
import { listFiles, run, UsageError } from '../util'

export function nitrogenBin(root: string): string {
  const require = createRequire(join(root, 'package.json'))
  return join(dirname(require.resolve('nitrogen/package.json')), 'bin/nitrogen.js')
}

const SKIP = new Set(['node_modules', 'nitrogen', '.nitro', '.build', '.swiftpm'])

/** Creates a scratch directory unique to this run under the module's gitignored `.nitro/`. */
export function makeScratchDir(moduleDir: string): string {
  const nitroDir = join(moduleDir, '.nitro')
  mkdirSync(nitroDir, { recursive: true })
  return mkdtempSync(join(nitroDir, 'nv-codegen-'))
}

/**
 * Runs nitrogen for one module without touching its tree. Nitrogen only accepts an output
 * directory that matches the package's `#nitro/*` import mapping, so the module is copied to a
 * scratch package (inside the module, in the gitignored .nitro dir, so node_modules resolves)
 * and generated there. Returns the freshly generated directory and a cleanup function.
 */
export async function generate(
  root: string,
  name: string,
): Promise<{ dir: string; cleanup: () => void }> {
  const moduleDir = join(root, 'packages', name)
  const scratch = makeScratchDir(moduleDir)
  const cleanup = () => rmSync(scratch, { recursive: true, force: true })
  try {
    for (const entry of readdirSync(moduleDir)) {
      if (!SKIP.has(entry))
        cpSync(join(moduleDir, entry), join(scratch, entry), { recursive: true })
    }
    const result = await run(['bun', nitrogenBin(root), '.'], scratch)
    if (result.code !== 0) {
      throw new Error(`nitrogen failed for ${name}:\n${result.stdout}${result.stderr}`)
    }
    return { dir: join(scratch, 'nitrogen/generated'), cleanup }
  } catch (error) {
    cleanup()
    throw error
  }
}

export type TreeDiff = { added: string[]; removed: string[]; changed: string[] }

/** Compares `actual` (committed) against `expected` (freshly generated) byte for byte. */
export function compareTrees(expected: string, actual: string): TreeDiff {
  const exp = new Set(listFiles(expected))
  const act = new Set(listFiles(actual))
  const diff: TreeDiff = { added: [], removed: [], changed: [] }
  for (const f of exp) {
    if (!act.has(f)) diff.added.push(f)
    else if (!readFileSync(join(expected, f)).equals(readFileSync(join(actual, f))))
      diff.changed.push(f)
  }
  for (const f of act) if (!exp.has(f)) diff.removed.push(f)
  return diff
}

export const isClean = (d: TreeDiff) => !d.added.length && !d.removed.length && !d.changed.length

export async function codegenCommand(
  root: string,
  names: string[],
  check: boolean,
): Promise<number> {
  const all = listModuleNames(root)
  for (const n of names) if (!all.includes(n)) throw new UsageError(`unknown module "${n}"`)
  const targets = names.length ? names : all
  let failed = false
  for (const name of targets) {
    const target = join(root, 'packages', name, 'nitrogen/generated')
    const fresh = await generate(root, name)
    try {
      if (check) {
        const diff = compareTrees(fresh.dir, target)
        if (isClean(diff)) console.log(`${name}: nitrogen/generated is up to date`)
        else {
          failed = true
          console.log(`${name}: nitrogen/generated is out of date (run \`nv codegen ${name}\`)`)
          for (const f of diff.added) console.log(`  missing  ${f}`)
          for (const f of diff.removed) console.log(`  stale    ${f}`)
          for (const f of diff.changed) console.log(`  changed  ${f}`)
        }
      } else {
        if (existsSync(target)) rmSync(target, { recursive: true })
        cpSync(fresh.dir, target, { recursive: true })
        console.log(`${name}: regenerated nitrogen/generated`)
      }
    } finally {
      fresh.cleanup()
    }
  }
  return failed ? 1 : 0
}
