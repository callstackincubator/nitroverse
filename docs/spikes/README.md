# M0 spike notes

The M0 spikes are short experiments run on one developer Mac on 2026-12-04 to settle open questions before the M1 foundation work. Throwaway apps lived in `~/.cache/nitroverse-spikes`; each note points to its raw `LOG.md` there. E6 is desk research only (nothing was built, published or logged in).

Shared environment (from the notes): Apple M3 Pro, 12 cores, 36 GB; macOS 26.6.1 (25G76); Xcode 27.2 (27B52) with iOS 27.2 simulator (iPhone 17); Bun 1.4.4 (isolated install); JDK 21.0.12.1; Android emulator 36.5.11.0 with `system-images;android-35;default;arm64-v8a` (pixel_8), Gradle 8.13, NDK 28.2/29.0; `create-nitro-ui` 0.3.0 and all `nitro-ui-*` 0.3.0; nitro-core/nitrogen `1.0.0-alpha.nightly.137.gd4793c40b8b8`; nitro-ui source checkout at `d1e2b86b` (full SHA `d1e2b86b08fbf925d7249ee397598be51bfc0e08` in E8); agent-device 0.21.41. Note: what ran was the installed 0.3.0 packages, while source citations in the notes were read at checkout HEAD `d1e2b86b`; a post-hoc diff shows the two differ in `nitro-ui-harness` `host/{server,runHarness}.ts` and `nitro-ui-cli` `{test,start,appConfig,bundleApp}.ts` (bundler `plugins`, `conditionNames`), and are identical for the other files cited (see E3).

## Index

| Experiment | Question | Verdict |
| --- | --- | --- |
| [E1 - external module](E1-external-module.md) | Does a tarball module with `peerDependencies: {"nitro-core": ">=1.0.0-0"}` get discovered, built and tested on iOS and Android? | Works, no workaround. `prepare` checks exact nitro-core equality, but a peerDependency module resolves to the SDK's single copy and passes; only a hard `dependencies` on another nitro-core fails (probe). Post-bump native/API drift is untested. |
| [E2 - run budgets](E2-run-budgets.md) | How long do cold/warm builds take, and can a built app be copied and tested with `--skip-build`? | Works with a workaround: cold 6-8 min iOS / 3.5-6 min Android, warm 13-20 s / 3-5 s (all under unmeasured contention); built apps are path-bound (absolute APK path in `debug.json`). Tested: whole-tree and trimmed-tree copies passed `--skip-build`; the assigned minimal handoff (copy only the built .app/APK into a second checkout) was NOT tested. |
| [E3 - monorepo discovery](E3-monorepo-discovery.md) | Does `apps/host` + `"modules": ["../../packages/*"]` discover modules, and can tests in `packages/<mod>/harness/` run? | Discovery and build work; `nitro-ui test` never sees tests outside the app root, but `startHarnessServer({files})` runs them fine (iOS only). |
| [E4 - agent-device](E4-agent-device.md) | Can agent-device snapshot a NitroUI app and tap by visible text (layer C)? | Yes on iOS and Android for smoke flows, using text selectors; Android needs `role="group"` disambiguation, and Android `snapshot -i` lists tab items but not `Text` nodes (those appear only in plain `snapshot`). |
| [E6 - trusted publishing](E6-trusted-publishing.md) | Can `@nitroverse/*`, `@nitroverse/sdk` and `nitroverse` be published via OIDC trusted publishing with provenance from `workflow_dispatch`? | Not for brand-new packages: each needs a one-time human first publish, then `npm trust`; the publish job must run on GitHub-hosted `ubuntu-latest`, not Blacksmith. |
| [E8 - permissions and config](E8-permissions-config.md) | Can modules request runtime permissions and declare Info.plist / manifest entries, or is `nitroverse configure` needed? | Permission flows work on both platforms with no NitroUI change, but modules cannot declare plist keys or manifest permissions; `configure` is required. |

## Decisions this changes in the plan

**E1**
- Confirms: `nitro-core` as a module `peerDependency` `>=1.0.0-0` is accepted by Bun with a single nitro-core copy (the one `nitro-ui-cli` pins; the app's own package.json has no nitro-core entry).
- Changes: `nitro-ui prepare` requires the module's resolved nitro-core to equal the SDK's version exactly. A peer dependency avoids this failure (same copy); a hard `dependencies` entry on another nitro-core nests a second copy and fails (probe). So modules must never hard-depend on nitro-core. The real risk after a nitro-core bump is native/generated API drift at compile time, which was not tested; keep a CI rebuild-and-test against each NitroUI release. Users must not rely on npm `latest` (`0.37.2`, does not satisfy `>=1.0.0-0`).
- Confirms: nitrogen output in `node_modules/<mod>/nitrogen/generated` is normal; published modules need not ship it (the app regenerates it), and apps keep `"postinstall": "nitro-ui prepare"`.
- New: module `nitro.json` must be `environment: "bare"` with unique namespace/moduleName/cxxLibName; none may start with `NitroUI`/`NitroModules`.
- New: `.nitro/native` symlinks and `NitroUI.xcconfig` hold absolute paths, so a built app tree is tied to its path.

**E2**
- Confirms: 120-min native build timeouts are far above a single-module cold build (the risk is accumulating third-party native deps and hosted-runner speed, not measured).
- Confirms: one long-lived checkout per agent lane is much cheaper than a fresh worktree per task (8.6 GB `.nitro` per app, cold rebuild each time).
- Changes: the native-fingerprint cache should key on nitro-ui-cli, nitro-core, Xcode/NDK versions, build destination/arch (and Android `--abi`) and module sources, and restore at the same absolute path (cross-path restore untested). The copy that passed `--skip-build` (`e2-min`, 1.5 GB) was app source + `node_modules` + `.nitro` minus four iOS dirs (incl. `Intermediates.noindex`/`ModuleCache.noindex`; 621 MB left in `.nitro/build`) and two Android dirs + full `android/app/build`, with `.nitro/android/apks/debug.json` path fixed up. A minimal `Build/Products` (209 MB) + `SourcePackages` (31 MB) + APK handoff was NOT tested. Cache keys must also include build destination/arch and Android `--abi`.
- New: run tests with `--skip-build` after building; plain `nitro-ui test` without it took 257 s on iOS (includes simulator boot and a rebuild under load). Inferred cause: `--build-only` builds `generic/platform=iOS Simulator` (both arm64 and x86_64 compiled: 1445/1392 compile lines in the E1 log), while `test` builds a single-slice device destination; build with the destination you will test with, via `--build-only --device <udid>` (single slice; untested for timing).
- New: all timings were taken under unknown heavy contention (another agent's load throughout; our own E3/E4 spikes overlapped only E3/E4, not E2, which ran 12:09:55-12:28:03); the cause of the cold-vs-cold gaps is unknown (contention unmeasured, possible cache effects; the SwiftPM fetch printed `(cached)` and a Gradle download is not logged); there is no unloaded baseline, so no inflation factor is claimed. Re-measure unloaded before setting CI budgets.

**E3**
- Confirms: `apps/host` with `"modules": ["../../packages/*"]` needs no `nv sync` linking step for discovery or build; nitrogen output lands in `packages/<mod>/nitrogen/generated` (gitignore it).
- Confirms: passing tests via `startHarnessServer({files})` works with absolute paths outside the app root; stock `nitro-ui test` cannot (root-only walk, symlinks not followed, no extra-path flag).
- Changes: `nv test` has two options. A (try first, UNTESTED): a thin wrapper over `runHarness({root: <repo root>, entry, ignored, patterns: ['^packages/'], launch})`, since its options are separate, which would reuse the printer, crash/restart handling and `RunSummary` (at HEAD `plugins` resolves from `root`, so this needs checking). B (tested): `startHarnessServer({files})` plus our own launcher/reporter (launch app with `-NitroUIDevServerURL`/`-NitroUITestRun`, speak the protocol, report, exit code). Upstreaming a `files` option remains the alternative. `nitro-ui-harness/host` is a 0.3.0 alpha-era export and has already changed at checkout HEAD (`startHarnessServer`/`runHarness` gained a required `plugins` option, `conditionNames: ['nitro-ui']`): pin the supported NitroUI version and/or hide these internals behind an SDK layer. E3 behaviour is described for 0.3.0 (what ran).
- New: with Bun's default isolated linker, tests need `host` to depend on modules via `workspace:*` (or `linker = "hoisted"`), and each `packages/<mod>` with tests needs `nitro-ui-harness` as a devDependency.
- New: the custom runner does not build; the app must already contain every module under test.

**E4**
- Confirms: layer C (agent-device `.ad` flows) is viable now for text-based smoke flows on both platforms.
- Changes: keep layer C small and owned by the example/starter app; selectors differ per platform (`role="group" label="..."` on Android vs bare `label="..."` on iOS), so flows are not portable without per-platform files.
- New: `.ad` `open` cannot pass launch args, so the app must be pre-launched against the dev server (release/embedded bundle untried); close interactive sessions before `replay`; verify app-leaving taps via `appstate` on Android only; on iOS `appstate` returned `com.example.app runningForeground` after the tap opened Safari (screenshot shows the "< App" chip), so app-leaving taps there were confirmed only by screenshot.
- New: NitroUI exposes no `testID`/`accessibilityIdentifier`; an upstream ask, recommended but not required to start.

**E6**
- Changes: human-triggered OIDC publish cannot bootstrap new packages. Each of `@nitroverse/*`, `@nitroverse/sdk` and `nitroverse` needs a one-time human first publish (or `npm stage`), then `npm trust github ...`, with the first CI publish happening within 2 days after `npm trust` (the new configuration expires otherwise). Configs created after 2026-09-03 allow only `npm stage publish` by default; plain `npm publish` in CI needs `--allow-publish` (or use staged publishing with a human approval).
- Changes: the publish job must run on `ubuntu-latest`; Blacksmith runners are rejected for provenance (observed in callstack/agent-device PR #4259, merged without verifying the `ubuntu-latest` fix; its post-merge nightly was the planned check). Build/test stay on Blacksmith.
- Confirms: OIDC trusted publishing with automatic provenance for a public repo, with `id-token: write` only on the publish job and no long-lived `NPM_TOKEN`.
- New: every package.json needs an exact `repository` URL (with `directory`) and `publishConfig.access: "public"`; create the `nitroverse` npm org by hand.

**E8**
- Confirms: `nitroverse configure` editing the user's `ios/` and `android/` projects from each module's `nativeConfig` is required (module manifests are not merged; SwiftPM targets cannot carry plist keys).
- Inference (E8 discusses waves at :7, :75 and :97, but only one location permission and only the Allow path were tested): a wave 1 location module would exercise `configure`; the one location permission tested (Allow path only) worked with no NitroUI change on both platforms, so wave 2 permission modules look unblocked for that path. POST_NOTIFICATIONS, the deny path and other permissions were not tested.
- Changes: do not ship a module `AndroidManifest.xml` as a mechanism. `configure` must be idempotent, plist-aware, never default usage-description text, and re-runnable (edits verified to survive `prepare`/`prepare --clean`; survival across rebuilds is inferred from source (`prepare` writes only `.nitro/`), logged only for the Android APK permission and not logged for iOS; but regenerated `ios/`/`android/` lose them).
- New: modules must guard against missing config: iOS requests hang silently without the plist key; Android silently auto-denies an undeclared permission. Add a `configure --check` mode for CI.
- New: Android results use `AndroidHost.activity.activityResultRegistry.register(...)` (verified). `ActivityCompat.requestPermissions` was not tested; `NitroActivity` has no `onRequestPermissionsResult` hook for modules, so it would deliver no result to them (inferred). `--test-timeout` must be raised for prompt tests.

## Not verified

- Android for all of E3; hosted CI runner timings (Blacksmith or otherwise), release builds, x86_64/multi-ABI, physical devices (E1, E2, E8).
- A workspace-linked or registry-installed external module in E1's own terms, transitive module discovery, modules with C++ or third-party native deps.
- Whether a Swift/Kotlin change in `packages/<mod>` rebuilds the host (E3); whether module edits actually recompiled in E2 (only wall time and task counts).
- Rebuilding in a copied app tree after `prepare`; restoring caches at a different absolute path (E2).
- Unloaded timings (all E2 numbers are under unmeasured contention; the cold-vs-cold gap cause is unknown); the minimal `Build/Products` + `SourcePackages` + APK handoff; whether `SDKExplicitPrecompiledModules`/`node_modules` are needed for `--skip-build` (E2). Behaviour of peer-dependency modules after a nitro-core bump, i.e. native/API drift at compile time (E1).
- agent-device 0.21.46, release/embedded-bundle launch, scrolling/typing, NitroUI `TextInput` (E4).
- E6 is documentation-based and partly inferred: whether the `@nitroverse` org and unscoped `nitroverse` name are actually free, whether OIDC can stage a new package, and the exact provenance of tarballs built on one runner and published from another.
- E8: denied-dialog outcomes, activity recreation/process death, `nitro-ui upgrade` effects, the `INFOPLIST_KEY_*` route (UNTESTED: `prepare` rewrote the xcconfig before the build; a user-owned build setting is a candidate for M1/M3), `ActivityCompat.requestPermissions`, `nitro-ui.gradle` manifest route on a device or with two modules.

## Cross-cutting issues

- Simlock 0.9.0 was unusable on this machine: the daemon refused to start because of a legacy `~/.simlock/state.json` (`DAEMON_STARTUP_FAILED`). The suggested remediation would nuke another agent's shared state, so it was not followed. Every spike used its own simulator/AVD instead, so simlock leasing is untested.
- Machine load: another agent was building throughout (logged 1-min load averages at command starts: 4.3 to 231 in E1/E2; E3 logged none). All timings are noisy, and the cause of cold-vs-cold differences is unknown (contention unmeasured, possible cache effects; re-measure on an idle machine/CI). Contention also came from our own spikes: the E3 build (12:33:03-12:40:17) overlapped E4 (E4 file mtimes 12:32:34 to 12:39:54; 12:32:18 is the first E3 command, e3/LOG.md:4). Per-run load at start for the 257 s iOS test was 153.53 (E1 log), not ~240.
- Disk: a built app is about 9.5 GB (`.nitro` 8.6 GB); a full copy was 8.8 GB, the trimmed copy 1.5 GB. Free disk in E3: one `df` reading of 26 GiB available (logged). Of the retained copies, `e1/fresh` and `e2-second` were deleted afterwards by the orchestrator; only `e2-min` (1.5 GB) remains and should be deleted when no longer needed.
- Shared-state hygiene: `xcrun simctl shutdown all` and `pkill -f GradleDaemon` were run in E1/E2, and a broad `pkill` in E4; no effect was observed, but lanes should use specific UDIDs and `./gradlew --stop`.
- Path-bound builds: `.nitro/` holds absolute paths (E1, E2, E3), which affects worktree layout, caching and artifact handoff.
- Alpha-era dependencies: nitro-core is an exact-pinned nightly and `nitro-ui-harness/host` is a 0.3.0 export that already differs at checkout HEAD, so upstream API drift is a standing risk.
- Shared-state side effect in E4: the first `agent-device open` replaced the daemon in the shared `~/.agent-device` ("Replaced unreachable daemon pid 6599").
- Provenance of claims: setup steps (E4), some sizes (E2 sub-sizes), E1/E3 environment details and a few persistence checks (E8) are marked "not logged" in the notes; items re-checked post-hoc on 2026-12-04 are marked as such.
- The retained `e1/App` carries leftover edits from later spikes (E2 source changes, E8 `location.harness.ts` and module dependency).
