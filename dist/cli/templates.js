"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.packageNameFrom = packageNameFrom;
exports.prefixFromBotName = prefixFromBotName;
exports.botScaffold = botScaffold;
/** Files written by CLI `init`: a small TypeScript bot wired to the framework. */
const meta_1 = require("../meta");
const pluginTemplate_1 = require("../pluginTemplate");
const handlerTemplate_1 = require("../handlerTemplate");
/** A safe npm package name from a directory or --name value. */
function packageNameFrom(input) {
    const cleaned = input
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^[._-]+/, "")
        .replace(/-+$/, "")
        .slice(0, 200);
    return cleaned || "bot";
}
/** First part of customIds: letters and digits only, like the framework default. */
function prefixFromBotName(name) {
    return name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16) || "bot";
}
/** Every file of a new bot project, relative to its folder. */
function botScaffold(options) {
    const pkgName = JSON.stringify(meta_1.FRAMEWORK_NAME);
    const pkgRange = `^${meta_1.FRAMEWORK_VERSION}`;
    const botName = options.botName;
    const branding = JSON.stringify(botName);
    const prefix = JSON.stringify(prefixFromBotName(botName));
    const packageJson = {
        name: options.packageName,
        version: "0.1.0",
        private: true,
        description: `A Discord bot built with ${meta_1.FRAMEWORK_NAME}.`,
        license: "MIT",
        main: "dist/index.js",
        scripts: {
            build: "tsc -p tsconfig.json",
            start: "node dist/index.js",
            dev: "node --env-file=.env --import tsx src/index.ts",
        },
        engines: { node: ">=22" },
        dependencies: {
            "discord.js": "^14.28.1",
            [meta_1.FRAMEWORK_NAME]: pkgRange,
        },
        devDependencies: {
            "@types/node": "^22.10.0",
            tsx: "^4.23.15",
            typescript: "~6.0.3",
        },
    };
    const tsconfig = {
        compilerOptions: {
            target: "ES2022",
            module: "CommonJS",
            moduleResolution: "Node",
            esModuleInterop: true,
            forceConsistentCasingInFileNames: true,
            strict: true,
            noUncheckedIndexedAccess: true,
            allowJs: true,
            checkJs: true,
            skipLibCheck: true,
            rewriteRelativeImportExtensions: true,
            rootDir: "src",
            outDir: "dist",
        },
        include: ["src/**/*"],
    };
    const index = `import { Client, Events, GatewayIntentBits, REST } from "discord.js";
import { MemoryConfigStore, createFramework, formatHealth, registerCommands } from ${pkgName};
import { pingCommand } from "./commands/ping";
import { examplePlugin } from "./plugins/example";

const token = process.env.DISCORD_TOKEN ?? "";
if (!token) {
  console.error("Set DISCORD_TOKEN (see .env.example).");
  process.exit(1);
}

// MemoryConfigStore forgets everything on restart. Swap in another ConfigStore
// (see the framework docs) once the bot runs somewhere for real.
const framework = createFramework({
  branding: { name: ${branding}, color: 0x5865f2 },
  customIdPrefix: ${prefix},
  store: new MemoryConfigStore(),
  // Standalone handlers live in app; plugins are listed separately.
  app: { commands: [pingCommand] },
  plugins: [examplePlugin],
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
  const count = await registerCommands(
    rest,
    ready.user.id,
    framework.commandPayloads(),
    guildId ? { scope: "guild", guildId } : { scope: "global" },
  );
  console.log(\`Logged in as \${ready.user.tag}; registered \${count} commands \${guildId ? \`in \${guildId}\` : "globally"}.\`);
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
`;
    const plugin = (0, pluginTemplate_1.generatePluginSource)({
        name: "example",
        description: `Example plugin created by ${meta_1.FRAMEWORK_NAME} init.`,
        language: "ts",
    });
    const command = (0, handlerTemplate_1.generateHandlerSource)({ kind: "command", name: "ping", language: "ts" });
    return [
        { path: "package.json", content: `${JSON.stringify(packageJson, null, 2)}\n` },
        { path: "tsconfig.json", content: `${JSON.stringify(tsconfig, null, 2)}\n` },
        { path: ".env.example", content: "DISCORD_TOKEN=\nOWNER_ID=\nDEV_GUILD_ID=\n" },
        { path: ".gitignore", content: "node_modules/\ndist/\n.env\n" },
        { path: "src/index.ts", content: index },
        { path: "src/commands/ping.ts", content: command },
        { path: "src/plugins/example.ts", content: plugin },
    ];
}
