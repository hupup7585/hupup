/**
 * Main, Dec 3, 2026: the migrator only runs a migration dated ("when" in drizzle/meta/_journal.json) later than the last
 * one it ran, and skips an earlier-dated one without a word. On Dec 3 Other's 0124 and 0125 were dated before Books'
 * 0126-0133, which went live first, so they were skipped on production (the error_log table was missing). The deploy now
 * stops before migrating when a migration not yet applied is dated at or before the last applied one, naming it, so the
 * live site stays on its last good deploy until the date is fixed. Repaired ones are listed in REPAIRED.
 */
export const REPAIRED = new Set([
  "0016_call_events", // 0023 restored its table (Nov 9)
  "0124_lookup_indexes", // 0156 runs the same statements (Dec 3)
  "0125_error_log", // 0156 runs the same statements (Dec 3)
]);

export type JournalEntry = { tag: string; when: number };

/** The migrations the migrator would skip: not applied, not repaired, and dated at or before the last applied one. */
export function datedTooEarly(journal: JournalEntry[], applied: Set<string>, lastAppliedWhen: number | null): JournalEntry[] {
  if (lastAppliedWhen === null) return [];
  return journal.filter((e) => !applied.has(e.tag) && !REPAIRED.has(e.tag) && e.when <= lastAppliedWhen);
}
