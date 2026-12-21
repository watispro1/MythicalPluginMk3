# Services and the event bus

Back to the [README](../README.md).

Two plugins can work together in two ways. A **service** is a typed value one
plugin exposes and another plugin calls. The **event bus** is a typed
notification one plugin sends and any other plugin can listen to. Both keep
handlers close to plain objects and both follow plugin load, reload, disable
and unload.

## Services: one plugin provides, others call

Declare a typed key with `defineServiceKey<T>(providerName)`. Export the key
from the provider plugin file so dependents import it:

```ts
// plugins/economy.ts
import { definePlugin, defineServiceKey } from "mythicalpluginmk3";

export interface EconomyService {
  balance(userId: string): number;
  add(userId: string, amount: number): void;
}

export const ECONOMY = defineServiceKey<EconomyService>("economy");

export const economyPlugin = definePlugin({
  name: "economy",
  version: "1.0.0",
  provides() {
    const balances = new Map<string, number>();
    return {
      balance: (userId) => balances.get(userId) ?? 0,
      add: (userId, amount) => void balances.set(userId, (balances.get(userId) ?? 0) + amount),
    } satisfies EconomyService;
  },
});
```

Another plugin declares the dependency, then reads it with `ctx.requireService`
or the optional `ctx.service`:

```ts
// plugins/shop.ts
import { definePlugin } from "mythicalpluginmk3";
import { ECONOMY } from "./economy";

export const shopPlugin = definePlugin({
  name: "shop",
  dependsOn: ["economy@^1.0.0"],
  commands: [
    {
      name: "balance",
      description: "Show your balance",
      async run(ctx) {
        const economy = ctx.requireService(ECONOMY);
        await ctx.interaction.reply(`You have ${economy.balance(ctx.userId)} coins.`);
      },
    },
  ],
});
```

- `ctx.service(key)` returns the value or `undefined` when the provider is not
  loaded, is disabled, or `provides()` returned nothing.
- `ctx.requireService(key)` does the same but throws
  `FrameworkError("service_unavailable")` when it is missing. Use it when the
  plugin cannot do its job without the service.
- Host code can call `framework.service(key)` and
  `framework.requireService(key)`, for example from an owner command.
- `provides(ctx)` runs right after the provider's `onLoad`. It can be async.
- `dependsOn` makes load order safe: the provider loads first. Use it when
  your plugin calls the service in `onLoad` or needs its version range.
- **Reload:** `reloadPlugin("economy", next)` refreshes the service value and
  reloads dependents after it. A dependent's `onLoad` sees the new value.
- **Disable and unload:** while the provider is turned off bot-wide, its
  service is unavailable (`ctx.service` returns `undefined`); enabling the
  provider again brings it back. Unloading the provider clears the service.
  Dependents must be disabled or unloaded first (the framework refuses
  otherwise with `plugin_in_use` or `dependency_disabled`).
- **Running handlers:** a handler that already started keeps its local
  reference; a new interaction after a reload sees the new service.

Prefer a service when the consumer needs return values, stateful methods, or a
strict startup requirement. The key carries the TypeScript type; runtime
lookup uses the provider's plugin name, so keep the name stable.

## Events: one plugin emits, any plugin listens

Define a typed event key with `defineEventKey<Payload>(name)`. Emit it with
`ctx.emitEvent(key, payload)` and subscribe with `ctx.onEvent(key, handler)`:

```ts
// plugins/economy.ts
import { defineEventKey, definePlugin } from "mythicalpluginmk3";

export interface BalanceChanged {
  readonly userId: string;
  readonly guildId: string;
  readonly delta: number;
}

export const BALANCE_CHANGED = defineEventKey<BalanceChanged>("economy:balance-changed");

// ... inside the provider's add() logic:
await ctx.emitEvent(BALANCE_CHANGED, { userId, guildId, delta: amount });

// plugins/audit.ts
import { definePlugin } from "mythicalpluginmk3";
import { BALANCE_CHANGED } from "./economy";

export const auditPlugin = definePlugin({
  name: "audit",
  onLoad(ctx) {
    ctx.onEvent(BALANCE_CHANGED, async (event) => {
      await ctx.config(event.guildId); // handlers are async and typed
    });
  },
});
```

- `ctx.emitEvent()` returns the number of handlers that ran. Handlers run one
  after another, in subscription order.
- `ctx.onEvent()` returns an unsubscribe function. Subscriptions made through a
  plugin's context are removed automatically on unload and reload.
- While a plugin is disabled bot-wide, its subscriptions are paused: events
  are skipped for it. After it is enabled again, they receive events again.
- A throwing handler is isolated. The error goes to the plugin's `onError`
  hook and the framework logs it; other handlers still run and `emitEvent`
  still finishes. Use `ctx.log` in the handler to add context.
- Host code can use `framework.emitEvent(key, payload)` and
  `framework.onEvent(key, handler)` (returns an unsubscribe function; errors
  are logged).
- Event names are plain strings behind the key. A plugin that only listens
  does not need `dependsOn`, because an event sent before it loads is simply
  not delivered. If a listener must exist before any event, use `dependsOn` or
  a service instead.

Use events for side effects that should not block the sender (logging,
notifications, cache refreshes). Do not use them to ask another plugin a
question; that is a service call.

## Testing both

The test harness runs the real framework, so services and events work as they
do in production:

```ts
const h = await createTestHarness({ plugins: [economyPlugin, auditPlugin] });
const res = await h.command("balance");
assert.equal(res.lastReply, "You have 0 coins.");
// Reloading the provider refreshes the service and reloads dependents.
await h.framework.reloadPlugin("economy", economyPlugin);
await h.dispose();
```

For an event test, emit from the framework and wait for handlers with
`h.framework.emitEvent(KEY, payload)` or call the plugin command that emits.
`h.advance(ms)` moves the virtual clock when timers or cooldowns are involved.
