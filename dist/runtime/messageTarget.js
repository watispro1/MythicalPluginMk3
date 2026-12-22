"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.messageTarget = messageTarget;
function bitfieldOf(value) {
    if (typeof value === "bigint")
        return value;
    if (typeof value === "object" && value !== null) {
        const bits = value.bitfield;
        if (typeof bits === "bigint")
            return bits;
    }
    return null;
}
/**
 * The reply surface and member facts for one message. `reply()` answers the
 * command message and later replies go to the channel; mentions never ping.
 * Nothing is ever ephemeral, since text channels have no private messages.
 */
function messageTarget(message) {
    const guild = (message.guild ?? null);
    const member = (message.member ?? null);
    const perms = bitfieldOf(member?.permissions);
    const appPerms = bitfieldOf(guild?.members?.me?.permissions);
    let replied = false;
    const allowedMentions = { parse: [] };
    const send = async (content) => {
        const channel = message.channel;
        if (!channel || typeof channel.send !== "function")
            throw new Error("This message's channel cannot receive replies");
        return channel.send({ content, allowedMentions });
    };
    const target = {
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
