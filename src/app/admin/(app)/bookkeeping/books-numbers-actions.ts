"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { DEFAULT_AGING_DAYS, parseAgingDays, parseCountyTowns } from "@/lib/books-settings";

const KEYS = ["booksAgingDays", "booksBankMatchDays", "books1099Cents", "books1099AccountantOk", "booksSalesTaxFrequency", "booksTaxAccountantOk", "booksCountyTowns"] as const;
export type BooksNumbersResult = { ok: boolean; message: string };
export type BooksNumbers = { agingDays: string; matchDays: string; amount1099: string; accountantOk: boolean; salesTaxFrequency?: "quarterly" | "annual" | "monthly"; taxAccountantOk?: boolean; countyTowns?: string };

/** Item 72 (new plan, Abraham, Dec 2, 2026): Bookkeeping numbers. Owner only, checked, logged; undo below. */
export async function saveBooksNumbersAction(v: BooksNumbers): Promise<BooksNumbersResult> {
  const me = await requireOwner("/admin/bookkeeping");
  // a blank box means today's 30, 60, 90 (R5)
  const edges = String(v.agingDays ?? "").trim() ? parseAgingDays(v.agingDays) : DEFAULT_AGING_DAYS;
  if (!edges) return { ok: false, message: "Aging days: up to 6 whole numbers from 1 to 365, each bigger than the one before, for example 30, 60, 90." };
  const match = String(v.matchDays ?? "").trim() || "5"; // blank = today's 5
  if (!/^\d{1,2}$/.test(match) || Number(match) < 1 || Number(match) > 30) return { ok: false, message: "Bank match days: a whole number from 1 to 30." };
  const amt = String(v.amount1099 ?? "").trim().replace(/[$,]/g, "");
  if (amt && (!/^\d{1,6}(\.\d{1,2})?$/.test(amt) || Number(amt) <= 0)) return { ok: false, message: "The 1099 amount is dollars, like 2000 or 2000.00, or empty for the law's amount." };
  if (amt && !v.accountantOk) return { ok: false, message: "Tick that the accountant said OK before changing the 1099 amount." };
  // BK-05: "Shown, not editable" keeps the filing period in force
  const { booksOptionNow } = await import("@/lib/books-options");
  if ((await booksOptionNow("booksTaxPeriodEdit")) === "shown") {
    const { salesTaxFrequency } = await import("@/lib/books-settings");
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    if ((v.salesTaxFrequency ?? "quarterly") !== salesTaxFrequency(st)) return { ok: false, message: "The sales tax filing period is set to be shown, not changed (Books Options)." };
    v = { ...v, salesTaxFrequency: salesTaxFrequency(st), taxAccountantOk: String(st.booksTaxAccountantOk ?? "") === "yes" };
  }
  const annual = v.salesTaxFrequency === "annual" || v.salesTaxFrequency === "monthly";
  if (annual && !v.taxAccountantOk) return { ok: false, message: v.salesTaxFrequency === "monthly" ? "Tick that the accountant said OK before filing sales tax every month (part-quarterly)." : "Tick that the accountant said OK before filing sales tax once a year." };
  // Books audit Dec 2, 2026: towns added to the sales tax county list (empty = the built-in list, as before)
  const townsText = String(v.countyTowns ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join("\n");
  if (parseCountyTowns(townsText) === null) return { ok: false, message: "Towns for sales tax: one county per line, like \"Rockland: Hillcrest, Pomona\" (up to 10 lines, town names in letters)." };
  const next: Record<(typeof KEYS)[number], string> = {
    booksAgingDays: edges.join() === DEFAULT_AGING_DAYS.join() ? "" : edges.join(","),
    booksBankMatchDays: String(Number(match)),
    books1099Cents: amt ? String(Math.round(Number(amt) * 100)) : "",
    books1099AccountantOk: amt && v.accountantOk ? "yes" : "",
    booksSalesTaxFrequency: annual ? (v.salesTaxFrequency as string) : "",
    booksTaxAccountantOk: annual && v.taxAccountantOk ? "yes" : "",
    booksCountyTowns: townsText,
  };
  const before = (await getSettings()) as unknown as Record<string, unknown>;
  const changed: Record<string, [string, string]> = {};
  for (const k of KEYS) {
    if (String(before[k] ?? "") === next[k]) continue;
    await saveSetting(k as never, next[k] as never, me.userId ?? null, "Bookkeeping: Numbers");
    changed[k] = [String(before[k] ?? ""), next[k]];
  }
  if (Object.keys(changed).length) await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.books_numbers_saved", entityType: "settings", entityId: "bookkeeping", after: changed });
  revalidatePath("/admin/bookkeeping");
  return { ok: true, message: Object.keys(changed).length ? "Saved the bookkeeping numbers." : "No changes." };
}

export async function undoBooksNumbersAction(): Promise<BooksNumbersResult> {
  const me = await requireOwner("/admin/bookkeeping");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(KEYS as never, me.userId ?? null, "Bookkeeping: Numbers");
  revalidatePath("/admin/bookkeeping");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
