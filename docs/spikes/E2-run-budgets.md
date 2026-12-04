# E2 - Run budgets

Date: 2026-12-04. Raw log: `~/.cache/nitroverse-spikes/e2/LOG.md` (the two first-ever cold builds are in `~/.cache/nitroverse-spikes/e1/LOG.md`). App under test: the E1 app at `~/.cache/nitroverse-spikes/e1/App` with the `nitroverse-spike-trivial` module.

## Question

How long do cold/warm iOS and Android builds of a NitroUI app with one external module take on this machine, what does an edit cost (JS, Swift, Kotlin), and can a built app be copied to another directory and tested there with `nitro-ui test --skip-build`?

## Environment

Same as E1 (Xcode 27.2, iOS 27.2 simulator, Bun 1.4.4, JDK 21.0.12.1, NDK 28.2.13676358/29.0.14206865 in SDK, CMake 4.3.1 on PATH, Gradle 8.13 wrapper, emulator 36.5.11.0, M3 Pro 12 cores 36 GB, macOS 26.6.1). Build commands: `nitro-ui ios --build-only` (Debug, `generic/platform=iOS Simulator`, `-derivedDataPath <app>/.nitro/build`, `CODE_SIGNING_ALLOWED=NO`) and `nitro-ui android --build-only --abi arm64-v8a` (Gradle `:app:recordDebugNitroUIApk -PnitroUIAbis=arm64-v8a`). Both run `nitro-ui prepare` first. Flags verified in `packages/nitro-ui-cli/src/cli.ts`: `--build-only`, `--skip-build` (test only), `--abi`, `--clean` (prepare only).

Machine-load caveat: another agent was building on the same machine throughout; 1-min load averages logged at command starts (E1/E2 logs) swung from 4.3 to 231. All timings are therefore under unknown contention, and contention is unmeasured. Our own spikes did not contend with E2: E2 ran 12:09:55-12:28:03 (e2/LOG.md), before E3/E4 started (~12:32); only the external agent's load applies to E2. The cause of the cold-vs-cold gaps (484 s vs 370 s, 341 s vs 206 s) is unknown: contention differs between runs and cache effects are possible, but a first-time download is not shown by the log (the SwiftPM fetch of `simdutf-swift` printed `(cached)`, E1 log ~387, and happened in both cold iOS builds, since cold #2 also deleted `.nitro/build` incl. `SourcePackages`; a Gradle 8.13 download is not logged). Re-measure on an idle machine/CI. No unloaded baseline exists. The simulator and emulator were shut down during the timed E2 builds (the first E1 builds ran with them not yet started).

## Commands run (in order)

1. First builds (E1): `bun run nitro-ui ios --build-only`, then `bun run nitro-ui android --build-only --abi arm64-v8a`.
2. iOS cold #2: `rm -rf .nitro/build` then `bun run nitro-ui ios --build-only`. (No other iOS cache cleared: the app does not use `~/Library/Developer/Xcode/DerivedData`. Module/framework SwiftPM packages are local path packages under `.nitro/native`, but at least one dependency is remote: the E1 log shows `Fetching from https://github.com/margelo/simdutf-swift.git (cached)` / `Checking out 1.1.0` into `.nitro/build/SourcePackages/checkouts/simdutf-swift`, so a cold iOS build with an empty `SourcePackages` and no SwiftPM cache needs network access. The "(cached)" marker means a global SwiftPM cache was used in that first build.)
3. iOS warm: same command twice; JS edit (`sed` on `src/App.tsx` text) then same command; Swift edit (`return a + b` -> `return a + b + 0` in `node_modules/nitroverse-spike-trivial/ios/HybridSpikeTrivial.swift`) then same command.
4. Android cold #2: `pkill -f GradleDaemon; rm -rf android/build android/app/build android/.gradle android/.kotlin .nitro/android/runtime-build .nitro/android/cxx` then `bun run nitro-ui android --build-only --abi arm64-v8a`. `~/.gradle` was warm (the log shows `du -sh` = 5.8 GB and `wrapper/dists/gradle-8.13-bin` present; re-checked post-hoc on 2026-12-04 with `du -sh ~/.gradle` = 6.0 GB, `gradle-8.13-bin` still present). The claim that before the first Android build `~/.gradle` was 4.8 GB with no `gradle-8.13-bin` dist is NOT logged (no E1/E2 log line contains it) and cannot be re-verified now; the first Android build's 341 s may or may not have included downloading Gradle 8.13 and dependencies (not verified). Nothing else was cleared (no `--no-build-cache`/`~/.gradle` wipe). The log shows the emulator was killed at the start of the E2 session (`adb emu kill`, log line ~6) while later Android tests use `emulator-5554`; the emulator restart is not in the log.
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
| Android | Cold #1, first ever (E1; whether the Gradle 8.13 dist was downloaded in this run is not logged) | 341 | 231 | Gradle: `BUILD SUCCESSFUL in 5m 37s`, 69 executed |
| Android | Cold #2, build dirs + `.nitro/android/{cxx,runtime-build}` removed, `~/.gradle` warm | 206 | 27 | Gradle: `3m 24s`, 65 executed / 4 up-to-date |
| Android | Warm, no changes | 4 | 26 | Gradle `1s`, 2 executed |
| Android | Warm, after 1-line JS change | 3 | 26 | Gradle `2s`, 8 executed |
| Android | Warm, after 1-line Kotlin change in module | 5 | 26 | Gradle `3s`, 9 executed |

Observations behind the numbers:

- iOS "warm no change" is not free: the `Bundle JavaScript` Xcode run-script phase has "based on dependency analysis" unchecked and runs on every build (xcodebuild prints `note: Run script build phase 'Bundle JavaScript' will be run during every build ...`), plus `prepare`, `xcodebuild` planning and link. ~13-20 s floor under load.
- A Swift edit in the module cost about the same as a no-op (20 s vs 13-20 s). I did not inspect the build log to confirm which files recompiled, and for Android did not inspect the APK to confirm the Kotlin edit landed in it (Gradle reported 9 tasks executed).
- `nitro-ui test --platform ios --device <udid>` without `--skip-build` took 257 s the first time. The logged command also ran `xcrun simctl boot` and `bootstatus -b` before the test, so 257 s includes simulator boot, the rebuild and the test run, with 1-min load 153.53 at its start (E1 log line ~34249; 231.45 at the next logged command, ~34297).
- Likely cause of the rebuild (INFERRED, not measured): `--build-only` runs xcodebuild with `-destination "generic/platform=iOS Simulator"` (logged), which builds all simulator architectures; the E1 log has 1392 `normal x86_64` and 1445 `normal arm64` compile lines (re-counted post-hoc with `grep -c` on `e1/LOG.md`), i.e. both slices were compiled. `nitro-ui test --device <udid>` builds with `platform=iOS Simulator,id=<udid>` (`buildIOSApp`, `buildIOS.ts:28`; line 68 shows `nitro-ui ios --build-only --device <udid>` builds for the same `platform=iOS Simulator,id=<udid>`; identical in HEAD and 0.3.0). A device destination with `ONLY_ACTIVE_ARCH=YES` compiles one slice, a different build configuration, so the generic build's intermediates were probably not reusable. Consequences: (1) the generic build compiles twice the code of a device build; (2) a build-cache key must include the destination/arch (and `--abi` on Android), not only toolchain versions; (3) for CI do not assume `--build-only` followed by `test` is a no-op; build with the destination you will test with, then use `--skip-build`. Build with the test destination via `--build-only --device <udid>` (single slice; untested for timing). It is not verified that the generic-destination output equals the device-destination one; `--skip-build` found the app at the same `Debug-iphonesimulator/NitroUI.app` path and passed.
- Android is `arm64-v8a` only here (matches the emulator). `x86_64` or multi-ABI builds were not timed.

### Sizes (`du -sh`)

Sizes of `.nitro` (8.6 GB), `.nitro/build` (4.7 GB), `.nitro/android` (3.8 GB), `android/app/build` (556 MB), `node_modules` (355 MB), the APK (49 MB) and the `.app` (89 MB) are in the log (E2 log, `du -sh` at the copy step). The sub-sizes `Build/Intermediates.noindex` 3.2 GB, `Build/Products` 209 MB, `cxx` 2.6 GB, `runtime-build` 1.2 GB and `SourcePackages` 31 MB are NOT in the log (the numbers below for those are as originally recorded, unlogged). Post-hoc on 2026-12-04: `du -sh e2-min/.nitro/build/Build/Products` = 209 MB and `e2-min/.nitro/build/SourcePackages` = 31 MB (verified); `e1/App/.nitro/build/Build/Intermediates.noindex` is now 3.7 GB (the app was rebuilt by later spikes, so the 3.2 GB figure is not reproducible); `cxx`/`runtime-build` in `e1/App` were not re-measured.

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
     No build at ~/.cache/nitroverse-spikes/e2-second/.nitro/build/Build/Products/Debug-iphonesimulator/NitroUI.app. Build the app first.
     error: "nitro-ui" exited with code 1
     ```
     (My first attempt to restore the renamed directory nested it as `.nitro/build/build.hidden`; I repaired it by moving it back, see log. It did not affect results.)
   - Android: the first copy run passed, but `.nitro/android/apks/debug.json` contains an absolute path, so it was installing the ORIGINAL app's APK. The block below is reconstructed from the current file: the log only printed `debug.json` after the `sed` (showing `e2-second/android/...`); the original `e1/App/android/...` form is that content with the `sed` substitution reversed (the `sed` pattern `s#e1/App/android#e2-second/android#` in the log shows the original prefix):
     ```
     {"applicationId":"com.example.app","elements":[{"outputFile":"~/.cache/nitroverse-spikes/e1/App/android/app/build/outputs/apk/debug/app-debug.apk","filters":[]}]}
     ```
     After `sed -i '' 's#e1/App/android#e2-second/android#' .nitro/android/apks/debug.json` the test passed against the copy's APK.
2. Trimmed copy `e2-min` (1.5 GB, 26 s to rsync). Exact command from the log: `rsync -a --exclude=/.nitro/build/Build/Intermediates.noindex --exclude=/.nitro/build/CompilationCache.noindex --exclude=/.nitro/build/Index.noindex --exclude=/.nitro/build/ModuleCache.noindex --exclude=/.nitro/android/cxx --exclude=/.nitro/android/runtime-build --exclude=/android/build --exclude=/android/.gradle --exclude=/android/.kotlin e1/App/ e2-min/`. So the copy that passed contained: the app source, `ios/`, the whole `android/` project minus `build`/`.gradle`/`.kotlin`, `node_modules` (355 MB), all of `.nitro` except the four excluded iOS dirs and the two excluded Android dirs, and the full `android/app/build` (557 MB, includes the APK). The 621 MB `.nitro/build` is what is left of `.nitro/build` after those exclusions; post-hoc `du` of its parts: `Build/Products` 209 MB, `SDKExplicitPrecompiledModules` 379 MB, `SourcePackages` 31 MB, rest small. The minimal set "`Build/Products` + `SourcePackages` + APK" (about 240 MB + 49 MB) was NOT tested; in particular it is unknown whether `SDKExplicitPrecompiledModules` (379 MB) or `node_modules`/app source are needed for `--skip-build` to pass. iOS `--skip-build` PASS (22 s) with no change (the log header for this command reads `(cd .)`, so which directory it ran in is not recorded; presumably `e2-min`, not verified); Android `--skip-build` PASS (4 s) after the same `debug.json` path edit; its log header also reads `(cd .)` (e2/LOG.md ~338), so the working directory is not recorded and that the e2-min APK was the one actually running is unverified, for the same reason as iOS.
3. Not changed by me but still stale in the copies (absolute paths pointing at the original `e1/App`): `.nitro/NitroUI.xcconfig` (`NITRO_PROJECT_ROOT`, `NITRO_CLI_PATH`), `.nitro/native/*` symlinks into `e1/App/node_modules/...`, `.nitro/android/{packages.json,paths.properties,config.cmake,...}`. `--skip-build` does not call `prepare` or touch those, so the test passed anyway; any actual rebuild in the copy would need `nitro-ui prepare` first (not tested).
4. Also from the E1 fresh-checkout test: app sources + lockfile only (no `node_modules`/`.nitro`/builds) -> `bun install --frozen-lockfile` took 2 s and re-ran `prepare`, producing `node_modules`/`.nitro` but not native build outputs.

## Verdict

Tested: whole-tree (`e2-second`) and trimmed-tree (`e2-min`) copies; the assigned minimal handoff (copying only the built .app/APK into a second checkout) was NOT tested. Works with a workaround: builds and cross-copy test runs work, but a built Android app is path-bound through the absolute APK path in `.nitro/android/apks/debug.json` (one `sed`), and iOS is path-bound to `<app root>/.nitro/build` (works from a copy as long as the products were copied there). Cold builds are 6-8 min iOS and 3.5-6 min Android on this loaded machine with one trivial module; warm rebuilds are 13-20 s iOS and 3-5 s Android.

## Consequences for the plan

- CI time budget: a cold build of both platforms plus tests is well under the 120-min job timeouts (NitroUI's own `app.yml`/`platforms.yml` use `timeout-minutes: 120`/`180`) by a wide margin for a single module; the budget risk is not the first module but accumulating third-party native deps and hosted-runner speed, which was NOT measured (this was one M3 Pro under heavy contention, no hosted CI runner).
- CI cost (runner-minutes or $) is NOT settled by this spike, only the local time budget; it needs measurement on Blacksmith runners.
- Build cache / fingerprint need: the dominant cost is cold native compilation of the NitroUI runtime itself (Intermediates ~3.2-3.7 GB iOS, see the sizes caveat; 3.8 GB `.nitro/android`, logged), not our module (Swift/Kotlin change = same as no-op). A fingerprint-keyed cache keyed on (nitro-ui-cli version, nitro-core version, Xcode/NDK version, build destination/arch, Android `--abi`, module sources) of `.nitro/build` and `.nitro/android/{cxx,runtime-build}` would plausibly remove most of the cold cost (not tested), but it must be restored at the same absolute path (derived-data and CMake caches embed absolute paths; not tested across paths). The copy that actually passed `--skip-build` (`e2-min`, 1.5 GB) was: app source + `node_modules` + `.nitro` minus the excluded dirs (621 MB of `.nitro/build`) + full `android/app/build` (557 MB incl. the 49 MB APK), with the absolute `apks/debug.json` path fixed up. A smaller handoff of `Build/Products` + `SourcePackages` + the APK (about 290 MB) is a candidate but was NOT tested.
- Worktree layout: because `.nitro/` hard-codes absolute paths and is 8.6 GB per app, one long-lived checkout per agent lane (build once cold, then 13-20 s / 3-5 s warm rebuilds) is clearly cheaper than a fresh worktree per task (cold 6-8 min iOS + 3.5-6 min Android + 1.5-9 GB disk each). Moving or copying a whole app tree is possible but needs `prepare` re-run before any rebuild.
- Test runs after a build should use `--skip-build` (copy test: 4 s Android, 14-22 s iOS once the sim is booted) to avoid a second build.
- Shared machine: timings here were taken under unknown, heavy contention (another agent building; 1-min load 4 to 231) so no inflation factor can be derived (a first-time-download explanation for the cold-vs-cold gaps is not supported by the logs; the cause is unknown): there is no unloaded baseline. Treat all numbers as upper bounds; an unloaded re-measure is needed before using them as CI budgets or timing assertions.

## Not verified

- Hosted CI runner timings, Intel/x86_64 Android ABI, Release builds, multi-ABI builds.
- That Xcode "Bundle JavaScript" phase time is the main iOS warm cost (inferred from the note, not profiled).
- A true cold start with empty `~/.gradle` and empty SwiftPM/Xcode module caches other than as noted (whether the very first Android build downloaded Gradle 8.13 is not logged; its download time was not captured).
- Whether the Swift/Kotlin edits actually triggered recompilation of the module (only wall times/task counts recorded).
- Rebuild in a copied tree after `prepare` (stale absolute paths in `.nitro` not exercised).
- Effect of Bun 1.4.2 vs 1.4.4 (only 1.4.4 used).
- The iOS copy test proves the copy's own `.app` path is resolved (error message when removed); because the Debug app fetches JS from the host dev server, a passing test does not by itself prove which binary ran beyond that path lookup.

## Housekeeping notes

- `xcrun simctl shutdown all` and `pkill -f GradleDaemon` were run during the Android cold-build prep and the first measurement step; both act on machine-wide state and could affect the parallel agent (no effect observed). Avoid them in future lanes; use the specific UDID / `./gradlew --stop`.
- Retained after the spike: `e1/App` (built, with the module and `trivial.harness.ts`) and `e2-min` (1.5 GB; delete when no longer needed). `e1/fresh` and `e2-second` were deleted afterwards by the orchestrator (verified absent with `ls`, 2026-12-04). The `nitroverse-spike-ios` simulator and `nitroverse-spike-android` AVD were deleted.
