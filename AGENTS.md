# Nitroverse

Bun monorepo of **NitroUI native modules** (the Expo-SDK-equivalent for [NitroUI](https://github.com/margelo/nitro-ui)): `@nitroverse/<name>` packages (crypto, clipboard, secure-store, location, ...) plus one host app to run them. iOS and Android only (no web, no macOS). Camera is out of scope.

> **NitroUI is NOT React Native.** It has its own Hermes runtime, a custom React reconciler, the Rolldown bundler and Nitro v1 HybridObjects. There is no Metro, no `react-native` package, no Expo, no TurboModules/Fabric, no CocoaPods, no autolinking via `react-native.config.js`. Do not apply React Native advice or imports. Use the vendored `nitro-ui*` skills (see "Skills") for the component and API surface.

## Layout

| Path              | What                                                                                                                                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/<name>` | Module `@nitroverse/<name>`: `src/specs/*.nitro.ts`, `ios/*.swift`, `android/src/main/java/...*.kt`, `nitro.json`, `Package.swift` (iOS 16 only), committed `nitrogen/generated/`, `README.md`, and a `"nitroverse"` manifest key in `package.json` |
| `apps/host`       | The one NitroUI host app: showcase, harness host and agent playground. `app.json` has `"modules": ["../../packages/*"]`                                                                                                                             |
| `tools/nv`        | Repo tooling CLI (`bun nv ...`)                                                                                                                                                                                                                     |
| `tools/verify`    | `bun run verify`                                                                                                                                                                                                                                    |
| `tools/guards`    | CI test-integrity guard (human-owned)                                                                                                                                                                                                               |
| `.agents/skills`  | Agent skills (also at `.claude/skills`)                                                                                                                                                                                                             |
| `quarantine.json` | Known-flaky tests allowed to fail (human-owned)                                                                                                                                                                                                     |

Later milestones add `packages/sdk` (`@nitroverse/sdk`, `sdk.json`, M4) and `packages/cli` (`nitroverse` CLI incl. `nitroverse configure`, M4), and the M2 test harness. Do not create them unprompted.

Key facts:

- Versions are pinned **once** in the root `package.json` `workspaces.catalog` (newest NitroUI, `nitro-core`, `nitrogen`, react, typescript, zod). Packages use `"catalog:"`. A single hoisted `nitro-core` is required: `nitro-ui prepare` throws on a nitro-core version mismatch.
- Module peerDependency is `"nitro-core": ">=1.0.0-0"`; devDependencies use `catalog:`.
- NitroUI discovers modules via the `app.json` `modules` globs (directories containing `nitro.json`).
- Hybrid SDK decision: a closed list of CI-tested NitroUI versions; a module's major version equals the SDK number.
- Wave 1 modules: crypto, clipboard, secure-store, one view module, location, device/application, localization.

## Commands

```sh
bun install                                   # install (runs nitro-ui prepare where needed)
bun run verify                                # ALL checks; writes .verify/report.json + summary.md
bun run verify --only lint,format             # subset (--json prints the report)
bun run lint | format | format:check | typecheck
bun nv create-module <name> [--kind view]     # scaffold packages/<name>, add it to apps/host dependencies, run bun install + codegen + catalog
bun tools/nv/scripts/template-smoke.ts        # scaffold an api and a view module in a temp copy and run every check (also a verify step)
bun nv check [--json]                         # manifest / structure rules
bun nv codegen [--check]                      # run nitrogen for all modules / verify committed output is current
bun nv catalog [--check]                      # regenerate apps/host/src/catalog.generated.ts from manifests
bun nv affected [--base origin/main] [--json] # modules touched by a diff
bun run --cwd apps/host ios --device <udid>   # or --build-only (no device); --device or --build-only is required
bun run --cwd apps/host android --device <serial>   # or --build-only; --device or --build-only is required
```

`bun nv test|run|build|open|invoke|screenshot|logs|device` are stubs that exit 2 ("not implemented (M2)"). The M2 harness will add layers A (in-app API tests), B (host-bridge WebSocket), C (agent-device flows) and D (playground: `nv open/invoke/screenshot/logs` returning JSON). Exit codes: 0 pass, 1 fail, 2 usage, 3 infra, 4 native crash, 5 timeout.

Simulators and emulators are shared between agents on one machine: lease them with simlock (`npx -y simlock@0.9.0 lease --help`), use only what you leased, release when done. Never boot-grab, shut down or erase a device you did not lease.

## Definition of done

A change is done only when ALL hold:

1. `bun run verify` passes and `.verify/report.json` is fresh (generated after your last edit, `ok: true`).
2. `bun nv check` and `bun nv codegen --check` pass (included in verify).
3. The module builds and runs in `apps/host` on an iOS simulator (and Android when an emulator is available), with evidence: screenshot/log output attached to the PR. See skill `verify-on-device`.
4. Docs updated: module `README.md` (Usage, API, Platform notes, Expo equivalent, Native config). See skill `write-module-docs`.
5. The `"nitroverse"` manifest in `package.json` is accurate (status, kind, platforms, expoEquivalent, nativeConfig) and `bun nv catalog --check` passes.
6. The PR uses `.github/pull_request_template.md` with the `.verify/summary.md` table pasted in.
7. No tests deleted, skipped, `.only`-ed, or timeouts raised to get green.

If you could not verify something (e.g. no Android emulator), say so under "Not verified" in the PR. Never claim what you did not run.

## Stop and ask a human

Do not do these on your own; comment on the issue/PR and wait:

- Changing the catalog or any NitroUI / nitro-core / nitrogen version (skill `sync-nitro-ui` is a human-approved flow).
- Editing `.github/workflows/**`, `.claude/**`, `AGENTS.md`, `quarantine.json`, or the test-integrity config (`tools/guards/**`). Some of these are denied in `.claude/settings.json`.
- Adding native dependencies (SPM packages, Gradle dependencies, third-party SDKs).
- Adding permissions, entitlements or capabilities beyond what the claimed module needs.
- Anything touching publishing, npm, secrets, tokens or repo settings. Agents never publish.
- Deleting or skipping tests, or raising timeouts.
- Changing the public API of an already-released module.
- Editing `nitrogen/generated/**` by hand (change the spec and run `bun nv codegen`).
- Scope beyond the claimed issue.
- Force-pushing.

## Claiming protocol

1. A maintainer labels an issue `module:ready`.
2. Check nobody has it: `git ls-remote origin 'refs/heads/agent/*'` (and the issue comments).
3. Claim: create branch `agent/<kind>-<n>` (`kind` = `module` | `fix` | `docs` | `chore`, `n` = issue number), push it, then comment on the issue ("claimed on `agent/module-12`").
4. Work only on that issue. One long-lived checkout per agent lane; do not share a working tree between agents.
5. If you stop, follow skill `handoff` and say so on the issue.

## Commits and PRs

- Conventional Commits, scope = module name or area: `feat(clipboard): add copy/paste`, `fix(nv): ...`, `chore(repo): ...`. Areas: `host`, `nv`, `ci`, `repo`, `agents`. No changesets; versions are derived from commits.
- Small, reviewable commits. Never rewrite published history or force-push.
- Open the PR from your `agent/*` branch with the template, `Closes #<n>`. Merge requires green CI plus approval from another human (CODEOWNERS). Agents do not merge.
- `nitrogen/generated/` is committed; if the spec changes, regenerate and commit it in the same PR.

## Skills

Project skills live in `.agents/skills/` (symlinked at `.claude/skills/`). `CLAUDE.md` is a symlink to this file.

- Repo workflows: `add-module`, `verify-on-device`, `write-module-docs`, `sync-nitro-ui`, `configure-native`, `review-pr`, `handoff`. (`configure-native` and the harness parts of `verify-on-device` are short: their tooling lands in M2/M4.)
- NitroUI knowledge: `nitro-ui`, `nitro-ui-native-code`, `nitro-ui-missing-api`, `nitro-ui-performance`, `nitro-ui-upgrade`, `nitro-ui-migrate-react-native`. These are vendored unchanged from nitro-ui 0.3.0 (`create-nitro-ui` template) and are updated only by `sync-nitro-ui`. Do not edit them.

## Guardrails in this checkout

`.claude/settings.json` denies force-push (several spellings) and publish commands, and edits to `.claude/**`, `.github/**`, generated code, `quarantine.json` and `tools/guards/**`. A PreToolUse hook (`.claude/hooks/guard-tests.ts`) blocks adding `.skip`/`.only`/`.skipIf`/`xit`/`fit`/`xdescribe` to test files, removing test cases, and deleting, moving away or truncating test files via Bash (including `rm -r` of a directory holding tests, `find -delete` and redirects). These are best-effort local guards on agent tool calls: the hook parses shell commands heuristically and can be bypassed. The CI `guard/test-integrity` job is the independent backstop for the pull request diff: it flags deleted test files, test files with fewer cases than at the base, added skip/only markers and raised or new long timeouts, and requires the `test-integrity:approved` label for changes to guard files; the approval only counts on the `labeled` event that applies that label and only when the label was applied by a login in the `APPROVERS` allowlist (`tools/guards/src/test-integrity.ts`, currently `V3RON`), so it must be re-applied by an approver after each push. It also flags added lines that comment tests out (`commented-test`); comments are ignored when test cases and skip markers are counted. `.claude/settings.json` denies agents applying labels via `gh`. It does not see anything that never reaches the PR diff. If a guard blocks you, the answer is to fix the code, not to route around it.
