# Text (prefix) commands

`defineMessageCommand` defines a command that runs from a chat message such as
`!ban Ada spam`. Add it to a plugin's `messageCommands` or to the app:

```ts
import { defineMessageCommand, definePlugin, field } from "mythicalpluginmk3";

const config = { reply: field.string("Done") };

const ban = defineMessageCommand<typeof config>({
  name: "ban",
  aliases: ["b"],
  description: "Remove a member",
  usage: "<member> [reason]",
  level: "moderator",
  guildOnly: true,
  botPermissions: ["BanMembers"],
  cooldown: { ms: 5000, scope: "user" },
  async run(ctx) {
    const [member, ...reason] = ctx.args;
    await ctx.replyPrivately(`${ctx.config.reply}: ${member} (${reason.join(" ") || "no reason"})`);
  },
});

export const moderation = definePlugin({ name: "moderation", config, messageCommands: [ban] });
```

For a bot without plugins, pass it in the app:

```ts
const framework = createFramework({
  branding: { name: "Mybot" },
  store: new MemoryConfigStore(),
  prefix: ["!", "?"],
  app: { messageCommands: [ban] },
});
```

## Definition fields

- `name`: 1-32 lowercase letters, digits, `-` or `_`.
- `aliases`: optional other names; each follows the name rule. Names and
  aliases are looked up without regard to case.
- `description` and `usage`: optional text for help pages.
- `level`, `cooldown`, `premiumOnly`, `guildOnly` and `botPermissions`: the
  same gates as slash commands.
- `run(ctx)`: runs the command.

A name or alias can be used by only one plugin. The same name may be used by a
slash command and a text command, because Discord and the prefix router keep
separate namespaces. `validatePlugin` and `validateRegistry` report every
problem in one `DefinitionError`.

## Prefixes and arguments

The framework option `prefix` sets the prefix: a string (default `"!"`) or a
list such as `["!", "?"]`. The longest matching prefix wins. The prefix must be
followed directly by the command name: `!ping`. Messages from bots are ignored,
and messages that do not start with a known prefix and command return `false`.

The handler context adds these fields to the shared handler context:

- `message`: the discord.js `Message`.
- `commandName`: the real command name.
- `matchedName`: the name or alias that was typed.
- `prefix`: the prefix that matched.
- `rawArgs`: the trimmed text after the command name.
- `args`: the arguments, split on whitespace. `"double"` or `'single'` quotes
  keep spaces in one argument, and inside quotes a backslash escapes a quote
  or a backslash. `""` is an empty argument; an unclosed quote runs to the end.

`parseMessageArgs(text)` is exported for the same parser outside a handler.

`ctx.replyPrivately(content)` replies to the command message without pinging
mentions. Text channels have no private messages, so the reply is visible to
the channel. Later calls go to the channel.

## Gates, overrides and middleware

Text commands pass the same checks as slash commands: plugin enabled bot-wide
and in the guild, `guildOnly`, permission level, Premium, `botPermissions`
against the bot member's permissions, then cooldown. Member levels come from
guild permissions, the guild owner and bot owners, exactly as for slash
commands.

Permission overrides use `message <name>` for one text command, or `message`
for every text command in the guild:

```ts
await framework.setPermissionOverrides(guildId, {
  commands: { message: 50, "message ban": 100 },
});
```

Middleware sees `kind: "messageCommand"` and the path `message <name>`. For
that kind `ctx.message` is set and `ctx.interaction` is undefined. Metrics
record the same kind and path.

Failures are logged with an error id, sent to the member with
`messages.failed`, and passed to the plugin's `onError` with a `where` such as
`messageCommand !ban`. The cooldown slot is given back.

## Routing and tests

- `framework.attach(client, { messages: true })` adds the `messageCreate`
  listener. Use `{ messages: true, interactions: true }` for a bot that lets
  the framework route both.
- `framework.handleMessage(message)` runs the command and answers errors;
  `framework.runMessage(message)` rethrows them. Both return `false` for
  messages the framework does not own, so your own router can handle the rest.
- `framework.registry.messageCommand(name)` reads a command by its real name,
  `resolveMessageCommand(nameOrAlias)` includes aliases, and
  `allMessageCommands()` lists them all.

In tests, `mockMessage(content, options)` makes a message and the harness has
`h.message("!ban Ada spam")` and `session.message(...)`:

```ts
const h = await createTestHarness({ plugins: [moderation] });
const result = await h.message("!b Ada spam", { permissions: PermissionFlagsBits.ManageMessages });
// result.lastReply, result.replies, result.error
await h.dispose();
```

`mythical validate` finds exported text commands made with
`defineMessageCommand` and config modules that export `messageCommands`.
