import type { ModalSubmitInteraction } from "discord.js";
import { defineComponent, type ComponentContext, type ComponentDefinition } from "./types";
import type { ConfigSchema } from "./config/schema";
import { safeReply, type Repliable } from "./reply";
import { truncateText } from "./autocomplete";

export interface ModalFieldRule {
  readonly id: string;
  readonly required?: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
}

export interface ModalDefinition<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentDefinition<S>, "run"> {
  readonly fields?: readonly ModalFieldRule[];
  run(ctx: ComponentContext<S> & { readonly values: Record<string, string> }): Promise<void> | void;
}

/** Read and validate modal text inputs against declarative field rules. */
export function readModalFields(
  interaction: Pick<ModalSubmitInteraction, "fields">,
  rules: readonly ModalFieldRule[],
): { readonly ok: true; readonly values: Record<string, string> } | { readonly ok: false; readonly errors: string[] } {
  const values: Record<string, string> = {};
  const errors: string[] = [];
  for (const rule of rules) {
    let raw: string;
    try {
      raw = interaction.fields.getTextInputValue(rule.id).trim();
    } catch {
      raw = "";
    }
    values[rule.id] = raw;
    if (!raw) {
      // An optional field left empty is fine whatever its length rules say.
      if (rule.required) errors.push(`${rule.id} is required.`);
      continue;
    }
    if (rule.minLength !== undefined && raw.length < rule.minLength) errors.push(`${rule.id} must be at least ${rule.minLength} characters.`);
    if (rule.maxLength !== undefined && raw.length > rule.maxLength) errors.push(`${rule.id} must be at most ${rule.maxLength} characters.`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, values };
}

/** Define a versioned modal submit component with typed field extraction and validation. */
export function defineModal<S extends ConfigSchema = ConfigSchema>(def: ModalDefinition<S>): ComponentDefinition<S> {
  const rules = def.fields ?? [];
  return defineComponent<S>({
    ...def,
    async run(ctx) {
      const interaction = ctx.interaction as ModalSubmitInteraction;
      // A button or menu whose customId points at a modal handler carries no fields.
      if (!interaction.fields || typeof interaction.fields.getTextInputValue !== "function") {
        ctx.log.warn(`Modal handler ${ctx.plugin}/${def.name} was called by an interaction without modal fields.`);
        await ctx.replyPrivately("That form could not be read. Please open it again.");
        return;
      }
      const parsed = readModalFields(interaction, rules);
      if (!parsed.ok) {
        await ctx.replyPrivately(parsed.errors.join("\n"));
        return;
      }
      await def.run({ ...ctx, values: parsed.values });
    },
  });
}

export interface SelectOptionItem {
  readonly label: string;
  readonly value: string;
  readonly description?: string;
}

export interface PagedSelectResult {
  readonly page: number;
  readonly totalPages: number;
  readonly options: readonly SelectOptionItem[];
}

/** Slice select-menu options into Discord's 25-option page limit (100-char labels/values). */
export function pagedSelectMenu(options: readonly SelectOptionItem[], page = 0, pageSize = 25): PagedSelectResult {
  const size = Number.isFinite(pageSize) ? Math.max(1, Math.min(25, Math.floor(pageSize))) : 25;
  const totalPages = Math.max(1, Math.ceil(options.length / size));
  const safePage = Number.isFinite(page) ? Math.max(0, Math.min(totalPages - 1, Math.floor(page))) : 0;
  const slice = options.slice(safePage * size, (safePage + 1) * size).map((o) => ({
    label: truncateText(o.label, 100),
    value: truncateText(o.value, 100),
    ...(o.description ? { description: truncateText(o.description, 100) } : {}),
  }));
  return { page: safePage, totalPages, options: slice };
}

/** Send an initial ephemeral reply and a follow-up message cleanly without throwing. */
export async function replyAndFollowUp(
  interaction: Repliable,
  initial: string,
  followUp?: string,
): Promise<boolean> {
  const first = await safeReply(interaction, initial);
  if (!first) return false;
  if (!followUp) return true;
  return safeReply(interaction, followUp);
}
