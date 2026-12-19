/**
 * The checks every command and component goes through before its handler:
 * guild-only, plugin switched on, permission level, Premium, button owner,
 * then cooldown. The first failing check answers the member privately and
 * stops the run.
 */
import { type PermissionResolvable } from "discord.js";
import { type CooldownInput, type CooldownTracker } from "../cooldowns.mjs";
import { type Level } from "../permissions.mjs";
import { type ConfigSchema } from "../config/schema.mjs";
import type { ResolvedConfig } from "../config/resolve.mjs";
import type { ConfigService } from "../storage/configService.mjs";
import { type Repliable } from "../reply.mjs";
import type { Plugin } from "../types.mjs";
import type { ResolvedOptions } from "./options.mjs";
import { type InteractionFacts } from "./member.mjs";
export interface GateRuntime {
    readonly options: ResolvedOptions;
    readonly config: ConfigService;
    readonly cooldowns: CooldownTracker;
    /** Whether the plugin is on bot-wide. */
    isPluginEnabled(name: string): boolean;
}
export interface GateInput {
    readonly interaction: InteractionFacts & Repliable;
    readonly plugin: Plugin;
    /** Used for level overrides and the cooldown key: "ping", "tags add" or "plugin/handler". */
    readonly path: string;
    /** How the member sees it named in replies: "/ping". */
    readonly label: string;
    readonly level?: Level;
    readonly cooldown?: CooldownInput;
    readonly premiumOnly?: boolean;
    readonly guildOnly?: boolean;
    /** The only user allowed to use it, when set. */
    readonly ownerId?: string | null;
    /** Bot permissions required to run (checked against interaction.appPermissions when present). */
    readonly botPermissions?: readonly PermissionResolvable[];
}
export interface GatePass {
    readonly config: ResolvedConfig<ConfigSchema>;
    readonly level: number;
    /** Gives the cooldown slot back (call when the handler fails). */
    release(): void;
}
export declare function readOrDefault<T>(rt: GateRuntime, what: string, read: () => Promise<T>, fallback: T): Promise<T>;
/**
 * The level check on its own, without a reply: for autocomplete, which can't
 * answer with a message. Fails closed when the overrides can't be read.
 */
export declare function levelAllows(rt: GateRuntime, interaction: InteractionFacts, path: string, declared: Level | undefined): Promise<boolean>;
export declare function passGates(rt: GateRuntime, input: GateInput): Promise<GatePass | null>;
