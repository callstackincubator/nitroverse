---
name: write-module-docs
description: Use when writing or updating a module README (packages/<name>/README.md) after adding or changing its API, platforms, or native configuration.
---

# Module docs

Write for an app developer who wants to use the module, not for maintainers. Short, concrete, no implementation detail. Required sections, in this order:

1. **Title and one-line description**, install: `bun add @nitroverse/<name>`.
2. **Usage**: a minimal, copy-pasteable NitroUI example (not React Native imports).
3. **API**: every exported function/class/type with signature and one-line behavior; note errors and async behavior.
4. **Platform notes**: iOS 16+/Android minSdk 26 behavior differences, permissions prompts, simulator/emulator limitations.
5. **Expo equivalent**: the Expo package it replaces (matches `nitroverse.expoEquivalent`) and notable API differences; "None" if there is no equivalent.
6. **Native config**: what the app must declare (Info.plist keys, Android permissions, entitlements), mirroring `nitroverse.nativeConfig`. Until `nitroverse configure` (M4) exists, this is manual.

Keep README claims consistent with the manifest and the spec; `nv check` may compare them. Do not document unimplemented features.
