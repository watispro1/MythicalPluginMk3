export type HandlerKind = "command" | "component" | "context-menu" | "event";
export type HandlerTemplateLanguage = "ts" | "esm" | "cjs";
export interface HandlerTemplateOptions {
    readonly kind: HandlerKind;
    readonly name: string;
    readonly language?: HandlerTemplateLanguage;
}
/** File name without the extension, e.g. "greet-user" or "guild-member-add". */
export declare function handlerBaseName(options: HandlerTemplateOptions): string;
export declare function handlerFileName(options: HandlerTemplateOptions): string;
export declare function handlerTestFileName(options: HandlerTemplateOptions): string;
/** The handler source file for `options`. Throws an Error listing every problem when the options are bad. */
export declare function generateHandlerSource(options: HandlerTemplateOptions): string;
/** A node:test file that runs the generated standalone handler through the test harness. */
export declare function generateHandlerTestSource(options: HandlerTemplateOptions): string;
