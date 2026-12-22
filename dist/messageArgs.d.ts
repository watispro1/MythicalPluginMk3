/**
 * Splits the text after a message command name into arguments. Whitespace
 * separates arguments; `"double"` and `'single'` quotes keep spaces inside
 * one argument, and a backslash escapes a quote or backslash inside quotes.
 * An unclosed quote runs to the end of the input. An empty quoted string
 * (`""`) is an argument with an empty value.
 */
export interface ParsedMessageArgs {
    /** The input after trimming, unchanged. */
    readonly raw: string;
    /** The arguments, in order. */
    readonly args: readonly string[];
}
export declare function parseMessageArgs(input: string): ParsedMessageArgs;
