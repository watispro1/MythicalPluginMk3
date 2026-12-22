import type { AnySelectMenuInteraction, ButtonInteraction } from "discord.js";
import type { ConfigSchema } from "./config/schema.mjs";
import { type ComponentContext, type ComponentDefinition } from "./types.mjs";
export interface ButtonContext<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentContext<S>, "interaction"> {
    readonly interaction: ButtonInteraction;
}
export interface SelectMenuContext<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentContext<S>, "interaction"> {
    readonly interaction: AnySelectMenuInteraction;
}
export interface ButtonDefinition<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentDefinition<S>, "run" | "kind"> {
    run(ctx: ButtonContext<S>): Promise<void>;
}
export interface SelectMenuDefinition<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentDefinition<S>, "run" | "kind"> {
    run(ctx: SelectMenuContext<S>): Promise<void>;
}
/** Define a versioned button handler with `ctx.interaction` narrowed to `ButtonInteraction`. */
export declare function defineButton<S extends ConfigSchema = Record<never, never>>(definition: ButtonDefinition<S>): ComponentDefinition<S>;
/** Define a versioned select-menu handler with `ctx.interaction` narrowed to `AnySelectMenuInteraction`. */
export declare function defineSelectMenu<S extends ConfigSchema = Record<never, never>>(definition: SelectMenuDefinition<S>): ComponentDefinition<S>;
