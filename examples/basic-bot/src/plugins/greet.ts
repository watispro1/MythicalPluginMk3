import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from "discord.js";
import { defineCommand, defineComponent, definePlugin, field, type LifecycleContext } from "mythicalpluginmk3";

const config = {
  greeting: field.string("Hello", { minLength: 1, maxLength: 100 }),
  shout: field.boolean(false),
};
type Config = typeof config;

// Commands read config from ctx.config; saving it goes through the plugin's
// lifecycle context, which onLoad hands over once.
let settings: LifecycleContext<Config> | null = null;

const format = (greeting: string, shout: boolean): string => (shout ? greeting.toUpperCase() : greeting);

const hello = defineCommand<Config>({
  name: "hello",
  description: "Say hello",
  cooldown: 3000,
  options: (b) => b.addUserOption((o) => o.setName("who").setDescription("Who to greet")),
  async run(ctx) {
    const who = ctx.interaction.options.getUser("who") ?? ctx.interaction.user;
    const again = new ButtonBuilder()
      .setCustomId(ctx.customId("again", ctx.userId))
      .setLabel("Again")
      .setStyle(ButtonStyle.Secondary);
    await ctx.interaction.reply({
      content: `${format(ctx.config.greeting, ctx.config.shout)}, ${who.toString()}!`,
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(again)],
      allowedMentions: { users: [who.id] },
    });
  },
});

const greeting = defineCommand<Config>({
  name: "greeting",
  description: "Change how /hello greets people",
  guildOnly: true,
  level: "admin",
  subcommands: [
    {
      name: "show",
      description: "Show the current greeting",
      level: "everyone",
      async run(ctx) {
        await ctx.replyPrivately(`The greeting is "${ctx.config.greeting}"${ctx.config.shout ? ", shouted" : ""}.`);
      },
    },
    {
      name: "set",
      description: "Set the greeting",
      options: (s) =>
        s
          .addStringOption((o) => o.setName("text").setDescription("The new greeting").setRequired(true).setMaxLength(100))
          .addBooleanOption((o) => o.setName("shout").setDescription("Shout it")),
      async run(ctx) {
        if (!settings || !ctx.guildId) return;
        const text = ctx.interaction.options.getString("text", true);
        const shout = ctx.interaction.options.getBoolean("shout") ?? ctx.config.shout;
        const saved = await settings.setConfig(ctx.guildId, { greeting: text, shout });
        await ctx.replyPrivately(`Saved. /hello now says "${format(saved.greeting, saved.shout)}".`);
      },
    },
  ],
});

const againButton = defineComponent<Config>({
  name: "again",
  version: 1,
  label: "/hello",
  ownerArg: 0,
  async run(ctx) {
    await ctx.interaction.reply({ content: format(ctx.config.greeting, ctx.config.shout), flags: MessageFlags.Ephemeral });
  },
});

export const greetPlugin = definePlugin({
  name: "greet",
  version: "1.0.0",
  description: "Greetings with a per-server message",
  config,
  commands: [hello, greeting],
  components: [againButton],
  onLoad(ctx) {
    settings = ctx;
  },
  events: {
    guildCreate: (ctx, guild) => ctx.log.info(`Joined ${guild.name} (${guild.id})`),
  },
});
