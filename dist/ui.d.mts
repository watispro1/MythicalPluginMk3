import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type ModalSubmitInteraction } from "discord.js";
import { type ComponentContext, type ComponentDefinition } from "./types.mjs";
import type { ConfigSchema } from "./config/schema.mjs";
export interface ModalFieldRule {
    readonly id: string;
    readonly required?: boolean;
    readonly minLength?: number;
    readonly maxLength?: number;
}
export interface ModalContext<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentContext<S>, "interaction"> {
    readonly interaction: ModalSubmitInteraction;
    readonly values: Record<string, string>;
}
export interface ModalDefinition<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentDefinition<S>, "run"> {
    readonly fields?: readonly ModalFieldRule[];
    run(ctx: ModalContext<S>): Promise<void> | void;
}
/** Read and validate modal text inputs against declarative field rules. */
export declare function readModalFields(interaction: Pick<ModalSubmitInteraction, "fields">, rules: readonly ModalFieldRule[]): {
    readonly ok: true;
    readonly values: Record<string, string>;
} | {
    readonly ok: false;
    readonly errors: string[];
};
/** Define a versioned modal submit component with typed field extraction and validation. */
export declare function defineModal<S extends ConfigSchema = Record<never, never>>(def: ModalDefinition<S>): ComponentDefinition<S>;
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
export declare function pagedSelectMenu(options: readonly SelectOptionItem[], page?: number, pageSize?: number): PagedSelectResult;
export interface ConfirmButtonsOptions {
    readonly confirmLabel?: string;
    readonly cancelLabel?: string;
    readonly confirmStyle?: ButtonStyle.Primary | ButtonStyle.Success | ButtonStyle.Danger;
    readonly disabled?: boolean;
}
/** Build an ActionRow with Confirm and Cancel buttons wired to versioned customIds. */
export declare function confirmButtons(confirmCustomId: string, cancelCustomId: string, options?: ConfirmButtonsOptions): ActionRowBuilder<ButtonBuilder>;
export interface PageResult<T> {
    readonly page: number;
    readonly totalPages: number;
    readonly totalItems: number;
    readonly hasPrev: boolean;
    readonly hasNext: boolean;
    readonly items: readonly T[];
}
/** Slice any list into clamped, 0-based pages. */
export declare function paginateItems<T>(items: readonly T[], page?: number, pageSize?: number): PageResult<T>;
export interface PaginationButtonsOptions {
    readonly prevLabel?: string;
    readonly nextLabel?: string;
    readonly pageIndicatorCustomId?: string;
}
/** Build an ActionRow with Previous / Page indicator / Next buttons, auto-disabled at the ends. */
export declare function paginationButtons(prevCustomId: string, nextCustomId: string, page: number, totalPages: number, options?: PaginationButtonsOptions): ActionRowBuilder<ButtonBuilder>;
