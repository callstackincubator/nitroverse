# E1 - Do external modules work at all?

Date: 2026-12-04. Raw log of every command and its output: `~/.cache/nitroverse-spikes/e1/LOG.md` (iOS xcodebuild output is long, 11 MB in total; later E2 commands are in `~/.cache/nitroverse-spikes/e2/LOG.md`).

## Question

Can a Nitro v1 module that lives outside a NitroUI app (packed as a tarball, depending on `nitro-core` only through `peerDependencies: {"nitro-core": ">=1.0.0-0"}`) be added to a NitroUI app, discovered by `nitro-ui prepare`, built for iOS and Android, and called from a `*.harness.ts` test on both platforms?

## Environment

| Item | Value |
| --- | --- |
| Machine | Apple M3 Pro, 12 cores, 36 GB; macOS 26.6.1 (25G76) |
| Xcode | 27.2 (27B52); simulator runtime iOS 27.2 (24B8117) |
| Bun | 1.4.4 (isolated install at `~/.cache/nitroverse-spikes/bun-1.4.4/bin`, first on PATH); global bun is 1.4.2 and was not used |
| Node | v24.14.0 (not used by nitro-ui, which runs on Bun) |
| Java | OpenJDK 21.0.12.1 (Zulu) |
| Android | emulator 36.5.11.0, platform-tools/adb 37.0.0, cmdline-tools sdkmanager 20.0, build-tools 34/35/36/37, NDK 28.2.13676358 and 29.0.14206865, CMake 3.22.1/3.30.5/4.1.2 (SDK) and 4.3.1 (PATH), Gradle 8.13 (wrapper in app) |
| NitroUI | `create-nitro-ui` 0.3.0, all `nitro-ui-*` 0.3.0 (installed from npm). `@0.3.0` was passed explicitly; it equals `latest` (dist-tag not logged at the time; verified post-hoc on 2026-12-04 with `npm view create-nitro-ui dist-tags --json` -> `{"latest":"0.3.0"}`). A checkout at `~/Projects/nitro-ui` HEAD `d1e2b86b` was used for reading source; where a source citation below matters, `nativeModules.ts`, `prepare.ts`, `buildIOS.ts` are byte-identical to the installed 0.3.0 `node_modules/nitro-ui-cli/src` (verified post-hoc with `diff` against `~/.cache/nitroverse-spikes/e2-min/node_modules`), while `test.ts`, `start.ts`, `appConfig.ts`, `bundleApp.ts` differ (see E3) |
| nitro-core / nitrogen | `1.0.0-alpha.nightly.137.gd4793c40b8b8`, exact-pinned by `nitro-ui-cli`, `nitro-ui-core`, `nitro-ui-glass`, etc. The app's own `package.json` has no `nitro-core` entry (checked post-hoc); the single copy comes in through `nitro-ui-cli`'s `dependencies`. npm dist-tags (not logged at the time; verified post-hoc on 2026-12-04 with `npm view nitro-core dist-tags --json`): `latest` = `0.37.2`, `alpha-nightly` = `1.0.0-alpha.nightly.138.g43e09c161101`, `nightly` = `0.37.3-nightly.133.g215c15303ead` |
| Devices | iOS: simulator `nitroverse-spike-ios` (iPhone 17, iOS 27.2) created by me; Android: AVD `nitroverse-spike-android` (pixel_8, android-35 default arm64-v8a image), headless. Both deleted at the end. |

Machine load was very high and variable during this work (another agent was building throughout; our own E3/E4 spikes started ~12:32 and did not overlap E1/E2); the logged 1-min load averages at command starts range from 4.3 to 231 (E1/E2 logs); see the E2 note.

## Commands run (in order, abridged to the ones that matter)

1. `BUN_INSTALL=$HOME/.cache/nitroverse-spikes/bun-1.4.4 bash -c 'curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.4"'`
2. `cd ~/.cache/nitroverse-spikes/e1 && bunx create-nitro-ui@0.3.0 App` (no prompts, no flags; 18 s including `bun install`; it also has `--no-install`). The starter's `postinstall` is `nitro-ui prepare`; `app.json` has `"modules": ["Modules/*", "node_modules/nitro-ui-glass"]`.
3. Hand-wrote `e1/mod-trivial` (layout copied from what `nitro-ui module` scaffolds in `packages/nitro-ui-cli/src/createModule.ts` and `templates/module/Package.swift`, not from nitro-mmkv, which has extra deps): `package.json`, `nitro.json`, `Package.swift`, `src/SpikeTrivial.nitro.ts`, `src/index.ts`, `ios/HybridSpikeTrivial.swift`, `android/src/main/java/com/margelo/nitro/app/spiketrivial/HybridSpikeTrivial.kt`. Spec method: `add(a: number, b: number): number`. Only the TS-spec/Swift/Kotlin were written by me; no C++.
   Key manifest lines: `"peerDependencies": { "nitro-core": ">=1.0.0-0" }`, `"imports": {"#nitro/*": "./nitrogen/generated/shared/javascript/*.cjs"}`, `"files": ["src","ios","android","Package.swift","nitro.json"]` (no `nitrogen/generated` shipped, no `nitrogen` dependency). `nitro.json`: `environment: "bare"`, `cxxNamespace: ["app","spiketrivial"]`, `apple.moduleName: "SpikeTrivial"`, `android.cxxLibName: "SpikeTrivial"`.
4. `cd mod-trivial && bun pm pack --destination ..` -> `e1/nitroverse-spike-trivial-0.0.1.tgz` (2.6 KB, 7 files).
5. `cd App && bun add ../nitroverse-spike-trivial-0.0.1.tgz` (its postinstall ran `nitro-ui prepare`).
6. Re-ran `bun run nitro-ui prepare` twice (second with `--clean`) and compared `hybrid-classes.json` mtimes.
7. Version-mismatch probe: copied the module to `mod-mismatch` with `"dependencies": {"nitro-core": "1.0.0-alpha.nightly.136.gdb81de61bd32"}` instead of the peer dep, packed it, `bun add ../nitroverse-spike-mismatch-0.0.1.tgz`, then `bun remove nitroverse-spike-mismatch` (package.json and bun.lock were byte-identical to before afterwards).
8. Harness test `App/trivial.harness.ts` (`new SpikeTrivial().add(2, 3)` toBe 5); `bun add -d nitro-ui-harness@0.3.0`.
9. Simlock: `npx -y simlock@0.9.0 lease --platform ios --device "iPhone 17" --detach` (failed, see below). Fallback: `xcrun simctl create nitroverse-spike-ios com.apple.CoreSimulator.SimDeviceType.iPhone-17 com.apple.CoreSimulator.SimRuntime.iOS-27-2`; `avdmanager create avd -n nitroverse-spike-android -k "system-images;android-35;default;arm64-v8a" -d pixel_8`; emulator started with `emulator -avd nitroverse-spike-android -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect` (this is the command in the log; `-no-metrics` was not part of it).
10. iOS build: `bun run nitro-ui ios --build-only`. Android build: `bun run nitro-ui android --build-only --abi arm64-v8a`.
11. Tests: `bun run nitro-ui test --platform ios --device <sim-udid>` and `bun run nitro-ui test --platform android --device emulator-5554` (both build first unless `--skip-build`).
12. Fresh-checkout check: rsync of the app without `node_modules`, `.nitro`, build dirs to `e1/fresh`, then `bun install --frozen-lockfile`.

## Raw results

### Discovery, peer resolution, nitrogen

- After `bun add`, there is exactly one real `nitro-core` copy: `node_modules/nitro-core` at `1.0.0-alpha.nightly.137.gd4793c40b8b8` (the only other hit, `node_modules/nitro-ui-cli/native/nitro-core`, is a directory inside the CLI package, not a package). No nested `nitro-core` under the module. `bun.lock` records the module as `"nitroverse-spike-trivial": ["nitroverse-spike-trivial@../nitroverse-spike-trivial-0.0.1.tgz", { "peerDependencies": { "nitro-core": ">=1.0.0-0" } }, "sha512-..."]`.
- Nitrogen regenerated inside `node_modules` (a real directory, not a symlink): `node_modules/nitroverse-spike-trivial/nitrogen/generated/` got 26 files (`apple/`, `android/`, `shared/`, `hybrid-classes.json`). The same happened for the starter's own `node_modules/nitro-ui-glass/nitrogen/generated` during `create-nitro-ui`. Nitrogen output line: `Added 26 files - refresh SwiftPM (npx react-native spm for React Native) or sync Gradle to update files!` (a React Native hint, irrelevant here).
- Fingerprint/skip: second plain `nitro-ui prepare` did not touch `hybrid-classes.json` (mtime unchanged, 11:49:32); `prepare --clean` regenerated it (11:49:39). Source (`nativeModules.ts` `generateModules`): a sha256 over nitrogen version, `nitro-ui-cli` package.json, module `nitro.json`/`package.json` and all `*.ts(x)` outside `node_modules/` and `nitrogen/`, stored in `<app>/.nitro/codegen/app-<name>.sha256`; regenerates if the hash differs or `nitrogen/generated/hybrid-classes.json` is missing.
- Fresh install: `bun install --frozen-lockfile` in a copy without `node_modules` and `.nitro` took 2 s (cached tarballs), ran postinstall `nitro-ui prepare`, regenerated nitrogen into `node_modules/nitroverse-spike-trivial/nitrogen/generated`, recreated `.nitro/`.
- Discovery (from source, confirmed by the run): app direct `dependencies`/`optionalDependencies` whose package contains a `nitro.json` with `environment: "bare"` are modules; `app.json` `modules` globs (matching `<glob>/nitro.json`) add more. The SDK's own packages (`nativePackages`) are skipped. The module was found through the direct dependency only; `app.json` was not edited. Not tested: a module that is only a transitive dependency (source says it is not discovered).
- Wrapper name is `app-<apple.moduleName lowercased>`; module name, wrapper, C++ namespace and Android lib name must be unique and must not start with `NitroUI`/`NitroModules` (source).

### Version mismatch (the planned "prepare throws" behaviour)

`nitro-ui prepare` already throws, and it is an exact-equality check, not a semver range check (source: `moduleCoreManifest.version !== coreManifest.version`, where the module's `nitro-core` is resolved with `createRequire` from the module directory). Observed with `mod-mismatch`:

```
$ nitro-ui prepare
SpikeMismatch resolves nitro-core@1.0.0-alpha.nightly.136.gdb81de61bd32. Update its dependency to 1.0.0-alpha.nightly.137.gd4793c40b8b8 and run bun install to match the SDK's native sources.
error: postinstall script from "app" exited with 1
```

Bun nested a second copy at `node_modules/nitroverse-spike-mismatch/node_modules/nitro-core`. Caveat on what this probe shows: `mod-mismatch/package.json` used a hard `dependencies: {"nitro-core": "<other version>"}`, which forces a nested second copy. That is not the planned shape. With a `peerDependencies` range (as in `mod-trivial`) Bun kept a single copy (the one `nitro-ui-cli` pins), and the check (`nativeModules.ts` ~line 135, resolving `nitro-core` from the module directory with `createRequire`/`packageDirectory`) then sees the same copy and passes. So the probe demonstrates the failure mode of a module that hard-depends on a different nitro-core, not a failure of peer-dependency modules after a NitroUI bump (that case was not tested). The failing `prepare` ran from the app's `postinstall`, so `bun add` of such a module reports `error: postinstall script ... exited with 1` (my wrapper's exit code was masked by a `| tail`, so the process exit status itself was not captured; the module was installed in `node_modules` until I ran `bun remove`).

### Builds and tests

| Step | Result |
| --- | --- |
| `nitro-ui ios --build-only` (first, pristine app) | BUILD SUCCEEDED, 484 s (load avg rose from 4.5 to 155 during it) |
| `nitro-ui android --build-only --abi arm64-v8a` (first) | BUILD SUCCESSFUL in 5m 37s, 341 s wall, 69 tasks executed; `Built com.example.app: .../android/app/build/outputs/apk/debug/app-debug.apk` |
| `nitro-ui test --platform ios --device <udid>` | PASS (257 s wall). The logged command also ran `xcrun simctl boot` + `bootstatus -b` first, so the 257 s includes simulator boot, a rebuild and the test, with 1-min load 153.53 at its start (e1/LOG.md ~34249; the next logged command started at 231.45, line ~34297). `--build-only` builds `generic/platform=iOS Simulator`, which compiles both slices (`grep -c 'normal x86_64' e1/LOG.md` = 1392 and `grep -c 'normal arm64'` = 1445, re-counted post-hoc); `test` builds for `platform=iOS Simulator,id=<udid>` (`buildIOSApp`, `buildIOS.ts:28`; line 68 shows `nitro-ui ios --build-only --device <udid>` builds for `platform=iOS Simulator,id=<udid>`; HEAD and 0.3.0 identical). Inferred, not measured: a device-destination build with `ONLY_ACTIVE_ARCH=YES` compiles one slice, a different configuration from the generic build, which likely explains why it rebuilt instead of reusing the generic build's products. |
| `nitro-ui test --platform android --device emulator-5554` | PASS (9 s wall) |

```
 PASS  trivial.harness.ts (0.05 s)
  ✓ SpikeTrivial › adds in native code (2 ms)
Test Files 1 passed (1)   Tests 1 passed (1)        # iOS
 PASS  trivial.harness.ts (0.27 s)
  ✓ SpikeTrivial › adds in native code (9 ms)
Test Files 1 passed (1)   Tests 1 passed (1)        # Android
```

No code in the module needed an `android/build.gradle` or any Gradle wiring; the app's `prepare` generates the CMake/Kotlin glue (`.nitro/android/modules.cmake`, `NitroUIAppOnLoad.*`, `packages.json`). iOS: `prepare` symlinks the module's `android`, `ios`, `nitrogen`, `src` into `<app>/.nitro/native/app-spiketrivial/` (absolute symlinks into `node_modules/`) and copies `Package.swift` there.

### Simlock failure (verbatim) and fallback

```
{"error":{"code":"DAEMON_STARTUP_FAILED","message":"The daemon could not start: Found ~/.simlock/state.json, which this Simlock no longer reads. To upgrade: with the older Simlock, release every lease and run `simlock nuke --delete-devices`; then remove ~/.simlock/state.json and start again. See https://incubator.callstack.com/simlock/docs/worker/daemon#from-a-version-that-used-statejson."}}
```

I did not follow the suggested remediation (it would nuke the shared `~/.simlock` state of the other agent). I did not try a separate `SIMLOCK_HOME`: simlock-owned devices live in a private CoreSimulator device set, which `nitro-ui test` (it lists `xcrun simctl list devices` in the default set) would not see. Android via simlock was not attempted for the same daemon reason. No simlock lease was ever created, so there was nothing to release.

## Verdict

Works, no workaround needed for the module/peer-dep mechanics. An external tarball module with `peerDependencies: {"nitro-core": ">=1.0.0-0"}` is discovered as a direct dependency, nitrogen runs inside `node_modules/<mod>`, and the module builds and passes a harness test on iOS 27.2 simulator and Android 15 (arm64) emulator. Caveat: the CLI enforces exact `nitro-core` version equality between the module's resolved copy and the SDK's. A module that uses a peer dependency resolves to the SDK's copy and passes; a module that hard-depends on a different nitro-core nests its own copy and fails `prepare` (probe above). Modules must therefore not hard-depend on nitro-core.

## Consequences for the plan

- Peer dependency range `>=1.0.0-0` is accepted by Bun with a single nitro-core copy (no nested copy; the app has no `nitro-core` entry of its own, the copy comes from `nitro-ui-cli`'s pin). With a peer dependency, the module's `nitro-core` resolves to that same copy, so `prepare`'s exact-equality check passes; the peer range does not need to match exactly. What fails is a module with a hard `dependencies` entry on a different nitro-core (nested copy, probe above), so nitroverse modules must declare nitro-core only as a `peerDependency` and never as a dependency. The remaining risk after a NitroUI/nitro-core bump is native or generated-API drift between a module's Swift/Kotlin/spec code and the new nitro-core at compile time; that was NOT tested (no bump was performed), so a CI job that rebuilds and tests modules against each NitroUI release is still advisable, but "older modules fail `prepare` after any bump" is not supported by the evidence. Note `latest` on npm for `nitro-core` is `0.37.2`, which does NOT satisfy `>=1.0.0-0`, so users must not rely on dist-tag `latest` (dist-tags verified post-hoc, see Environment).
- Nitrogen output in `node_modules/<mod>/nitrogen/generated` is the normal mode, not a hack: published modules need not ship `nitrogen/generated` (we did not and it worked; the app regenerates it and the fingerprint marker lives in the app's `.nitro/codegen`), and must keep `package.json`/`nitro.json`/`*.ts` as the only fingerprint inputs. Generated files are deleted by any reinstall, and recreated by `postinstall`; apps must keep `"postinstall": "nitro-ui prepare"`.
- Native sources are compiled in place from `node_modules/<mod>` via symlinks (edits there trigger rebuilds, see E2); for monorepo/worktree development of our modules, the example app should depend on them through `workspaces`/`workspace:*` (the scaffold in `createModule.ts` does exactly this for `Modules/*`) to avoid re-packing tarballs. Not tested here: a workspace-linked external module.
- Module `nitro.json` must be `environment: "bare"` with unique namespace/moduleName/cxxLibName; naming conflicts between nitroverse modules (and against NitroUI's `NitroUI*`/`NitroModules*`) are hard errors.
- `.nitro/native` symlinks and `NitroUI.xcconfig` contain absolute paths, so a built app tree is tied to its path (details in E2).

## Not verified

- Behaviour of peer-dependency modules after a nitro-core bump in NitroUI (no bump was tested; the mismatch probe used a hard dependency).
- Bun 1.4.2 vs 1.4.4 difference: everything ran on 1.4.4 only; no difference observed because none was compared.
- C++ implementation, modules with third-party native deps (nitro-mmkv style `build.gradle`/SwiftPM deps), `activityInitializer`.
- Registry-installed (not tarball) module, `workspace:` link of an external module, transitive-dependency discovery, `app.json` `modules` glob pointing at `node_modules/<ext>` for our module.
- Release builds, x86_64 ABI, physical devices, opening in Xcode/Android Studio, `nitro-ui ios --device` install-and-launch path (only `--build-only` and `test` were used), `nitro-ui start` dev server.
- That the harness run exercised the module's compiled Swift/Kotlin implementation rather than something else is inferred from `add(2,3) === 5` passing; I did not inspect the binaries.
- Simlock 0.9.0 itself (could not start the daemon).

## Housekeeping notes

- Two careless commands on shared state while working: `xcrun simctl shutdown all` (before it, `simctl list devices` showed no other booted simulator, so nothing was observably shut down) and `pkill -f GradleDaemon` (could have interrupted another agent's running Gradle daemon; effect not observed).
- Leftover edits in the retained app: `App/src/App.tsx` text edited ("(E2 js change 2)"), and `node_modules/nitroverse-spike-trivial` Swift/Kotlin changed to `a + b + 0` / `a + b + 0.0` (E2 rebuild probes; semantics unchanged). `App/trivial.harness.ts` and the `nitroverse-spike-trivial` dependency stay for later experiments.
