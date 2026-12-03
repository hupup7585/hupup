import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError } from "@/lib/books";

/**
 * Books Spec (Abraham, Dec 3, 2026) P1-16 to P1-19: setting up the books. Books Options, "Books Setup Helper":
 * "" (today) not shown; "on": Bookkeeping, Settings shows the setup progress and the opening balances form.
 *  - P1-16: opening balances for every balance sheet account (bank, cards, cash, money customers owe, bills owed,
 *    equipment, loans, owner's equity) are entered once, as one journal entry dated the opening day. It is saved as a
 *    draft and posted the normal way (General Ledger tab, with the accountant setup), so nothing posts by itself.
 *  - P1-17: the entry must balance (assets = liabilities + equity); no difference is plugged by itself.
 *  - P1-18: Books Options, "Protect Accounts in Use": an account with posted lines keeps its type and stays on.
 *    Importing a chart of accounts (choice X5) waits for Abraham; accounts are typed in as today.
 *  - P1-19: the setup progress card.
 */
export async function setupHelperOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksSetupHelper")) === "on";
}

export const OPENING_SOURCE = "opening";
const BALANCE_TYPES = ["asset", "liability", "equity"];

/** The opening balance entry, if one was saved and not reversed. */
export async function openingEntry() {
  const rows = await db.select().from(schema.journalEntries).where(eq(schema.journalEntries.source, OPENING_SOURCE));
  return rows.find((r) => r.status !== "reversed") ?? null;
}

/**
 * Builds the opening entry from balances: each amount is on the account's normal side (assets as debits, liabilities
 * and equity as credits); a negative amount goes on the other side (for example an overdrawn bank).
 */
export async function createOpeningEntry(input: { date: string; balances: { accountId: number; cents: number }[]; userId: number | null }) {
  if (await openingEntry()) throw new BooksError("Opening balances are already entered. Reverse that entry first to enter them again.");
  const used = input.balances.filter((b) => b.cents);
  if (!used.length) throw new BooksError("Enter at least one opening balance.");
  const accts = await db.select().from(schema.glAccounts).where(inArray(schema.glAccounts.id, used.map((b) => b.accountId)));
  const type = new Map(accts.map((a) => [a.id, a.type]));
  if (used.some((b) => !BALANCE_TYPES.includes(type.get(b.accountId) ?? ""))) throw new BooksError("Opening balances go on bank, card, cash, asset, liability and equity accounts only.");
  const lines = used.map((b) => {
    const debitSide = type.get(b.accountId) === "asset" ? b.cents > 0 : b.cents < 0;
    return { accountId: b.accountId, debitCents: debitSide ? Math.abs(b.cents) : 0, creditCents: debitSide ? 0 : Math.abs(b.cents), memo: "Opening balance" };
  });
  const dr = lines.reduce((t, l) => t + l.debitCents, 0);
  const cr = lines.reduce((t, l) => t + l.creditCents, 0);
  if (dr !== cr)
    throw new BooksError(`Opening balances do not balance: assets ${(dr / 100).toFixed(2)}, liabilities and equity ${(cr / 100).toFixed(2)}, difference ${((dr - cr) / 100).toFixed(2)}. Ask the accountant which account the difference belongs to.`);
  const { createJournal } = await import("@/lib/gl");
  return createJournal({ entryDate: input.date, memo: "Opening balances", lines, preparedBy: input.userId, source: OPENING_SOURCE, sourceRef: OPENING_SOURCE });
}

/** P1-18: with the option on, an account with posted lines keeps its type and cannot be turned off. */
export async function assertAccountChangeAllowed(id: number, next: { type: string; active: boolean }) {
  if ((await (await import("@/lib/books-options")).booksOptionNow("booksProtectAccounts")) !== "on") return;
  const [a] = await db.select().from(schema.glAccounts).where(eq(schema.glAccounts.id, id));
  if (!a) return;
  if (a.type === next.type && (a.active === next.active || next.active)) return;
  const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id WHERE l.account_id = ${id} AND e.status IN ('posted', 'reversed')`)).rows as { n: number }[];
  if (Number(n)) throw new BooksError(`Account ${a.code} has posted entries: its type stays ${a.type} and it stays on. Add a new account instead.`);
}

export type SetupStep = { label: string; done: boolean; where: string };

/** P1-19: what is done and what is left to set up the books. */
export async function setupProgress(): Promise<SetupStep[]> {
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, string>;
  const { glSetup } = await import("@/lib/gl");
  const gl = await glSetup();
  const has = (k: string) => typeof st[k] === "string" && st[k] !== "";
  const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM gl_accounts WHERE active`)).rows as { n: number }[];
  const open = await openingEntry();
  const { booksOptionNow } = await import("@/lib/books-options");
  return [
    { label: "Opening date of the books", done: has("bookOpeningDate"), where: "Settings, Books Numbers" },
    { label: "Fiscal year start", done: has("glFiscalYearStartMonth"), where: "General Ledger, Accountant Setup" },
    { label: "Accounting method", done: has("glAccountingMethod"), where: "General Ledger, Accountant Setup" },
    { label: "Chart of accounts entered", done: Number(n) > 0, where: "General Ledger, Chart of Accounts" },
    { label: "Chart approved by the accountant", done: has("glChartApprovedBy") && has("glChartApprovedOn"), where: "General Ledger, Accountant Setup" },
    { label: "Opening balances entered", done: !!open, where: "Settings, Opening Balances" },
    { label: "Opening balances posted", done: open?.status === "posted", where: "General Ledger, Journal" },
    { label: "Business legal name", done: (await booksOptionNow("booksLegalName")).trim() !== "", where: "Settings, Books Options" },
    { label: "General Ledger ready to post", done: gl.ready, where: gl.missing.join("; ") || "Done" },
  ];
}

/** Balance sheet accounts for the opening balances form. */
export async function openingAccounts() {
  return db.select().from(schema.glAccounts).where(and(eq(schema.glAccounts.active, true), inArray(schema.glAccounts.type, BALANCE_TYPES))).orderBy(schema.glAccounts.code);
}
