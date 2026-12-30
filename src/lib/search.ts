/**
 * Splits a typed search into words. Characters outside the safe set (which would break a PostgREST filter)
 * act as separators, so "Rivera, Ana" and "O'Brien" still find their matches.
 */
export function searchWords(q: string | undefined): string[] {
  return (q ?? "").split(/[^\p{L}\p{N}@.\-_]+/u).filter(Boolean);
}

/** One PostgREST `or` filter per word. Chained together, every word must appear in at least one of the columns. */
export function searchFilters(q: string | undefined, columns: readonly string[]): string[] {
  return searchWords(q).map((word) => columns.map((c) => `${c}.ilike.%${word}%`).join(","));
}
