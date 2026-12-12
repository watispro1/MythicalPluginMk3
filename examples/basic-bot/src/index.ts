import { Client, Events, GatewayIntentBits, REST } from "discord.js";
import { MemoryConfigStore, createFramework, formatHealth, registerCommands } from "mythicalpluginmk3";
import { greetPlugin } from "./plugins/greet";
import { notesPlugin } from "./plugins/notes";

const token = process.env.DISCORD_TOKEN ?? "";
if (!token) {
  console.error("Set DISCORD_TOKEN (see .env.example).");
  process.exit(1);
}

// MemoryConfigStore forgets everything on restart. Swap in MongoConfigStore
// (see the README) once the bot runs somewhere for real.
const framework = createFramework({
  branding: { name: "Basic Bot", color: 0x5865f2 },
  customIdPrefix: "basic",
  store: new MemoryConfigStore(),
  plugins: [greetPlugin, notesPlugin],
  defaultCooldownMs: 1500,
  botOwnerIds: process.env.OWNER_ID ? [process.env.OWNER_ID] : [],
});

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// The framework answers slash commands, autocomplete, buttons and modals itself.
framework.attach(client, { interactions: true });

async function start(ready: Client<true>): Promise<void> {
  await framework.load();
  await framework.ready(ready);

  const rest = new REST().setToken(token);
  const guildId = process.env.DEV_GUILD_ID;
  const count = await registerCommands(rest, ready.user.id, framework.commandPayloads(), guildId ? { scope: "guild", guildId } : { scope: "global" });
  console.log(`Logged in as ${ready.user.tag}; registered ${count} commands ${guildId ? `in ${guildId}` : "globally"}.`);
  // One line per plugin: status, listeners, running handlers and errors.
  console.log(formatHealth(framework.health()));
}

client.once(Events.ClientReady, (ready) => {
  start(ready).catch((error: unknown) => {
    console.error("Startup failed:", error);
    process.exit(1);
  });
});

async function shutdown(): Promise<void> {
  await framework.unload();
  await client.destroy();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());

void client.login(token);
