import type { Finding } from './annotate.ts'

export const CATALOG_FILE = 'apps/host/src/catalog.generated.ts'
const NITROGEN_MARKER = '/nitrogen/generated/'

/** Module root (e.g. `packages/foo`) that owns a nitrogen-generated file, if any. */
export function nitrogenModuleOf(path: string): string | undefined {
  const index = path.indexOf(NITROGEN_MARKER)
  return index === -1 ? undefined : path.slice(0, index)
}

function isModuleSource(path: string, moduleRoot: string): boolean {
  return (
    path.startsWith(`${moduleRoot}/src/specs/`) ||
    path === `${moduleRoot}/nitro.json` ||
    path === `${moduleRoot}/package.json`
  )
}

/**
 * Warns about generated files that changed without any matching source change.
 * Exact drift is enforced separately by `nv codegen --check` / `nv catalog --check`;
 * this only highlights likely hand edits.
 */
export function checkGeneratedWithoutSource(changed: string[]): Finding[] {
  const findings: Finding[] = []
  const reportedModules = new Set<string>()

  for (const path of changed) {
    const moduleRoot = nitrogenModuleOf(path)
    if (moduleRoot !== undefined && !reportedModules.has(moduleRoot)) {
      if (!changed.some((other) => isModuleSource(other, moduleRoot))) {
        reportedModules.add(moduleRoot)
        findings.push({
          rule: 'generated-files/no-source-change',
          file: path,
          severity: 'warning',
          message: `Generated files in ${moduleRoot} changed but no spec or manifest (src/specs/**, nitro.json, package.json) changed. Generated files must not be edited by hand; run \`bun nv codegen\`.`,
        })
      }
    }
  }

  if (changed.includes(CATALOG_FILE)) {
    const sourceChanged = changed.some((path) => /^packages\/[^/]+\/package\.json$/.test(path))
    if (!sourceChanged) {
      findings.push({
        rule: 'generated-files/no-source-change',
        file: CATALOG_FILE,
        severity: 'warning',
        message: `${CATALOG_FILE} changed but no packages/*/package.json manifest changed. Do not edit it by hand; run \`bun nv catalog\`.`,
      })
    }
  }
  return findings
}
