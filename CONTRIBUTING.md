# Contributing

Thanks for helping. Bug reports, fixes, docs and new storage adapters are all
welcome.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on
  the shape before you write it.
- Security problems: don't open a public issue. Use the repository's
  [private vulnerability report](https://github.com/watispro1/MythicalPluginMk3/security/advisories/new).

## Setup

```bash
git clone https://github.com/watispro1/MythicalPluginMk3.git
cd MythicalPluginMk3
npm ci
npm run typecheck && npm run lint && npm test && npm run build
```

Node 22 or newer.

## Pull requests

- Branch from `main` and open a pull request against it. Drafts are fine.
- Sign off every commit (`git commit -s`), which says you wrote the change or
  have the right to submit it under the MIT licence
  ([Developer Certificate of Origin](https://developercertificate.org)).
- CI runs typecheck, lint, tests, a build and a check that `dist/` matches
  `src/`. All of it has to pass.
- **Commit `dist/`.** The npm package is built from it, and forks still
  install straight from git and get the compiled `dist/` from the repository.
  Run `npm run build` and commit the result with your change;
  `npm run check:dist` tells you if you forgot.
- **Docs site.** The API reference, guides and changelog on the GitHub Pages
  site (`docs/index.html`) are generated from `src/index.ts`, `docs/*.md` and
  `CHANGELOG.md`. Run `npm run docs` after changing any of them and commit
  the page; `npm run check:docs` tells you if you forgot.

## Rules for the code

- **Stay bot-neutral.** No bot names, ids, links or limits. Anything a bot
  would want to change is an option on `createFramework`.
- **discord.js is a peer dependency.** Don't add runtime dependencies without
  an issue first.
- **Fail loudly.** A bad definition or option throws one error listing every
  problem. Nothing is skipped with a warning.
- **Tests.** Every behaviour change needs a test in `test/` (node:test, no
  network, no database). Use the fakes in `test/fakes.ts` rather than real
  Discord objects.
- **Compatibility.** customIds on old messages must keep routing. If you
  change the customId format or what a field accepts, say so in
  `CHANGELOG.md`.
- **Style.** Strict TypeScript, files under 400 lines, short comments that say
  why. The package name and version live only in `package.json`; code reads
  them through `src/meta.ts`.

## Releasing (maintainers)

The package is published to npm as
[`mythicalpluginmk3`](https://www.npmjs.com/package/mythicalpluginmk3).

1. Move the changes into a new dated section of `CHANGELOG.md`, bump
   `version` in `package.json` and `package-lock.json`, and update the install
   lines (README, `docs/index.html`, `examples/basic-bot/package.json`);
   `npm test` checks they all agree.
2. `npm run build` and `npm run docs`, commit `dist/` and `docs/`, merge.
3. Tag `vX.Y.Z` on `main`, push the tag, and publish a GitHub release from it.
   Publishing the release runs `.github/workflows/publish.yml`, which runs
   `npm ci`, the build, the tests and `check:dist`, then `npm publish` with the
   repository's `NPM_TOKEN` secret (an npm automation token). The workflow can
   also be started by hand from the Actions tab.

Check what will be published with `npm pack --dry-run`. A local `npm publish`
runs the same checks first through `prepublishOnly`.
