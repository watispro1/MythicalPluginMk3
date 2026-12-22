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

export function parseMessageArgs(input: string): ParsedMessageArgs {
  const raw = typeof input === "string" ? input.trim() : "";
  const args: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let token = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charAt(i);
    if (quote) {
      if (ch === "\\" && i + 1 < raw.length && (raw.charAt(i + 1) === quote || raw.charAt(i + 1) === "\\")) {
        current += raw.charAt(++i);
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      token = true;
    } else if (/\s/.test(ch)) {
      if (token) {
        args.push(current);
        current = "";
        token = false;
      }
    } else {
      current += ch;
      token = true;
    }
  }
  if (token) args.push(current);
  return { raw, args };
}
