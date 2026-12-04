import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Kind } from '../manifest'
import {
  addHostDependency,
  HOST_PACKAGE_JSON,
  listModuleNames,
  viewComponentNames,
} from '../modules'
import { namespaceKey, validateName, validateViewName, viewComponentName } from '../names'
import { renderModule } from '../template'
import { run, UsageError } from '../util'
import { catalogCommand, CATALOG_PATH } from './catalog'
import { codegenCommand } from './codegen'

export async function createModuleCommand(
  root: string,
  name: string,
  opts: { kind: Kind; dryRun: boolean; install: boolean; ignoreScripts?: boolean },
): Promise<number> {
  const error = validateName(name)
  if (error) throw new UsageError(error)
  const dir = join(root, 'packages', name)
  if (existsSync(dir)) throw new UsageError(`packages/${name} already exists`)
  for (const other of listModuleNames(root)) {
    if (namespaceKey(other) === namespaceKey(name)) {
      throw new UsageError(
        `native namespace "${namespaceKey(name)}" is already used by ${other} (names are compared without dashes and case)`,
      )
    }
  }

  if (opts.kind === 'view') {
    const viewError = validateViewName(name)
    if (viewError) throw new UsageError(viewError)
    const component = viewComponentName(name)
    for (const [other, otherComponent] of viewComponentNames(root)) {
      if (otherComponent === component) {
        throw new UsageError(
          `view component ${component} is already exported by ${other}; choose another name`,
        )
      }
    }
  }

  const files = renderModule(name, opts.kind)
  if (opts.dryRun) {
    console.log(`would create packages/${name} (${opts.kind}):`)
    for (const f of [...files.keys()].sort()) console.log(`  packages/${name}/${f}`)
    console.log(`  packages/${name}/nitrogen/generated/** (nitrogen)`)
    return 0
  }

  // Files the scaffold touches outside packages/<name>; restored when a later step fails.
  const tracked = [HOST_PACKAGE_JSON, 'bun.lock', CATALOG_PATH].map((rel) => {
    const path = join(root, rel)
    return { path, content: existsSync(path) ? readFileSync(path, 'utf8') : null }
  })
  const rollback = () => {
    rmSync(dir, { recursive: true, force: true })
    for (const { path, content } of tracked) {
      if (content === null) rmSync(path, { force: true })
      else writeFileSync(path, content)
    }
  }

  try {
    const code = await scaffold()
    if (code !== 0) {
      rollback()
      console.error(`create-module failed; removed packages/${name} and restored changed files`)
    }
    return code
  } catch (error) {
    rollback()
    console.error(`create-module failed; removed packages/${name} and restored changed files`)
    throw error
  }

  async function scaffold(): Promise<number> {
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
}
