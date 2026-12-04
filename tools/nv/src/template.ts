import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Kind } from './manifest'
import { deriveNames, viewStem, type Names } from './names'
import { listFiles } from './util'

export const TEMPLATE_DIR = resolve(import.meta.dir, '../templates/module')

/** Files whose whole content is owned by the template; edits are reported as drift. */
export const BOILERPLATE_FILES = ['nitro.json', 'Package.swift', 'tsconfig.json']
/** package.json fields owned by the template. */
export const BOILERPLATE_PACKAGE_FIELDS = [
  'type',
  'exports',
  'imports',
  'files',
  'peerDependencies',
  'scripts',
] as const

function substitute(text: string, names: Names, kind: Kind): string {
  return text
    .replaceAll('__NAME__', names.name)
    .replaceAll('__PASCAL__', kind === 'view' ? viewStem(names.pascal) : names.pascal)
    .replaceAll('__FLAT__', names.flat)
    .replaceAll('__MODULE_ID__', names.moduleId)
    .replaceAll('__KIND__', kind)
}

function applyKindMarkers(text: string, kind: Kind): string {
  return text
    .split('\n')
    .flatMap((line) => {
      if (!line.includes('// @view')) return [line]
      return kind === 'view' ? [line.replace(/\s*\/\/ @view$/, '')] : []
    })
    .join('\n')
}

/** Renders the whole module template; returns posix path -> contents. */
export function renderModule(name: string, kind: Kind): Map<string, string> {
  const names = deriveNames(name)
  const files = new Map<string, string>()
  const addDir = (dir: string, prefix: string) => {
    for (const rel of listFiles(dir)) {
      if (!prefix && (rel.startsWith('_api/') || rel.startsWith('_view/'))) continue
      const text = readFileSync(join(dir, rel), 'utf8')
      files.set(substitute(rel, names, kind), applyKindMarkers(substitute(text, names, kind), kind))
    }
  }
  addDir(TEMPLATE_DIR, '')
  addDir(join(TEMPLATE_DIR, `_${kind}`), 'kind')
  if (kind === 'view') {
    const pkg = JSON.parse(files.get('package.json')!) as {
      devDependencies: Record<string, string>
      peerDependencies: Record<string, string>
    }
    // The view component imports the renderer at runtime, so the host must provide it.
    pkg.peerDependencies['nitro-ui-renderer'] = '>=0.3.0-0'
    pkg.devDependencies['nitro-ui-renderer'] = 'catalog:'
    pkg.devDependencies['@types/react'] = 'catalog:'
    files.set('package.json', JSON.stringify(pkg, null, 2) + '\n')
  }
  return files
}
