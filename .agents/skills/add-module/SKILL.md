---
name: add-module
description: Use when creating a new @nitroverse module (packages/<name>) or adding a feature to one. Covers scaffold, spec, codegen, native implementation, manifest, host wiring and verification.
---

# Add a module

Precondition: you hold the claim for the issue (see AGENTS.md). Read the `nitro-ui-native-code` skill first for Nitro/NitroUI native patterns. NitroUI is not React Native.

1. **Scaffold**: `bun nv create-module <name>` (kebab-case, becomes `@nitroverse/<name>`; add `--kind view` for a UI view; the view classes are named `<Name>View`, and a trailing `-view` in the name is dropped, so `map-view` gives `MapView`, not `MapViewView`). Names are unique once dashes are removed and case is ignored (`zz-review` and `zzreview` collide: `nv check` reports `namespace-collision`). If install or codegen fails, `create-module` removes the new package and restores the host `package.json`, `bun.lock` and the catalog. It adds `"@nitroverse/<name>": "workspace:*"` to `apps/host/package.json`, runs `bun install`, codegen and the catalog for you.
2. **Spec**: write the API in `packages/<name>/src/specs/*.nitro.ts` (Nitro `HybridObject` classes with `@iOS`/`@Android` annotations, `export * from '#nitro/<X>'` pattern). Keep the API small, async where it touches I/O, and close to the Expo equivalent unless there is a reason not to. Export from `src/index.ts`.
3. **Codegen**: `bun nv codegen`. Commit `nitrogen/generated/` (never edit by hand). `bun nv codegen --check` must be clean.
4. **Implement**: Swift in `ios/`, Kotlin in `android/src/main/java/com/margelo/nitro/<ns>/`. iOS minimum is 16; `Package.swift` has no `.macOS`. Adding SPM/Gradle/third-party dependencies, permissions or entitlements is a stop-and-ask item.
5. **Manifest**: set the top-level `description` in `package.json` (the manifest schema is strict, so it does not belong inside `"nitroverse"`), and fill the `"nitroverse"` key: `status`, `kind` (`api` | `view`), `platforms`, `expoEquivalent` (e.g. `expo-clipboard`, or `null`), and `nativeConfig` if any permission/Info.plist/Manifest entry is needed (see `configure-native`). Then `bun nv check` and `bun nv catalog` (commit `apps/host/src/catalog.generated.ts`).
6. **Host**: native linking comes from the `modules` glob in `apps/host/app.json`; JS imports need the `workspace:*` dependency that `create-module` added (`nv check` fails with `host-dependency-missing` otherwise). Add a showcase screen in `apps/host/src` and apply required Info.plist / Android permissions manually (see `configure-native`).
7. **Tests**: add in-app API tests (`*.harness.ts`) next to the module when the M2 harness exists; until then keep pure-TS unit tests in `packages/<name>/test/*.test.ts`; `bun run verify` (and CI) run them via `bun test tools packages`, which also passes while `packages/` has no tests. Never skip or delete tests.
8. **Docs**: README per `write-module-docs`.
9. **Verify**: `bun run verify`, then run on a simulator per `verify-on-device`. Open the PR with the template.
