/**
 * Turns a discord.js Message into the reply and member facts that gates and
 * contexts already read from interactions, so message commands reuse the same
 * checks without a separate code path.
 */
import type { Message } from "discord.js";
import type { Repliable } from "../reply";

interface BitfieldLike {
  readonly bitfield?: unknown;
}

function bitfieldOf(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "object" && value !== null) {
    const bits = (value as BitfieldLike).bitfield;
    if (typeof bits === "bigint") return bits;
  }
  return null;
}

export interface MessageTarget extends Repliable {
  readonly user: { readonly id: string };
  readonly guildId: string | null;
  readonly channelId: string | null;
  readonly memberPermissions: { readonly bitfield: bigint } | null;
  readonly member: unknown;
  readonly guild: { readonly ownerId: string } | null;
  readonly appPermissions?: { readonly bitfield: bigint };
}

/**
 * The reply surface and member facts for one message. `reply()` answers the
 * command message and later replies go to the channel; mentions never ping.
 * Nothing is ever ephemeral, since text channels have no private messages.
 */
export function messageTarget(message: Message): MessageTarget {
  const guild = (message.guild ?? null) as {
    readonly ownerId?: string;
    readonly members?: { readonly me?: { readonly permissions?: unknown } | null } | null;
  } | null;
  const member = (message.member ?? null) as { readonly permissions?: unknown } | null;
  const perms = bitfieldOf(member?.permissions);
  const appPerms = bitfieldOf(guild?.members?.me?.permissions);
  let replied = false;
  const allowedMentions = { parse: [] as [] };
  const send = async (content: string): Promise<unknown> => {
    const channel = message.channel as { send?: (options: unknown) => Promise<unknown> } | null;
    if (!channel || typeof channel.send !== "function") throw new Error("This message's channel cannot receive replies");
    return channel.send({ content, allowedMentions });
  };
  const target: MessageTarget = {
    get replied() {
      return replied;
    },
    deferred: false,
    ephemeral: null,
    user: { id: message.author.id },
    guildId: message.guildId ?? null,
    channelId: message.channelId ?? null,
    memberPermissions: perms === null ? null : { bitfield: perms },
    member,
    guild: guild ? { ownerId: guild.ownerId ?? "" } : null,
    ...(appPerms === null ? {} : { appPermissions: { bitfield: appPerms } }),
    async reply(options) {
      const out = await message.reply({ content: options.content, allowedMentions });
      replied = true;
      return out;
    },
    followUp(options) {
      return send(options.content);
    },
    editReply(options) {
      return send(options.content);
    },
  };
  return target;
}
