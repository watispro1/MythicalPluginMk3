import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type ModalSubmitInteraction } from "discord.js";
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

export interface ConfirmButtonsOptions {
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly confirmStyle?: ButtonStyle.Primary | ButtonStyle.Success | ButtonStyle.Danger;
  readonly disabled?: boolean;
}

/** Build an ActionRow with Confirm and Cancel buttons wired to versioned customIds. */
export function confirmButtons(
  confirmCustomId: string,
  cancelCustomId: string,
  options: ConfirmButtonsOptions = {},
): ActionRowBuilder<ButtonBuilder> {
  const disabled = options.disabled ?? false;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(confirmCustomId)
      .setLabel(truncateText(options.confirmLabel ?? "Confirm", 80))
      .setStyle(options.confirmStyle ?? ButtonStyle.Danger)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(cancelCustomId)
      .setLabel(truncateText(options.cancelLabel ?? "Cancel", 80))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

export interface PageResult<T> {
  readonly page: number;
  readonly totalPages: number;
  readonly totalItems: number;
  readonly hasPrev: boolean;
  readonly hasNext: boolean;
  readonly items: readonly T[];
}

/** Slice any list into clamped, 0-based pages. */
export function paginateItems<T>(items: readonly T[], page = 0, pageSize = 10): PageResult<T> {
  const size = Number.isFinite(pageSize) ? Math.max(1, Math.floor(pageSize)) : 10;
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  const safePage = Number.isFinite(page) ? Math.max(0, Math.min(totalPages - 1, Math.floor(page))) : 0;
  return {
    page: safePage,
    totalPages,
    totalItems: items.length,
    hasPrev: safePage > 0,
    hasNext: safePage < totalPages - 1,
    items: items.slice(safePage * size, (safePage + 1) * size),
  };
}

export interface PaginationButtonsOptions {
  readonly prevLabel?: string;
  readonly nextLabel?: string;
  readonly pageIndicatorCustomId?: string;
}

/** Build an ActionRow with Previous / Page indicator / Next buttons, auto-disabled at the ends. */
export function paginationButtons(
  prevCustomId: string,
  nextCustomId: string,
  page: number,
  totalPages: number,
  options: PaginationButtonsOptions = {},
): ActionRowBuilder<ButtonBuilder> {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  const safePage = Math.max(0, Math.min(safeTotal - 1, Math.floor(page)));
  const buttons: ButtonBuilder[] = [
    new ButtonBuilder()
      .setCustomId(prevCustomId)
      .setLabel(truncateText(options.prevLabel ?? "Previous", 80))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage <= 0),
  ];
  if (options.pageIndicatorCustomId) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(options.pageIndicatorCustomId)
        .setLabel(`${safePage + 1} / ${safeTotal}`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true),
    );
  }
  buttons.push(
    new ButtonBuilder()
      .setCustomId(nextCustomId)
      .setLabel(truncateText(options.nextLabel ?? "Next", 80))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage >= safeTotal - 1),
  );
  return new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons);
}
