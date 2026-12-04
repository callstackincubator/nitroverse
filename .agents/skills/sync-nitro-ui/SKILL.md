---
name: sync-nitro-ui
description: Use when bumping the repo to a new NitroUI release (catalog versions, nitro-core, nitrogen, vendored nitro-ui skills). Stop-and-ask: requires explicit human approval before starting.
---

# Sync NitroUI

**Stop and ask first.** Changing the catalog is a human-approved item; get an issue plus approval, claim it as `agent/chore-<n>`.

1. Check the target release: `npm view nitro-ui-cli version` and `npm view nitro-ui-cli@<v> dependencies` (note the exact `nitro-core` / `nitrogen` versions it needs; nitro-core must equal the one resolved by nitro-ui-cli or `nitro-ui prepare` throws).
2. Update the `workspaces.catalog` in the root `package.json`: `nitro-ui-cli|core|renderer|navigation|glass|harness`, `nitro-core`, `nitrogen` (exact versions, plus react / typescript if the template changed).
3. `bun install`.
4. `bun nv codegen` and commit regenerated `nitrogen/generated/` for every module.
5. Rebuild and run `apps/host` on iOS and Android (`verify-on-device`).
6. Refresh the vendored skills: copy `packages/create-nitro-ui/template/.agents/skills/*` from the new nitro-ui tag into `.agents/skills/` unchanged, and update the version mentioned in AGENTS.md.
7. `bun run verify`. Record the previous/new versions and any API changes in the PR.

Under the hybrid SDK model the list of supported NitroUI versions is closed; adding one is a human decision.
