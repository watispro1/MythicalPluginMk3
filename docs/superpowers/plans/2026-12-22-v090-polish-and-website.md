# MythicalPluginMk3 v0.9.0 Polish & Website Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver MythicalPluginMk3 `0.9.0` (runtime & DX fixes, pre-1.0 subpath cleanup, pluggable cooldowns, idiomatic Prometheus histograms/health, CLI `diff`/`deploy`) and completely rebuild the static GitHub Pages documentation website in `docs/`.

**Architecture:** The framework stays zero-runtime-dependency TypeScript compiled to dual CJS + ESM (`NodeNext` `.d.mts` + `.mjs` wrappers via `scripts/build.mjs`). Core runtime fixes land first, followed by the subpath split (`ui`, `scheduler`, `storage/mongo`), scaling/observability upgrades, CLI command diff/deploy, and finally the full static site rebuild driven by `scripts/build-docs.mjs` and verified by `test/docs-site.test.ts`.

**Tech Stack:** TypeScript 6 (strict), Node.js >= 22 (`node:test`, `node:http`, `node:util`), discord.js v14 (peer dep), static HTML/CSS/JS (zero external deps, strict CSP).

**Spec:** `docs/superpowers/specs/2026-12-22-v090-polish-and-website-design.md`

## Global Constraints

- Zero runtime `dependencies` in `package.json` (`discord.js` remains a peer dependency).
- Node.js `>= 22`, TypeScript strict mode, dual CJS + ESM (`NodeNext`) types and entry points.
- `dist/` is committed and must pass `npm run check:dist`.
- `docs/` is committed static HTML/CSS/JS with strict CSP (`default-src 'self'`, `connect-src https://registry.npmjs.org https://api.npmjs.org`), zero external font/CDN links, and must pass `npm run check:docs` and `test/docs-site.test.ts` (all `data-check` snippets type-check; `docs/assets/generator.js` API preserved).
- All checks must pass before finishing: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:dist`, `npm run check:docs`.

## Review Focus

1. **`ctx.setConfig()` called in a DM (`guildId === null`):** must throw `FrameworkError("guild_only", ...)` instead of passing `null` to `ConfigStore`. *(Pinned in Task 1)*
2. **`defer: "update"` on a slash command or modal:** must fall back to `deferReply({ flags: MessageFlags.Ephemeral })` rather than throwing when `deferUpdate` is unavailable. *(Pinned in Task 3)*
3. **Wrong interaction kind routed to `defineButton` or `defineSelectMenu`:** must log a warning and reply privately with `messages.staleComponent()` without crashing. *(Pinned in Task 3)*
4. **`RedisCooldownStore.clear()` when `client.keys` is omitted:** must return `0` cleanly so `unloadPlugin()` never throws. *(Pinned in Task 5)*
5. **`diffCommands(remote, local)` with raw Discord API objects (`id`, `application_id`, `version`, `guild_id`, `default_member_permissions: null`, `dm_permission`, `nsfw: false`):** must treat matching commands as `unchanged`, not `changed`. *(Pinned in Task 7)*

---

### Task 1: Runtime In-Flight Interaction Tracking & `ctx.setConfig()`

**Files:**
- Modify: `src/errors.ts`
- Modify: `src/runtime/scope.ts`
- Modify: `src/types.ts`
- Modify: `src/runtime/contexts.ts`
- Modify: `src/runtime/dispatch.ts`
- Test: `test/v090-runtime.test.ts`

**Interfaces:**
- Produces:
  - `ERROR_CODES.guildOnly = "guild_only"` in `src/errors.ts`
  - `Scopes.track<T>(pluginName: string, promise: Promise<T>): Promise<T>` in `src/runtime/scope.ts`
  - `BaseContext<S>.setConfig(patch: Partial<ConfigOf<S>>): Promise<ConfigOf<S>>` in `src/types.ts`

- [ ] **Step 1: Ensure dependencies are installed**

Run: `npm ci`
Expected: `node_modules/` installed cleanly with exit code 0.

- [ ] **Step 2: Write the failing tests in `test/v090-runtime.test.ts`**

Write tests covering:
- `framework.idle()` and `framework.unload()` / `reloadPlugin()` wait for an in-flight slash command and an in-flight component handler before `onUnload` runs.
- `ctx.setConfig({ greeting: "Yo" })` inside a guild command saves config, triggers `onConfigChange`, and subsequent commands see the updated `ctx.config.greeting`.
- `ctx.setConfig({ greeting: "Yo" })` inside a DM command (`guildId: null`) rejects with `FrameworkError` whose `code === "guild_only"`.

- [ ] **Step 3: Run test to verify it fails**

Run: `npx tsx --test test/v090-runtime.test.ts`
Expected: FAIL (`setConfig` not a function / `idle()` resolves before command finishes).

- [ ] **Step 4: Implement `guild_only`, `Scopes.track()`, `BaseContext.setConfig()`, and dispatch tracking**

- In `src/errors.ts`: add `guildOnly: "guild_only"` to `ERROR_CODES`.
- In `src/runtime/scope.ts`: add `track<T>(pluginName: string, promise: Promise<T>): Promise<T>` that adds a settled wrapper to `this.get(pluginName).inFlight` and deletes it in `.finally()`.
- In `src/types.ts`: add `setConfig(patch: Partial<ConfigOf<S>>): Promise<ConfigOf<S>>` to `BaseContext<S>`.
- In `src/runtime/contexts.ts`: implement `setConfig` in `interactionContext()` — if `interaction.guildId === null`, throw `new FrameworkError(ERROR_CODES.guildOnly, "setConfig() requires a guild interaction")`; otherwise return `rt.setPluginConfig(plugin.name, interaction.guildId, patch)`.
- In `src/runtime/dispatch.ts`: wrap the handler execution inside `guarded()` with `rt.scopes.track(plugin.name, ...)`.

- [ ] **Step 5: Run tests and typecheck**

Run: `npx tsx --test test/v090-runtime.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/errors.ts src/runtime/scope.ts src/types.ts src/runtime/contexts.ts src/runtime/dispatch.ts test/v090-runtime.test.ts
git commit -m "feat(runtime): track in-flight interactions and add ctx.setConfig"
```

---

### Task 2: First-Class `AutocompleteContext<S>` & Per-Subcommand Autocomplete

**Files:**
- Modify: `src/types.ts`
- Modify: `src/index.ts`
- Modify: `src/validate.ts`
- Modify: `src/runtime/options.ts`
- Modify: `src/runtime/metrics.ts`
- Modify: `src/runtime/contexts.ts`
- Modify: `src/runtime/dispatch.ts`
- Modify: `test/framework.test.ts` (and any existing test/example using the old 2-arg `autocomplete(interaction, { config })` signature)
- Create: `test/v090-autocomplete.test.ts`

**Interfaces:**
- Consumes: `Scopes.track()` from Task 1.
- Produces:
  - `AutocompleteContext<S>` exported from `src/types.ts` and `src/index.ts`
  - `HandlerKind = "command" | "contextMenu" | "component" | "autocomplete"` in `src/runtime/metrics.ts`
  - `SubcommandDefinition<S>.autocomplete?(ctx: AutocompleteContext<S>): Promise<void>`
  - `CommandDefinition<S>.autocomplete?(ctx: AutocompleteContext<S>): Promise<void>`

- [ ] **Step 1: Write the failing tests in `test/v090-autocomplete.test.ts`**

Write tests covering:
- Command-level `autocomplete(ctx)` receives `{ interaction, config, configIssues, log, plugin, guildId, userId, branding, premium, commandPath, service, requireService }`.
- Subcommand-level `autocomplete(ctx)` runs instead of command-level autocomplete when defined, and falls back to command-level autocomplete when omitted.
- Throwing inside `autocomplete(ctx)` invokes `plugin.onError` with `where: "autocomplete /<path>"`, records an error under `kind: "autocomplete"` in `framework.metrics()`, and is tracked by `framework.idle()`.
- `validatePlugin` rejects a non-function `subcommand.autocomplete`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/v090-autocomplete.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `AutocompleteContext<S>`, subcommand autocomplete, metrics & error reporting**

- In `src/types.ts`: define `AutocompleteContext<S>`, update `CommandDefinition<S>.autocomplete` and add `SubcommandDefinition<S>.autocomplete`. Export `AutocompleteContext` from `src/index.ts`.
- In `src/validate.ts`: validate `sub.autocomplete` is a function when defined.
- In `src/runtime/metrics.ts`: widen `HandlerMetrics.kind` to `HandlerKind = MiddlewareKind | "autocomplete"`.
- In `src/runtime/contexts.ts`: add `autocompleteContext(rt, plugin, interaction, config, commandPath)`.
- In `src/runtime/dispatch.ts`: in `dispatchAutocomplete`, resolve `handler = resolved?.subcommand?.autocomplete ?? entry.command.autocomplete`, track via `rt.scopes.track`, record duration/failure in `rt.metrics.record("autocomplete", ...)`, and call `rt.reportError(entry.plugin, error, \`autocomplete /\${resolved.path}\`)` on throw.
- Update any existing tests/examples (`examples/basic-bot`, `test/*.test.ts`) to the new 1-arg `autocomplete(ctx)` signature.

- [ ] **Step 4: Run full test suite and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/types.ts src/index.ts src/validate.ts src/runtime/metrics.ts src/runtime/contexts.ts src/runtime/dispatch.ts test/ examples/
git commit -m "feat(autocomplete): add AutocompleteContext, subcommand handlers, metrics and error reporting"
```

---

### Task 3: Typed Component Builders, Component Gates, Declarative `defer`, & Middleware Upgrades

**Files:**
- Modify: `src/types.ts`
- Modify: `src/index.ts`
- Modify: `src/validate.ts`
- Modify: `src/runtime/options.ts`
- Modify: `src/runtime/dispatch.ts`
- Modify: `src/testing/mocks.ts`
- Create: `test/v090-components-middleware.test.ts`

**Interfaces:**
- Consumes: `BaseContext<S>`, `Scopes.track()` from Task 1.
- Produces:
  - `DeferMode = boolean | "ephemeral" | "update"` in `src/types.ts`
  - `ButtonContext<S>`, `SelectMenuContext<S>`, `ButtonDefinition<S>`, `SelectMenuDefinition<S>`
  - `defineButton<S>(def: ButtonDefinition<S>): ComponentDefinition<S>`
  - `defineSelectMenu<S>(def: SelectMenuDefinition<S>): ComponentDefinition<S>`
  - `ComponentDefinition<S>.guildOnly`, `ComponentDefinition<S>.botPermissions`, `defer` on commands/subcommands/contextMenus/components
  - Enriched `MiddlewareContext` (`config`, `branding`, `log`, `service`, `requireService`) and `PluginDefinition<S>.middleware`

- [ ] **Step 1: Write the failing tests in `test/v090-components-middleware.test.ts`**

Write tests covering:
- `defineButton` narrows `ctx.interaction` to `ButtonInteraction` and runs on button press; when triggered by a select menu interaction, logs a warning and replies with `messages.staleComponent()`.
- `defineSelectMenu` narrows `ctx.interaction` to `AnySelectMenuInteraction` and runs on select; when triggered by a button interaction, logs a warning and replies with `messages.staleComponent()`.
- Component `guildOnly: true` blocks DM clicks; component `botPermissions: ["ManageMessages"]` blocks when bot lacks permission.
- Declarative `defer`: `defer: true` calls `deferReply()`; `defer: "ephemeral"` calls `deferReply({ flags: MessageFlags.Ephemeral })`; `defer: "update"` on a button calls `deferUpdate()`, and on a slash command falls back to `deferReply({ flags: MessageFlags.Ephemeral })`.
- `validatePlugin` rejects invalid `defer` values and non-function entries in `plugin.middleware`.
- `MiddlewareContext` exposes `config`, `branding`, `log`, `service()`, `requireService()`, and per-plugin `middleware` runs inside global `middleware` in onion order.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/v090-components-middleware.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement typed components, gates, auto-defer, and middleware**

- In `src/types.ts` & `src/index.ts`: add `DeferMode`, `ButtonContext<S>`, `SelectMenuContext<S>`, `defineButton`, `defineSelectMenu`; add `defer`, `guildOnly`, `botPermissions` to `ComponentDefinition<S>`; add `defer` to `CommandDefinition`, `SubcommandDefinition`, `ContextMenuDefinition`; add `middleware?: readonly Middleware[]` to `PluginDefinition<S>`.
- In `src/validate.ts`: validate `defer` (`boolean | "ephemeral" | "update"`), component `guildOnly`, and `plugin.middleware`.
- In `src/runtime/options.ts`: add `config`, `branding`, `log`, `service`, `requireService` to `MiddlewareContext`.
- In `src/runtime/dispatch.ts`:
  - Pass `guildOnly: component.guildOnly` and `botPermissions: component.botPermissions` to `passGates` in `dispatchComponent`.
  - Add `applyDefer(interaction, defer)` helper called right after `passGates` and before middleware.
  - Combine `[...rt.options.middleware, ...(plugin.definition.middleware ?? [])]` in `runChain` and populate enriched `MiddlewareContext`.
- In `src/testing/mocks.ts`: ensure mock button/select/modal interactions have accurate `isButton()`, `isAnySelectMenu()`, `isModalSubmit()`, `deferReply()`, and `deferUpdate()` methods.

- [ ] **Step 4: Run tests and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/types.ts src/index.ts src/validate.ts src/runtime/options.ts src/runtime/dispatch.ts src/testing/mocks.ts test/v090-components-middleware.test.ts
git commit -m "feat(components): add defineButton, defineSelectMenu, component gates, defer and plugin middleware"
```

---

### Task 4: Pre-1.0 API Cleanup & New Subpaths (`ui`, `scheduler`, `storage/mongo`)

**Files:**
- Create: `src/ui.ts`
- Create: `src/schedulerSubpath.ts`
- Delete: `src/ergonomics.ts`
- Delete: `src/sharding.ts`
- Modify: `src/index.ts`
- Modify: `src/meta.ts` (`FRAMEWORK_VERSION = "0.9.0"`)
- Modify: `package.json` (`version: "0.9.0"`, `exports`, `typesVersions`)
- Modify: `scripts/build.mjs` (`ENTRIES`)
- Modify: `test/package-types.test.ts` and any tests/examples importing moved/removed symbols

**Interfaces:**
- Produces:
  - Subpath `mythicalpluginmk3/ui`: `defineModal`, `readModalFields`, `confirmButtons`, `paginationButtons`, `pagedSelectMenu`, `paginateItems` + their types (`ModalContext` with narrowed `ModalSubmitInteraction`).
  - Subpath `mythicalpluginmk3/scheduler`: `Scheduler`, `createScheduler`, `MAX_TIMER_DELAY_MS`, `createConcurrencyLimiter`, `createTokenBucket` + their types.
  - Subpath `mythicalpluginmk3/storage/mongo`: `MongoConfigStore`, `MongoConfigCollection`.
  - Root `mythicalpluginmk3`: no longer exports `MongoConfigStore`, `replyAndFollowUp`, `shardInfo`, `isPrimaryShard`, `Scheduler`, `createScheduler`, `createConcurrencyLimiter`, `createTokenBucket`, `defineModal`, `readModalFields`, `confirmButtons`, `paginationButtons`, `pagedSelectMenu`, `paginateItems`.

- [ ] **Step 1: Update `test/package-types.test.ts` to import the new subpaths (`ui`, `scheduler`, `storage/mongo`) and assert removed exports are absent from root**

- [ ] **Step 2: Implement `src/ui.ts`, `src/schedulerSubpath.ts`, trim `src/index.ts`, delete `src/ergonomics.ts` and `src/sharding.ts`, and wire `package.json` + `scripts/build.mjs`**

- In `src/ui.ts`: move `defineModal` (narrowing `ctx.interaction: ModalSubmitInteraction`), `readModalFields`, `confirmButtons`, `paginationButtons`, `pagedSelectMenu`, `paginateItems` (dropping `replyAndFollowUp`).
- In `src/schedulerSubpath.ts`: re-export `Scheduler`, `createScheduler`, `MAX_TIMER_DELAY_MS`, `createConcurrencyLimiter`, `createTokenBucket`, and their types.
- In `src/index.ts`: remove exports moved to subpaths and deleted filler (`sharding.ts`, `replyAndFollowUp`).
- In `src/meta.ts` & `package.json`: set version to `"0.9.0"`, add `./ui`, `./scheduler`, `./storage/mongo` to `exports` and `typesVersions`.
- In `scripts/build.mjs`: add `"ui"`, `"scheduler"`, `"storage/mongo"` to `ENTRIES`.
- Update tests (`test/v030.test.ts`, `test/v040-features.test.ts`, `test/v050-features.test.ts`, `test/storage.test.ts`, `test/version.test.ts`, `examples/utility-scheduler-bot`) to use the new subpaths and remove tests for deleted `replyAndFollowUp` / `sharding`.

- [ ] **Step 3: Build and run full test + typecheck + lint**

Run: `npm run build && npm run typecheck && npm run lint && npm test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/ package.json scripts/build.mjs test/ examples/
git commit -m "feat!: move Mongo, UI and scheduler helpers to subpaths and remove filler for 0.9.0"
```

---

### Task 5: Pluggable `CooldownStore`, Async `ctx.useCooldown`, & `RedisCooldownStore`

**Files:**
- Modify: `src/cooldowns.ts`
- Modify: `src/storage/redis.ts`
- Modify: `src/runtime/options.ts`
- Modify: `src/runtime/framework.ts`
- Modify: `src/runtime/gates.ts`
- Modify: `src/runtime/contexts.ts`
- Modify: `src/runtime/host.ts`
- Modify: `src/types.ts`
- Modify: `src/index.ts`
- Create: `test/v090-cooldown-store.test.ts`

**Interfaces:**
- Produces:
  - `CooldownStore` interface in `src/cooldowns.ts` (exported from `src/index.ts`)
  - `FrameworkOptions.cooldownStore?: CooldownStore`
  - `BaseContext.useCooldown` & `LifecycleContext.useCooldown`: `(key: string, ms: number) => Promise<number | null>`
  - `RedisCooldownClient` & `RedisCooldownStore` in `src/storage/redis.ts` (exported from `mythicalpluginmk3/storage/redis`)

- [ ] **Step 1: Write the failing tests in `test/v090-cooldown-store.test.ts`**

Write tests covering:
- Custom async `CooldownStore` passed via `createFramework({ cooldownStore })` enforces command cooldowns, releases on handler throw, and works with `await ctx.useCooldown(...)`.
- `RedisCooldownStore` calls atomic `set(key, "1", "PX", ms, "NX")`, returns `null` when acquired, returns remaining whole seconds via `pttl(key)` when already cooling down, releases via `del(key)`, clears matching keys when `keys()` is provided, and returns `0` cleanly when `keys` is omitted.
- `RedisConfigStore.remove(guildId)` handles empty/non-finite counts cleanly.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/v090-cooldown-store.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `CooldownStore`, async `useCooldown`, and `RedisCooldownStore`**

- In `src/cooldowns.ts`: export `CooldownStore` (`reserve`, `release`, `remaining`, optional `clear?`, optional `readonly size?`). Ensure `CooldownTracker` implements `CooldownStore`.
- In `src/runtime/options.ts`: add `cooldownStore?: CooldownStore` (validate `reserve`/`release`/`remaining` are functions when passed).
- In `src/runtime/framework.ts`, `gates.ts`, `contexts.ts`, `host.ts`, `types.ts`: use `CooldownStore`, `await` `reserve`/`release`/`clear`, and return `Promise<number | null>` from `ctx.useCooldown`. In `diagnostics()`, read `this.cooldowns.size ?? 0`.
- In `src/storage/redis.ts`: implement `RedisCooldownClient`, `RedisCooldownStoreOptions`, and `RedisCooldownStore`.
- Update any existing tests calling `ctx.useCooldown(...)` synchronously to `await ctx.useCooldown(...)`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/cooldowns.ts src/storage/redis.ts src/runtime/ src/types.ts src/index.ts test/
git commit -m "feat(cooldowns): add pluggable CooldownStore, async useCooldown and RedisCooldownStore"
```

---

### Task 6: Idiomatic Prometheus Histograms, Health Gauges, & Metric Cleanup

**Files:**
- Modify: `src/runtime/metrics.ts`
- Modify: `src/runtime/host.ts`
- Modify: `src/runtime/framework.ts`
- Modify: `src/observability.ts`
- Modify: `test/v070-observability.test.ts`
- Create: `test/v090-observability.test.ts`

**Interfaces:**
- Produces:
  - `DEFAULT_DURATION_BUCKETS_S: readonly number[]` and `HandlerMetrics.buckets: Readonly<Record<string, number>>` in `src/runtime/metrics.ts`
  - `MetricsTracker.removePlugin(plugin: string): void`
  - `healthToPrometheus(health: FrameworkHealth, options?: PrometheusOptions): string` in `src/observability.ts`
  - `PrometheusOptions.health?: FrameworkHealth`

- [ ] **Step 1: Write the failing tests in `test/v090-observability.test.ts`**

Write tests covering:
- `metricsToPrometheus()` emits `# TYPE mythical_handler_duration_seconds histogram` with cumulative `_bucket{...,le="..."}`, `_bucket{...,le="+Inf"}`, `_sum`, and `_count` in seconds (and no legacy `handler_duration_ms_avg` / `handler_duration_ms_max`).
- `healthToPrometheus()` emits `mythical_up`, `mythical_plugin_up`, `mythical_plugin_running_handlers`, and `mythical_plugin_errors_total`.
- `createObservabilityHandler` `GET /metrics` automatically includes both handler histograms and plugin health gauges.
- `framework.unloadPlugin("foo")` removes `"foo"`'s entries from `framework.metrics()`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/v090-observability.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement histogram tracking, metric cleanup, and Prometheus health output**

- In `src/runtime/metrics.ts`: record cumulative bucket counts for `DEFAULT_DURATION_BUCKETS_S = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]`, expose `buckets` on `HandlerMetrics`, and add `removePlugin(plugin: string): void`.
- In `src/runtime/framework.ts` & `src/runtime/host.ts`: wire `removePlugin` into `PluginHost.remove()` so unloading a plugin cleans up its metrics.
- In `src/observability.ts`: replace avg/max gauges with `_handler_duration_seconds` histogram, export `healthToPrometheus()`, support `options.health` in `metricsToPrometheus()`, and pass `health: framework.health()` inside `createObservabilityHandler`.
- Update `test/v070-observability.test.ts` assertions for the new Prometheus histogram format.

- [ ] **Step 4: Run tests and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/runtime/metrics.ts src/runtime/host.ts src/runtime/framework.ts src/observability.ts test/v070-observability.test.ts test/v090-observability.test.ts
git commit -m "feat(observability): add Prometheus duration histograms, health gauges and metric cleanup"
```

---

### Task 7: Normalized `diffCommands`, `ReadableCommandRest`, & CLI `diff` / `deploy`

**Files:**
- Modify: `src/registration.ts`
- Modify: `src/index.ts`
- Create: `src/cli/deploy.ts`
- Modify: `src/cli.ts`
- Create: `test/v090-cli-deploy.test.ts`

**Interfaces:**
- Produces:
  - `ReadableCommandRest` (`extends CommandRest { get(route: string): Promise<unknown> }`) exported from `src/registration.ts` and `src/index.ts`
  - Normalized `diffCommands(remote, local)` stripping Discord server-assigned fields (`id`, `application_id`, `version`, `guild_id`, `default_permission`, `handler`, `default_member_permissions: null`, `dm_permission`, `nsfw: false`)
  - `runDiffCommands()` / `runDeployCommands()` in `src/cli/deploy.ts` wired to `mythical diff` and `mythical deploy` in `src/cli.ts`

- [ ] **Step 1: Write the failing tests in `test/v090-cli-deploy.test.ts`**

Write tests covering:
- `diffCommands(remote, local)` treats a remote Discord API command object containing `id`, `application_id`, `version`, `guild_id`, `default_member_permissions: null`, `dm_permission: true`, `nsfw: false` as `unchanged` when local payload matches.
- `runDiffCommands()` with an injectable mock REST reports added, changed, removed, and unchanged commands for `--guild` and `--global`.
- `runDeployCommands()` skips `PUT` when `diffCommands()` shows no changes, calls `PUT` when `--force` is passed, never calls `PUT` when `--dry-run` is passed, and errors cleanly when token/app-id/scope are missing.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/v090-cli-deploy.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement normalization, `ReadableCommandRest`, `src/cli/deploy.ts`, and `src/cli.ts` commands**

- In `src/registration.ts`: add `normalizeCommandPayload` used inside `diffCommands()`, and export `ReadableCommandRest`.
- In `src/cli/deploy.ts`: reuse `loadModule`/`pluginsFromModule` from `src/cli/validate.ts` to build a temporary `PluginRegistry`, collect `allCommandPayloads()`, fetch remote commands via `rest.get(route)`, diff with `diffCommands()`, and for `deploy` call `registerCommands()` unless unchanged (without `--force`) or `--dry-run`.
- In `src/cli.ts`: add `diff` and `deploy` commands with flags `--config`, `--guild`, `--global`, `--app-id`, `--token`, `--dry-run`, `--force` and update `USAGE`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/registration.ts src/index.ts src/cli/deploy.ts src/cli.ts test/v090-cli-deploy.test.ts
git commit -m "feat(cli): add mythical diff and deploy commands with normalized remote diffing"
```

---

### Task 8: Update Markdown Docs, README, and CHANGELOG for `0.9.0`

**Files:**
- Modify: `README.md`
- Modify: `CHANGELOG.md`
- Modify: `docs/plugins.md`
- Modify: `docs/standalone.md`
- Modify: `docs/storage.md`
- Modify: `docs/services-and-events.md`
- Modify: `docs/observability.md`
- Modify: `docs/cli.md`

- [ ] **Step 1: Update `CHANGELOG.md` with a complete `## [0.9.0]` section**

Document all breaking changes (subpath moves, removed `replyAndFollowUp`/`shardInfo`, `AutocompleteContext`, async `ctx.useCooldown`, Prometheus histogram format) and all additions (`ctx.setConfig`, `defineButton`/`defineSelectMenu`, component gates, `defer`, plugin `middleware`, `CooldownStore`/`RedisCooldownStore`, `healthToPrometheus`, CLI `diff`/`deploy`, rebuilt website).

- [ ] **Step 2: Update `README.md` and `docs/*.md` guides to reflect `0.9.0` APIs and subpaths**

- Update version badges/install snippets to `0.9.0`.
- Update examples to use `ctx.setConfig`, `defineButton`, `defer`, `AutocompleteContext`, and new subpaths (`mythicalpluginmk3/ui`, `mythicalpluginmk3/scheduler`, `mythicalpluginmk3/storage/mongo`, `RedisCooldownStore`, `mythical diff`/`deploy`, Prometheus histograms).

- [ ] **Step 3: Commit**

```bash
git add README.md CHANGELOG.md docs/*.md
git commit -m "docs: update README, guides and CHANGELOG for v0.9.0"
```

---

### Task 9: Complete Static Documentation Website Rebuild (`docs/` + `scripts/build-docs.mjs`)

**Files:**
- Modify: `scripts/build-docs.mjs`
- Modify: `docs/assets/site.css`
- Modify: `docs/assets/site.js`
- Modify: `docs/assets/theme.js`
- Modify: `docs/assets/generator.js`
- Modify: `docs/favicon.svg`
- Modify: `docs/index.html`
- Modify: `docs/docs.html`
- Modify: `docs/api.html`
- Modify: `docs/generator.html`
- Modify: `docs/migration.html`
- Modify: `docs/faq.html`
- Modify: `docs/changelog.html`
- Modify: `docs/404.html`
- Modify: `test/docs-site.test.ts` (if subpath mappings need `./src/ui.ts`, `./src/schedulerSubpath.ts`, `./src/storage/mongo.ts`)

- [ ] **Step 1: Rebuild `scripts/build-docs.mjs`**

- Add `src/ui.ts`, `src/schedulerSubpath.ts`, `src/storage/mongo.ts` to `API_ENTRIES` and map their `GROUPS` + subpath badges.
- Generate the redesigned shared `head`, `header` (sticky topbar + `<dialog>` command palette), and `footer`.
- Generate `docs.html` with a 3-column layout (left sidebar nav, prose column, right sticky TOC).
- Generate `api.html` with entry-point subpath tabs, kind chips, keyword filter, and clean signature blocks.
- Add `migration-changes-090` marker support for `migration.html`, and regenerate `search-index.js` and `sitemap.xml`.

- [ ] **Step 2: Rebuild `docs/assets/site.css`, `docs/assets/site.js`, `docs/assets/theme.js`, `docs/favicon.svg`, and `docs/assets/generator.js`**

- Write the new high-craft light/dark design system in `site.css` (warm alabaster light mode, deep obsidian-slate dark mode, emerald-teal primary accent, crisp system typography, 3-column docs grid, bento feature grid, request pipeline diagram, split-pane generator, responsive mobile drawer, WCAG AA focus/contrast).
- Upgrade `site.js` with `Ctrl+K`/`/` search palette, scroll-spy TOC, API entry-point + kind + keyword filtering, syntax highlighting, tab groups, copy buttons, and live npm stats.
- Update `docs/assets/generator.js` so generated plugins use `0.9.0` idioms (`ctx.setConfig`, `defineButton`, optional `defer`) while keeping the exact exported API (`generate`, `testFile`, `testFileName`, `validate`, `fileName`, `usage`) compatible with `test/docs-site.test.ts`.

- [ ] **Step 3: Rebuild all 8 HTML pages (`index`, `docs`, `api`, `generator`, `migration`, `faq`, `changelog`, `404`)**

- Ensure `index.html` features the split hero with tabbed `0.9.0` code previews, visual request pipeline (`Interaction → Gates → Defer → Middleware → Handler → Metrics`), capability bento grid, and 3-step Quick Start (TS / ESM / CJS with `data-check`).
- Ensure `migration.html` leads with the `0.8 → 0.9` breaking-changes upgrade guide with before/after snippets.
- Ensure `test/docs-site.test.ts` maps all `0.9.0` subpaths in `typeCheck()`.

- [ ] **Step 4: Run `npm run docs`, `npm run check:docs`, and `test/docs-site.test.ts`**

Run: `npm run docs && npm run check:docs && npx tsx --test test/docs-site.test.ts`
Expected: PASS (zero stale docs, every `data-check` snippet type-checks, every generated plugin compiles and passes its tests).

- [ ] **Step 5: Commit**

```bash
git add scripts/build-docs.mjs docs/ test/docs-site.test.ts
git commit -m "feat(docs): rebuild static documentation website for v0.9.0"
```

---

### Task 10: Final Build, `dist/` Sync, & Full Verification

**Files:**
- Modify: `dist/` (generated by `npm run build`)

- [ ] **Step 1: Run full build and verification pipeline**

Run: `npm run build && npm run docs && npm run typecheck && npm run lint && npm test && npm run check:dist && npm run check:docs`
Expected: Every command exits 0 with zero errors or warnings.

- [ ] **Step 2: Commit updated `dist/` and any final regenerated docs**

```bash
git add dist/ docs/
git commit -m "chore: rebuild dist and docs for v0.9.0"
```
