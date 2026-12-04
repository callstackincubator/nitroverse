# E3 - Monorepo module discovery and test discovery

Date: 2026-12-04. Raw log of the `run.sh`-wrapped commands: `~/.cache/nitroverse-spikes/e3/LOG.md` (file creation by heredoc/python/rsync was done outside the wrapper and is described below, not in the log). Sources kept at `~/.cache/nitroverse-spikes/e3/{repo,s3,s1h}` (build products deleted).

## Question

In a Bun-workspace monorepo with modules in `packages/<mod>/` and a NitroUI host app in `apps/host` (`app.json` `"modules": ["../../packages/*"]`):
1. Is the module discovered, nitrogen-ed and built (glob outside the app root, workspace link)? Is a `workspace:*` dependency needed?
2. Can `nitro-ui test` run tests that live in `packages/<mod>/harness/`?
3. Does driving the harness through `startHarnessServer({files})` (`nitro-ui-harness/host`) work for such files?
4. What if the repo root is the app root? Are symlinked tests followed?

## Environment

Same machine/toolchain as E1: Apple M3 Pro, macOS 26.6.1, Xcode 27.2, Bun 1.4.4 (isolated install first on PATH), iOS 27.2 simulator `nitroverse-spike-e3` (iPhone 17, created by me, deleted at the end), `create-nitro-ui@0.3.0`, `nitro-ui-*` 0.3.0 (`nitro-ui-harness` 0.3.0), nitro-core / nitrogen `1.0.0-alpha.nightly.137.gd4793c40b8b8`, rolldown 1.3.4. NitroUI source was read at `~/Projects/nitro-ui` HEAD `d1e2b86b`, which is NOT the installed 0.3.0 (see "Source reading" and "Version drift" below). Machine load: the E3 log has no load figures (the earlier note of a 1-min load of 300-700 is not in any log; the highest logged 1-min load anywhere in the spikes is 231, in E1/E2). iOS only; Android not run (time, and the other agent was building concurrently). Free disk: the E3 log has one `df` reading, 26 GiB available (log line ~221); the "15-27 GB" range is not logged.

## Layout used (`~/.cache/nitroverse-spikes/e3/repo`)

```
package.json                  {"workspaces": ["packages/*", "apps/*"]}
packages/trivial/             copy of e1/mod-trivial (name nitroverse-spike-trivial)
  harness/trivial.harness.ts  imports 'nitro-ui-harness', 'nitroverse-spike-trivial', './helper'
  harness/helper.ts           export const FIVE = 5
apps/host/                    create-nitro-ui@0.3.0 output, then edited (below)
  app.json                    {"name":"host","modules":["../../packages/*"]}
  x.harness.ts                app-root test, imports 'nitroverse-spike-trivial'
```
Edits to the generated `apps/host/package.json`: removed its `"workspaces": ["Modules/*"]` (the root owns workspaces), added devDependency `nitro-ui-harness: 0.3.0`. No dependency on the module at first. (Created with `--no-install`; one root `bun install` afterwards. Bun 1.4.4's default linker is "isolated": `node_modules/.bun/...` store with per-package symlinks.)

## Commands run (in order)

1. `bunx create-nitro-ui@0.3.0 host --no-install` in `repo/apps`; git init; copy of `e1/mod-trivial` to `packages/trivial`; wrote root package.json, `app.json`, tests (above).
2. `bun install` at repo root. Its postinstall (`nitro-ui prepare` of apps/host) already ran and discovered the module.
3. `cd apps/host && bun run nitro-ui prepare --clean`
4. `xcrun simctl create nitroverse-spike-e3 com.apple.CoreSimulator.SimDeviceType.iPhone-17 com.apple.CoreSimulator.SimRuntime.iOS-27-2`
5. S1: `cd apps/host && bun run nitro-ui test --platform ios --device <udid>` (builds first)
6. S1 variant: added `"nitroverse-spike-trivial": "workspace:*"` to apps/host dependencies, `bun install`, `bun run nitro-ui test --platform ios --device <udid> --skip-build`
7. S2: `nitro-ui test ... --skip-build trivial`, `... packages/trivial/harness`, `... ../../packages/trivial/harness/trivial.harness.ts`, `... harness`
8. S4: `UDID=<udid> bun scripts/run-tests.ts` (script written by me, see below), failed; added `devDependencies: {"nitro-ui-harness": "0.3.0"}` to `packages/trivial/package.json`, `bun install`, re-ran with `BUNDLE_ID=com.example.host`; then again with a temporary deliberately failing `fail.harness.ts` (removed afterwards).
9. S5: `ln -s ../../packages/trivial/harness/trivial.harness.ts apps/host/linked-file.harness.ts; ln -s ../../packages/trivial/harness apps/host/linked-dir`, `nitro-ui test ... --skip-build` and `... linked`; symlinks removed.
10. S3 (in a copy `~/.cache/nitroverse-spikes/e3/s3`): moved `src ios android app.json x.harness.ts tsconfig.json` from apps/host to the repo root, merged apps/host's package.json fields into the root package.json (keeping `workspaces: ["packages/*"]`, with no `apps/`), `app.json` -> `{"name":"nitroverse","modules":["packages/*"]}`, `bun install`, `bun run nitro-ui test --platform ios --device <udid>` (full build), then added `workspace:*` dep at root and `... --skip-build`.
11. Hoisted-linker probe (copy `.../e3/s1h`): host without the module dependency, `bunfig.toml` with `[install] linker = "hoisted"`, `bun install`, then a bundle-only script (`startHarnessServer` for `x.harness.ts`, no launch).

## Source reading (what the code does)

Source version: everything below was read in the checkout at HEAD `d1e2b86b`, not in the installed 0.3.0. Post-hoc check on 2026-12-04, `diff` of `~/Projects/nitro-ui/packages/<pkg>/src/...` against `~/.cache/nitroverse-spikes/e2-min/node_modules/<pkg>/src/...` (the installed 0.3.0 packages): `nitro-ui-harness/src/host/findTestFiles.ts`, `nitro-ui-harness/src/protocol.ts`, `nitro-ui-cli/src/{nativeModules,prepare,buildIOS}.ts` are identical; `nitro-ui-harness/src/host/{server,runHarness}.ts` and `nitro-ui-cli/src/{test,start,appConfig,bundleApp}.ts` differ. Descriptions are given for 0.3.0 (what actually ran) with the HEAD differences called out.

- Module discovery (`nitro-ui-cli/src/nativeModules.ts` `findModuleDirectories`): direct `dependencies`/`optionalDependencies` of the app's package.json that contain a `nitro.json` with `environment: "bare"`, plus `Bun.Glob(join(pattern, 'nitro.json')).scan({cwd: root, absolute: true})` for each `app.json` `modules` pattern. Paths are `realpath`-ed, so a glob outside the app root and a workspace symlink resolve to the same real directory.
- Test discovery (`nitro-ui-harness/src/host/findTestFiles.ts`): recursive `readdir(..., {withFileTypes: true})` from the app root only; `entry.isDirectory()` / `entry.isFile()` (a symlink Dirent is neither); skips dot-folders, `node_modules`, `build`, `Pods`, `DerivedData` and the ios/android/.nitro paths.
- CLI (`cli.ts`/`test.ts`): `nitro-ui test` flags are `--platform --device --skip-build -t --test-timeout --launch-timeout`, plus `--root <dir>` (global) and positional "file patterns". Patterns are only `new RegExp(p).test(relativeIdOfFoundFile)`, i.e. a filter over files already found under the root, not extra paths/globs.
- `startHarnessServer({root, entry, platform, files: {id,path}[], reactCompiler})` in 0.3.0 (what ran; HEAD adds a required `plugins: PluginEntry[]` option and `resolve.conditionNames: ['nitro-ui']`, neither exists in 0.3.0): builds one Rolldown bundle (iife, `platform: 'neutral'`, `mainFields: ['module','main']`, no conditionNames in 0.3.0) with a virtual entry that does `() => import(<absolute path>)` per file, so absolute paths anywhere on disk are bundled; imports inside those files are resolved by Rolldown from each file's own directory. `files[].id` is only the key the app is asked to run (`{type:'run', file: id}`); stack traces are mapped relative to `root`. `runHarness` (what `nitro-ui test` uses) additionally launches the app, runs file by file, prints and returns a summary; it is exported from `nitro-ui-harness/host` too. It calls `findTestFiles(options.root, ...)` itself, so it cannot be given an explicit file list (same in 0.3.0 and HEAD), but its options are separate: `root` (test search root; also used for source maps and the virtual `app.js` name, server.ts ~:134/:144/:149), `entry` (app entry), `ignored`/`patterns` (search filters) and a caller-supplied `launch(serverURL, port)` (RunHarnessOptions, runHarness.ts ~:6-26). A thin wrapper with a repo-level `root` may therefore work (see the `nv test` decision below); it was NOT tested. At HEAD its options also gained a required `plugins`.

## Raw results

### S1 - `apps/host` + `"modules": ["../../packages/*"]`, no dependency on the module

`bun install` (root), trimmed:
```
126 packages installed [16.02s]
```
Module discovered and nitrogen ran in the workspace package (not in node_modules):
```
$ nitro-ui prepare --clean   (cwd apps/host)
🚀  Nitrogen ... runs at .
    🔍  Nitrogen found 1 spec in ./src
⏳  Parsing SpikeTrivial.nitro.ts...
...
Prepared host: resolved framework sources and 2 app modules.
$ ls packages/trivial/nitrogen/generated  ->  android apple hybrid-classes.json shared
$ ls -la apps/host/.nitro/native/app-spiketrivial
  android -> ~/.cache/nitroverse-spikes/e3/repo/packages/trivial/android
  harness -> .../packages/trivial/harness
  ios -> .../packages/trivial/ios   nitrogen -> ...   src -> ...   Package.swift (copy)
```
(`2 app modules` = SpikeTrivial + the starter's nitro-ui-glass. Note `prepare` symlinks every top-level dir of the module, including `harness/`, into `.nitro/native/...`.) `packages/trivial/node_modules/nitro-core` was a symlink into the root store at the same alpha.137 version (peer dep satisfied once, no duplicate). No `nitroverse-spike-trivial` entry exists in the root `node_modules` or `apps/host/node_modules` in this setup.

`nitro-ui test --platform ios --device <udid>`: xcodebuild `** BUILD SUCCEEDED **` (this step including build and the failure below: 417 s; load not logged, and the E4 spike ran concurrently with this build (E3 build started 12:33:03, next logged command 12:40:17; E4 activity spans file mtimes 12:32:34 to 12:39:54; 12:32:18 is the first command of the E3 log, e3/LOG.md:4), see Machine-load caveat; the module's Swift was therefore built into the app via the glob), then:
```
Bundling 1 test file for ios…
Build failed with 1 error:

 .../apps/host/x.harness.ts:2:29
RolldownError: [UNRESOLVED_IMPORT] Could not resolve 'nitroverse-spike-trivial' in x.harness.ts
 2 │ import { SpikeTrivial } from "nitroverse-spike-trivial";
   │                              Module not found, treating it as an external dependency
error: "nitro-ui" exited with code 1
```
So: discovery/build via glob works; the test cannot `import` the module by its package name because nothing links it into the app's resolution scope.

S1 variant, `workspace:*` dependency added to `apps/host` (`bun install` -> `apps/host/node_modules/nitroverse-spike-trivial -> ../../../packages/trivial`; the S1 log does not show a prepare re-run or the module count after this install; "still 2 app modules" is logged only for S3, e3/LOG.md ~598, so double registration was not checked for S1):
```
$ nitro-ui test --platform ios --device <udid> --skip-build
Bundling 1 test file for ios…
 PASS  x.harness.ts (0.04 s)
  ✓ SpikeTrivial (app-root test) › adds in native code (1 ms)
Test Files 1 passed (1)   Tests 1 passed (1)        exit=0
```
(`--skip-build` reused the app built in the first run; I did not rebuild after adding the dependency.)

Hoisted-linker probe (no module dependency in host, `bunfig.toml` `[install] linker = "hoisted"`): `ls -la node_modules` showed `nitroverse-spike-trivial -> ../packages/trivial` at the repo root, `prepare` still listed `app-spiketrivial` (this listing comes from a `(note)` line in the log, `ls .nitro/native | grep app-` -> `app-nitroglass app-spiketrivial`, not from a logged command's output), and a bundle-only `startHarnessServer` for `apps/host/x.harness.ts` printed `bundled OK http://localhost:55854` (exit 0). Not run on a device (bundling only).

### S2 - does `nitro-ui test` pick up `packages/trivial/harness/*.harness.ts`?

No. With the app root = `apps/host`:
```
... --skip-build trivial
No *.harness.ts or *.harness.tsx files matching trivial found for ios.
... --skip-build packages/trivial/harness
No *.harness.ts or *.harness.tsx files matching packages/trivial/harness found for ios.
... --skip-build ../../packages/trivial/harness/trivial.harness.ts
No *.harness.ts or *.harness.tsx files matching ../../packages/trivial/harness/trivial.harness.ts found for ios.
... --skip-build harness
Bundling 1 test file for ios…   PASS  x.harness.ts   (only the app-root file)
```
(the first line, `trivial`, matched nothing because the only found file is `x.harness.ts`; the point of the three attempts is that no pattern can add files from outside the root.) There is no CLI flag for extra test paths. `--root` only changes the app root.

### S4 - `startHarnessServer({files})` with absolute paths outside the app root

Script `apps/host/scripts/run-tests.ts` (kept in `~/.cache/nitroverse-spikes/e3/repo/apps/host/scripts/`): globs `packages/*/harness/*.harness.ts` from the repo root, builds `{id: <repo-relative path>, path: <absolute>}` entries, calls `startHarnessServer({root: apps/host, entry: apps/host/src/index.tsx, platform: 'ios', files, reactCompiler: true, plugins: []})` (the `plugins: []` field is a HEAD-only option copied from HEAD source; the 0.3.0 server that actually ran ignores it, and it was not type-checked against 0.3.0), launches the already-installed app with `xcrun simctl launch --terminate-running-process <udid> com.example.host -NitroUIDevServerURL <server.url> -NitroUITestRun YES` (the bundle id is `com.example.<appname>`; I first guessed `com.example.app`, the app never connected, `app did not connect` after 120 s), then does `nextConnection` / `send({type:'run', file: id, ...})` / read `test-result`, `file-done`, `closed`/`timeout` messages, and `{type:'reload'}` between files. The summary printer and exit code are my own; the library gives you messages, not a formatter (the formatter lives in `runHarness`).

First attempt failed at bundle time:
```
RolldownError: [UNRESOLVED_IMPORT] Could not resolve 'nitro-ui-harness' in ../../packages/trivial/harness/trivial.harness.ts
 1 │ import { describe, expect, it } from "nitro-ui-harness";
```
Reason: with the isolated linker, `packages/trivial` had no `nitro-ui-harness` in its own `node_modules`. After adding `"devDependencies": {"nitro-ui-harness": "0.3.0"}` to `packages/trivial/package.json` and `bun install`:
```
files: [ "packages/trivial/harness/trivial.harness.ts" ]
server http://localhost:55671
  passed packages/trivial/harness/trivial.harness.ts > SpikeTrivial (package-local test) > adds in native code
passed=1 failed=0 fileErrors=0
script-exit=0
```
The test imported `nitroverse-spike-trivial` by package name from inside its own package (resolved, via the package's own `exports`; I did not separate self-reference from another resolution path) and a relative helper `./helper` (`FIVE`). Mixed run with the app-root file and a deliberately failing file:
```
files: [ "apps/host/x.harness.ts", "packages/trivial/harness/fail.harness.ts", "packages/trivial/harness/trivial.harness.ts" ]
  passed apps/host/x.harness.ts > SpikeTrivial (app-root test) > adds in native code
  failed packages/trivial/harness/fail.harness.ts > deliberate failure > fails
    expect(received).toBe(expected) // Object.is equality
Expected: 3
Received: 2
  passed packages/trivial/harness/trivial.harness.ts > ...
passed=2 failed=1 fileErrors=0
script-exit=1
```
All tests ran in the one existing app build (the module was compiled into it via the glob; no rebuild). All files go into one Rolldown bundle, so one unresolved import fails the whole run before the app launches.

### S5 - symlinked tests

`apps/host/linked-file.harness.ts -> ../../packages/trivial/harness/trivial.harness.ts` and `apps/host/linked-dir -> ../../packages/trivial/harness`:
```
$ nitro-ui test ... --skip-build
Bundling 1 test file for ios…        (only x.harness.ts ran; neither symlink found)
$ nitro-ui test ... --skip-build linked
No *.harness.ts or *.harness.tsx files matching linked found for ios.
```
Confirms: symlinked files and symlinked directories are not followed (consistent with the Dirent check in the source).

### S3 - repo root as the app root (copy `e3/s3`)

Root package.json = workspace root + app (deps/scripts of the generated app, `workspaces: ["packages/*"]`), `app.json` `modules: ["packages/*"]`, `src/ ios/ android/ x.harness.ts` at the root.
- `bun install` -> postinstall `nitro-ui prepare` OK: `Prepared nitroverse: resolved framework sources and 2 app modules.`
- `nitro-ui test --platform ios --device <udid>`: BUILD SUCCEEDED (182 s). The earlier "build cached by the earlier build" explanation is NOT supported: the log shows `No build at .../e3/s3/.nitro/build/...` in this tree and DerivedData is per app root, so this looks like a cold build of s3; 182 s is unexplained against E2 cold iOS 370-484 s (contention differed, unmeasured), flagged for re-measure, then the same unresolved-import failure for `x.harness.ts` as S1 (root had no dependency on the module).
- Added `"nitroverse-spike-trivial": "workspace:*"` to the root package.json, `bun install`, `nitro-ui test ... --skip-build`:
```
Bundling 2 test files for ios…
 PASS  packages/trivial/harness/trivial.harness.ts (0.04 s)
  ✓ SpikeTrivial (package-local test) › adds in native code (1 ms)
 PASS  x.harness.ts (0.04 s)
  ✓ SpikeTrivial (app-root test) › adds in native code (0 ms)
Test Files 2 passed (2)   Tests 2 passed (2)
```
The `bun install` after adding `workspace:*` printed `(no changes)` (e3/LOG.md ~594-600), but "(no changes)" is not evidence either way: S1's install also printed "(no changes)" (e3/LOG.md ~301-310) yet created the symlink. The new workspace dependency is the likely fix for the import but this is not isolated from other state in S3. So it does work, and plain `nitro-ui test` then discovers `packages/*/harness/*.harness.ts` because they are under the app root (a symlink-free walk). The costs I observed: the repo root becomes the NitroUI app (`ios/`, `android/`, `src/`, `.nitro/` at the root; the app's `package.json` is also the workspace root, so its `postinstall: nitro-ui prepare` runs on every install); the walk also covers everything else under the root (no pattern for `apps/` etc. was needed here because there was none). Not tested: Android, `apps/*` coexisting with a root app, a clean build from this layout.

## Version drift (0.3.0 vs HEAD `d1e2b86b`)

Post-hoc diff (see Source reading) shows the harness/CLI surface already moved: `HarnessServerOptions` and `runHarness` options gained a required `plugins: PluginEntry[]` (the app's `app.json` `bundler.plugins`, new `appConfig.ts` schema, passed by `test.ts`, `start.ts`, `bundleApp.ts`), and the harness bundle at HEAD resolves with `conditionNames: ['nitro-ui']`. A custom `nv test` written against the 0.3.0 `startHarnessServer` option shape would be missing a required option on a newer NitroUI, and one written against HEAD passes an option 0.3.0 ignores. This is evidence for pinning the NitroUI version that `nv` supports and/or wrapping these internals behind our own SDK/adapter layer (or upstreaming a `files` option) instead of calling `nitro-ui-harness/host` directly from many places.

## Verdict

The `apps/host` + `"modules": ["../../packages/*"]` layout discovers, nitrogens (inside `packages/<mod>`, no copy/link step) and builds the module on iOS with no direct dependency; but `nitro-ui test` never sees tests under `packages/<mod>/` (root-only, no symlinks, no extra-path flag), while `startHarnessServer({files})` with absolute paths runs them fine on the same built app.

## Consequences for the plan

- Discovery workaround / `nv sync` linking step: not needed for native module discovery. The `app.json` glob alone is enough; nitrogen output goes to `packages/<mod>/nitrogen/generated` (gitignore it, our template already does) and `prepare` wires `.nitro/native` with absolute symlinks (path-bound, as in E1). A linking step is not needed for tests either, provided tests are driven by our own runner (below); symlinking tests into the app root does not work (S5).
- Module resolution from tests (the real gotcha): with Bun 1.4.4's default isolated linker, `apps/host` has no way to `import 'nitroverse-spike-trivial'` unless it depends on it (`workspace:*`, S1) or the install is hoisted (bundle-only check, not run on a device). Consider listing the modules as `workspace:*` dependencies of `apps/host` (simple, double registration with the glob did not happen; I saw "2 app modules" both ways) or using `linker = "hoisted"`. Each `packages/<mod>` that has tests must itself depend on `nitro-ui-harness` (devDependency, S4 first attempt) and on whatever else its tests import.
- Should `nv test` drive tests via `startHarnessServer({files})`? `nitro-ui test` cannot (S2). Two options for `nv test`:
  - A (preferred to try first, UNTESTED): a thin wrapper over `runHarness({root: <repo root>, entry: 'apps/host/src/index.tsx', ignored: [apps/host/ios, apps/host/android, node_modules, ...], patterns: ['^packages/'], launch, ...})`. `root`, `entry`, `ignored`/`patterns` and `launch` are separate options, so this would reuse the printer, crash/restart handling and `RunSummary`. Open questions: at HEAD `plugins` resolves from `root` (`~/Projects/nitro-ui/packages/nitro-ui-harness/src/host/runHarness.ts` ~:24), so a repo-level root may not find the host app's `app.json`; the source-map root and virtual `app.js` name move to the repo root; the repo-level glob must exclude native projects and other apps. The `launch` callback still has to start the app (iOS: `-NitroUIDevServerURL <url> -NitroUITestRun YES`; Android per `test.ts`: `adb reverse tcp:<port>` and `am start -S -n <component> --es NitroUIDevServerURL <url> --ez NitroUITestRun true`, not run by me) and device selection/build/install from `test.ts` stay ours.
  - B (tested, S2 script): glob the test files, call `startHarnessServer({files})`, launch the app, speak the protocol in `nitro-ui-harness/src/protocol.ts` (send `run`/`reload`, read results) and write our own launcher/reporter/exit code. This reimplements `runHarness`'s printer and crash/restart handling.
  Upstreaming a `files`/extra-roots option into `runHarness`/`nitro-ui test` remains the alternative to both. Note `nitro-ui-harness/host` is a 0.3.0 export of an alpha-era package; its API already changed between 0.3.0 and HEAD (see below).
- Can tests live in `packages/<mod>/`? Yes with the custom runner (S4: absolute path, package-name import, relative helper import all resolved, pass and fail paths both observed, exit code 1 on failure). Not with stock `nitro-ui test` unless the app root is the repo root (S3), which was workable but makes the root a NitroUI app.
- `apps/host` + modules glob works with or without `workspace:*` dependency for discovery/build; the dependency (or hoisting) only matters for imports from tests (and presumably app code) by package name.
- Test runs need an already built app containing every module under test; the custom runner does not build. For a per-package test run the sequence is `nitro-ui prepare` + `nitro-ui ios --build-only` (or `nitro-ui test` once with `--skip-build` omitted) then the custom runner.

## Not verified

- Android for any scenario (and the Android launch path in a custom runner).
- Whether a Swift/Kotlin change in `packages/<mod>` triggers a rebuild of the host app (E2 covered node_modules case, not this layout).
- Hoisted linker beyond the bundle-only check (no device run, no full `prepare`+build on that tree); other Bun versions (only 1.4.4 used).
- An isolated clean-build timing from the S3 layout (the 182 s above looks cold but is unexplained); coexistence of a root app with `apps/*`.
- Modules with several `packages/*` that depend on each other; transitive module dependencies; modules published via registry from this monorepo.
- Whether self-reference of the package name inside `packages/trivial/harness` or another resolution path made `nitroverse-spike-trivial` resolve in S4 (the first S4 attempt failed on `nitro-ui-harness`, so which of the two got the module was not isolated).
- The `-NitroUITestRun`/`-NitroUIDevServerURL` launch arguments are copied from `test.ts`; I only observed them working on iOS here.
- Timings are noisy (heavy contention from another agent; no load figures were logged in E3). Contention also came from our own spikes: the E3 iOS build (12:33:03-12:40:17) overlapped the E4 spike (E4 file mtimes 12:32:34 `udid.txt` to 12:39:54 `LOG.md`; 12:32:18 is the first E3 command, e3/LOG.md:4).

## Housekeeping

- The simulator `nitroverse-spike-e3` was shut down and deleted (`simctl list` count 0 afterwards). Only that device was touched. Nothing was published; nothing inside any real repo except this note.
- Deleted: all `node_modules`, `.nitro`, `nitrogen/generated` under `e3/{repo,s3,s1h}`. Kept: sources, `LOG.md`, `run.sh`. `e1/` was not modified. `e3` is now 1.3 MB.
