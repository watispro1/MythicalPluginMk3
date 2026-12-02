/** Stand-ins for discord.js interactions: just the fields the framework reads, plus a record of replies. */
import type { AutocompleteInteraction, ChatInputCommandInteraction } from "discord.js";
import type { ComponentInteraction } from "../src/types";

export const GUILD = "100000000000000001";
export const USER = "200000000000000002";
export const OTHER = "200000000000000003";
export const CHANNEL = "300000000000000004";
export const ROLE = "400000000000000005";

export interface Sent {
  kind: "reply" | "followUp" | "editReply";
  content: string;
  ephemeral: boolean;
}

interface FakeBase {
  replied: boolean;
  deferred: boolean;
  sent: Sent[];
}

export interface FakeOptions {
  userId?: string;
  guildId?: string | null;
  channelId?: string | null;
  /** Guild-wide permission bits. */
  permissions?: bigint;
  roleIds?: string[];
  ownerId?: string;
  /** Make every reply call reject, like an expired interaction token. */
  failReplies?: boolean;
}

function base(o: FakeOptions): FakeBase & Record<string, unknown> {
  const sent: Sent[] = [];
  const guildId = o.guildId === undefined ? GUILD : o.guildId;
  const target = {
    replied: false,
    deferred: false,
    sent,
    user: { id: o.userId ?? USER },
    guildId,
    channelId: o.channelId === undefined ? CHANNEL : o.channelId,
    memberPermissions: guildId ? { bitfield: o.permissions ?? 0n } : null,
    member: guildId ? { roles: o.roleIds ?? [] } : null,
    guild: guildId ? { ownerId: o.ownerId ?? "999999999999999999" } : null,
    reply(opts: { content: string; flags?: number }) {
      if (o.failReplies) return Promise.reject(new Error("Unknown interaction"));
      target.replied = true;
      sent.push({ kind: "reply", content: opts.content, ephemeral: opts.flags === 64 });
      return Promise.resolve();
    },
    followUp(opts: { content: string; flags?: number }) {
      if (o.failReplies) return Promise.reject(new Error("Unknown interaction"));
      sent.push({ kind: "followUp", content: opts.content, ephemeral: opts.flags === 64 });
      return Promise.resolve();
    },
    editReply(opts: { content: string }) {
      if (o.failReplies) return Promise.reject(new Error("Unknown interaction"));
      target.replied = true;
      sent.push({ kind: "editReply", content: opts.content, ephemeral: false });
      return Promise.resolve();
    },
  };
  return target;
}

export type FakeCommand = ChatInputCommandInteraction & FakeBase;
export type FakeComponent = ComponentInteraction & FakeBase;

export function fakeCommand(commandName: string, subcommand: string | null = null, o: FakeOptions = {}): FakeCommand {
  return Object.assign(base(o), {
    commandName,
    options: { getSubcommand: () => subcommand },
  }) as unknown as FakeCommand;
}

export function fakeComponent(customId: string, o: FakeOptions = {}): FakeComponent {
  return Object.assign(base(o), { customId }) as unknown as FakeComponent;
}

export type FakeAutocomplete = AutocompleteInteraction & { choices: unknown[][] };

/** An autocomplete request; `choices` records every respond() call. */
export function fakeAutocomplete(commandName: string, subcommand: string | null = null, o: FakeOptions = {}): FakeAutocomplete {
  const choices: unknown[][] = [];
  return Object.assign(base(o), {
    commandName,
    choices,
    options: { getSubcommand: () => subcommand },
    respond(list: unknown[]) {
      choices.push(list);
      return Promise.resolve();
    },
  }) as unknown as FakeAutocomplete;
}

/** A logger that keeps what it was given, so tests can assert nothing was swallowed. */
export function recordingLogger() {
  const lines: Array<{ level: string; message: string }> = [];
  const at = (level: string) => (message: string) => void lines.push({ level, message });
  return { lines, logger: { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") } };
}
