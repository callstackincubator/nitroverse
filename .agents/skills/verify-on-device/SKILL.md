---
name: verify-on-device
description: Use to build and run apps/host on an iOS simulator or Android emulator, exercise a module, and capture screenshot/log evidence for a PR. Today this is manual; M2 adds nv test/open/invoke/screenshot/logs.
---

# Verify on device

Today the harness commands are stubs (`bun nv test|open|invoke|screenshot|logs` exit 2, "not implemented (M2)"). Do this manually. M2 will replace these steps with `nv` commands returning JSON.

## iOS

1. Lease a simulator (never use one you did not lease): `npx -y simlock@0.9.0 lease --help`, then lease an iOS device and note its UDID.
2. Build and launch: `bun run --cwd apps/host ios --device <udid>` (first build is slow; `--build-only` to just build).
3. Exercise the module in the host showcase screen.
4. Screenshot: `xcrun simctl io <udid> screenshot /tmp/<module>-ios.png`. Logs: `xcrun simctl spawn <udid> log stream --predicate 'process == "NitroUI"'` (scheme/process name is NitroUI).
5. Release the lease.

## Android

1. Lease an emulator with simlock (or confirm `adb devices` shows one you leased). Needs JDK 17, Android SDK 36, NDK 29.0.14206865, CMake 3.22.1.
2. `bun run --cwd apps/host android --device <serial>`.
3. Screenshot: `adb -s <serial> exec-out screencap -p > <module>-android.png`. Logs: `adb -s <serial> logcat`.
4. Release the lease. If no emulator is available, say "Android not verified" in the PR.

## Evidence

Attach screenshots and the relevant log excerpts to the PR under "Device evidence". A crash, red screen or `nitro-core` mismatch error is a failure, not a note. For native crashes report the stack trace.
