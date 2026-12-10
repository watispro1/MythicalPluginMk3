# Dependencies, switches and config hooks

Back to the [README](../README.md). Everything here arrived in 0.2.0; the
last section covers what 0.4.0 added for cooldowns.

## Dependencies

A plugin lists the plugins it needs by name:

```ts
export const shopPlugin = definePlugin({
  name: "shop",
  dependsOn: ["economy"],
  onLoad: async (ctx) => { /* economy's onLoad has already run */ },
});
```

The registry puts every plugin after the plugins it depends on and otherwise
keeps the order you listed them in, so a bot without `dependsOn` sees its own
order. `framework.registry.plugins` is that order.

Startup fails with a `DefinitionError` when a dependency isn't in the plugin
list, when a plugin depends on itself, or when there is a cycle; the message
spells the cycle out (`dependency cycle: a -> b -> a`).

Hooks run in this order:

| Stage | Order | When a plugin fails |
| --- | --- | --- |
| `onLoad` | dependencies first | its dependents are skipped and listed as skipped |
| `onReady` | dependencies first | the same |
| `onUnload` | dependents first | every plugin's hook still runs |

All failures of a stage end up in one `LifecycleError`. A skipped plugin's
entry in `failures` has an error with code `dependency_failed`.

`registry.dependencies(name)` and `registry.dependents(name)` say who needs
whom, for an admin page or a status command.

## Turning a plugin off for the whole bot

```ts
await framework.disablePlugin("economy");
framework.isPluginEnabled("economy"); // false
await framework.enablePlugin("economy");
```

While a plugin is off:

- its event listeners are removed from the client (they come back when it is
  turned on, if the framework is attached);
- its commands and components answer with `messages.pluginDisabled(label, "bot")`;
- autocomplete for its commands returns no choices.

Its commands stay registered with Discord, so the command list doesn't change
under your users. `onDisable` runs after the listeners are removed, and
`onEnable` after they are back. Both return `false` when nothing changed.

Turning off a plugin that an enabled plugin depends on throws a
`FrameworkError` with code `plugin_in_use`; turn the dependents off first.
Turning one on while a dependency is off throws `dependency_disabled`.

`disabledPlugins: ["economy"]` in the framework options starts plugins off. A
plugin that is off still goes through `onLoad`, `onReady` and `onUnload`; only
the switch hooks bracket the time it is off.

## Turning a plugin off in one server

```ts
await framework.setPluginEnabledIn("economy", guildId, false);
await framework.pluginEnabledIn("economy", guildId); // false
await framework.disabledPluginsIn(guildId);          // ["economy"]
```

The switches are stored per guild under the reserved `_plugins` key, through
the same store and cache as plugin config. Commands and components answer
with `messages.pluginDisabled(label, "guild")`. A switch that can't be read
follows `onConfigReadError`: `"throw"` fails the interaction, `"defaults"`
treats the plugin as on.

Events can't be filtered for you, because many of them don't belong to one
server. Check in the handler:

```ts
events: {
  guildMemberAdd: async (ctx, member) => {
    if (!(await ctx.enabledIn(member.guild.id))) return;
    // ...
  },
},
```

`canDisable: false` keeps a plugin on in every server, for the plugin that
holds your settings commands, say. `setPluginEnabledIn` refuses to turn it
off, and a stored switch for it is ignored. Bot-wide `disablePlugin` still
works on it.

## Reacting to config changes

```ts
onConfigChange: async (ctx, { guildId, values, previous, changed }) => {
  if (changed.includes("channel")) await rebuildCache(guildId, values.channel);
},
```

It runs after `framework.setPluginConfig` or `ctx.setConfig` saved a change
that actually changed a value. A patch that was rejected, or that set the same
values again, doesn't call it. If the hook throws, the error is logged and the
save stands. Changes made by another process or straight in the database
don't call it.

## Overriding config per server

`overrideConfig` changes a guild's config as plugins see it, without saving
anything. It gets the stored, checked values and returns the keys to replace:

```ts
createFramework({
  // ...
  overrideConfig: async ({ guildId, plugin, values }) => {
    if (plugin === "tags" && !(await billing.isActive(guildId))) {
      return { maxTags: Math.min(Number(values.maxTags), 10) };
    }
  },
});
```

What it returns goes through the plugin's schema. Unknown keys and values that
don't fit are dropped, logged, and listed in the handler's `configIssues`. It
isn't called in DMs, which always get the defaults. `pluginConfig()` and
`ctx.config()` return the overridden values; `setPluginConfig()` and
`ctx.setConfig()` return what was saved.

## Commands the host bot owns

A bot that runs plugins next to commands of its own can list those names:

```ts
createFramework({ reservedCommands: ["help", "settings"], /* ... */ });
```

A plugin that defines one of them fails at startup with
`/help is defined by plugin info and by the host bot (reservedCommands)`.

## Cooldowns a plugin keeps itself

Command and component cooldowns are declared on the definition. For anything
else, every context has `useCooldown(key, ms)`:

```ts
events: {
  messageCreate: async (ctx, message) => {
    if (ctx.useCooldown(`xp:${message.author.id}`, 60_000) !== null) return;
    await grantXp(message.author.id);
  },
},
```

It returns `null` and starts the cooldown when the key is free, or the whole
seconds left. Keys belong to the plugin, so two plugins can use the same key
without sharing it. Like the declared cooldowns, these live in memory and
reset when the bot restarts.

### Reading and clearing cooldowns (0.4.0)

`framework.cooldowns` is the `CooldownTracker` behind every cooldown. Two
calls help admin commands and tests:

```ts
framework.cooldowns.remaining("ping:user:200000000000000002"); // ms left, 0 when free; starts nothing
framework.cooldowns.clear("ping:");      // every bucket of /ping; returns how many were removed
framework.cooldowns.clear("economy#");   // every useCooldown key of the economy plugin
framework.cooldowns.clear();             // all of them
```

Declared cooldowns use keys like `ping:user:<id>`, `ping:guild:<id>` or
`greet/again:user:<id>`; `useCooldown` keys are `<plugin>#<your key>`.
`framework.diagnostics().activeCooldowns` reports how many are tracked.
