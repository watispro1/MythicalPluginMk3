export interface AutocompleteChoice {
  readonly name: string;
  readonly value: string;
}

const MAX_CHOICES = 25;
const MAX_TEXT = 100;

function trimChoice(name: string, value: string): AutocompleteChoice {
  return {
    name: name.slice(0, MAX_TEXT),
    value: value.slice(0, MAX_TEXT),
  };
}

/** Filter and rank choices against a typed query, respecting Discord's 25-choice / 100-char caps. */
export function filterChoices(
  items: readonly AutocompleteChoice[],
  query: string,
  limit = MAX_CHOICES,
): AutocompleteChoice[] {
  const q = query.trim().toLowerCase();
  const cap = Math.max(1, Math.min(MAX_CHOICES, Math.floor(limit)));
  const starts: AutocompleteChoice[] = [];
  const contains: AutocompleteChoice[] = [];
  for (const item of items) {
    const n = item.name.toLowerCase();
    const v = item.value.toLowerCase();
    if (!q || n.startsWith(q) || v.startsWith(q)) starts.push(trimChoice(item.name, item.value));
    else if (n.includes(q) || v.includes(q)) contains.push(trimChoice(item.name, item.value));
  }
  return [...starts, ...contains].slice(0, cap);
}

/** Build autocomplete choices from guild member snapshots. */
export function memberChoices(
  members: Iterable<{ readonly id: string; readonly displayName?: string; readonly user?: { readonly username: string } }>,
  query: string,
): AutocompleteChoice[] {
  const list: AutocompleteChoice[] = [];
  for (const m of members) {
    const label = m.displayName || m.user?.username || m.id;
    list.push({ name: `${label} (${m.id})`, value: m.id });
  }
  return filterChoices(list, query);
}

/** Build autocomplete choices from guild roles (excluding @everyone by default). */
export function roleChoices(
  roles: Iterable<{ readonly id: string; readonly name: string; readonly managed?: boolean }>,
  query: string,
  options: { readonly includeManaged?: boolean } = {},
): AutocompleteChoice[] {
  const list: AutocompleteChoice[] = [];
  for (const r of roles) {
    if (r.name === "@everyone") continue;
    if (!options.includeManaged && r.managed) continue;
    list.push({ name: `@${r.name}`, value: r.id });
  }
  return filterChoices(list, query);
}

/** Build autocomplete choices from guild channels. */
export function channelChoices(
  channels: Iterable<{ readonly id: string; readonly name: string }>,
  query: string,
): AutocompleteChoice[] {
  const list: AutocompleteChoice[] = [];
  for (const c of channels) {
    list.push({ name: `#${c.name}`, value: c.id });
  }
  return filterChoices(list, query);
}
