---
name: handoff
description: Use when you must stop before the work is done (out of time, blocked, needs a human) so another agent or person can continue from your branch.
---

# Handoff

1. Make the tree coherent: don't leave generated files stale. Run `bun nv codegen` if specs changed.
2. Commit a WIP commit on your `agent/<kind>-<n>` branch (`chore(<scope>): wip - <what>`), and push it. Never force-push; never delete tests to get green.
3. Run `bun run verify` and keep `.verify/summary.md` (it records what currently fails).
4. Post a status note on the PR (or the issue if no PR): **Done** / **Next** (ordered, concrete) / **Blocked** (what and who must decide) / **How to resume** (branch, commands, device needed) plus the verify summary.
5. Keep the claim honest: if nobody will continue soon, say so on the issue so it can be re-labelled `module:ready`.
