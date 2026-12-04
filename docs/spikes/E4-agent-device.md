# E4 - agent-device against a NitroUI app (layer C viability)

Status: spike complete. Full raw log: `~/.cache/nitroverse-spikes/e4/LOG.md` (screenshots, `.ad` flows, dev-server and emulator logs alongside).

## Question

Can `agent-device` produce a useful interactive accessibility snapshot (`snapshot -i`) of a NitroUI app and tap an element by visible text, on iOS and Android? This decides whether "layer C" UI-flow tests (`.ad` flows run via agent-device) are viable now.

## Verdict (one line per platform)

- iOS: YES, works with the installed 0.21.41 on the unmodified starter app. Text and tab buttons appear with labels and refs, tap by `label="..."` works, `.ad` replay passes.
- Android: YES, works with some selector caveats. Tab items appear in `snapshot -i`, while `Text` nodes appear only in the plain `snapshot` (absent from `snapshot -i`); tap by label works only after disambiguating (`role="group" label="Explore"`, the plain label matches 2 nodes); `.ad` replay passes.

## Environment

| Item | Value |
|---|---|
| agent-device installed | 0.21.41 (used for everything; no fallback to npx needed) |
| agent-device npm latest | 0.21.46 (`npm view agent-device version`); NOT tested |
| Xcode | 27.2 (27B52) |
| iOS sim runtime | iOS 27.2 (`com.apple.CoreSimulator.SimRuntime.iOS-27-2`), device iPhone 17, created fresh |
| Android emulator | 36.5.11.0 (build 15261927) |
| System image | `system-images;android-35;default;arm64-v8a` (Android 15 per `ro.build.version.release`=15), pixel_8 AVD |
| App | `~/.cache/nitroverse-spikes/e1/App` (create-nitro-ui 0.3.0 + trivial module), not rebuilt/modified |
| iOS bundle id / Android package | `com.example.app` / `com.example.app` (`com.example.app.MainActivity`) |
| Bun | 1.4.4 |

Note: the built app's JS says "Edit src/App.tsx to get started (E2 js change 2)." because src was changed by an earlier experiment; I used the app as served by the dev server from that src. The dev server (not an embedded bundle) is required: the debug build first shows a native "Dev Servers" launcher (see below).

## How the app had to be launched

The debug build does not embed JS for use: launched plainly it shows a native Dev Servers launcher ("Nearby / No dev servers found"). The CLI launches with a dev-server URL, so I did the same by hand:

- Dev server: `NITRO_DEV_SERVER_URL=http://localhost:8091 bun run nitro-ui start` from `e1/App` (port is env-configured, default 8081; stdin held open with `tail -f /dev/null |` because it has a terminal UI). Log: `devserver.log`. Stopped at the end.
- iOS: `xcrun simctl launch <udid> com.example.app -NitroUIDevServerURL http://localhost:8091`
- Android: `adb -s emulator-5560 reverse tcp:8091 tcp:8091` then `am start -n com.example.app/com.example.app.MainActivity --es NitroUIDevServerURL http://localhost:8091`

Side effect: this ran the dev server inside `e1/App` (it may have touched caches under `.nitro/`; I did not edit sources).

Finding on the pre-server state: iOS `snapshot -i` of the Dev Servers launcher (native UIKit) worked too, but took 75.16s on first call (cold XCUITest runner start; "surface was still changing" warning). Later iOS snapshots took 0.3-1.2s.

## Commands run (abridged)

Logged in `LOG.md`: every `agent-device` command, the `simctl launch`/screenshot commands, the Android `adb install`/`reverse`/`am start` line, `npm view agent-device version`, and the final cleanup command. NOT in `LOG.md` (set-up steps run outside the logging wrapper; their results are only evidenced indirectly by `emulator.log` / `devserver.log` and later logged steps): `xcrun simctl create`/`boot`/`install`, `avdmanager create avd`, the `emulator -avd ...` start, the dev-server start, and the `pkill -f "tail -f /dev/null"` cleanup. The command lines below for those are as I remember issuing them, not copied from the log.

iOS (`U` = UDID, session `e4ios`):
```
xcrun simctl create nitroverse-spike-e4 com.apple.CoreSimulator.SimDeviceType.iPhone-17 com.apple.CoreSimulator.SimRuntime.iOS-27-2
xcrun simctl boot $U; xcrun simctl install $U <e1/App>/.nitro/build/Build/Products/Debug-iphonesimulator/NitroUI.app
agent-device open com.example.app --platform ios --udid $U --session e4ios --relaunch
xcrun simctl launch $U com.example.app -NitroUIDevServerURL http://localhost:8091
agent-device snapshot -i --session e4ios ; agent-device snapshot --session e4ios
agent-device press 'label="Explore"' --settle --session e4ios
agent-device find text 'Read the docs' exists --session e4ios
agent-device wait text 'Add screens in src/App.tsx.' 5000 --session e4ios
agent-device press 'label="Read the docs"' --settle --session e4ios
agent-device appstate --session e4ios ; agent-device screenshot ios-explore.png --session e4ios
agent-device replay flow-ios.ad --platform ios --udid $U --session e4flow
```
Android (`emulator-5560`, session `e4and`):
```
avdmanager create avd -n nitroverse-spike-e4 -k "system-images;android-35;default;arm64-v8a" -d pixel_8
emulator -avd nitroverse-spike-e4 -no-window -no-audio -no-snapshot -port 5560 &
adb -s emulator-5560 install .../app-debug.apk ; adb -s emulator-5560 reverse tcp:8091 tcp:8091
adb -s emulator-5560 shell am start -n com.example.app/com.example.app.MainActivity --es NitroUIDevServerURL http://localhost:8091
agent-device open com.example.app --platform android --serial emulator-5560 --session e4and
agent-device snapshot -i ; agent-device snapshot   (both --session e4and)
agent-device press 'label="Explore"' --settle           -> AMBIGUOUS_MATCH (see below)
agent-device press 'role="group" label="Explore"' --settle
agent-device find text 'Read the docs' exists ; agent-device wait text 'Add screens in src/App.tsx.' 5000
agent-device press 'label="Read the docs"' --settle ; agent-device appstate
agent-device replay flow-android.ad --platform android --serial emulator-5560 --session e4flowa
```

## Raw results

### iOS snapshots (NitroUI Home screen)
`snapshot -i` (1.15s):
```
@e1 [application] "App"
@e2 [text] "NitroUI"
@e3 [text] "Edit src/App.tsx to get started (E2 js change 2)."
@e4 [tab-bar] "Tab Bar"
@e5 [button] "Home" [selected]
@e6 [button] "Explore"
```
Plain `snapshot` (0.34s) is the same plus hierarchy and the tab icons as `[image] "home"` / `"safari"` (SF symbol names, not test ids). No testID-like identifiers shown anywhere.

### iOS tap by text
`press 'label="Explore"' --settle` (1.63s): `Tapped label="Explore" (244, 822)`, diff showed `"NitroUI"` and the subtitle replaced by `"Add screens in src/App.tsx."` and `"Read the docs"`, Explore became `[selected]`. Verified by following `snapshot -i` and `ios-explore.png`.
`find text 'Read the docs' exists` -> `Found: true` (0.45s). `wait text '...' 5000` -> success (0.30s).
`press 'label="Read the docs"'` (2.06s): tapped (201, 456) - this is a plain `Text` inside a `LiquidGlassView` with a TapGestureRecognizer; it is exposed as `[text]`, not a button, but the tap fired: Safari opened (`ios-after-docs.png` shows the "< App" back chip). CONTRADICTION: `agent-device appstate --session e4ios` right after the tap returned `Bundle: com.example.app`, `State: runningForeground` (e4/LOG.md ~202), i.e. it did not report the app as left. So on iOS the app-leaving tap was confirmed only by the screenshot, and `appstate` was unreliable here. The post-tap snapshot was near-empty, which agent-device flagged with a hint ("Settled on a nearly-empty tree").

### iOS replay flow (`flow-ios.ad`)
```
open com.example.app
wait 'label="Home"' 15000
press 'label="Explore"'
wait 'label="Add screens in src/App.tsx."' 5000
press 'label="Home"'
wait 'label="NitroUI"' 5000
close
```
Result: `Replayed 7 steps in 18.9s` (wall 22.86s), exit 0. `ios-after-flow.png` saved.

### Android snapshots
`snapshot -i` (1.25s) - note the NitroUI `Text` views "NitroUI" and the subtitle are NOT in the interactive snapshot (not actionable), only the tab items:
```
@e1 [image] "Back"   @e2 [image] "Home"   @e3 [image] "Recents"     (system nav bar)
@e4 [group] "Home" [selected]  @e5 [text] "Home" [selected]
@e6 [group] "Explore"         @e7 [text] "Explore"
```
Plain `snapshot` (0.27s, 33 nodes) does include `[text] "NitroUI"` and `[text] "Edit src/App.tsx to get started (E2 js change 2)."`, with many unlabeled `[group]` wrappers.
After switching to Explore, the interactive tree has `[group] "Read the docs"` (the glass button is clickable and its child text label is collapsed into it) and unlabeled `[group]`s.

### Android tap by text
- `press 'label="Explore"'` -> verbatim: `Error (AMBIGUOUS_MATCH): Selector matched 2 distinct actionable elements: label="Explore". Not dispatched. ... @e6~s556950 [group] "Explore"; @e7~s556950 [text] "Explore"`.
- `press 'role="group" label="Explore"' --settle` (1.77s): tapped (761, 2169); diff shows the Explore content and `[group] "Explore" [selected]`. Works.
- `find text 'Read the docs' exists` before navigating failed correctly (`find did not match any element`); after navigating -> `Found: true`. `wait text` before navigating timed out as expected (5.29s), after -> success.
- `press 'label="Read the docs"' --settle` (2.94s): `Tapped (540, 1079)`; the settle diff said `+0 -0` (the app UI is unchanged) but `appstate` -> `Foreground app: org.chromium.webview_shell` / `WebViewBrowserActivity`, and `dumpsys` confirms it is top-resumed. So the tap worked; the in-app diff alone would have misreported "nothing happened" since the effect is a different app.

### Android replay flow (`flow-android.ad`)
Same as iOS but selectors `'role="group" label="Home"'` / `'role="group" label="Explore"'`. Result: `Replayed 7 steps in 5.6s` (wall 7.07s), exit 0.

### Timings (`/usr/bin/time -p` real, s)
| Command | iOS | Android |
|---|---|---|
| open (iOS incl. daemon start + relaunch) | 9.28 | 2.00 |
| snapshot -i | 75.16 (first, launcher screen; cold runner) then 1.15 | 1.25 |
| snapshot | 1.46 then 0.34 | 0.27 |
| press --settle | 1.63 | 1.77 |
| find / wait | 0.45 / 0.30 | 0.49 / 0.39 |
| replay of 7-step flow | 22.86 | 7.07 |

## Failures hit (verbatim where relevant)

1. `replay flow-ios.ad --session e4ios` (reusing the interactive session's name): `No active session "e4ios"`. The error text itself says a replay runs against a daemon that holds its own sessions (the log shows a separate `agent-device-replay-daemon-*` temp dir). Cause NOT established: failure 2 below shows the replay run did see that `e4ios` owned the device, so "sessions are not shared" is at best a partial explanation. Treat as unexplained; what worked was giving the replay its own session name (`e4flow`) with the flow file doing its own `open`.
2. Replay (own session `e4flow`) while the interactive session `e4ios` was still open: `ios device ... is owned by session "e4ios" ...` - had to `close` the interactive session first.
3. `.ad` `open` cannot take `--launch-args`: `open accepts at most two arguments: <app|url> [url]` (tried `--launch-args=...` and spaced form). `open --launch-args` works at the CLI, just not in a script (help says scripts only carry "recorded" flags). Consequence: a flow cannot pass `-NitroUIDevServerURL` / the Android extra; the app must already be launched against the dev server (my flows use `open com.example.app` with no relaunch). I did not try the CLI `open --launch-args` form on the live device (NOT verified), nor a release/embedded-bundle build (NOT verified).
4. First `open --relaunch` on iOS without dev-server args landed in the Dev Servers launcher; 75s first snapshot there.

## What NitroUI exposes to accessibility today

Grep of `~/Projects/nitro-ui/packages` for `accessibilityIdentifier|accessibilityLabel|contentDescription|testID|isAccessibilityElement|importantForAccessibility` (swift/kt/ts/tsx/cpp/mm):

- No `accessibilityIdentifier` and no `testID` anywhere (0 hits).
- In the renderer (`nitro-ui-renderer`), the only hits are internal:
  - `Sources/NitroUIRenderer/Components/TextInput/MultilineTextInputView.swift:17` (`accessibilityLabel = newValue`), `:33` (`placeholderLabel.isAccessibilityElement = false`)
  - `Sources/NitroUIRenderer/KeyboardInsets.swift:53` (`marker.isAccessibilityElement = false`)
  - `Sources/NitroUIRenderer/SplashScreenWindow.swift:43` (`accessibilityViewIsModal = true`)
  - Renderer Android sources: 0 hits for `accessib|contentDescription`.
- `nitro-ui-navigation/android/.../PredictiveBackPreview.kt:38,52,145` (`importantForAccessibility` toggling during predictive back).
- `nitro-ui-dev` (dev menu / launcher / error sheet) sets many labels itself, e.g. `DevMenuHeaderView.swift:56` ("Close dev menu"), `Toast.swift:93`, `ErrorViewController.swift:150,251,270,314,329`, Android `DevMenu.kt:158,208`, `Launcher.kt:200,322`, `ErrorSheetView.kt:153,174,211,220`, `Toast.kt:76`, `ErrorNotification.kt:37`. These are dev-only UI, not the app's views.
- There is no public `accessibilityLabel`/`testID`-style prop on `View`/`Text` in the renderer (ViewPropSetters / StylePropSetters contain no accessibility props; grep of `nitro-ui-renderer/src`, `nitro-ui-core` for those names: 0 hits).

So the successes above rely purely on the platform's default accessibility of the underlying native views: `Text` renders as a native text view (iOS `[text]` with its string as label, Android `TextView`), the navigation tab bar is the native tab bar / Material nav, and the interactive `LiquidGlassView` is exposed as a clickable group on Android (iOS: its child text is exposed, tap by label works). Nothing is exposed that the app author can control.

## Consequences for the plan

- Layer C is viable now for smoke-level flows ("launch app, navigate tabs, assert text visible, tap a labeled thing") on both platforms, using visible text. Roughly 0.3-1.8s per step after warm-up; the iOS runner has a one-off cold start (observed 75s on the first snapshot, 9s on open).
- Text selectors are the workaround today, and they are fragile: (a) tied to copy/i18n (the subtitle string contains "E2 js change 2" here); (b) duplicates are ambiguous - Android matched both the tab group and its text (`AMBIGUOUS_MATCH`), needing `role="group"` qualifiers on Android where iOS flows used the bare `label="..."` selector (the iOS snapshot shows these as `[button]`, but no `role="button"` selector was used or tested), so flows are not portable between platforms without per-platform selectors or separate flow files; (c) plain `Text` inside a gesture-recognizer container is exposed as text (iOS) or a nameless-ish group (Android, label collapsed), so we cannot target "the button" semantically, only its text; (d) elements without text (icons, images, unlabeled groups) are unaddressable except by coordinates/refs; iOS icons surface as SF symbol names, Android icons as unlabeled.
- Accessibility identifiers / labels upstream: recommended (NOT required to start). A `testID`/`accessibilityIdentifier`+`accessibilityLabel`+role prop on `View`/`Text`/`LiquidGlassView` (iOS `accessibilityIdentifier`; Android `contentDescription`/resource-id via `viewIdentifier`/tag) would make selectors `id="..."` stable and portable, remove the Android duplicate-match issue, and make non-text elements testable. Until then, keep layer C to a small number of text-based smoke flows owned by the example/starter app.
- Practical issues for the harness: replay needs the app to be pre-launched against the dev server (launch args cannot be given in `.ad` `open`) or a release/embedded-bundle build (NOT tried); close any interactive session before `replay`; `press` on actions that leave the app (Linking.openURL) need verification beyond the settle diff: on Android `appstate` worked (`org.chromium.webview_shell`); on iOS `appstate` still reported `com.example.app runningForeground` after Safari opened, so use a screenshot there; use fixed ports via `NITRO_DEV_SERVER_URL` to avoid clashes.
- Not verified: agent-device 0.21.46; `.ad` flows via `agent-device test`; scrolling/typing; dark mode; a release build; Android `snapshot -i` for text inside non-clickable containers beyond the starter screens; behavior with the NitroUI `TextInput`.

## Cleanup

Housekeeping on shared state: the very first `agent-device open` printed `Replaced unreachable daemon (pid 6599, v0.21.41) in ~/.agent-device.` (LOG.md line 6), i.e. it replaced the daemon in the shared `~/.agent-device`, which may have dropped another agent's sessions held by that daemon (effect not observed). The later `agent-device session list` attempt failed with INVALID_ARGS (needs a session name). Own iOS sim `EF5D1692-3596-4469-8D5D-45432E35ACB7` shut down and deleted; Android emulator `emulator-5560` killed with `adb -s ... emu kill` and AVD `nitroverse-spike-e4` deleted (avdmanager: "deleted"); dev server on port 8091 stopped (no listener, no `nitro-ui start` process); agent-device sessions e4ios/e4and closed, flow sessions ended by their own `close`. The shared agent-device daemon was left running. Cleanup used a `pkill -f "tail -f /dev/null"` to stop the stdin keep-alive for the dev server (broad pattern; no other process was knowingly targeted).
