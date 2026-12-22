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
- **Commit `dist/`.** `npm run build` (`scripts/build.mjs`) writes the CommonJS
  build, its `.d.ts` types, `.d.mts` twins for ES module consumers and the
  `.mjs` entries. The npm package is built from it, and forks still
  install straight from git and get the compiled `dist/` from the repository.
  Run `npm run build` and commit the result with your change;
  `npm run check:dist` tells you if you forgot.
- **Docs site.** The site at <https://watispro1.github.io/MythicalPluginMk3/>
  is static HTML, CSS and JS in `docs/` (no framework, no CDN, no tracking).
  `npm run docs` regenerates its shared head, header and footer, the API
  reference (`api.html`, from `src/index.ts`), the README reference sections,
  guides and changelog (`docs.html`, from `README.md`, `docs/*.md` and
  `CHANGELOG.md`), the 0.4.0, 0.5.0, 0.6.0, 0.7.0 and 0.8.0 notes in `migration.html`, the changelog page (`changelog.html`), the search index and
  `sitemap.xml`. Run it after changing any of those and commit the result;
  `npm run check:docs` tells you if you forgot. Code blocks marked
  `data-check` in `docs/*.html`, and the plugin generator's output, are
  type-checked by `test/docs-site.test.ts`, so a docs example can't use an
  API that doesn't exist.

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

## Showcase

Built something with the framework? Open a
[showcase issue](https://github.com/watispro1/MythicalPluginMk3/issues/new?template=showcase.yml).
The showcase on the site is a neutral community list; the framework itself
stays bot-neutral, so bot names and links only ever go in the showcase.

## Releasing (maintainers)

The package is published to npm as
[`mythicalpluginmk3`](https://www.npmjs.com/package/mythicalpluginmk3).

1. Move the changes into a new dated section of `CHANGELOG.md`, bump
   `version` in `package.json` and `package-lock.json`, and update the install
   lines (README, `examples/basic-bot/package.json`); `npm test` checks they
   all agree.
2. `npm run build` and `npm run docs`, commit `dist/` and `docs/`, merge.
3. Tag `vX.Y.Z` on `main`, push the tag, and publish a GitHub release from it.
   Publishing the release runs `.github/workflows/publish.yml`. It can also be
   started by hand from the Actions tab.

### How the publish workflow authenticates

`publish.yml` checks that the release tag is `v` + the `package.json`
version, then skips cleanly (a notice, not a failure) when that version is
already on npm. Otherwise it runs `npm ci`, the build, the tests and
`check:dist`, and publishes with `npm publish --access public --provenance`
on Node 24 with the latest npm:

1. **npm Trusted Publishing (OIDC), tried first.** No secret is involved: the
   workflow has `id-token: write`, and npm exchanges GitHub's OIDC token for a
   short-lived publish token. This needs a trusted publisher on npmjs.com
   (package Settings, Trusted Publisher, GitHub Actions) with
   organisation/user `watispro1`, repository `MythicalPluginMk3`, workflow
   filename `publish.yml`, no environment, and `npm publish` allowed. npm
   requires two-factor authentication on the account before it can be set up.
   `repository.url` in `package.json` must stay
   `git+https://github.com/watispro1/MythicalPluginMk3.git`.
2. **The `NPM_TOKEN` secret, as a fallback.** When the OIDC publish is refused
   and the repository has an `NPM_TOKEN` secret (an npm automation token, or a
   granular token with publish rights that bypasses 2FA), the workflow
   publishes with it. The token goes into a temporary npm config that
   references the variable, so it is never written to disk or the log.
3. **Neither works:** the job fails with a message saying which one to set up.

Both ways publish with a provenance statement (it links the package to the
commit and workflow that built it), which needs a public repository.
`publishConfig` doesn't force provenance, so a local `npm publish` still works
without a CI provider. Once trusted publishing works, delete the `NPM_TOKEN`
secret and consider "Require two-factor authentication and disallow tokens"
under the package's publishing access settings on npm.

Check what will be published with `npm pack --dry-run`. A local `npm publish`
runs the same checks first through `prepublishOnly`.
