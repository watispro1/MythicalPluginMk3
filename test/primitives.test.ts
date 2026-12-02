import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CooldownTracker,
  CUSTOM_ID_MAX,
  LEVELS,
  cooldownKey,
  describeLevel,
  encodeCustomId,
  memberLevel,
  normalizeCooldown,
  parseCustomId,
  permissionOverrideSchema,
  requiredLevel,
  resolveConfig,
  safeReply,
  type MemberSnapshot,
} from "../src";
import { CHANNEL, GUILD, OTHER, ROLE, USER, fakeComponent } from "./fakes";

const ADMIN = 1n << 3n;
const MANAGE_GUILD = 1n << 5n;
const BAN = 1n << 2n;
const SEND = 1n << 11n;

function member(over: Partial<MemberSnapshot> = {}): MemberSnapshot {
  return { userId: USER, roleIds: [], permissions: SEND, isGuildOwner: false, ...over };
}

const overrides = (o: object) => resolveConfig(permissionOverrideSchema, o as Record<string, unknown>).values;

test("levels come from Discord permissions, the guild owner and bot owners", () => {
  assert.equal(memberLevel(member()), LEVELS.everyone);
  assert.equal(memberLevel(member({ permissions: BAN })), LEVELS.moderator);
  assert.equal(memberLevel(member({ permissions: MANAGE_GUILD })), LEVELS.admin);
  assert.equal(memberLevel(member({ permissions: ADMIN | BAN })), LEVELS.admin);
  assert.equal(memberLevel(member({ isGuildOwner: true })), LEVELS.owner);
  assert.equal(memberLevel(member({ permissions: null })), LEVELS.everyone);
  assert.equal(memberLevel(member(), undefined, undefined, [USER]), LEVELS.developer);
});

test("role overrides raise a level; a user override is exact, even downwards", () => {
  assert.equal(memberLevel(member({ roleIds: [ROLE] }), overrides({ roles: { [ROLE]: 60 } })), 60);
  assert.equal(memberLevel(member({ roleIds: [ROLE], permissions: ADMIN }), overrides({ roles: { [ROLE]: 60 } })), LEVELS.admin);
  assert.equal(memberLevel(member({ permissions: ADMIN }), overrides({ users: { [USER]: 10 } })), 10);
  assert.equal(memberLevel(member({ isGuildOwner: true }), overrides({ users: { [USER]: 0 } })), LEVELS.owner, "owners can't be locked out");
});

test("command overrides: exact path first, then the top-level command, then the declared level", () => {
  const o = overrides({ commands: { tags: 50, "tags list": 0, "info/refresh": 100 } });
  assert.equal(requiredLevel("tags add", "everyone", o), 50);
  assert.equal(requiredLevel("tags list", "admin", o), 0);
  assert.equal(requiredLevel("ping", "moderator", o), 50);
  assert.equal(requiredLevel("info/refresh", undefined, o), 100);
  assert.equal(requiredLevel("constructor", undefined, o), 0, "inherited object keys are never read as overrides");
  assert.equal(requiredLevel("toString", 7), 7);
  assert.equal(describeLevel(50), "moderator (50)");
  assert.equal(describeLevel(42), "level 42");
});

test("stored overrides with bad keys or levels are dropped, not trusted", () => {
  const resolved = resolveConfig(permissionOverrideSchema, { users: { notanid: 100 }, commands: { ping: 5000 } });
  assert.deepEqual(resolved.values.users, {});
  assert.deepEqual(resolved.values.commands, {});
  assert.equal(resolved.issues.length, 2);
});

test("cooldown keys: scopes, and DMs never share a guild or channel bucket", () => {
  const ids = { userId: USER, guildId: GUILD, channelId: CHANNEL };
  assert.equal(cooldownKey("ping", "user", ids), `ping:user:${USER}`);
  assert.equal(cooldownKey("ping", "guild", ids), `ping:guild:${GUILD}`);
  assert.equal(cooldownKey("ping", "channel", ids), `ping:channel:${CHANNEL}`);
  assert.equal(cooldownKey("ping", "global", ids), "ping:global");
  assert.equal(cooldownKey("ping", "guild", { ...ids, guildId: null }), `ping:user:${USER}`);
  assert.equal(cooldownKey("ping", "channel", { ...ids, guildId: null }), `ping:user:${USER}`);
  assert.deepEqual(normalizeCooldown(undefined, 1500), { ms: 1500, scope: "user" });
  assert.deepEqual(normalizeCooldown({ ms: 10, scope: "guild" }, 0), { ms: 10, scope: "guild" });
});

test("cooldown tracker reserves before running, reports seconds left and can give a slot back", () => {
  const t = new CooldownTracker();
  assert.equal(t.reserve("k", 2_500, 0), null);
  assert.equal(t.reserve("k", 2_500, 100), 3);
  assert.equal(t.reserve("k", 2_500, 2_499), 1);
  assert.equal(t.reserve("k", 2_500, 2_500), null);
  t.release("k");
  assert.equal(t.reserve("k", 2_500, 2_501), null);
  assert.equal(t.reserve("none", 0, 0), null);
  assert.equal(t.size, 1, "a zero cooldown stores nothing");
  t.reserve("old", 10, 3_000);
  t.reserve("new", 10, 200_000);
  assert.equal(t.size, 1, "expired entries are swept; only the newest is left");
});

test("customIds round-trip with escaped arguments and versions", () => {
  const id = encodeCustomId("mybot", "info", "refresh", 2, [USER, "a:b%c"]);
  assert.equal(id, `mybot:info:refresh:v2:${USER}:a%3Ab%25c`);
  assert.deepEqual(parseCustomId("mybot", id), { plugin: "info", handler: "refresh", version: 2, args: [USER, "a:b%c"] });
  assert.deepEqual(parseCustomId("mybot", "mybot:info:refresh:v1")?.args, []);
  assert.equal(parseCustomId("mybot", "ping_refresh"), null);
  assert.equal(parseCustomId("mybot", "mybotx:info:refresh:v1"), null);
  assert.equal(parseCustomId("mybot", "mybot:info:refresh:1"), null);
  assert.equal(parseCustomId("mybot", "mybot:info:refresh:v0"), null);
  assert.equal(parseCustomId("mybot", "mybot:Info:refresh:v1"), null);
});

test("customIds that Discord would reject are refused when made", () => {
  assert.throws(() => encodeCustomId("mybot", "info", "refresh", 1, ["x".repeat(CUSTOM_ID_MAX)]), /Discord allows 100/);
  assert.throws(() => encodeCustomId("mybot", "info", "Bad", 1), /Bad customId part/);
  assert.throws(() => encodeCustomId("mybot", "info", "ok", 0), /version/);
});

test("safeReply picks reply, edit or follow-up and never throws", async () => {
  const fresh = fakeComponent("x");
  assert.equal(await safeReply(fresh, `hi <@${OTHER}>`), true);
  assert.deepEqual(fresh.sent[0], { kind: "reply", content: `hi <@${OTHER}>`, ephemeral: true });
  assert.equal(await safeReply(fresh, "again"), true);
  assert.equal(fresh.sent[1]?.kind, "followUp");
  const deferred = fakeComponent("x");
  deferred.deferred = true;
  await safeReply(deferred, "late");
  assert.equal(deferred.sent[0]?.kind, "editReply");
  assert.equal(await safeReply(fakeComponent("x", { failReplies: true }), "lost"), false);
});
