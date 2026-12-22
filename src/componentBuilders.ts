import type { AnySelectMenuInteraction, ButtonInteraction } from "discord.js";
import type { ConfigSchema } from "./config/schema";
import { defineComponent, type ComponentContext, type ComponentDefinition } from "./types";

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
export function defineButton<S extends ConfigSchema = Record<never, never>>(definition: ButtonDefinition<S>): ComponentDefinition<S> {
  return defineComponent<S>({
    ...definition,
    kind: "button",
    run: (ctx) => definition.run(ctx as ButtonContext<S>),
  });
}

/** Define a versioned select-menu handler with `ctx.interaction` narrowed to `AnySelectMenuInteraction`. */
export function defineSelectMenu<S extends ConfigSchema = Record<never, never>>(definition: SelectMenuDefinition<S>): ComponentDefinition<S> {
  return defineComponent<S>({
    ...definition,
    kind: "select",
    run: (ctx) => definition.run(ctx as SelectMenuContext<S>),
  });
}
