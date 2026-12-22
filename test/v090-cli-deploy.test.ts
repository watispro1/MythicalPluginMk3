import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCommand, diffCommands, type ReadableCommandRest } from "../src";
import { deployCommands, diffRemoteCommands } from "../src/cli/deploy";

test("diffCommands normalizes raw Discord API command responses so matching commands report unchanged", () => {
  const local = [
    buildCommand({
      name: "ping",
      description: "Ping the bot",
      run: async () => undefined,
    }).toJSON(),
  ];
  const remoteFromDiscord = [
    {
      id: "123456789012345678",
      application_id: "987654321098765432",
      version: "111111111111111111",
      guild_id: "222222222222222222",
      type: 1,
      name: "ping",
      description: "Ping the bot",
      default_member_permissions: null,
      dm_permission: true,
      nsfw: false,
      options: [],
    },
  ];
  const diff = diffCommands(remoteFromDiscord, local);
  assert.deepEqual(diff, { added: [], removed: [], changed: [], unchanged: ["ping"] });
});

test("diffRemoteCommands and deployCommands inspect, skip unchanged, support --dry-run and --force", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mpm3-deploy-"));
  try {
    const modPath = join(dir, "bot.mjs");
    writeFileSync(
      modPath,
      `import { definePlugin } from "${join(__dirname, "..", "dist", "index.mjs").replace(/\\/g, "/")}";
export const p = definePlugin({
  name: "p",
  commands: [
    { name: "hello", description: "Say hello", async run() {} },
    { name: "bye", description: "Say bye", async run() {} },
  ],
});
`,
    );

    const remote: unknown[] = [
      { id: "1", application_id: "111111111111111111", version: "2", type: 1, name: "hello", description: "Say hello", options: [], default_member_permissions: null, nsfw: false },
      { id: "2", application_id: "111111111111111111", version: "3", type: 1, name: "old", description: "Old cmd", options: [] },
    ];
    let putCalls = 0;
    let lastRoute = "";
    const rest: ReadableCommandRest = {
      async get(route) {
        lastRoute = route;
        return remote;
      },
      async put(route, options) {
        putCalls++;
        lastRoute = route;
        return options.body;
      },
    };

    const diffRes = await diffRemoteCommands({
      cwd: dir,
      paths: ["bot.mjs"],
      applicationId: "111111111111111111",
      target: { scope: "guild", guildId: "222222222222222222" },
      rest,
    });
    assert.equal(diffRes.ok, true);
    assert.deepEqual(diffRes.diff, { added: ["bye"], removed: ["old"], changed: [], unchanged: ["hello"] });
    assert.match(lastRoute, /guilds\/222222222222222222\/commands/);

    // Dry-run must not PUT
    const dry = await deployCommands({
      cwd: dir,
      paths: ["bot.mjs"],
      applicationId: "111111111111111111",
      target: { scope: "global" },
      dryRun: true,
      rest,
    });
    assert.equal(dry.ok, true);
    assert.equal(dry.registered, false);
    assert.equal(putCalls, 0);

    // Real deploy PUTs once
    const deployed = await deployCommands({
      cwd: dir,
      paths: ["bot.mjs"],
      applicationId: "111111111111111111",
      target: { scope: "global" },
      rest,
    });
    assert.equal(deployed.ok, true);
    assert.equal(deployed.registered, true);
    assert.equal(putCalls, 1);

    // When remote matches local, deploy skips PUT unless force: true
    remote.length = 0;
    remote.push(
      { id: "1", type: 1, name: "hello", description: "Say hello", options: [] },
      { id: "2", type: 1, name: "bye", description: "Say bye", options: [] },
    );
    const skipped = await deployCommands({
      cwd: dir,
      paths: ["bot.mjs"],
      applicationId: "111111111111111111",
      target: { scope: "global" },
      rest,
    });
    assert.equal(skipped.registered, false);
    assert.equal(putCalls, 1);

    const forced = await deployCommands({
      cwd: dir,
      paths: ["bot.mjs"],
      applicationId: "111111111111111111",
      target: { scope: "global" },
      force: true,
      rest,
    });
    assert.equal(forced.registered, true);
    assert.equal(putCalls, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
