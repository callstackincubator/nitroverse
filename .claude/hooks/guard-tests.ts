#!/usr/bin/env bun
/**
 * PreToolUse hook: test-integrity guard for agents.
 *
 * Reads the hook JSON from stdin. Exits 2 (block, reason on stderr) when a tool call would
 * - add skip/only markers to a test file,
 * - remove test cases from a test file (net decrease, or emptying/overwriting it),
 * - delete / move away / overwrite / truncate test files via Bash (rm [-r], unlink, git [-C dir] rm,
 *   mv, cp over an existing test, sed -i / perl -i, git stash push -- <tests>, find -delete,
 *   `> file`, tee, truncate),
 * - force-push via `git [-C dir] push` (the settings.json deny patterns only see `git push ...`).
 * Exits 0 otherwise. Dependency-free and fast on purpose.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  countSkipMarkers,
  countTestCases,
  isTestFile,
} from '../../tools/guards/src/test-patterns.ts'

export { countSkipMarkers, countTestCases, isTestFile }

export type HookInput = {
  /** Directory the tool call runs in; relative paths resolve against it. */
  cwd?: string
  tool_name?: string
  tool_input?: Record<string, unknown>
}

export type Verdict = { block: false } | { block: true; reason: string }

const ALLOW: Verdict = { block: false }
const block = (reason: string): Verdict => ({
  block: true,
  reason: `Blocked by test-integrity guard: ${reason}`,
})

const MSG_ASK =
  'This is a stop-and-ask item (see AGENTS.md). Fix the test or the code instead, or ask a human.'

function checkTextChange(path: string, before: string, after: string): Verdict {
  if (countSkipMarkers(after) > countSkipMarkers(before)) {
    return block(
      `${path}: adding .skip/.only/xit/fit/xdescribe to a test file is not allowed. ${MSG_ASK}`,
    )
  }
  if (countTestCases(after) < countTestCases(before)) {
    return block(`${path}: this change removes test cases. ${MSG_ASK}`)
  }
  return ALLOW
}

function readExisting(path: string): string {
  try {
    return existsSync(path) ? readFileSync(path, 'utf8') : ''
  } catch {
    return ''
  }
}

type Edit = { old_string?: string; new_string?: string }

type Token = { text: string; quoted: boolean }

/**
 * Splits a shell command into simple-command segments of tokens. Quote-aware: operators inside
 * quotes (e.g. a commit message mentioning `rm a.test.ts`) do not split. Skips heredoc bodies.
 */
function segments(command: string): Token[][] {
  const out: Token[][] = []
  let seg: Token[] = []
  let cur = ''
  let quoted = false
  let has = false
  let quote: '"' | "'" | null = null
  let pendingHeredoc: string[] = []
  const endToken = () => {
    if (has) seg.push({ text: cur, quoted })
    cur = ''
    quoted = false
    has = false
  }
  const endSeg = () => {
    endToken()
    if (seg.length) out.push(seg)
    seg = []
  }
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!
    if (quote) {
      if (ch === quote) quote = null
      else if (ch === '\\' && quote === '"' && i + 1 < command.length) cur += command[++i]
      else cur += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      quoted = true
      has = true
    } else if (ch === '\\' && i + 1 < command.length) {
      cur += command[++i]
      has = true
    } else if (ch === '\n') {
      endSeg()
      // Skip heredoc bodies announced on the line that just ended.
      for (const delimiter of pendingHeredoc) {
        while (i + 1 < command.length) {
          const eol = command.indexOf('\n', i + 1)
          const line = command.slice(i + 1, eol === -1 ? command.length : eol)
          i = eol === -1 ? command.length : eol
          if (line.trim() === delimiter) break
        }
      }
      pendingHeredoc = []
    } else if (ch === ';' || ch === '|' || ch === '&') {
      if (ch === '&' && (command[i + 1] !== '&' || command[i - 1] === '>')) {
        // Lone `&` (background) or `>&`: not a separator we need, keep as part of the token.
        if (command[i - 1] === '>') {
          cur += ch
          has = true
        } else endSeg()
        continue
      }
      if (command[i + 1] === ch) i++
      endSeg()
    } else if (ch === '<' && command[i + 1] === '<' && command[i + 2] !== '<') {
      const match = /^<<-?\s*(?:'([^']*)'|"([^"]*)"|(\w+))/.exec(command.slice(i))
      if (match) pendingHeredoc.push(match[1] ?? match[2] ?? match[3] ?? '')
      cur += '<<'
      has = true
      i++
    } else if (/\s/.test(ch)) {
      endToken()
    } else {
      cur += ch
      has = true
    }
  }
  endSeg()
  return out
}

export type BashContext = {
  /** Directory relative paths resolve against (default: process.cwd()). */
  cwd?: string
  /** Repository root; moving tests outside it counts as deleting them. */
  root?: string
}

const IGNORED_DIRS = new Set(['node_modules', '.git', '.nitro', '.verify'])

/** Lists test files below `dir` (bounded walk). */
function testFilesIn(dir: string, limit = 5000): string[] {
  const found: string[] = []
  // Vendored / generated trees are disposable.
  if (dir.split(/[\\/]/).some((part) => IGNORED_DIRS.has(part))) return found
  let visited = 0
  const walk = (current: string) => {
    if (found.length || visited > limit) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      visited++
      if (IGNORED_DIRS.has(entry.name)) continue
      const full = join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (isTestFile(full)) found.push(full)
    }
  }
  walk(dir)
  return found
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** Whether `path` (resolved) is inside the repository; files elsewhere (scratch dirs) hold nobody's tests. */
function insideRepo(ctx: Required<BashContext>, path: string): boolean {
  return (path + '/').startsWith(ctx.root + '/')
}

const isFlag = (t: Token) => !t.quoted && t.text.startsWith('-') && t.text.length > 1
const TESTISH = /test|spec|harness/i

function checkSegment(tokens: Token[], ctx: Required<BashContext>): Verdict {
  let i = 0
  while (i < tokens.length && /^(sudo|command|exec|time|nohup|env|\w+=\S*)$/.test(tokens[i]!.text))
    i++
  let cwd = ctx.cwd
  const cmd = tokens[i]?.text
  const abs = (p: string) => resolve(cwd, p)

  // Redirections: `> file` / `: > file` truncate; `>> file` appends.
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!
    if (t.quoted) continue
    const m = /^(?:1|&)?>(?!>)\|?(.*)$/.exec(t.text)
    if (!m || /^\d+>/.test(t.text.replace(/^1/, ''))) continue
    const target = m[1] || tokens[k + 1]?.text
    if (target && isTestFile(target) && insideRepo(ctx, abs(target)) && existsSync(abs(target))) {
      return block(
        `redirecting output into existing test file ${target} overwrites it. Use the Edit tool so the change can be checked. ${MSG_ASK}`,
      )
    }
  }

  if (!cmd) return ALLOW

  if ((cmd === 'bash' || cmd === 'sh' || cmd === 'zsh') && tokens[i + 1]?.text === '-c') {
    const inner = tokens[i + 2]?.text
    return inner ? checkBash(inner, ctx) : ALLOW
  }

  if (cmd === 'tee' || cmd === 'truncate') {
    for (const t of tokens.slice(i + 1)) {
      if (isFlag(t) || t.text === '0') continue
      if (isTestFile(t.text) && insideRepo(ctx, abs(t.text)) && existsSync(abs(t.text))) {
        return block(`\`${cmd}\` would overwrite existing test file ${t.text}. ${MSG_ASK}`)
      }
    }
    return ALLOW
  }

  if (cmd === 'find') {
    const args = tokens.slice(i + 1)
    const destructive = args.some(
      (t) => t.text === '-delete' || t.text === '-exec' || t.text === '-execdir',
    )
    if (!destructive) return ALLOW
    if (args.some((t) => t.text === '-exec' || t.text === '-execdir')) {
      const text = args.map((t) => t.text).join(' ')
      if (!/\b(rm|unlink|mv)\b/.test(text)) return ALLOW
    }
    const patterns: string[] = []
    const starts: string[] = []
    for (let k = 0; k < args.length; k++) {
      const a = args[k]!.text
      if (/^-(name|iname|path|ipath|wholename|regex|iregex)$/.test(a))
        patterns.push(args[++k]?.text ?? '')
      else if (
        !a.startsWith('-') &&
        patterns.length === 0 &&
        !a.startsWith('(') &&
        !a.startsWith('!')
      )
        starts.push(a)
    }
    if (patterns.some((p) => TESTISH.test(p))) {
      return block(`\`find ... -delete\` with a test-file name pattern removes tests. ${MSG_ASK}`)
    }
    if (patterns.length === 0) {
      for (const start of starts) {
        if (isDirectory(abs(start)) && testFilesIn(abs(start)).length) {
          return block(
            `\`find ${start} -delete\` would delete directories containing test files. ${MSG_ASK}`,
          )
        }
      }
    }
    return ALLOW
  }

  if (cmd === 'sed' || cmd === 'perl') {
    const args = tokens.slice(i + 1)
    const inPlace = args.some(
      (t) =>
        isFlag(t) &&
        (t.text === '--in-place' ||
          t.text.startsWith('--in-place=') ||
          (!t.text.startsWith('--') && /^-[a-zA-Z]*i/.test(t.text))),
    )
    if (inPlace) {
      const hit = args.find((t) => !isFlag(t) && isTestFile(t.text) && insideRepo(ctx, abs(t.text)))
      if (hit) {
        return block(
          `\`${cmd} -i\` edits test file ${hit.text} in place without a check. Use the Edit tool so the change can be checked. ${MSG_ASK}`,
        )
      }
    }
    return ALLOW
  }

  if (cmd === 'cp') {
    const args = tokens.slice(i + 1)
    // -n / --no-clobber never overwrites.
    if (args.some((t) => t.text === '-n' || t.text === '--no-clobber')) return ALLOW
    const paths = args.filter((t) => !isFlag(t)).map((t) => t.text)
    const dest = paths.at(-1)
    if (dest !== undefined && paths.length >= 2) {
      const intoDir = dest.endsWith('/') || isDirectory(abs(dest))
      const targets = intoDir
        ? paths.slice(0, -1).map((src) => join(dest, src.split('/').pop() ?? src))
        : [dest]
      const hit = targets.find(
        (t) => isTestFile(t) && insideRepo(ctx, abs(t)) && existsSync(abs(t)),
      )
      if (hit) {
        return block(`\`cp\` would overwrite existing test file ${hit}. ${MSG_ASK}`)
      }
    }
    return ALLOW
  }

  let verb = cmd
  let rest = tokens.slice(i + 1)
  const isGit = cmd === 'git'
  if (isGit) {
    // Skip global options: -C <dir>, -c k=v, --git-dir=..., --no-pager ...
    let k = 0
    while (k < rest.length && rest[k]!.text.startsWith('-')) {
      const o = rest[k]!.text
      if (o === '-C') {
        cwd = resolve(cwd, rest[k + 1]?.text ?? '.')
        k += 2
      } else if (o === '-c' || o === '--git-dir' || o === '--work-tree') k += 2
      else k++
    }
    verb = rest[k]?.text ?? ''
    rest = rest.slice(k + 1)
  }
  if (isGit && verb === 'push') {
    const forced = rest.some(
      (t) =>
        !t.quoted &&
        (t.text === '--force' ||
          t.text.startsWith('--force-with-lease') ||
          t.text === '--force-if-includes' ||
          /^-[a-zA-Z]*f[a-zA-Z]*$/.test(t.text) ||
          t.text.startsWith('+') ||
          t.text.includes(':+')),
    )
    if (forced) {
      return block('force-pushing is not allowed (git push --force / -f / +refspec).')
    }
    return ALLOW
  }
  if (isGit && verb === 'stash') {
    const sub = rest[0]?.text
    if (sub === 'push' || sub === 'save' || sub === '-p' || sub === '--patch') {
      const hit = rest.find(
        (t) =>
          !isFlag(t) &&
          (isTestFile(t.text) || (isDirectory(abs(t.text)) && testFilesIn(abs(t.text)).length)),
      )
      if (hit) {
        return block(
          `\`git stash push\` of test path ${hit.text} reverts the tests in the working tree. ${MSG_ASK}`,
        )
      }
    }
    return ALLOW
  }
  if (verb !== 'rm' && verb !== 'mv' && verb !== 'unlink') return ALLOW

  const recursive = rest.some(
    (t) => isFlag(t) && (/^-[a-zA-Z]*[rR]/.test(t.text) || t.text === '--recursive'),
  )
  const args = rest.filter((t) => !isFlag(t)).map((t) => t.text)
  const victims = verb === 'mv' ? args.slice(0, -1) : args
  const dest = verb === 'mv' ? args[args.length - 1] : undefined

  if (dest !== undefined && isTestFile(dest) && !isDirectory(abs(dest)) && existsSync(abs(dest))) {
    return block(`\`mv\` would overwrite existing test file ${dest}. ${MSG_ASK}`)
  }

  for (const victim of victims) {
    const named = isTestFile(victim) || /(^|\/)__tests__\/?$/.test(victim)
    if (verb === 'rm' || verb === 'unlink') {
      let hit = named
      if (!hit && recursive) {
        const targets = /[*?[]/.test(victim)
          ? [...new Bun.Glob(victim).scanSync({ cwd, onlyFiles: false, dot: true })].map((p) =>
              resolve(cwd, p),
            )
          : [abs(victim)]
        // Directories outside the repository (temp copies, scratch dirs) hold nobody's tests.
        const inRepo = (p: string) => (p + '/').startsWith(ctx.root + '/')
        hit = targets.some(
          (p) => inRepo(p) && (isDirectory(p) ? testFilesIn(p).length > 0 : isTestFile(p)),
        )
      }
      if (hit) {
        return block(
          `\`${verb}\` on test file(s) under ${victim}. Deleting tests is not allowed. ${MSG_ASK}`,
        )
      }
      continue
    }
    // mv: moving a test file to another test-file path inside the repo keeps the tests alive.
    if (!named && !(isDirectory(abs(victim)) && testFilesIn(abs(victim)).length)) continue
    const intoDir = dest !== undefined && (dest.endsWith('/') || isDirectory(abs(dest)))
    const keepsName = dest !== undefined && (isTestFile(dest) && !intoDir ? true : intoDir && named)
    const inside = dest !== undefined && (abs(dest) + '/').startsWith(ctx.root + '/')
    if (keepsName && inside) continue
    return block(
      `\`mv\` of test file ${victim} to ${dest ?? '?'}. Moving tests out of the repo or to a non-test name is not allowed. ${MSG_ASK}`,
    )
  }
  return ALLOW
}

export function checkBash(command: string, context: BashContext = {}): Verdict {
  const ctx: Required<BashContext> = {
    cwd: context.cwd ?? process.cwd(),
    root: resolve(context.root ?? process.env.CLAUDE_PROJECT_DIR ?? join(import.meta.dir, '../..')),
  }
  for (const tokens of segments(command)) {
    if (tokens[0]?.text === 'cd' && tokens[1]) ctx.cwd = resolve(ctx.cwd, tokens[1].text)
    const verdict = checkSegment(tokens, ctx)
    if (verdict.block) return verdict
  }
  return ALLOW
}

/** `root` defaults to $CLAUDE_PROJECT_DIR (or the repository containing this hook). */
export function evaluate(input: HookInput, root?: string): Verdict {
  const tool = input.tool_name ?? ''
  const ti = input.tool_input ?? {}
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd()
  if (tool === 'Bash') {
    return typeof ti.command === 'string' ? checkBash(ti.command, { cwd, root }) : ALLOW
  }
  const given = typeof ti.file_path === 'string' ? ti.file_path : ''
  const path = given ? resolve(cwd, given) : ''
  if (!path || !isTestFile(path)) return ALLOW
  if (tool === 'Write') {
    const content = typeof ti.content === 'string' ? ti.content : ''
    return checkTextChange(path, readExisting(path), content)
  }
  if (tool === 'Edit') {
    return checkTextChange(
      path,
      typeof ti.old_string === 'string' ? ti.old_string : '',
      typeof ti.new_string === 'string' ? ti.new_string : '',
    )
  }
  if (tool === 'MultiEdit') {
    const edits = (Array.isArray(ti.edits) ? ti.edits : []) as Edit[]
    return checkTextChange(
      path,
      edits.map((e) => e.old_string ?? '').join('\n'),
      edits.map((e) => e.new_string ?? '').join('\n'),
    )
  }
  return ALLOW
}

if (import.meta.main) {
  let verdict: Verdict = ALLOW
  try {
    const raw = await Bun.stdin.text()
    verdict = evaluate(JSON.parse(raw) as HookInput)
  } catch {
    // Malformed input: never wedge the session; permissions in settings.json still apply.
  }
  if (verdict.block) {
    console.error(verdict.reason)
    process.exit(2)
  }
}
