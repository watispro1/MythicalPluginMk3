/** The context objects handed to plugin handlers and hooks. */
import type { ChatInputCommandInteraction, Client, ContextMenuCommandInteraction } from "discord.js";
import type { CooldownTracker } from "../cooldowns.mjs";
import type { EventKey, PluginEventHandler } from "../events.mjs";
import type { ServiceKey } from "../services.mjs";
import type { ComponentInteraction, EventContext, FrameworkLogger, LifecycleContext, Plugin, PremiumAccess } from "../types.mjs";
import type { GatePass } from "./gates.mjs";
import type { ResolvedOptions } from "./options.mjs";
import type { Scopes } from "./scope.mjs";
/** The parts of a Framework the contexts call back into. */
export interface ContextRuntime {
    readonly options: ResolvedOptions;
    readonly cooldowns: CooldownTracker;
    customId(plugin: string, handler: string, ...args: string[]): string;
    pluginConfig(plugin: string, guildId: string | null): Promise<Readonly<Record<string, unknown>>>;
    setPluginConfig(plugin: string, guildId: string, patch: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>>;
    pluginEnabledIn(plugin: string, guildId: string | null): Promise<boolean>;
    /** The plugin's scoped logger. */
    pluginLogger(plugin: string): FrameworkLogger;
    service<T = unknown>(key: ServiceKey<T> | string): T | undefined;
    requireService<T = unknown>(key: ServiceKey<T> | string): T;
    emitEvent<T>(key: EventKey<T> | string, payload: T): Promise<number>;
    onPluginEvent<T>(plugin: Plugin, key: EventKey<T> | string, handler: PluginEventHandler<T>): () => void;
    readonly scopes: Scopes;
}
/** The fields commands, context menus, components and message commands share. */
export declare function baseContext(rt: ContextRuntime, plugin: Plugin, ids: {
    readonly guildId: string | null;
    readonly userId: string;
}, pass: GatePass, replyPrivately: (content: string) => Promise<boolean>): {
    plugin: string;
    guildId: string | null;
    userId: string;
    config: import("../index.mjs").ConfigOf<Readonly<Record<string, import("../index.mjs").Field<unknown>>>>;
    configIssues: readonly import("../index.mjs").Issue[];
    level: number;
    branding: import("../index.mjs").Branding;
    premium: PremiumAccess;
    log: FrameworkLogger;
    customId: (handler: string, ...args: string[]) => string;
    replyPrivately: (content: string) => Promise<boolean>;
    useCooldown: (key: string, ms: number) => number | null;
    service: <T = unknown>(key: ServiceKey<T> | string) => T | undefined;
    requireService: <T = unknown>(key: ServiceKey<T> | string) => T;
    emitEvent: <T>(key: EventKey<T> | string, payload: T) => Promise<number>;
};
/** The fields commands, context menus and components share. */
export declare function interactionContext(rt: ContextRuntime, plugin: Plugin, interaction: ComponentInteraction | ChatInputCommandInteraction | ContextMenuCommandInteraction, pass: GatePass): {
    plugin: string;
    guildId: string | null;
    userId: string;
    config: import("../index.mjs").ConfigOf<Readonly<Record<string, import("../index.mjs").Field<unknown>>>>;
    configIssues: readonly import("../index.mjs").Issue[];
    level: number;
    branding: import("../index.mjs").Branding;
    premium: PremiumAccess;
    log: FrameworkLogger;
    customId: (handler: string, ...args: string[]) => string;
    replyPrivately: (content: string) => Promise<boolean>;
    useCooldown: (key: string, ms: number) => number | null;
    service: <T = unknown>(key: ServiceKey<T> | string) => T | undefined;
    requireService: <T = unknown>(key: ServiceKey<T> | string) => T;
    emitEvent: <T>(key: EventKey<T> | string, payload: T) => Promise<number>;
};
export declare function lifecycleContext(rt: ContextRuntime, plugin: Plugin): LifecycleContext;
export declare function eventContext(rt: ContextRuntime, plugin: Plugin, client: Client): EventContext;
