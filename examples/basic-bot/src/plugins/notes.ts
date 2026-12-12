import { definePlugin, field, type LifecycleContext } from "mythicalpluginmk3";

/**
 * Staff notes kept in the plugin's config. Moderators read them, admins write
 * them. The framework checks the member's level for the subcommand before it
 * calls the autocomplete handler, so members below moderator never see the
 * note titles.
 */
const config = {
  notes: field.record(field.string("", { maxLength: 500 }), {}, { maxEntries: 25, keyPattern: /^[a-z0-9-]{1,32}$/ }),
};
type Config = typeof config;

let settings: LifecycleContext<Config> | null = null;

export const notesPlugin = definePlugin({
  name: "notes",
  version: "1.0.0",
  config,
  commands: [
    {
      name: "note",
      description: "Staff notes",
      guildOnly: true,
      level: "moderator",
      subcommands: [
        {
          name: "read",
          description: "Read a note",
          cooldown: { ms: 2000, scope: "user" },
          options: (s) => s.addStringOption((o) => o.setName("title").setDescription("Which note").setRequired(true).setAutocomplete(true)),
          async run(ctx) {
            const title = ctx.interaction.options.getString("title", true);
            const text = ctx.config.notes[title];
            await ctx.replyPrivately(text ? `**${title}**\n${text}` : `There is no note called "${title}".`);
          },
        },
        {
          name: "save",
          description: "Write or replace a note",
          level: "admin",
          options: (s) =>
            s
              .addStringOption((o) => o.setName("title").setDescription("Lowercase letters, digits and dashes").setRequired(true).setMaxLength(32))
              .addStringOption((o) => o.setName("text").setDescription("The note").setRequired(true).setMaxLength(500)),
          async run(ctx) {
            if (!settings || !ctx.guildId) return;
            const title = ctx.interaction.options.getString("title", true);
            const text = ctx.interaction.options.getString("text", true);
            // setConfig checks the whole value against the schema and throws ConfigValidationError when it doesn't fit.
            await settings.setConfig(ctx.guildId, { notes: { ...ctx.config.notes, [title]: text } });
            await ctx.replyPrivately(`Saved "${title}".`);
          },
        },
      ],
      async autocomplete(interaction, ctx) {
        const typed = interaction.options.getFocused().toLowerCase();
        const titles = Object.keys(ctx.config.notes).filter((t) => t.includes(typed));
        await interaction.respond(titles.slice(0, 25).map((t) => ({ name: t, value: t })));
      },
    },
  ],
  onLoad(ctx) {
    settings = ctx;
  },
  onReady(ctx) {
    ctx.log.info(`Notes are ready in ${ctx.client.guilds.cache.size} servers.`);
  },
});
