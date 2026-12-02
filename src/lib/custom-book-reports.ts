import { BOOK_REPORTS, BOOK_REPORT_LABEL, buildBookReport, type BookReport } from "@/lib/books-reports";
import { pickColumns } from "@/lib/custom-reports";
import type { Sheet } from "@/lib/xlsx";

/**
 * Item 71, Bookkeeping part (new plan, Abraham, Dec 2, 2026): the Owner's own bookkeeping reports on Bookkeeping >
 * Reports: start from a one-sheet bookkeeping report and choose its columns and their order. Who may download them is
 * whoever may use Bookkeeping (as every bookkeeping report). Kept in the setting "customBookReports"; the built-in
 * reports stay as they are (R5).
 */
export type CustomBookReport = { id: string; name: string; base: BookReport; columns: string[]; on: boolean };

const clean = (s: unknown, max = 60) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const isBookBase = (b: string): b is BookReport => (BOOK_REPORTS as readonly string[]).includes(b);

export function parseCustomBookReports(raw: unknown): CustomBookReport[] {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : [];
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  const out: CustomBookReport[] = [];
  for (const r of v as Record<string, unknown>[]) {
    const id = clean(r?.id, 40);
    const base = clean(r?.base, 40);
    if (!/^r_[a-z0-9_]{1,36}$/.test(id) || !isBookBase(base) || out.some((x) => x.id === id)) continue;
    const columns = Array.isArray(r.columns) ? [...new Set(r.columns.map((c) => clean(c, 80)))].filter(Boolean) : [];
    out.push({ id, name: clean(r.name) || BOOK_REPORT_LABEL[base], base, columns, on: r.on !== false });
  }
  return out;
}

export const customBookReports = (st: Record<string, unknown> | null | undefined) => parseCustomBookReports(st?.customBookReports);

export function cleanCustomBookReports(list: { name?: string; base?: string; columns?: string[] }[], bases: { id: string; columns: string[] }[]): { list: CustomBookReport[]; error?: string } {
  for (const r of list ?? []) {
    const name = clean(r?.name);
    if (!name) return { list: [], error: "Every report needs a name." };
    const base = bases.find((b) => b.id === r?.base);
    if (!base) return { list: [], error: `"${name}": choose what it starts from.` };
    if (!Array.isArray(r.columns) || !r.columns.some((c) => base.columns.includes(c))) return { list: [], error: `"${name}": choose at least one column.` };
  }
  if ((list ?? []).length > 50) return { list: [], error: "At most 50 reports." };
  const parsed = parseCustomBookReports(list);
  return { list: parsed.map((r) => ({ ...r, columns: r.columns.filter((c) => bases.find((b) => b.id === r.base)!.columns.includes(c)) })) };
}

/** The bookkeeping reports a custom one can start from (one sheet each), with their columns as they are built now. */
export async function bookReportBases(today: string): Promise<{ id: BookReport; title: string; columns: string[] }[]> {
  const out: { id: BookReport; title: string; columns: string[] }[] = [];
  for (const id of BOOK_REPORTS) {
    const sheets = await buildBookReport(id, today, today).catch(() => [] as Sheet[]);
    if (sheets.length === 1) out.push({ id, title: BOOK_REPORT_LABEL[id], columns: sheets[0].header });
  }
  return out;
}

export async function buildCustomBookReport(r: CustomBookReport, from: string, to: string, group: "month" | "quarter" | "year"): Promise<Sheet[]> {
  const sheets = await buildBookReport(r.base, from, to, group);
  return sheets.length ? [{ ...pickColumns(sheets[0], r.columns), name: r.name.slice(0, 31) }] : [];
}
