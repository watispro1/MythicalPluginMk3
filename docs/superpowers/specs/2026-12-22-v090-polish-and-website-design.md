# MythicalPluginMk3 v0.9.0 Polish & Documentation Website Rebuild — Design

**Date:** 2026-12-22  
**Target Version:** `0.9.0` (pre-1.0 clean break)

## Intent & Why

MythicalPluginMk3 is at `0.8.0` and explicitly reserves the right to refine its API before `1.0`. The core architecture is strong (zero runtime dependencies, strict startup validation, hot reload, test harness, multi-DB storage), but an honest audit uncovered:

1. **Real runtime bugs:** `idle()` and `drain()` do not track in-flight commands, context menus, or components — so `unload()` and `reloadPlugin()` can tear down plugins mid-handler.
2. **High-friction DX gaps:** interaction contexts lack `ctx.setConfig()`, autocomplete is a second-class callback with no services/logging/error-reporting/subcommand support, components force manual `ComponentInteraction` narrowing and lack `guildOnly`/`botPermissions`, and handlers lack declarative `defer`.
3. **Bloated, inconsistent root export surface:** `src/index.ts` dumps 90+ exports including one DB adapter (`MongoConfigStore`), UI builders, scheduler/rate-limit utilities, and trivial filler (`replyAndFollowUp`, `shardInfo`).
4. **Production/scaling gaps:** in-memory-only cooldowns break across shards/processes, Prometheus metrics export non-idiomatic all-time `avgMs`/`maxMs` gauges instead of `_sum`/`_count`/histograms, and CLI lacks `diff`/`deploy` despite the library already shipping `diffCommands`/`syncCommands`.
5. **Website refresh:** the static documentation site in `docs/` needs a complete visual, structural, and interactive rebuild aligned with the clean `0.9.0` API.

## Goals

- Fix all runtime/hot-reload tracking bugs and ergonomic gaps in the framework core.
- Trim the root export surface cleanly before `1.0`, moving specialized modules to dedicated subpaths (`storage/mongo`, `ui`, `scheduler`) and removing filler.
- Make cooldowns pluggable (`CooldownStore` + `RedisCooldownStore`) and Prometheus metrics idiomatic (seconds-based histograms + plugin health gauges).
- Add `mythical diff` and `mythical deploy` CLI commands for inspecting and syncing Discord slash commands.
- Completely rebuild the static docs site (`docs/` + `scripts/build-docs.mjs`) with a modern, high-craft developer documentation layout, interactive generator, instant search, and type-checked `0.9.0` examples.
- Maintain 100% passing `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:dist`, and `npm run check:docs`.

## Non-Goals

- Bumping to `1.0.0` (this release is `0.9.0`).
- Adding runtime dependencies to the npm package or external CDN/framework dependencies to the static website.
- Replacing `discord.js` interaction primitives or building a full ORM/KV database engine.

## Anti-Goals

- Breaking the zero-runtime-dependency contract in `package.json`.
- Breaking the strict Content-Security-Policy on `docs/*.html` or introducing external network dependencies beyond the existing npm registry/downloads badge fetch.
- Leaving `dist/` or `docs/` out of sync with `src/` or shipping unverified `data-check` code snippets.

## Constraints

- **Node.js >= 22**, TypeScript strict mode, dual CJS + ESM (`NodeNext` `.d.mts` + `.mjs` wrappers via `scripts/build.mjs`).
- **`dist/` is committed** and verified by `scripts/check-dist.mjs`.
- **`docs/` is committed** as a static GitHub Pages site and verified by `scripts/build-docs.mjs --check` and `test/docs-site.test.ts` (which type-checks every `data-check` snippet and executes generated plugins from `docs/assets/generator.js`).

## Approaches Considered

1. **Approach 1 — Clean pre-1.0 break (`0.9.0` all-in-one) + complete website rebuild *(Chosen)***
   - Ship all four framework chunks and the complete docs site rebuild together as `0.9.0`. Make the breaking cleanups now (remove filler, move `MongoConfigStore`, UI, and scheduler/rate-limit helpers to subpaths, upgrade `autocomplete` to `AutocompleteContext`, replace Prometheus duration gauges with histograms) and document every breaking change in `CHANGELOG.md` and `docs/migration.html`.
   - *Tradeoff:* Existing `0.8.0` consumers must update a handful of imports/callbacks when upgrading, and the change set is larger, **but** the package reaches `1.0` with a spotless, consistent API and zero legacy shims.

2. **Approach 2 — Additive-only with `@deprecated` shims *(Rejected)***
   - Keep every old root export and old Prometheus metric name alongside the new ones.
   - *Tradeoff:* Zero breakage today, but root stays cluttered, metrics output doubles, and another breaking pass is still required before `1.0`.

3. **Approach 3 — Four separate sequential milestones *(Rejected)***
   - Same end state as Approach 1, split into four separate design/build/verify loops.
   - *Tradeoff:* Easier to review individually, but adds repeated `dist/` and `docs/` rebuild churn when the user wants everything landed together.

---

## Detailed Design

### 1. Runtime & DX Fixes

#### 1.1 Track in-flight interactions in `PluginScope`
- Add `track<T>(pluginName: string, promise: Promise<T>): Promise<T>` (or reuse `PluginScope.inFlight`) in `src/runtime/scope.ts`.
- Wrap `dispatchCommand`, `dispatchContextMenu`, `dispatchComponent`, and `dispatchAutocomplete` in `src/runtime/dispatch.ts` so every running handler is tracked in `scope.inFlight` until settled.
- Result: `framework.idle()` and `PluginHost.drain()` wait for active commands, context menus, components, and autocomplete handlers before `onUnload` runs.

#### 1.2 `ctx.setConfig(patch)` on interaction contexts
- Add `setConfig(patch: Partial<ConfigOf<S>>): Promise<ConfigOf<S>>` to `BaseContext<S>` in `src/types.ts` and implement it in `interactionContext()` (`src/runtime/contexts.ts`).
- When `interaction.guildId` is present, delegates to `rt.setPluginConfig(plugin.name, interaction.guildId, patch)`.
- When `interaction.guildId` is `null` (DM), throws `FrameworkError("guild_only", ...)` (add `"guild_only"` to `ERROR_CODES` in `src/errors.ts`).

#### 1.3 First-class `AutocompleteContext<S>` & per-subcommand autocomplete
- Add `AutocompleteContext<S>` in `src/types.ts`:
  ```ts
  export interface AutocompleteContext<S extends ConfigSchema = ConfigSchema> {
    readonly plugin: string;
    readonly guildId: string | null;
    readonly userId: string;
    readonly config: ConfigOf<S>;
    readonly configIssues: readonly Issue[];
    readonly branding: Branding;
    readonly premium: PremiumAccess;
    readonly log: FrameworkLogger;
    readonly interaction: AutocompleteInteraction;
    readonly commandPath: string;
    service<T = unknown>(key: ServiceKey<T> | string): T | undefined;
    requireService<T = unknown>(key: ServiceKey<T> | string): T;
  }
  ```
- Change `CommandDefinition<S>.autocomplete` to `autocomplete?(ctx: AutocompleteContext<S>): Promise<void>` and add the same optional `autocomplete?(ctx: AutocompleteContext<S>): Promise<void>` to `SubcommandDefinition<S>`.
- In `dispatchAutocomplete`:
  - Resolve subcommand handler first (`resolved.subcommand?.autocomplete ?? entry.command.autocomplete`).
  - Track in `scope.inFlight`, record metrics under `kind: "autocomplete"` (extend `HandlerKind` / `MetricsTracker`), and on error report via `rt.reportError(entry.plugin, error, \`autocomplete /\${resolved.path}\`)` before logging/re-handling cleanly.

#### 1.4 Typed component builders & component gates
- Add `readonly guildOnly?: boolean` and `readonly botPermissions?: readonly PermissionResolvable[]` to `ComponentDefinition<S>`, enforced by `passGates` in `dispatchComponent`.
- Add `defineButton<S>` and `defineSelectMenu<S>` in `src/types.ts` (exported from root `src/index.ts`):
  - `ButtonContext<S>` narrows `interaction: ButtonInteraction`.
  - `SelectMenuContext<S>` narrows `interaction: AnySelectMenuInteraction`.
  - At runtime, each wrapper verifies `interaction.isButton()` / `interaction.isAnySelectMenu()`; on mismatch, logs a warning and replies privately with `staleComponent` message instead of crashing.
- `defineComponent<S>` remains for generic/mixed component handlers.

#### 1.5 Declarative `defer`
- Add `readonly defer?: boolean | "ephemeral" | "update"` to `CommandDefinition`, `SubcommandDefinition`, `ContextMenuDefinition`, and `ComponentDefinition` (for commands/context menus, `boolean | "ephemeral"`).
- After gates pass and before middleware/handler runs:
  - `true` -> `interaction.deferReply()`
  - `"ephemeral"` -> `interaction.deferReply({ flags: MessageFlags.Ephemeral })`
  - `"update"` -> on buttons/selects calls `interaction.deferUpdate()`; if unavailable (e.g. modal/command), falls back to `interaction.deferReply({ flags: MessageFlags.Ephemeral })`.
  - Skips if `interaction.deferred || interaction.replied` is already true.
- Validation in `src/validate.ts` rejects invalid `defer` values at startup.

#### 1.6 Richer middleware & per-plugin middleware
- Extend `MiddlewareContext` in `src/runtime/options.ts` with `config`, `branding`, `log`, `service`, `requireService`.
- Add optional `readonly middleware?: readonly Middleware[]` to `PluginDefinition<S>` (validated in `src/validate.ts`). Global `framework` middleware wraps per-plugin middleware, which wraps the handler.

---

### 2. Pre-1.0 API Cleanup & Subpaths

- **Root (`mythicalpluginmk3`):** core framework (`Framework`, `createFramework`, `definePlugin`, `defineApp`, `defineCommand`, `defineContextMenu`, `defineComponent`, `defineButton`, `defineSelectMenu`, `defineEvents`, `field`, `configJsonSchema`, `resolveConfig`, `migrateConfig`, `MemoryConfigStore`, `JsonFileConfigStore`, `ConfigService`, `permissions`, `cooldowns`, `customId`, `safeReply`, `registration`, `services`, `events`, `validate`, `registry`, `dependencies`, `semver`, `logger`, `diagnostics`, `guildLifecycle`, `autocomplete`, `errors`, `meta`, `health`, `metrics`).
- **New subpath `mythicalpluginmk3/storage/mongo`:** moves `MongoConfigStore` and `MongoConfigCollection` out of root `src/index.ts` so all database adapters live consistently under `storage/*`.
- **New subpath `mythicalpluginmk3/ui` (`src/ui.ts`):** moves `defineModal`, `readModalFields`, `confirmButtons`, `paginationButtons`, `pagedSelectMenu`, `paginateItems` (and their types) out of root. `defineModal` narrows `ctx.interaction` to `ModalSubmitInteraction`. Remove `src/ergonomics.ts`.
- **New subpath `mythicalpluginmk3/scheduler` (`src/schedulerSubpath.ts` or re-export module):** moves `Scheduler`, `createScheduler`, `MAX_TIMER_DELAY_MS`, `createConcurrencyLimiter`, `createTokenBucket` (and their types) out of root.
- **Removed filler:** delete `replyAndFollowUp` and delete `src/sharding.ts` (`shardInfo`, `isPrimaryShard`).
- Update `package.json` (`version: "0.9.0"`, `exports`, `typesVersions`), `scripts/build.mjs` (`ENTRIES`), `scripts/build-docs.mjs` (`API_ENTRIES`, `GROUPS`), `examples/`, and `test/package-types.test.ts`.

---

### 3. Production & Scaling Polish

#### 3.1 Pluggable `CooldownStore` & `RedisCooldownStore`
- Define `CooldownStore` in `src/cooldowns.ts`:
  ```ts
  export interface CooldownStore {
    reserve(key: string, ms: number, now?: number): Promise<number | null> | number | null;
    release(key: string): Promise<void> | void;
    remaining(key: string, now?: number): Promise<number> | number;
    clear(prefix?: string): Promise<number> | number;
    readonly size?: number;
  }
  ```
- `CooldownTracker` implements `CooldownStore` synchronously and remains the default.
- Add `readonly cooldownStore?: CooldownStore` to `FrameworkOptions`.
- **Call:** Make `ctx.useCooldown(key, ms)` return `Promise<number | null>` (consistent with `passGates` awaiting `cooldownStore.reserve`) so distributed cooldowns work identically in gates and manual plugin cooldowns.
- Add `RedisCooldownStore` in `src/storage/redis.ts` (exported from `mythicalpluginmk3/storage/redis`):
  - **Call:** Target `ioredis`-compatible methods directly (consistent with `RedisHashClient`), with a JSDoc note for wrapping `node-redis` v4:
    ```ts
    export interface RedisCooldownClient {
      set(key: string, value: string, pxMode: "PX", ttlMs: number, nxMode: "NX"): PromiseLike<unknown>;
      pttl(key: string): PromiseLike<number>;
      del(...keys: string[]): PromiseLike<number>;
      keys?(pattern: string): PromiseLike<readonly string[]>;
    }
    ```
  - Atomic `SET <prefix>:<key> 1 PX <ms> NX` returns `"OK"`/`true` when acquired, or `null`/`false` when already cooling down (followed by `pttl` to compute remaining seconds).
  - **Call:** Make `clear` optional on `CooldownStore` (`clear?(prefix?: string): Promise<number> | number`). `RedisCooldownStore.clear(prefix?)` uses `keys()` + `del()` when `keys` is provided on the client, and returns `0` when omitted.

#### 3.2 `RedisConfigStore` hardening
- Support `hSet(key, field, value)` cleanly and guard against non-finite/negative return values in `remove(guildId)`.

#### 3.3 Idiomatic Prometheus metrics & metric cleanup
- In `src/runtime/metrics.ts`:
  - Support `kind: "command" | "contextMenu" | "component" | "autocomplete"`.
  - Track histogram bucket counts (default buckets in seconds: `[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]`), plus `totalMs`, `avgMs`, `maxMs` in the JSON snapshot.
  - Add `removePlugin(plugin: string): void` and call it in `PluginHost.remove()` (`unloadPlugin`).
- In `src/observability.ts`:
  - **Call:** Export both `healthToPrometheus(health: FrameworkHealth, options?: PrometheusOptions): string` AND accept optional `health?: FrameworkHealth` inside `PrometheusOptions` on `metricsToPrometheus(metrics, options)` (appending health metrics when provided). `createObservabilityHandler` passes `health: framework.health()` automatically on `GET /metrics`.
  - Exported metric families:
    - `${prefix}_runs_total` (counter)
    - `${prefix}_errors_total` (counter)
    - `${prefix}_handler_runs_total` (counter)
    - `${prefix}_handler_errors_total` (counter)
    - `${prefix}_handler_duration_seconds` (histogram: `_bucket{...,le="..."}`, `_sum`, `_count`)
    - `${prefix}_up` (gauge: 1 or 0)
    - `${prefix}_plugin_up{plugin="..."}` (gauge: 1 when loaded & enabled, else 0)
    - `${prefix}_plugin_running_handlers{plugin="..."}` (gauge)
    - `${prefix}_plugin_errors_total{plugin="..."}` (counter)

---

### 4. CLI `diff` & `deploy`

- **Call (registration normalization & REST interface):**
  - Keep existing `CommandRest` (`{ put }`) backwards-compatible and add `ReadableCommandRest extends CommandRest { get(route: string): Promise<unknown> }` in `src/registration.ts`.
  - Normalize Discord API response payloads inside `diffCommands()` (stripping server-assigned fields like `id`, `application_id`, `version`, `guild_id`, `default_permission`, `handler`, and default `null`/`false` fields like `default_member_permissions: null`, `dm_permission`, `nsfw: false`) so `diffCommands(remote, local)` reports only real diffs.
- Add `mythical diff` and `mythical deploy` to `src/cli.ts` (implementation in `src/cli/deploy.ts`):
  - Loads plugins and/or `defineApp` using the existing module loader from `src/cli/validate.ts` (`--config` or positional file paths).
  - Scope flags: `--global` or `--guild <id>` (defaults to `DEV_GUILD_ID` env var if set, otherwise requires explicit `--global` or `--guild`).
  - Auth: `--token <token>` or `DISCORD_TOKEN` env var; `--app-id <id>` or `DISCORD_APPLICATION_ID` env var.
  - `mythical diff`: fetches remote commands via `GET` and prints added / changed / removed / unchanged using `diffCommands()`.
  - **Call (`deploy` baseline):** `mythical deploy` fetches remote commands via `GET` and compares with `diffCommands()` (no local hash file on disk). Skips `PUT` when there are no changes unless `--force` is passed; supports `--dry-run` to preview without writing.
  - Injectable `rest` / `env` for deterministic unit tests in `test/cli.test.ts` with zero network calls.

---

### 5. Complete Documentation Website Rebuild (`docs/`)

Completely redesign and rebuild the static GitHub Pages site (`docs/`) and its generator (`scripts/build-docs.mjs`):

#### Visual & Design System (`docs/assets/site.css`, `docs/assets/theme.js`, `docs/favicon.svg`)
- **Aesthetic:** Crisp, modern developer-documentation design (Astro Starlight / Stripe Docs sensibility) — clean geometric typography using system font stacks (zero external font requests), warm alabaster light mode and deep obsidian-slate dark mode, refined emerald-teal primary accent with subtle surface elevation, hairline borders, and high-contrast syntax colors.
- **Strict CSP & Zero External Dependencies:** Preserves existing CSP (`default-src 'self'`, `connect-src https://registry.npmjs.org https://api.npmjs.org`).
- **Accessibility:** WCAG AA contrast in both themes, skip link, keyboard-accessible tabs/search/drawer, `prefers-reduced-motion` respected, visible focus rings.

#### Navigation & Layout Architecture
- **Unified Top Header:** Sticky translucent bar with crisp SVG brand mark, version badge (`v0.9.0`), clean top-level links (`Docs`, `API`, `Generator`, `Migrate`, `FAQ`, `Changelog`), instant `Search` trigger (`Ctrl+K` / `/`), GitHub link, theme toggle, and responsive mobile drawer.
- **Search Command Palette (`<dialog>`):** Instant client-side fuzzy/substring search across all docs sections, guides, API exports (with subpath & kind badges), and FAQ, with keyboard navigation (`↑`/`↓`/`Enter`/`Esc`).

#### Rebuilt Pages
1. **`index.html` (Landing Page):**
   - Split hero with clear value proposition, package-manager install bar (`npm`/`pnpm`/`yarn`/`bun` + copy), live npm version/downloads badges, and a tabbed interactive code preview showcasing `0.9.0` highlights (`Plugins + ctx.setConfig`, `Standalone App`, `Typed Buttons + defer`, `Test Harness`).
   - Visual **Request Pipeline** section illustrating `Interaction → Gates → Auto-Defer → Middleware → Handler → Metrics` in clean HTML/CSS/SVG.
   - Bento-style capability grid covering typed config + JSON Schema, hot reload + scoped resources, multi-DB storage + Redis cooldowns, Prometheus observability, CLI (`init`, `validate`, `diff`, `deploy`), and zero-Discord test harness.
   - 3-step Quick Start (TS / ESM / CJS tabs, all `data-check` verified).
2. **`docs.html` (Documentation Hub):**
   - 3-column docs layout on desktop: left collapsible sidebar navigation (Getting Started, Core Concepts, Guides, Reference), centered readable prose column, right sticky "On this page" TOC with scroll-spy highlighting.
   - All guides (`docs/plugins.md`, `docs/standalone.md`, `docs/storage.md`, `docs/services-and-events.md`, `docs/observability.md`, `docs/cli.md`) updated for `0.9.0` and rendered cleanly with copyable, syntax-highlighted code blocks.
3. **`api.html` (API Reference):**
   - Generated from TypeScript compiler AST across all entry points (`mythicalpluginmk3`, `/ui`, `/scheduler`, `/testing`, `/observability`, `/storage/mongo`, `/storage/sqlite`, `/storage/redis`, `/storage/postgres`).
   - Filterable by entry-point subpath tabs, symbol kind chips (`class`, `function`, `const`, `interface`, `type`), and live keyword search, with formatted TypeScript signatures, JSDoc descriptions, and source links.
4. **`generator.html` (Interactive Starter Generator):**
   - Rebuilt split-pane builder (controls on left, live syntax-highlighted code + test preview on right) supporting plugin generation (TS / ESM / CJS) with `0.9.0` features (`defer`, `defineButton`, `ctx.setConfig`), instant validation, copy, and download.
   - Preserves the exported JS API of `docs/assets/generator.js` (`generate`, `testFile`, `testFileName`, `validate`, `fileName`, `usage`) so `test/docs-site.test.ts` continues to validate and execute generated output.
5. **`migration.html`, `faq.html`, `changelog.html`, `404.html`:**
   - Rebuilt in the same design system. `migration.html` leads with a clear `0.8 → 0.9` upgrade guide with before/after snippets for every breaking change.

---

## Decisions Left to the Builder

- Exact CSS custom property values, spacing scales, and SVG icon paths within the specified light/dark aesthetic.
- Exact internal decomposition of `src/cli/deploy.ts` and `scripts/build-docs.mjs` helper functions.
- Organization of new unit/integration tests across `test/*.test.ts`.
