Closes #

## What

<!-- One or two sentences: what changed. -->

## Why

<!-- The problem or issue goal. -->

## How verified

<!-- Run `bun run verify`, then paste the contents of `.verify/summary.md` below (it is a markdown table, paste it as is, not in a code block). Do not hand-write it. -->

(paste the `.verify/summary.md` table here)

## Device evidence

<!-- Screenshots / log excerpts from apps/host on iOS (and Android). Say which device and OS. -->

## Not verified

<!-- Anything you could not run or check (e.g. "Android: no emulator available"). Write "Nothing" only if true. -->

## Follow-ups

<!-- Known gaps, next issues. -->

## Checklist

- [ ] `bun run verify` passes and `.verify/report.json` is fresh
- [ ] `bun nv check` and `bun nv codegen --check` pass
- [ ] Runs in `apps/host` on iOS simulator (and Android when available), evidence above
- [ ] Module README updated (Usage, API, Platform notes, Expo equivalent, Native config)
- [ ] `nitroverse` manifest accurate; catalog regenerated
- [ ] No tests deleted, skipped or weakened; no timeouts raised
- [ ] No stop-and-ask items touched (workflows, catalog versions, native deps, permissions, publishing), or approval linked
