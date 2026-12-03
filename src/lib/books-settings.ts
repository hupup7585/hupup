/**
 * Item 72 (new plan, Abraham, Dec 2, 2026): the Bookkeeping numbers and lists from Bookkeeping > Settings. With nothing
 * changed everything is as today (R5): aging buckets 1-30, 31-60, 61-90, 90+; bank lines match entries within 5 days;
 * the 1099 amount follows the law ($600 through 2025, $2,000 from 2026). The 1099 amount changes only with the
 * accountant's OK ticked. Locked (R7): the NY sales tax periods are set by New York State, and the entry kinds decide
 * where money lands in the reports (expense categories are edited under Categories).
 */
type St = Record<string, unknown> | null | undefined;
export const DEFAULT_AGING_DAYS = [30, 60, 90];

export function parseAgingDays(raw: unknown): number[] | null {
  const parts = String(raw ?? "").split(/[,\s]+/).filter(Boolean);
  if (!parts.length) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.length > 6 || nums.some((n) => !Number.isInteger(n) || n < 1 || n > 365)) return null;
  for (let i = 1; i < nums.length; i++) if (nums[i] <= nums[i - 1]) return null;
  return nums;
}

export const agingDays = (st: St) => parseAgingDays(st?.booksAgingDays) ?? DEFAULT_AGING_DAYS;

/** The bucket names in order: "current", "1-30", "31-60", ..., "90+". */
export function agingBuckets(edges: number[] = DEFAULT_AGING_DAYS): string[] {
  const out = ["current"];
  let from = 1;
  for (const e of edges) {
    out.push(`${from}-${e}`);
    from = e + 1;
  }
  out.push(`${edges[edges.length - 1]}+`);
  return out;
}

export function bucketFor(daysLate: number, edges: number[] = DEFAULT_AGING_DAYS): string {
  if (daysLate <= 0) return "current";
  const b = agingBuckets(edges);
  const i = edges.findIndex((e) => daysLate <= e);
  return i === -1 ? b[b.length - 1] : b[i + 1];
}

export function bankMatchDays(st: St): number {
  const n = Math.trunc(Number(String(st?.booksBankMatchDays ?? "").trim() || NaN));
  return Number.isFinite(n) && n >= 1 && n <= 30 ? n : 5;
}

/** The law's 1099 amount in cents: $600 through 2025 payments, $2,000 from 2026. */
/**
 * Books audit Dec 2, 2026: the sales tax report finds the county from the delivery town, from a list fixed in code; a
 * town not on it was "Orange (check)" with no way to add it. The Owner adds towns here, one county per line:
 * "Rockland: Hillcrest, Pomona". Null when the text can't be read. Empty = the built-in list only (as before).
 */
export function parseCountyTowns(raw: unknown): Record<string, string[]> | null {
  const out: Record<string, string[]> = {};
  const lines = String(raw ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 10) return null;
  for (const line of lines) {
    const m = line.match(/^([A-Za-z][A-Za-z .'-]{1,29})\s*:\s*(.+)$/);
    if (!m) return null;
    const county = m[1].trim().replace(/\s+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    const towns = m[2].split(",").map((t) => t.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean);
    if (!towns.length || towns.length > 60 || towns.some((t) => !/^[a-z][a-z .'-]{0,39}$/.test(t))) return null;
    out[county] = [...new Set([...(out[county] ?? []), ...towns.map((t) => t.replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim())])];
  }
  return out;
}
export const countyTowns = (st: St) => parseCountyTowns(st?.booksCountyTowns) ?? {};

/**
 * Books deep check B-08 (Dec 3, 2026): the whole town list, edited by the Owner (Books Options, Towns and Their
 * Counties); null = the built-in list (today). Up to 20 counties of up to 200 towns each.
 */
export function parseFullCountyTowns(raw: unknown): Record<string, string[]> | null {
  const lines = String(raw ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.length > 20) return null;
  const out: Record<string, string[]> = {};
  for (const line of lines) {
    const m = line.match(/^([A-Za-z][A-Za-z .'-]{1,29})\s*:\s*(.+)$/);
    if (!m) return null;
    const county = m[1].trim().replace(/\s+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    const towns = m[2].split(",").map((t) => t.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean);
    if (!towns.length || towns.length > 200 || towns.some((t) => !/^[a-z][a-z .'-]{0,39}$/.test(t))) return null;
    out[county] = [...new Set([...(out[county] ?? []), ...towns.map((t) => t.replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim())])];
  }
  return out;
}
export const fullCountyTowns = (st: St) => parseFullCountyTowns(st?.booksCountyTownsAll);
/** A town list written the way the Owner edits it ("Orange: monroe, chester"). */
export const formatCountyTowns = (list: Record<string, string[]>) => Object.entries(list).map(([c, towns]) => `${c}: ${towns.join(", ")}`).join("\n");

/** Books audit Dec 2, 2026: the fiscal year start month (Bookkeeping, Ledger setup); 1 (January) when not set. */
export function fiscalStartMonth(st: St): number {
  const n = Number(String(st?.glFiscalYearStartMonth ?? "").trim());
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n : 1;
}
export async function fiscalStart(): Promise<number> {
  return fiscalStartMonth(await booksSettings());
}

export const law1099Cents = (year: number) => (year >= 2026 ? 200_000 : 60_000);

/** The 1099 amount used: the Owner's amount only when the accountant's OK is ticked; otherwise the law's. */
export function threshold1099For(year: number, st: St): number {
  const own = Math.round(Number(String(st?.books1099Cents ?? "").trim() || NaN));
  if (String(st?.books1099AccountantOk ?? "") === "yes" && Number.isFinite(own) && own >= 1 && own <= 10_000_000) return own;
  return law1099Cents(year);
}

/** How often sales tax is filed: New York's quarterly periods unless the Owner chose annual (New York State assigns
 *  annual filing) with the accountant's OK ticked. */
export function salesTaxFrequency(st: St): "quarterly" | "annual" | "monthly" {
  const f = String(st?.booksSalesTaxFrequency ?? "");
  // Books deep check B-12 (Dec 3, 2026): part-quarterly (monthly) filing, also only with the accountant's OK
  return (f === "annual" || f === "monthly") && String(st?.booksTaxAccountantOk ?? "") === "yes" ? f : "quarterly";
}

export async function booksSettings(): Promise<Record<string, unknown>> {
  try {
    return (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  } catch {
    return {};
  }
}
