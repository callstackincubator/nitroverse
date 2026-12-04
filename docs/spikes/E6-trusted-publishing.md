# E6 - npm trusted publishing, new scoped packages, Blacksmith runners

## Question
Can nitroverse publish `@nitroverse/*`, `@nitroverse/sdk` and unscoped `nitroverse` from a human-triggered (workflow_dispatch) GitHub Actions workflow via npm trusted publishing (OIDC) with provenance? That covers brand-new packages, requirements, behaviour on Blacksmith runners, org-scope prerequisites and name availability.

## Environment
- Research date: 2026-12-04. Local npm 11.9.0, Node v24.14.0 (darwin).
- `npx -y npm@latest` resolved to npm 12.2.3 (needs Node ^24.15.0; ran with warnings, `trust --help` still worked).
- Nothing was published, logged in or created. Raw excerpts: `~/.cache/nitroverse-spikes/e6/LOG.md`.

## Sources & commands run
- https://docs.npmjs.com/trusted-publishers (Last edited Oct 6, 2026)
- https://docs.npmjs.com/generating-provenance-statements (Last edited May 4, 2026)
- https://docs.npmjs.com/cli/v11/commands/npm-trust and .../npm-stage (npm-stage edited Sep 29, 2026)
- https://docs.npmjs.com/creating-an-organization (edited Aug 18, 2025)
- https://github.blog/changelog/2026-05-22-staged-publishing-and-new-install-time-controls-for-npm, .../2026-09-03-multiple-trusted-publishing-configurations-for-npm (both fetched via the blog.github.com redirect)
- https://github.com/streetsidesoftware/cspell-parsers/issues/232, https://github.com/callstack/agent-device/pull/4259
- https://docs.blacksmith.sh/llms.txt (index only; no OIDC/provenance/npm page listed)
- Commands: `npm --version`; `npm view nitroverse`; `npm view @nitroverse/sdk`; `npm view @nitroverse/core`; `curl` of registry.npmjs.org for `nitroverse` and `@nitroverse%2fsdk`; `npx -y npm@latest trust --help`; `gh pr view 4259 --repo callstack/agent-device`; `gh issue view 232 --repo streetsidesoftware/cspell-parsers`.
- Note: WebFetch results are summaries by a small model; quotes below are as relayed. Re-verify load-bearing ones in a browser.

## Findings

### 1. Trusted publishing for a package that does not exist yet
- **Documented: no (CLI).** npm-trust page: "The package you're configuring must already exist on the npm registry." (https://docs.npmjs.com/cli/v11/commands/npm-trust). `npm trust` exists (npm >= 11.15.0): subcommands `github`, `gitlab`, `circleci`, `list`, `revoke`; GitHub flags `--file`, `--repo`, `--env`, `--allow-publish`, `--allow-stage-publish`, `-y`. Needs account-level 2FA, write access; bypass-2FA granular tokens not supported.
- **Web UI:** trusted-publishers page says "Navigate to your package settings on npmjs.com and find the "Trusted Publisher" section" - settings belong to an existing package. It has no "pending publisher" feature (PyPI-style); I found none in docs or changelogs (inferred from absence).
- **Community confirmation:** "npm only lets a package that exists name a trusted publisher." (cspell-parsers#232). Their bootstrap: hand-publish a prerelease (`npm publish package.tgz --tag alpha --provenance=false`) after `npm login`, then `npm trust github <pkg> --file publish.yml --repo <org/repo> --allow-publish --allow-stage-publish --yes`, then CI publishes the real version.
- **Newer alternative (documented):** npm-stage page: "Staged publishing will allow you to create a new package if it does not exist." and staging does not prompt for 2FA and can be done with any token type, approving does (paraphrase relayed by the WebFetch summary, not a verbatim quote) So a first version can be staged and then approved by a human with 2FA. Unclear (page contradictory) whether OIDC tokens can stage a *new* package; a trusted publisher cannot exist before the package does anyway. Staged publishing GA: GitHub changelog 2026-05-22 (npm 11.15.0).
- **Expiry gotcha:** "A newly created trusted publisher configuration must complete its first successful publish within 2 days." and "npm does not verify your trusted publisher configuration when you save it." So run `npm trust` close to the first OIDC publish.
- Defaults since 2026-09-03: "Every trusted publishing configuration can stage a package by default." "Direct publishing is opt-in per configuration." (changelog 2026-09-03). Trusted-publishers page: "`npm stage publish` is always allowed." Consequence: for configurations created after that date the default allows only `npm stage publish`; a plain `npm publish` from CI is allowed only if the config was created with `--allow-publish`.
- Doc conflict (raw log, E6 `LOG.md`): the npm-trust page says "one config per package", while the 2026-09-03 changelog says multiple trusted-publishing configurations per package are now supported. The page may be stale; not resolved. Plan one configuration per package and do not depend on either.

### 2. Requirements
- npm/Node: "Trusted publishing requires npm CLI version 11.5.1 or later and Node version 22.14.0 or higher." (trusted-publishers). Provenance alone: "9.5.0+" (generating-provenance-statements). Use Node 24 (ships npm >= 11.5.1).
- Permissions: "The critical requirement is the `id-token: write` permission".
- Workflow: filename only, with `.yml`/`.yaml`, in `.github/workflows/`; it is the *caller* workflow file that matters (inferred standard OIDC claim behaviour). Environment name optional ("If using GitHub environments for deployment protection").
- Provenance: "npm automatically generates and publishes provenance attestations for your package... you don't need to add the `--provenance` flag." Conditions: OIDC publish, public repository, public package. "For packages in private repositories, provenance will not be generated".
- `repository`: "your package's `repository.url` field in `package.json` must exactly match your GitHub repository." (case-sensitive per provenance page). Must be set in every package.json (monorepo: add `directory`; inferred).
- Repo public: yes for provenance (nitroverse is public, OK).

### 3. Blacksmith / third-party runners
- **Documented:** "Self-hosted runners are not currently supported but are planned for future releases." and "Trusted publishing currently supports only cloud-hosted runners."; GitHub Actions is listed as "(GitHub-hosted runners)". Provenance page: "build your package with a supported cloud CI/CD provider using a cloud-hosted runner".
- **Observed (Callstack's own repo):** agent-device PR #4259 (merged 2026-11-06): npm publish with provenance on a Blacksmith runner failed with `422: Unsupported GitHub Actions runner environment: "self-hosted". Only "github-hosted" runners are supported when publishing with provenance.` Fix: run only the `publish` job on `ubuntu-latest`, other jobs stay on Blacksmith. Caveat (PR body, read post-hoc on 2026-12-04 with `gh pr view 4259 --repo callstack/agent-device --json body`): the PR was merged without verifying the fix; the dry-run Release workflow skipped the `publish` job ("does not prove provenance"), and the PR names the post-merge nightly as the verification step, which the author had not dispatched. So the claim that `ubuntu-latest` fixes provenance there is untested; only the failure on the Blacksmith runner is observed.
- Blacksmith docs: no OIDC/provenance/npm statement found (llms.txt index only). Not documented either way by Blacksmith.
- Distinction: OIDC token minting (`id-token: write`) works on any runner, but npm's trusted-publishing exchange and Sigstore provenance both check the runner environment and reject non-GitHub-hosted. Treat both as unsupported.
- Verdict for this item: publish job must be `ubuntu-latest`.

### 4. Org scope
- "Your organization name will also be your organization scope." Free "Unlimited public packages" plan suffices (creating-an-organization). Create org `nitroverse` on npmjs.com (human, logged in). The creating user becomes owner (inferred; docs page doesn't say explicitly).
- The npm-trust page requires "write access" to the package and account-level 2FA; it does not discuss org roles (no doc text found). Owner/admin of the org is the safe choice.
- "Require two-factor authentication and disallow tokens" (recommended): "The "disallow tokens" setting only affects traditional token authentication. Your trusted publishers will continue to work normally, as they use OIDC tokens." But this blocks the token-based bootstrap, so set it *after* the first publish (inferred; or use interactive 2FA publish, which it still permits).
- First publish of a scoped package needs `--access public` (standard npm behaviour; not re-verified this session; or set `publishConfig.access: "public"`).

### 5. Name availability (2026-12-04)
- `npm view nitroverse` -> E404; `npm view @nitroverse/sdk` -> E404; `@nitroverse/core` -> E404; registry.npmjs.org returns 404 for `nitroverse` and `@nitroverse%2fsdk`.
- Whether the `@nitroverse` org/scope already exists: not determined (npmjs.com/org/nitroverse returned 403 to curl; bot block). 404 on packages does not prove the org is free. Check in a browser. Also npm's similarity/typosquat filter may reject unscoped `nitroverse` if close to an existing name (inferred, unverified).

## Verdict
Trusted publishing cannot be set up for a package that does not exist yet, so every new package needs a one-time human-run first publish (token/2FA login or `npm stage`), then `npm trust github`; and the publish job must run on GitHub-hosted `ubuntu-latest`, not Blacksmith.

## Consequences for the plan
Bootstrap per new package (once, by a human who is org owner):
1. Create npm org `nitroverse` (human); confirm `nitroverse` unscoped name still free right before.
2. Locally: `npm login` (2FA), then publish first version by hand with `--access public` (e.g. a prerelease like `0.0.1-bootstrap.0 --tag bootstrap`, so the real `0.1.0` is later published by CI with provenance - the cspell lesson: a hand-published version has no provenance). Alternative: `npm stage publish` and approve with 2FA (npm >= 11.15.0).
3. Immediately: `npm trust github <pkg> --file release.yml --repo callstackincubator/nitroverse --env npm-publish --allow-stage-publish [--allow-publish] -y` (`--allow-publish` is required if CI runs plain `npm publish`, as in the sketch below; omit it if CI runs `npm stage publish`) (needs npm >= 11.15.0, Node >= 22.14). The first successful CI publish must happen within 2 days after `npm trust` (the configuration expires otherwise), so run `npm trust` only right before the first release is ready. Prefer stage-only plus human `npm stage approve` if you want a 2FA gate on every release; otherwise `--allow-publish`. One bulk loop over all packages: sleep 2s between calls (not logged; confirmed by the round-1 reviewer against the live npm-trust page).
4. Then enable "Require two-factor authentication and disallow tokens" on each package; no long-lived NPM_TOKEN secret in the repo.
5. Every package.json: `repository` = `{"type":"git","url":"git+https://github.com/callstackincubator/nitroverse.git","directory":"packages/<name>"}`, `publishConfig.access: "public"`.

Workflow shape (`.github/workflows/release.yml`):
```yaml
on: workflow_dispatch
jobs:
  build:            # heavy work stays on Blacksmith
    runs-on: blacksmith-8vcpu-ubuntu-2404
    permissions: { contents: read }
    # build/test, upload tarballs (npm pack) as artifact
  publish:
    needs: build
    runs-on: ubuntu-latest        # GitHub-hosted: required
    environment: npm-publish      # optional; bind in npm trust with --env
    permissions: { contents: read, id-token: write }
    steps: [download artifact, actions/setup-node (node 24, registry-url), for each tarball: npm publish "$f" (or npm stage publish, see note below)]  # no --provenance flag needed, no NODE_AUTH_TOKEN
```
- Reviewer knowledge, not checked against the npm docs: `npm publish` takes a single package spec, so `./*.tgz` with several tarballs likely fails; use a loop (`for f in *.tgz; do npm publish "$f"; done`). Option (b) `npm stage publish` needs npm >= 11.15.0 (reviewer knowledge); the local Node 24.14 ships npm 11.9.0 (e6/LOG.md:2), so the workflow must install a newer npm (`npm i -g npm@latest`) before staging.
- Note on the publish step: with the 2026-09-03 defaults a trust configuration created without `--allow-publish` permits only `npm stage publish`. The sketch above publishes each tarball with `npm publish`, which therefore only works if each package was configured with `npm trust ... --allow-publish` (step 3). Choose one: (a) configure with `--allow-publish` and keep `npm publish`; or (b) configure stage-only and make the job run `npm stage publish` per tarball, with a human approving each staged version (2FA). The exact CLI spelling of the staged variant was not run (nothing in E6 was executed against the registry).
- Keep `id-token: write` only on the publish job. Ensure npm >= 11.5.1 (Node 24 default; else `npm i -g npm@latest`).
- Publishing pre-built tarballs: provenance is tied to the workflow run; building on Blacksmith and publishing elsewhere means the attestation's build provenance describes the publish job, not the build job (inferred; if strict build provenance matters, build in the publish job on `ubuntu-latest`).
- Do by hand: org creation, first publish of each of the N packages, `npm trust` per package, 2FA/token settings, approving staged versions (if stage-only). CI does everything after.
- Open items: confirm `@nitroverse` org free (browser); retest on Blacksmith only if npm announces self-hosted support.
