# AgentOS Harness runtime branch

`agentos-runtime-dev` starts at master `841f76d3c51966375ebed9b25512ebce4ac02079`
(DSH 0.2.3-alpha.3). Branding is extracted from dev `070601f0a0c3230958b0399a3616d21a17a65766`.

## Scope

- Huaqing mark, product name, browser/PWA metadata, Creator copy, fonts and theme tokens.
- Upstream sidebar and conversation brand slots own the artwork integration.
- Huaqing CSS overrides are separate from upstream token sheets. User font choices remain supported.
- Technical package names, protocols, model/provider names and upstream license notices stay unchanged.
- Dev's team login, managed gateway, account storage and old core implementations are not imported.
- Source image packaging and the AgentOS startup adapter live in `deploy/agentos-runtime`; see its README.
- The current cloud runtime still uses the earlier adapter image; no cloud services are changed by this integration.

## Updating from master

Commit branding and AgentOS runtime integration separately. Keep this as a persistent integration
branch; merge master updates rather than rebasing published history:

```bash
git fetch origin
git switch agentos-runtime-dev
git merge origin/master
```

Review slot contracts, client build environment, theme tokens, native dependencies and CLI/profile
changes on every merge. Resolve conflicts against the new upstream API, preserving the Huaqing
intent rather than choosing all of ours. Run GUI tests and replayed web tests, build the image,
and validate a disposable AgentOS instance before replacing the deployed runtime. Never bypass
plugin engine checks. Retain the previous image for rollback and check migration compatibility
before reusing an existing runtime data volume.

This structure reduces conflicts; it does not guarantee automatic compatibility with upstream
pre-release API or persisted-data changes.

## Validation of the initial branding extraction

- Full build: all 10 gates passed, including Host/Client compilation, aggregate type checks and Web build.
- Scoped regression: 171 cases passed across the related suites; the document-preview license test
  hit its 5-second limit during concurrent browser work and passed when rerun alone.
- Real web-profile page: system Chrome loaded the Huaqing name and decoded mark; light desktop
  and dark constrained-width screenshots were inspected. No cloud services were changed.
- Client localization ownership and the named README translation pair checks passed.
- Full GUI first pass had 15,132 passing cases and one skipped case. Its 14 failures were brand
  expectations/theme ownership or stale artifacts; all affected cases passed after correction/rebuild.
- Full Web replay was attempted but stopped because the required Playwright Chromium executable
  is not installed locally. System Chrome verification does not replace the full replay suite.
- Local Node is 26.5.0, below master's declared supported range. A release image must use the
  Node version required by package.json and rerun browser replay with the matching Chromium.
