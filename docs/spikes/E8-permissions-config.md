# E8 - Runtime permissions and native config (Info.plist / AndroidManifest)

Date: 2026-12-04. Raw log: `~/.cache/nitroverse-spikes/e8/LOG.md` (plus `ios-run1.log`, `ios-run2.log`, `and-run1.log`, `and-run2.log`, `ios-prompt.png`, `and-prompt.png`, `manifest.diff`, `plist.diff` in the same dir).

## Question

Wave 2 modules need (a) Android runtime permissions requested from NitroUI's current Activity and the result delivered back, and (b) Info.plist usage-description keys (iOS) and `<uses-permission>` entries (Android). What must the app contain, can a module declare these itself, or must a `nitroverse configure` step edit the user's `ios/` and `android/` projects? Is anything blocked upstream in NitroUI?

## Environment

Same as E1/E4: Apple M3 Pro, macOS 26.6.1, Xcode 27.2, iOS 27.2 sim (own device `nitroverse-spike-e8`, iPhone 17), Android emulator 36.5.11.0 with AVD `nitroverse-spike-e8` (pixel_8, android-35 default arm64-v8a, port 5562), Bun 1.4.4, JDK 21, create-nitro-ui/nitro-ui-* 0.3.0, nitro-core `1.0.0-alpha.nightly.137.gd4793c40b8b8`, agent-device 0.21.41, app `~/.cache/nitroverse-spikes/e1/App`. NitroUI source checkout `~/Projects/nitro-ui` HEAD `d1e2b86b08fbf925d7249ee397598be51bfc0e08`. Machine load was high (other agent building).

## Commands run (abridged; `LOG.md` mostly contains command outputs)

Reconstructed, NOT logged as commands: `simctl create`, `avdmanager create avd`, the emulator launch flags (incl. `-no-metrics`), PlistBuddy edits, `sed` edits, `aapt` invocations for some checks, `agent-device alert` calls, and the plain `prepare`/iOS rebuild. The steps below are my reconstruction of those.

1. Backed up `App/ios/NitroUI/Info.plist`, `App/android/app/src/main/AndroidManifest.xml`, `project.pbxproj`, gradle files to `e8/backup/`.
2. Created devices: `xcrun simctl create nitroverse-spike-e8 ... iPhone-17 ... iOS-27-2`; `avdmanager create avd -n nitroverse-spike-e8 -k "system-images;android-35;default;arm64-v8a" -d pixel_8`; `emulator -avd nitroverse-spike-e8 -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect -no-metrics -port 5562`.
3. Wrote `e8/mod-location` (copy of mod-trivial): spec `getPermissionStatus(): string`, `requestPermission(): Promise<string>`; Swift (CLLocationManager `requestWhenInUseAuthorization` + `locationManagerDidChangeAuthorization`); Kotlin (`AndroidHost.activity.activityResultRegistry.register(key, ActivityResultContracts.RequestPermission(), cb)` with no LifecycleOwner, `launcher.launch(ACCESS_COARSE_LOCATION)`). The assignment asked for `ActivityCompat.requestPermissions` via `AndroidHost.activity`; that route was NOT tested (see "Android: `ActivityCompat` not tested" below); module `android/src/main/AndroidManifest.xml` with `<uses-permission ACCESS_COARSE_LOCATION>`. `bun pm pack`, `bun add <tgz>` in App (its postinstall `nitro-ui prepare` ran).
4. Harness `App/location.harness.ts` (status + `requestPermission()` raced against a timeout; console.log output is shown by the harness). Runs: `bun run nitro-ui test --platform ios --device <udid> --test-timeout N location.harness.ts` and `--platform android --device emulator-5562`. (`--test-timeout` default is 5 s, so prompt tests need it raised.)
5. Edits to user files: `PlistBuddy -c 'Add :NSLocationWhenInUseUsageDescription string ...' ios/NitroUI/Info.plist`; `sed` added `<uses-permission ACCESS_COARSE_LOCATION>` to `android/app/src/main/AndroidManifest.xml`. Then `nitro-ui prepare --clean`, rebuild, `aapt dump permissions`.
6. Prompt verification with `agent-device alert wait/get/accept --platform ios --udid ...` / `--platform android --serial emulator-5562`, and `snapshot -i` on Android. No `simctl privacy grant` / `pm grant` was used: every "granted" below came from tapping the real system dialog.
7. Extra experiments: a module-shipped `android/nitro-ui.gradle` injecting the module manifest; an `INFOPLIST_KEY_*` line in `.nitro/NitroUI.xcconfig`.

One build error on the way (module code, not NitroUI): `error: static member 'pending' cannot be used on protocol metatype '(any Promise<String>).Type'` for `Promise<String>.pending()`. Fix: `let promise: any Promise<String> = .pending()` (pattern from `nitro-networking/.../HybridResponse.swift:120`).

## Raw results

### iOS without the Info.plist key (run 1)
```
 PASS  location.harness.ts (15.1 s)
    log INITIAL_STATUS=notDetermined
    log REQUEST_RESULT=TIMEOUT          # promise never settled within 15 s
    log STATUS_AFTER=notDetermined
```
Simulator log (`simctl spawn <udid> log show`; lines as in `e8/ios-run1-oslog.txt`; an earlier version of this note also quoted an "is creating a CLLocationManager, but does not have any NSLocation*UsageDescription keys" line, which is NOT in any evidence file and was removed):
```
(Foundation) [SpikeLocation] calling requestWhenInUseAuthorization (status=notDetermined)
(CoreLocation) This app has attempted to access privacy-sensitive data without a usage description. The app's Info.plist must contain an "NSLocationWhenInUseUsageDescription" key with a string value explaining to the user how the app uses this data
(Foundation) [SpikeLocation] didChangeAuthorization: notDetermined
```
So: no prompt, no crash, promise hangs unless the module times out (note: the delegate fires once with `notDetermined`). A module can detect this itself: `Bundle.main.object(forInfoDictionaryKey: "NSLocationWhenInUseUsageDescription") == nil` and reject with a clear error (not implemented here).

### iOS with the key in the user's Info.plist (run 2, app uninstalled first)
Diff vs backup: `+ <key>NSLocationWhenInUseUsageDescription</key><string>Spike E8 location test</string>`. Built `.app` Info.plist contains it. `agent-device alert wait` returned `Allow "App" to use your location?` (real system prompt; screenshot `ios-prompt.png`), `alert accept` tapped it:
```
 PASS  location.harness.ts (31.9 s)
    log INITIAL_STATUS=notDetermined
    log REQUEST_RESULT=authorizedWhenInUse
    log STATUS_AFTER=authorizedWhenInUse
```

### Android: module manifest only (run 1)
Build OK (Kotlin using `AndroidHost.activity.activityResultRegistry` compiles; androidx.activity comes transitively through the runtime's `api(appcompat)`). `aapt dump permissions app-debug.apk`:
```
uses-permission: name='android.permission.INTERNET'
uses-permission: name='android.permission.CHANGE_WIFI_MULTICAST_STATE'
uses-permission: name='android.permission.ACCESS_NETWORK_STATE'
uses-permission: name='com.example.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'
```
`ACCESS_COARSE_LOCATION` is NOT there: the module's `AndroidManifest.xml` is ignored. Harness: `REQUEST_RESULT=denied` after 199 ms, `STATUS_AFTER=notGranted`; logcat: `launching RequestPermission` then `RequestPermission result granted=false` (the registry callback does fire; an undeclared permission is denied silently without a dialog).

### Android: permission added to the user's manifest (run 2, app uninstalled first)
`manifest.diff`: `+ <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />`. `aapt` now lists it. `agent-device snapshot -i` showed `com.android.permissioncontroller` with `"Allow App to access this device's approximate location?"` and buttons `WHILE USING THE APP / ONLY THIS TIME / DON'T ALLOW`; `alert accept` pressed it:
```
 PASS  location.harness.ts (6.47 s)
    log INITIAL_STATUS=notGranted
    log REQUEST_RESULT=granted
    log STATUS_AFTER=granted
```
So the `ActivityResultRegistry` route works with no `onRequestPermissionsResult` override and no change to `MainActivity` (which is just `class MainActivity : NitroActivity()`).

### Android: `ActivityCompat` not tested

`ActivityCompat.requestPermissions(AndroidHost.activity, ...)` was not tried. Inferred from source (no run): its result is delivered to the Activity's `onRequestPermissionsResult`, and `NitroActivity` (`nitro-ui-runtime/android/src/main/java/com/margelo/nitroui/runtime/NitroActivity.kt:19`, `open class NitroActivity : AppCompatActivity()`) overrides only `onCreate/onDestroy/onTrimMemory/onLowMemory` and exposes no `onRequestPermissionsResult` hook to modules (grep of `packages` for `onRequestPermissionsResult` re-run post-hoc on 2026-12-04: no hits), so a module would have no way to receive the result. Wave-2 modules must therefore use `ActivityResultRegistry` (as verified here) unless upstream adds a hook.

### Persistence of user edits
After the edits: `nitro-ui prepare`, then `nitro-ui prepare --clean`. The diffs vs backup (`manifest.diff`/`plist.diff`) and the `project.pbxproj` md5 (`24656b9a...`) were taken after `prepare --clean`, BEFORE the Android build, and are unchanged (only my two additions). The Android build that followed (`BUILD SUCCESSFUL in 2m 19s`, 27 executed / 42 up-to-date, not a full rebuild) is followed in the log by an `aapt` line showing the permission in the APK. No iOS rebuild is logged. So: edits verified to survive `prepare`/`prepare --clean`; survival across rebuilds is inferred from source (`prepare` writes only `.nitro/`), verified for the APK permission only, and NOT logged for iOS. NOT logged: "`ios/nitro-ui.json` and `android/nitro-ui.json` unchanged" and "built iOS plist still has the key" (the iOS rebuild's plist inspection is not in `LOG.md`); treat both as unverified. The second, longer `aapt` listing that appears under this header in `LOG.md` (INTERNET, ACCESS_COARSE_LOCATION, ACCESS_NETWORK_STATE, no CHANGE_WIFI_MULTICAST_STATE) belongs to the later `nitro-ui.gradle` experiment (`and-build3.log`), not to the persistence check. (I diffed `build.gradle.kts`/`settings.gradle.kts` only via the source reading below; my diff command for them used a wrong backup path, so they are NOT diff-verified.)

### Extra: module-shipped manifest via `android/nitro-ui.gradle` (works, but destructive)
`runtime/build.gradle.kts` applies each module's `android/nitro-ui.gradle` or `android/build.gradle` into the `:runtime` library project (`nitro-ui-runtime/android/build.gradle.kts`, "for (directory in moduleDirectories) ... apply(from = script)"). With user manifest reverted and a Groovy script setting `android.sourceSets.debug/release.manifest.srcFile <module manifest>`, `aapt` showed `ACCESS_COARSE_LOCATION` (so a module-side route exists). But `manifest.srcFile` is a single file per source set: it REPLACED the runtime's own `src/debug/AndroidManifest.xml`, and `CHANGE_WIFI_MULTICAST_STATE` (which the dev launcher needs) disappeared from the APK; two modules would also collide. I did not run it on a device. Verdict: not a usable mechanism as is; reverted.

### Extra: xcconfig `INFOPLIST_KEY_*`
`ios/NitroUI.xcodeproj` sets `GENERATE_INFOPLIST_FILE = YES` and `baseConfigurationReference` = `.nitro/NitroUI.xcconfig` (pbxproj lines 178-215), so Xcode would merge `INFOPLIST_KEY_*` settings. I appended `INFOPLIST_KEY_NSLocationWhenInUseUsageDescription = ...` to the xcconfig and built with `nitro-ui ios --build-only`, but the built Info.plist did not show the key. This attempt is INVALID, not inconclusive: line 1 of `e8/ios-build-xcconfig.log` is `Prepared App: resolved framework sources and 3 app modules.`, i.e. `nitro-ui ios --build-only` ran `prepare` first, and `prepare` rewrites `.nitro/NitroUI.xcconfig` from scratch (`prepare.ts:37-44`, `writeChanged(configurationPath, ...)` with only `NITRO_PROJECT_ROOT`/`NITRO_CLI_PATH`/`NITRO_BUN_BINARY`), so my line was deleted before xcodebuild ran (the xcconfig afterwards contains only those three lines, logged). The route is UNTESTED. It does show the file is CLI-owned and not a place for hand edits. Candidate for `configure` to test in M1/M3: set `INFOPLIST_KEY_*` in a user-owned build setting (e.g. a user-owned xcconfig referenced from the project, or the target's build settings in `project.pbxproj`) that `prepare` does not rewrite.

## Source findings (`~/Projects/nitro-ui`, SHA above; paths under `packages/`)

- Activity API: `nitro-ui-renderer/android/src/main/java/com/margelo/nitro/renderer/AndroidHost.kt:15,20-21`: `object AndroidHost { val activity: FragmentActivity }` (throws "The NitroUI Activity is detached." when none), `context` (:29-30, wraps the Activity; the kotlin skill doc recommends `.applicationContext`), `register(ActivityAttachment)` (:42) with `onActivityAttached/Detached` (:9-13). `FragmentActivity` is a `ComponentActivity`, hence `activityResultRegistry` is available.
- The host Activity is `NitroActivity : AppCompatActivity()` (`nitro-ui-runtime/android/.../NitroActivity.kt:19`); it overrides `onCreate/onDestroy/onTrimMemory/onLowMemory` only. No `onRequestPermissionsResult`, `onActivityResult`, `onNewIntent`, `onResume`-style hook is exposed to modules (grep for `onRequestPermissionsResult|ActivityResult` in `packages` finds nothing). The only lifecycle hook is `NitroActivityInitializer.onCreate(activity)` (`NitroActivityInitializer.kt:3-6`, registered via `package.json` `nitroUI.android.activityInitializer`, generated into `.nitro/android/kotlin/NitroUIActivityInitializers.kt` by `prepareAndroid.ts:37-63`; used by nitro-mmkv `StorageModule.kt:8`). That is enough for modules that need a one-time `onCreate` (and could be used to register a long-lived registry launcher before STARTED); not needed for our spike.
- Android module wiring: modules' Kotlin sources are compiled into the `:runtime` library project via `srcDir(module/android/src/main/java)` and `nitrogen/generated/android/kotlin` (`nitro-ui-runtime/android/build.gradle.kts`, `sourceSets["main"].java.apply {...}`). The module's `AndroidManifest.xml` is never referenced; the runtime library's own manifest (`nitro-ui-runtime/android/src/main/AndroidManifest.xml`, INTERNET only; `src/debug/AndroidManifest.xml`, CHANGE_WIFI_MULTICAST_STATE) is what merges into the app. Confirmed empirically above.
- iOS module wiring: `prepare.ts:22-45` symlinks module dirs into `.nitro/native/app-<name>` (`nativeModules.ts:173-201` `linkIOSModules/linkSwiftPackage`), `writeAppPackage` builds `.nitro/app/Package.swift` depending on them (observed: lists `app-spikelocation`). SwiftPM library targets have no Info.plist concept, so the module cannot ship plist keys; the app target's plist is `INFOPLIST_FILE = NitroUI/Info.plist` (pbxproj:185,215).
- Ownership of `ios/` and `android/`: `initializeIOS.ts:16-39` and `initializeAndroid.ts:18-52` copy the template ONCE (`cp ... force:false, errorOnExist`; throw "Native projects are initialized only once." if the dir exists) and substitute placeholders (bundle id, display name, package). `prepare.ts` never writes under `ios/` or `android/` (it writes `.nitro/**` via `writeChanged`, `files.ts:18`); `prepareAndroid.ts` writes only `<root>/.nitro/android/*`. Upgrades are guided by `ios/nitro-ui.json` / `android/nitro-ui.json` baselines and `nitro-ui upgrade` (`upgrade.ts:36-61`, "pending" migrations are only reported by prepare, `prepare.ts:61`). `create-nitro-ui`'s `.gitignore` does not ignore `ios/` or `android/` (only `.nitro/`, `android/.gradle`, build dirs, ...), i.e. they are committed user-owned projects.
- No NitroUI mechanism exists for module-declared permissions/plist keys: the only places that mention `UsageDescription`/`uses-permission` are the templates themselves (`nitro-ui-cli/ios/NitroUI/Info.plist`, `android/project/.../AndroidManifest.xml`, runtime manifests, `apps/example`). The shipped module-authoring skill only says to keep "Info.plist/manifest key validation" in helper files (`packages/nitro-ui-cli/skills/build-nitro-modules/SKILL.md:102-104`), i.e. upstream expects modules to validate and the app to hold the keys.

## Verdict

NOT blocked on upstream for the permission flows themselves: both platforms work end to end (real prompts, results delivered to JS) with no NitroUI change, provided the app's own `ios/` and `android/` projects contain the Info.plist keys and `<uses-permission>` entries. Modules cannot declare either themselves today (Android module manifests are not merged; iOS has no merging), so a `nitroverse configure` step that edits the user's files is required; an upstream manifest-merge/native-config feature would be nice-to-have only.

## Consequences for the plan

- `nitroverse configure` (idempotent, edits user-owned files that survive `prepare` and rebuilds; verified for the Info.plist and AndroidManifest diffs and the APK permission, not logged for the `nitro-ui.json` baselines or the rebuilt iOS plist):
  - iOS: add keys to `ios/NitroUI/Info.plist` (the path is fixed by the template; read it from `INFOPLIST_FILE` in `ios/NitroUI.xcodeproj/project.pbxproj` rather than hardcoding), e.g. `NSLocationWhenInUseUsageDescription`. Never add a default string silently: app developers must supply user-facing text (prompt config/CLI option, placeholder only with a loud warning).
  - Android: add `<uses-permission>` to `android/app/src/main/AndroidManifest.xml`. This IS required, because the module manifest is not merged. Do not rely on a module `AndroidManifest.xml` (the nitroverse module template should not ship one, or if it does it is documentation only).
  - Both files are plain XML/plist (the template's plist is tab-indented, XML plist; use a plist-aware editor, not regex); keep edits additive and re-runnable; print a diff.
  - Run it as a post-`bun add` step and as a check mode (`nitroverse configure --check`/doctor) in CI, since a fresh `bun install` does not re-apply it (prepare does not touch these files).
- Module `nativeConfig` declaration (in the module's package.json, e.g. `nitroverse.nativeConfig`): `{ "ios": { "infoPlist": { "NSLocationWhenInUseUsageDescription": { "required": true, "description": "why we ask" } } }, "android": { "permissions": ["android.permission.ACCESS_COARSE_LOCATION"] } }`. Keys are required-by-user text for iOS (no default value), plain names for Android. Optional/feature-dependent keys (`NSLocationAlwaysAndWhenInUseUsageDescription`, Android 12+ `ACCESS_FINE_LOCATION` vs `COARSE`) should be declared per feature.
- Module runtime guards: iOS modules should check the plist key and reject with a descriptive error (otherwise the promise hangs silently, see run 1); Android modules can detect the undeclared case with `PackageManager.getPackageInfo(pkg, GET_PERMISSIONS).requestedPermissions` (not implemented here; NOT verified) because an undeclared permission is silently auto-denied in ~200 ms.
- Android result delivery: use `AndroidHost.activity.activityResultRegistry.register(key, contract, callback)` (verified). Do not plan on `ActivityCompat.requestPermissions`: it was not tested, and `NitroActivity` exposes no `onRequestPermissionsResult` hook to modules, so no result would reach them (inferred, `NitroActivity.kt:19`). Always unregister the launcher in the callback (done). Not verified: Activity recreation / process death while the dialog is up (registry callbacks are lost on recreate unless re-registered, e.g. in a `NitroActivityInitializer.onCreate`), rotation, request while backgrounded, "Don't ask again" flows, Android 13+ `POST_NOTIFICATIONS`, multi-permission contracts.
- Upstream asks (low urgency): (1) merge each module's `android/src/main/AndroidManifest.xml` into the app (e.g. `prepareAndroid` generating a combined manifest or one tiny library per module; the `nitro-ui.gradle` route is a single-file-per-source-set override and clobbers the runtime debug manifest); (2) an optional `nitroUI.ios.infoPlist` / `nitroUI.android.permissions` declaration that `nitro-ui prepare` validates against `ios/NitroUI/Info.plist` and the app manifest and warns about (the plist key is the one failure that is silent at runtime); (3) a documented activity result/permission hook on `AndroidHost`/`NitroActivityInitializer` so modules need not poke the registry themselves.
- A `create-nitro-ui` template caveat: app developers who regenerate `ios/` or `android/` by deleting them lose these edits (initialize-once copy), so `configure` must be re-runnable.

## Not verified

- Release builds, physical devices, `nitro-ui ios/android` install-and-run path (only `test` and `--build-only`), x86_64.
- `simctl privacy`/`pm grant` shortcuts (not used on purpose); "denied" iOS/Android dialog outcomes (only Allow was tapped; Android "denied" seen only via the undeclared-permission path).
- The `INFOPLIST_KEY_*` route: UNTESTED (the attempt was invalidated because `prepare` rewrote `.nitro/NitroUI.xcconfig`; a user-owned build setting/xcconfig is a candidate for M1/M3).
- `ActivityCompat.requestPermissions` via `AndroidHost.activity` (only `activityResultRegistry` was tested).
- Persistence of `ios/nitro-ui.json`/`android/nitro-ui.json` and of the key in the rebuilt iOS plist (claimed but not logged).
- `nitro-ui.gradle` manifest route on a device and with two modules.
- `build.gradle.kts`/`settings.gradle.kts` of the app were not diffed after rebuilds (command error), only read; they are not written by any CLI code path I found.
- Behaviour after `nitro-ui upgrade` runs (migrations may touch user files; not exercised).
- Activity recreation, process death, backgrounding during the dialog.

## Cleanup

Deleted simulator `nitroverse-spike-e8` (shutdown + delete) and AVD `nitroverse-spike-e8` (emulator killed by serial `emulator-5562`); verified neither is listed. No `shutdown all`, no `adb kill-server`, no pkill. Gradle daemon left running (shared with another agent's builds). App state: `ios/NitroUI/Info.plist` and `android/.../AndroidManifest.xml` reverted to the backed-up originals (md5 match); `location.harness.ts` and the `nitroverse-spike-location` dependency remain in e1/App.
