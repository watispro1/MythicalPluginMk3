import { Client, GatewayIntentBits } from "discord.js";
import {
  MemoryConfigStore,
  attachGuildLifecycle,
  createFramework,
  defineCommand,
  definePlugin,
} from "mythicalpluginmk3";
import { createScheduler } from "mythicalpluginmk3/scheduler";

const scheduler = createScheduler();

export const remindersPlugin = definePlugin({
  name: "reminders",
  meta: { category: "utility" },
  commands: [
    defineCommand({
      name: "remind",
      description: "Schedule a quick 5-second test reminder.",
      async run(ctx) {
        await scheduler.scheduleOnce(`remind:${ctx.userId}:${Date.now()}`, 5_000, () => {
          ctx.log.info(`Reminder fired for ${ctx.userId}`);
        });
        await ctx.replyPrivately("Reminder scheduled for 5 seconds from now.");
      },
    }),
  ],
  onUnload() {
    scheduler.stopAll();
  },
});

export function createUtilitySchedulerBot() {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  const framework = createFramework({
    branding: { name: "Utility Scheduler Example" },
    store: new MemoryConfigStore(),
    plugins: [remindersPlugin],
  });
  framework.attach(client, { interactions: true });
  attachGuildLifecycle(client, framework, {
    onGuildJoin(guild) {
      if (!client.shard || client.shard.ids.includes(0)) {
        framework.options.logger.info(`Joined guild ${guild.id}`);
      }
    },
    onGuildLeave(guild) {
      framework.options.logger.info(`Left guild ${guild.id}; config cache cleared`);
    },
  });
  return { client, framework, scheduler };
}
