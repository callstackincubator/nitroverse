#!/usr/bin/env bun
import { parseArgs } from 'node:util'
import { affectedCommand } from './commands/affected'
import { catalogCommand } from './commands/catalog'
import { checkCommand, writeSchemaFile } from './commands/check'
import { codegenCommand } from './commands/codegen'
import { createModuleCommand } from './commands/create-module'
import { kindSchema } from './manifest'
import { repoRoot, UsageError } from './util'

type Command = {
  summary: string
  usage: string
  options: NonNullable<Parameters<typeof parseArgs>[0]>['options']
  run: (root: string, values: Record<string, unknown>, positionals: string[]) => Promise<number>
}

const STUB_COMMANDS = {
  test: 'run module tests on a device (M2)',
  run: 'run the host app (M2)',
  build: 'build the host app (M2)',
  open: 'open the host project (M2)',
  invoke: 'invoke a module method on a device (M2)',
  screenshot: 'capture a device screenshot (M2)',
  logs: 'stream device logs (M2)',
  device: 'manage devices and simulators (M2)',
}

const commands: Record<string, Command> = {
  'create-module': {
    summary: 'scaffold packages/<name> from the module template',
    usage:
      'nv create-module <name> [--kind api|view] [--dry-run] [--no-install] [--ignore-scripts]',
    options: {
      kind: { type: 'string', default: 'api' },
      'dry-run': { type: 'boolean', default: false },
      'no-install': { type: 'boolean', default: false },
      'ignore-scripts': { type: 'boolean', default: false },
    },
    async run(root, v, pos) {
      if (pos.length !== 1) throw new UsageError('expected exactly one <name>')
      const kind = kindSchema.safeParse(v.kind)
      if (!kind.success) throw new UsageError('--kind must be "api" or "view"')
      const dryRun = v['dry-run'] === true
      return createModuleCommand(root, pos[0]!, {
        kind: kind.data,
        dryRun,
        install: !dryRun && v['no-install'] !== true,
        ignoreScripts: v['ignore-scripts'] === true,
      })
    },
  },
  check: {
    summary: 'validate modules: manifest, conventions, template drift, generated files',
    usage: 'nv check [--json] [module...]',
    options: { json: { type: 'boolean', default: false } },
    run: (root, v, pos) => checkCommand(root, pos, v.json === true),
  },
  codegen: {
    summary: 'regenerate (or --check) nitrogen/generated for modules',
    usage: 'nv codegen [--check] [module...]',
    options: { check: { type: 'boolean', default: false } },
    run: (root, v, pos) => codegenCommand(root, pos, v.check === true),
  },
  catalog: {
    summary: 'write (or --check) apps/host/src/catalog.generated.ts',
    usage: 'nv catalog [--check]',
    options: { check: { type: 'boolean', default: false } },
    run: (root, v) => catalogCommand(root, v.check === true),
  },
  schema: {
    summary: 'write tools/nv/schema/manifest.schema.json from the zod manifest schema',
    usage: 'nv schema',
    options: {},
    async run(root) {
      await writeSchemaFile(root)
      console.log('wrote tools/nv/schema/manifest.schema.json')
      return 0
    },
  },
  affected: {
    summary: 'list modules changed since the merge-base with a base ref',
    usage: 'nv affected [--base <ref>] [--json]',
    options: {
      base: { type: 'string', default: 'origin/main' },
      json: { type: 'boolean', default: false },
    },
    run: (root, v) => affectedCommand(root, String(v.base), v.json === true),
  },
}

for (const [name, summary] of Object.entries(STUB_COMMANDS)) {
  commands[name] = {
    summary,
    usage: `nv ${name}`,
    options: {},
    async run() {
      console.error(`nv ${name}: not implemented (M2)`)
      return 2
    },
  }
}

function help(): string {
  const width = Math.max(...Object.keys(commands).map((c) => c.length))
  const lines = Object.entries(commands).map(([n, c]) => `  ${n.padEnd(width)}  ${c.summary}`)
  return `nv - Nitroverse repo CLI\n\nUsage: nv <command> [options]\n\nCommands:\n${lines.join('\n')}\n\nRun \`nv <command> --help\` for details.`
}

export async function main(argv: string[]): Promise<number> {
  const [name, ...rest] = argv
  if (!name || name === '--help' || name === '-h' || name === 'help') {
    console.log(help())
    return name ? 0 : 2
  }
  const command = commands[name]
  if (!command) {
    console.error(`nv: unknown command "${name}"\n\n${help()}`)
    return 2
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    console.log(`${command.usage}\n\n${command.summary}`)
    return 0
  }
  try {
    const { values, positionals } = parseArgs({
      args: rest,
      options: command.options,
      allowPositionals: true,
    })
    return await command.run(repoRoot(), values, positionals)
  } catch (error) {
    if (
      error instanceof UsageError ||
      (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')
    ) {
      console.error(`nv ${name}: ${(error as Error).message}\nusage: ${command.usage}`)
      return 2
    }
    console.error(`nv ${name}: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)))
