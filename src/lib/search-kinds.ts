/**
 * Which kinds of results the Search page shows (settings plan, step 4: "a switch per kind"). Every kind is on unless
 * the Owner switched it off on the Search page (the setting searchKindsOff holds the switched-off kinds, one per line).
 */
export const SEARCH_KINDS = ["orders", "customers", "emails", "voicemails", "calls"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export function searchKindsOff(value: unknown): Set<SearchKind> {
  return new Set(String(value ?? "").split("\n").map((s) => s.trim()).filter((k): k is SearchKind => (SEARCH_KINDS as readonly string[]).includes(k)));
}

/** The results with the switched-off kinds emptied (so they neither show nor count). */
export function withoutOffKinds<R extends Record<SearchKind, unknown[]>>(r: R, off: Set<SearchKind>): R {
  const out = { ...r };
  for (const k of off) (out as Record<SearchKind, unknown[]>)[k] = [];
  return out;
}
