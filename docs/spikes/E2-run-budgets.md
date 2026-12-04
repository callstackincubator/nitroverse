# E2 - Run budgets

Date: 2026-12-04. Raw log: `~/.cache/nitroverse-spikes/e2/LOG.md` (the two first-ever cold builds are in `~/.cache/nitroverse-spikes/e1/LOG.md`). App under test: the E1 app at `~/.cache/nitroverse-spikes/e1/App` with the `nitroverse-spike-trivial` module.

## Question

How long do cold/warm iOS and Android builds of a NitroUI app with one external module take on this machine, what does an edit cost (JS, Swift, Kotlin), and can a built app be copied to another directory and tested there with `nitro-ui test --skip-build`?

## Environment

Same as E1 (Xcode 27.2, iOS 27.2 simulator, Bun 1.4.4, JDK 21.0.12.1, NDK 28.2.13676358/29.0.14206865 in SDK, CMake 4.3.1 on PATH, Gradle 8.13 wrapper, emulator 36.5.11.0, M3 Pro 12 cores 36 GB, macOS 26.6.1). Build commands: `nitro-ui ios --build-only` (Debug, `generic/platform=iOS Simulator`, `-derivedDataPath <app>/.nitro/build`, `CODE_SIGNING_ALLOWED=NO`) and `nitro-ui android --build-only --abi arm64-v8a` (Gradle `:app:recordDebugNitroUIApk -PnitroUIAbis=arm64-v8a`). Both run `nitro-ui prepare` first. Flags verified in `packages/nitro-ui-cli/src/cli.ts`: `--build-only`, `--skip-build` (test only), `--abi`, `--clean` (prepare only).

Machine-load caveat: another agent was building on the same machine throughout; load averages (1 min) swung from 4 to 243. All timings are therefore noisy upper-ish bounds, and cold-vs-cold differences (484 s vs 370 s, 341 s vs 206 s) are partly load, not caching. The simulator and emulator were shut down during the timed E2 builds (the first E1 builds ran with them not yet started).

## Commands run (in order)

1. First builds (E1): `bun run nitro-ui ios --build-only`, then `bun run nitro-ui android --build-only --abi arm64-v8a`.
2. iOS cold #2: `rm -rf .nitro/build` then `bun run nitro-ui ios --build-only`. (No other iOS cache cleared: the app does not use `~/Library/Developer/Xcode/DerivedData`; SwiftPM packages are local path packages under `.nitro/native`, only `.nitro/build/SourcePackages` (31 MB) is derived.)
3. iOS warm: same command twice; JS edit (`sed` on `src/App.tsx` text) then same command; Swift edit (`return a + b` -> `return a + b + 0` in `node_modules/nitroverse-spike-trivial/ios/HybridSpikeTrivial.swift`) then same command.
4. Android cold #2: `pkill -f GradleDaemon; rm -rf android/build android/app/build android/.gradle android/.kotlin .nitro/android/runtime-build .nitro/android/cxx` then `bun run nitro-ui android --build-only --abi arm64-v8a`. `~/.gradle` was warm (5.8 GB, `wrapper/dists/gradle-8.13-bin` present). Before the first Android build `~/.gradle` was 4.8 GB and had no `gradle-8.13-bin` dist, so the first Android build included downloading Gradle 8.13 and dependencies; nothing else was cleared (no `--no-build-cache`/`~/.gradle` wipe).
5. Android warm: same command; JS edit then same command; Kotlin edit (`= a + b` -> `= a + b + 0.0` in `node_modules/nitroverse-spike-trivial/android/.../HybridSpikeTrivial.kt`) then same command.
6. Copy: `rsync -a App/ ../e2-second/` then `nitro-ui test --platform ios|android --device <id> --skip-build` inside the copy; variants described below; plus a trimmed copy `e2-min`.

## Raw results

### Timings (wall seconds from `date +%s` around the command; `uptime` 1-min load at start)

| Platform | Scenario | Wall | Load at start | Notes |
| --- | --- | --- | --- | --- |
| iOS | Cold #1, pristine app (E1) | 484 | 4.5 (rose to ~155 by the end) | `** BUILD SUCCEEDED **` |
| iOS | Cold #2, `.nitro/build` removed | 370 | 38 | |
| iOS | Warm, no changes (1st) | 20 | 91 | |
| iOS | Warm, no changes (2nd) | 13 | 71 | |
| iOS | Warm, after 1-line JS change | 16 | 52 | |
| iOS | Warm, after 1-line Swift change in module | 20 | 42 | |
| Android | Cold #1, first ever (E1; Gradle 8.13 dist downloaded) | 341 | 231 | Gradle: `BUILD SUCCESSFUL in 5m 37s`, 69 executed |
| Android | Cold #2, build dirs + `.nitro/android/{cxx,runtime-build}` removed, `~/.gradle` warm | 206 | 27 | Gradle: `3m 24s`, 65 executed / 4 up-to-date |
| Android | Warm, no changes | 4 | 26 | Gradle `1s`, 2 executed |
| Android | Warm, after 1-line JS change | 3 | 26 | Gradle `2s`, 8 executed |
| Android | Warm, after 1-line Kotlin change in module | 5 | 26 | Gradle `3s`, 9 executed |

Observations behind the numbers:

- iOS "warm no change" is not free: the `Bundle JavaScript` Xcode run-script phase has "based on dependency analysis" unchecked and runs on every build (xcodebuild prints `note: Run script build phase 'Bundle JavaScript' will be run during every build ...`), plus `prepare`, `xcodebuild` planning and link. ~13-20 s floor under load.
- A Swift edit in the module cost about the same as a no-op (20 s vs 13-20 s). I did not inspect the build log to confirm which files recompiled, and for Android did not inspect the APK to confirm the Kotlin edit landed in it (Gradle reported 9 tasks executed).
- `nitro-ui test --platform ios --device <udid>` without `--skip-build` took 257 s the first time (device-specific destination after a generic-destination build, under load ~240), so for CI do not assume a `--build-only` followed by `test` is a no-op; use `--skip-build` after building with the same destination (not verified that `--build-only`'s generic destination output is identical to the device-destination one; `--skip-build` found the app in the same `Debug-iphonesimulator/NitroUI.app` path and passed).
- Android is `arm64-v8a` only here (matches the emulator). `x86_64` or multi-ABI builds were not timed.

### Sizes (`du -sh`)

| Path | Size |
| --- | --- |
| App total (`e1/App`) | 9.5 GB |
| `node_modules` | 355 MB |
| `.nitro` | 8.6 GB (`.nitro/build` 4.7 GB incl. `Build/Intermediates.noindex` 3.2 GB, `Build/Products` 209 MB; `.nitro/android` 3.8 GB: `cxx` 2.6 GB, `runtime-build` 1.2 GB) |
| `android/app/build` | 556 MB |
| `.../Debug-iphonesimulator/NitroUI.app` | 89 MB |
| `android/app/build/outputs/apk/debug/app-debug.apk` | 49 MB |
| `ios/`, `src/` | 40 KB, 20 KB |

### Copy to a second location + `--skip-build`

1. Full copy: `rsync -a App/ ../e2-second/` (everything incl. `node_modules`, `.nitro`, build dirs): 91 s, 8.8 GB.
   - iOS `nitro-ui test --platform ios --device <udid> --skip-build` in the copy: PASS (64 s wall including simulator boot). With `.nitro/build` temporarily renamed inside the copy it fails with the message below, i.e. the app is looked up through `xcodebuild -showBuildSettings -derivedDataPath <copy>/.nitro/build`, so it uses the copy's own derived-data under the copy's app root (not the original's):
     ```
     No build at /Users/szymon.chmal/.cache/nitroverse-spikes/e2-second/.nitro/build/Build/Products/Debug-iphonesimulator/NitroUI.app. Build the app first.
     error: "nitro-ui" exited with code 1
     ```
     (My first attempt to restore the renamed directory nested it as `.nitro/build/build.hidden`; I repaired it by moving it back, see log. It did not affect results.)
   - Android: the first copy run passed, but `.nitro/android/apks/debug.json` contains an absolute path, so it was installing the ORIGINAL app's APK:
     ```
     {"applicationId":"com.example.app","elements":[{"outputFile":"/Users/szymon.chmal/.cache/nitroverse-spikes/e1/App/android/app/build/outputs/apk/debug/app-debug.apk","filters":[]}]}
     ```
     After `sed -i '' 's#e1/App/android#e2-second/android#' .nitro/android/apks/debug.json` the test passed against the copy's APK.
2. Trimmed copy `e2-min` (1.5 GB, 26 s to rsync): everything except `.nitro/build/{Build/Intermediates.noindex,CompilationCache.noindex,Index.noindex,ModuleCache.noindex}`, `.nitro/android/{cxx,runtime-build}`, `android/{build,.gradle,.kotlin}`. Kept: `node_modules`, `.nitro/{native,app,codegen,...}`, `.nitro/build/{Build/Products,SourcePackages,SDKExplicitPrecompiledModules,...}` (621 MB), `android/app/build` (557 MB). iOS `--skip-build` PASS (22 s) with no change; Android `--skip-build` PASS (4 s) after the same `debug.json` path edit.
3. Not changed by me but still stale in the copies (absolute paths pointing at the original `e1/App`): `.nitro/NitroUI.xcconfig` (`NITRO_PROJECT_ROOT`, `NITRO_CLI_PATH`), `.nitro/native/*` symlinks into `e1/App/node_modules/...`, `.nitro/android/{packages.json,paths.properties,config.cmake,...}`. `--skip-build` does not call `prepare` or touch those, so the test passed anyway; any actual rebuild in the copy would need `nitro-ui prepare` first (not tested).
4. Also from the E1 fresh-checkout test: app sources + lockfile only (no `node_modules`/`.nitro`/builds) -> `bun install --frozen-lockfile` took 2 s and re-ran `prepare`, producing `node_modules`/`.nitro` but not native build outputs.

## Verdict

Works with a workaround: builds and cross-copy test runs work, but a built Android app is path-bound through the absolute APK path in `.nitro/android/apks/debug.json` (one `sed`), and iOS is path-bound to `<app root>/.nitro/build` (works from a copy as long as the products were copied there). Cold builds are 6-8 min iOS and 3.5-6 min Android on this loaded machine with one trivial module; warm rebuilds are 13-20 s iOS and 3-5 s Android.

## Consequences for the plan

- CI time budget: a cold build of both platforms plus tests is well under the 120-min job timeouts (NitroUI's own `app.yml`/`platforms.yml` use `timeout-minutes: 120`/`180`) by a wide margin for a single module; the budget risk is not the first module but accumulating third-party native deps and hosted-runner speed, which was NOT measured (this was one M3 Pro under heavy contention, no hosted CI runner).
- Build cache / fingerprint need: the dominant cost is cold native compilation of the NitroUI runtime itself (Intermediates 3.2 GB iOS, ~3.8 GB `.nitro/android`), not our module (Swift/Kotlin change = same as no-op). A fingerprint-keyed cache keyed on (nitro-ui-cli version, nitro-core version, Xcode/NDK version, module sources) of `.nitro/build` and `.nitro/android/{cxx,runtime-build}` would remove most of the cold cost, but it must be restored at the same absolute path (derived-data and CMake caches embed absolute paths; not tested across paths). The trimmed set that sufficed to run tests is `Build/Products` + `SourcePackages` + module caches (621 MB iOS) and the APK (49 MB): good candidates for an artifact handoff between a build job and a test job, with the absolute `apks/debug.json` path fixed up.
- Worktree layout: because `.nitro/` hard-codes absolute paths and is 8.6 GB per app, one long-lived checkout per agent lane (build once cold, then 13-20 s / 3-5 s warm rebuilds) is clearly cheaper than a fresh worktree per task (cold 6-8 min iOS + 3.5-6 min Android + 1.5-9 GB disk each). Moving or copying a whole app tree is possible but needs `prepare` re-run before any rebuild.
- Test runs after a build should use `--skip-build` (copy test: 4 s Android, 14-22 s iOS once the sim is booted) to avoid a second build.
- Shared machine: parallel agents inflate timings by roughly 1.5x or more in these runs; plan budgets and any timing-based assertions with that in mind.

## Not verified

- Hosted CI runner timings, Intel/x86_64 Android ABI, Release builds, multi-ABI builds.
- That Xcode "Bundle JavaScript" phase time is the main iOS warm cost (inferred from the note, not profiled).
- A true cold start with empty `~/.gradle` and empty SwiftPM/Xcode module caches other than as noted (the very first Android build did download Gradle 8.13, but I did not capture its dependency-download time separately).
- Whether the Swift/Kotlin edits actually triggered recompilation of the module (only wall times/task counts recorded).
- Rebuild in a copied tree after `prepare` (stale absolute paths in `.nitro` not exercised).
- Effect of Bun 1.4.2 vs 1.4.4 (only 1.4.4 used).
- The iOS copy test proves the copy's own `.app` path is resolved (error message when removed); because the Debug app fetches JS from the host dev server, a passing test does not by itself prove which binary ran beyond that path lookup.

## Housekeeping notes

- `xcrun simctl shutdown all` and `pkill -f GradleDaemon` were run during the Android cold-build prep and the first measurement step; both act on machine-wide state and could affect the parallel agent (no effect observed). Avoid them in future lanes; use the specific UDID / `./gradlew --stop`.
- Retained after the spike: `e1/App` (built, with the module and `trivial.harness.ts`), `e1/fresh`, `e2-second` (8.8 GB), `e2-min` (1.5 GB); delete the two copies when no longer needed. The `nitroverse-spike-ios` simulator and `nitroverse-spike-android` AVD were deleted.
