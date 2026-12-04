---
name: review-pr
description: Use when reviewing a pull request in this repo (as an agent reviewer or when self-reviewing before requesting human approval).
---

# Review a PR

Checklist; report findings by severity with file:line.

- **Scope**: matches the linked issue only; branch is `agent/<kind>-<n>`; Conventional Commit messages with right scope.
- **Test integrity**: no deleted/skipped/`.only` tests, no raised timeouts, no `quarantine.json` or `tools/guards/**` changes, no weakened assertions.
- **Forbidden edits**: `.github/workflows`, `.claude`, `AGENTS.md`, catalog versions, hand-edited `nitrogen/generated` need human sign-off and explicit mention.
- **Generated files**: `nitrogen/generated/` matches the spec (`bun nv codegen --check`), `apps/host/src/catalog.generated.ts` current (`bun nv catalog --check`).
- **Manifest**: `"nitroverse"` key accurate (status, kind, platforms, expoEquivalent, nativeConfig); `peerDependencies.nitro-core` is `>=1.0.0-0`; deps use `catalog:`; `Package.swift` iOS-only.
- **Native deps/permissions**: no new SPM/Gradle/third-party deps, permissions or entitlements without approval.
- **API**: public API of released modules unchanged; errors and async semantics sensible; iOS and Android behave the same or the difference is documented.
- **Docs**: README has Usage/API/Platform notes/Expo equivalent/Native config.
- **Evidence**: `.verify/summary.md` pasted and plausible (re-run `bun run verify`), device screenshots/logs present, "Not verified" honest.
- **NitroUI-is-not-RN**: no react-native imports or RN-specific assumptions.
