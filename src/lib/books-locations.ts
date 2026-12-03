import { BooksError } from "@/lib/books";

/**
 * Q18 (built, Abraham's choice): reports by location. Books Options "Locations": empty (today) one location, nothing
 * asked or shown; a list (one per line, up to 10): the Add forms ask which location each entry is for (kept on the
 * entry; a correction keeps it) and Reports shows By Location: money in (before sales tax, less refunds) and money out
 * per location, entries with none as Not Chosen, and the combined total.
 */
export async function locationsNow(): Promise<string[]> {
  const { parseLabelList } = await import("@/lib/books-list-parse");
  return parseLabelList(await (await import("@/lib/books-options")).booksOptionNow("booksLocations"), 10).list;
}

/** The location typed on a form: null when none are listed or none chosen; refused when it is not on the list. */
export async function locationFromForm(raw: string): Promise<string | null> {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const list = await locationsNow();
  const hit = list.find((l) => l.toLowerCase() === v.toLowerCase());
  if (!hit) throw new BooksError("Choose a location from the list.");
  return hit;
}

export async function byLocation(from: string, to: string) {
  const list = await locationsNow();
  if (!list.length) return null;
  const { entriesBetween } = await import("@/lib/books-reports");
  const NONE = "Not Chosen";
  const m = new Map<string, { location: string; inCents: number; outCents: number }>([...list, NONE].map((l) => [l, { location: l, inCents: 0, outCents: 0 }]));
  for (const e of await entriesBetween(from, to)) {
    const key = e.location && m.has(e.location) ? e.location : NONE;
    const r = m.get(key)!;
    if (["income", "deposit", "cancellation_fee"].includes(e.kind)) r.inCents += e.amountCents - (e.taxCents ?? 0);
    else if (e.kind === "refund") r.inCents -= e.amountCents - (e.taxCents ?? 0);
    else r.outCents += e.amountCents;
  }
  const rows = [...m.values()].filter((r) => r.location !== NONE || r.inCents || r.outCents);
  return [...rows, { location: "Combined", inCents: rows.reduce((t, r) => t + r.inCents, 0), outCents: rows.reduce((t, r) => t + r.outCents, 0) }];
}
