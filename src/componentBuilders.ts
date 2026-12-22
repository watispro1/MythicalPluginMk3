import type { AnySelectMenuInteraction, ButtonInteraction } from "discord.js";
import type { ConfigSchema } from "./config/schema";
import { defineComponent, type ComponentContext, type ComponentDefinition } from "./types";

export interface ButtonContext<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentContext<S>, "interaction"> {
  readonly interaction: ButtonInteraction;
}

export interface SelectMenuContext<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentContext<S>, "interaction"> {
  readonly interaction: AnySelectMenuInteraction;
}

export interface ButtonDefinition<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentDefinition<S>, "run"> {
  run(ctx: ButtonContext<S>): Promise<void>;
}

export interface SelectMenuDefinition<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentDefinition<S>, "run"> {
  run(ctx: SelectMenuContext<S>): Promise<void>;
}

const STALE_COMPONENT_FALLBACK = "That button or menu is from an older version and no longer works. Run the command again to get a fresh one.";

/** Define a versioned button handler with `ctx.interaction` narrowed to `ButtonInteraction`. */
export function defineButton<S extends ConfigSchema = Record<never, never>>(definition: ButtonDefinition<S>): ComponentDefinition<S> {
  return defineComponent<S>({
    ...definition,
    async run(ctx) {
      if (typeof ctx.interaction.isButton !== "function" || !ctx.interaction.isButton()) {
        ctx.log.warn(`Button handler ${ctx.plugin}/${definition.name} was called by a non-button interaction.`);
        await ctx.replyPrivately(STALE_COMPONENT_FALLBACK);
        return;
      }
      await definition.run(ctx as ButtonContext<S>);
    },
  });
}

/** Define a versioned select-menu handler with `ctx.interaction` narrowed to `AnySelectMenuInteraction`. */
export function defineSelectMenu<S extends ConfigSchema = Record<never, never>>(definition: SelectMenuDefinition<S>): ComponentDefinition<S> {
  return defineComponent<S>({
    ...definition,
    async run(ctx) {
      if (typeof ctx.interaction.isAnySelectMenu !== "function" || !ctx.interaction.isAnySelectMenu()) {
        ctx.log.warn(`Select menu handler ${ctx.plugin}/${definition.name} was called by a non-select interaction.`);
        await ctx.replyPrivately(STALE_COMPONENT_FALLBACK);
        return;
      }
      await definition.run(ctx as SelectMenuContext<S>);
    },
  });
}
