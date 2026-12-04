import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Kind } from '../manifest'
import { addHostDependency, listModuleNames } from '../modules'
import { deriveNames, validateName } from '../names'
import { renderModule } from '../template'
import { run, UsageError } from '../util'
import { catalogCommand } from './catalog'
import { codegenCommand } from './codegen'

export async function createModuleCommand(
  root: string,
  name: string,
  opts: { kind: Kind; dryRun: boolean; install: boolean; ignoreScripts?: boolean },
): Promise<number> {
  const error = validateName(name)
  if (error) throw new UsageError(error)
  const names = deriveNames(name)
  const dir = join(root, 'packages', name)
  if (existsSync(dir)) throw new UsageError(`packages/${name} already exists`)
  for (const other of listModuleNames(root)) {
    if (
      /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(other) &&
      deriveNames(other).moduleId === names.moduleId
    ) {
      throw new UsageError(`native module id ${names.moduleId} is already used by ${other}`)
    }
  }

  const files = renderModule(name, opts.kind)
  if (opts.dryRun) {
    console.log(`would create packages/${name} (${opts.kind}):`)
    for (const f of [...files.keys()].sort()) console.log(`  packages/${name}/${f}`)
    console.log(`  packages/${name}/nitrogen/generated/** (nitrogen)`)
    return 0
  }

  for (const [rel, content] of files) {
    const path = join(dir, rel)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  const oxfmt = join(root, 'node_modules/.bin/oxfmt')
  if (existsSync(oxfmt)) await run([oxfmt, '--write', `packages/${name}`], root)
  console.log(`created packages/${name}`)

  // Bun only links declared workspace dependencies, so the host needs one to import the module.
  if (await addHostDependency(root, name)) {
    console.log(`added @nitroverse/${name} to apps/host/package.json dependencies`)
  }

  if (opts.install) {
    const install = await run(
      ['bun', 'install', ...(opts.ignoreScripts ? ['--ignore-scripts'] : [])],
      root,
    )
    if (install.code !== 0)
      throw new Error(`bun install failed:\n${install.stdout}${install.stderr}`)
    console.log('bun install done')
  }
  const code = await codegenCommand(root, [name], false)
  if (code !== 0) return code
  return catalogCommand(root, false)
}
