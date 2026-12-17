/**
 * "Goes well with": dishes that were actually ordered together in the same visit.
 * Pairs seen only once are ignored so a single odd order doesn't become a suggestion.
 */
export function pairings(lines: readonly { group: string; itemId: string }[], limit = 3, minTimes = 2): Record<string, string[]> {
  const visits = new Map<string, Set<string>>();
  for (const l of lines) (visits.get(l.group) ?? visits.set(l.group, new Set()).get(l.group)!).add(l.itemId);

  const counts = new Map<string, Map<string, number>>();
  for (const items of visits.values()) {
    for (const a of items) {
      const row = counts.get(a) ?? counts.set(a, new Map()).get(a)!;
      for (const b of items) if (a !== b) row.set(b, (row.get(b) ?? 0) + 1);
    }
  }
  const out: Record<string, string[]> = {};
  for (const [a, row] of counts) {
    const best = [...row].filter(([, n]) => n >= minTimes).sort((x, y) => y[1] - x[1]).slice(0, limit).map(([id]) => id);
    if (best.length) out[a] = best;
  }
  return out;
}

/** Suggestions for what's in the cart: strongest first, never something already picked. */
export function suggest(pairs: Record<string, string[]>, inCart: readonly string[], limit = 3): string[] {
  const score = new Map<string, number>();
  for (const id of inCart) (pairs[id] ?? []).forEach((other, i) => score.set(other, (score.get(other) ?? 0) + (10 - i)));
  return [...score].filter(([id]) => !inCart.includes(id)).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
}
