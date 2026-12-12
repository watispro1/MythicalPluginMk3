import type { ModalSubmitInteraction } from "discord.js";
import { type ComponentContext, type ComponentDefinition } from "./types.mjs";
import type { ConfigSchema } from "./config/schema.mjs";
import { type Repliable } from "./reply.mjs";
export interface ModalFieldRule {
    readonly id: string;
    readonly required?: boolean;
    readonly minLength?: number;
    readonly maxLength?: number;
}
export interface ModalDefinition<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentDefinition<S>, "run"> {
    readonly fields?: readonly ModalFieldRule[];
    run(ctx: ComponentContext<S> & {
        readonly values: Record<string, string>;
    }): Promise<void> | void;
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
export declare function defineModal<S extends ConfigSchema = ConfigSchema>(def: ModalDefinition<S>): ComponentDefinition<S>;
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
/** Send an initial ephemeral reply and a follow-up message cleanly without throwing. */
export declare function replyAndFollowUp(interaction: Repliable, initial: string, followUp?: string): Promise<boolean>;
