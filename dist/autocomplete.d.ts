export interface AutocompleteChoice {
    readonly name: string;
    readonly value: string;
}
/**
 * Cut text to `max` UTF-16 units without splitting an emoji or other
 * surrogate pair, which Discord would reject.
 */
export declare function truncateText(text: string, max: number): string;
/** Filter and rank choices against a typed query, respecting Discord's 25-choice / 100-char caps. */
export declare function filterChoices(items: readonly AutocompleteChoice[], query: string, limit?: number): AutocompleteChoice[];
/** Build autocomplete choices from guild member snapshots. */
export declare function memberChoices(members: Iterable<{
    readonly id: string;
    readonly displayName?: string;
    readonly user?: {
        readonly username: string;
    };
}>, query: string): AutocompleteChoice[];
/** Build autocomplete choices from guild roles (excluding @everyone by default). */
export declare function roleChoices(roles: Iterable<{
    readonly id: string;
    readonly name: string;
    readonly managed?: boolean;
}>, query: string, options?: {
    readonly includeManaged?: boolean;
}): AutocompleteChoice[];
/** Build autocomplete choices from guild channels. */
export declare function channelChoices(channels: Iterable<{
    readonly id: string;
    readonly name: string;
}>, query: string): AutocompleteChoice[];
