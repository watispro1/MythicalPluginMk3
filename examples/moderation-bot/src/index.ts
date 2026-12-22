import { Client, Events, GatewayIntentBits } from "discord.js";
import {
  MemoryConfigStore,
  createFramework,
  defineCommand,
  definePlugin,
  field,
} from "mythicalpluginmk3";
import { createConcurrencyLimiter } from "mythicalpluginmk3/scheduler";

const modLimiter = createConcurrencyLimiter(2);

const modConfig = {
  logChannelId: field.string(""),
  defaultTimeoutMin: field.number(10, { min: 1, max: 10080, integer: true }),
};

export const moderationPlugin = definePlugin({
  name: "moderation",
  meta: { category: "moderation" },
  config: modConfig,
  commands: [
    defineCommand<typeof modConfig>({
      name: "modstatus",
      description: "Show moderation configuration and concurrency status.",
      guildOnly: true,
      level: "moderator",
      async run(ctx) {
        await modLimiter.run(async () => {
          const logTarget = ctx.config.logChannelId ? `<#${ctx.config.logChannelId}>` : "not set";
          await ctx.replyPrivately(
            `Moderation log: ${logTarget} · Default timeout: ${ctx.config.defaultTimeoutMin}m`,
          );
        });
      },
    }),
  ],
});

export function createModerationBot() {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  const framework = createFramework({
    branding: { name: "Moderation Example" },
    store: new MemoryConfigStore(),
    plugins: [moderationPlugin],
  });
  framework.attach(client, { interactions: true });
  client.once(Events.ClientReady, () => void framework.ready(client));
  return { client, framework };
}
