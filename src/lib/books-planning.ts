import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, parseMoney } from "@/lib/books";
import { parseBudget } from "@/lib/books-budget-parse";

/**
 * Books Spec (Abraham, Dec 3, 2026) P5-6, P5-7, P5-9: planning views. Books Options, "Budget and Cash Forecast":
 * "" (today) not shown; "on": Bookkeeping, Reports shows the budget against actual spending, a 90-day cash forecast by
 * week and a free-to-spend estimate, each with its assumptions written out. Read only: estimates, never the bank
 * balance; nothing is paid, moved or booked.
 *  - Budget: Books Options "Monthly Budget", one line each: "Category = amount" (a month's budget for that expense
 *    category).
 *  - Forecast: starts from the books' cash today; adds balances due on upcoming bookings (on the event day) and open
 *    invoices (on their due date); takes off open bills (due date), recurring expenses (next dates) and the sales tax
 *    owed (on the next return's due date). Bookings not yet made, and late payments, are not in it.
 *  - Free to spend: the books' cash, less bills due in the next 30 days (Books Options "Free to Spend Bill Days"), sales tax collected and not paid, deposits held
 *    for future events (when the accountant turned that view on) and the cushion in Books Options.
 */
export async function planningOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksPlanning")) === "on";
}

export { parseBudget } from "@/lib/books-budget-parse";

export async function budgetVsActual(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new BooksError("Choose a month.");
  const { lines } = parseBudget(await (await import("@/lib/books-options")).booksOptionNow("booksBudget"));
  const from = `${month}-01`;
  const to = `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()).padStart(2, "0")}`;
  const spent = await db.select({ category: schema.bookEntries.category, cents: schema.bookEntries.amountCents, corrects: schema.bookEntries.correctsId }).from(schema.bookEntries).where(and(eq(schema.bookEntries.kind, "expense"), gte(schema.bookEntries.entryDate, from), lte(schema.bookEntries.entryDate, to)));
  const by = new Map<string, number>();
  for (const e of spent) by.set((e.category ?? "").toLowerCase(), (by.get((e.category ?? "").toLowerCase()) ?? 0) + e.cents);
  const rows = lines.map((l) => {
    const actual = by.get(l.category.toLowerCase()) ?? 0;
    return { category: l.category, budgetCents: l.cents, actualCents: actual, leftCents: l.cents - actual };
  });
  return { month, rows, budgetCents: rows.reduce((t, r) => t + r.budgetCents, 0), actualCents: rows.reduce((t, r) => t + r.actualCents, 0) };
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export async function cashForecast(today: string, days = 91) {
  const { balanceSheet } = await import("@/lib/books-reports");
  const bs = await balanceSheet(today);
  const end = addDays(today, days - 1);
  const flows: { date: string; cents: number; what: string }[] = [];
  const { moneyExpected } = await import("@/lib/books-more-reports");
  for (const d of (await moneyExpected(today)).byDay) if (d.day <= end) flows.push({ date: d.day, cents: d.dueCents, what: "Balances due on bookings" });
  const { openInvoices, openBills, nextRecurring, salesTaxPeriods } = await import("@/lib/books");
  // Books deep audit (Dec 3, 2026): an invoice made from a booking whose event is still ahead is already counted above as
  // that booking's balance due, so it is not counted a second time as an open invoice
  const open = (await openInvoices()).filter((i) => i.balanceCents > 0);
  const linked = [...new Set(open.map((i) => i.orderId).filter((x): x is number => x != null))];
  const ahead = new Set(
    linked.length
      ? (await db.select({ id: schema.orders.id }).from(schema.orders).where(and(inArray(schema.orders.id, linked), gte(schema.orders.eventDate, today), lte(schema.orders.eventDate, addDays(today, 92)), sql`${schema.orders.status} IN ('CONFIRMED', 'PENDING_PAYMENT', 'ON_HOLD', 'NEEDS_ATTENTION')`))).map((o) => o.id)
      : [],
  );
  for (const i of open) if (i.orderId == null || !ahead.has(i.orderId)) flows.push({ date: i.dueDate < today ? today : i.dueDate, cents: i.balanceCents, what: "Open invoices" });
  for (const b of await openBills()) if (b.balanceCents > 0) flows.push({ date: b.dueDate < today ? today : b.dueDate, cents: -b.balanceCents, what: "Bills" });
  for (const r of await db.select().from(schema.bookRecurring).where(eq(schema.bookRecurring.active, true))) {
    let d = r.nextDate < today ? today : r.nextDate;
    for (let n = 0; d <= end && n < 120; n++) {
      flows.push({ date: d, cents: -r.amountCents, what: "Recurring expenses" });
      d = nextRecurring(d, r.frequency);
    }
  }
  const { getSettings } = await import("@/lib/settings");
  const { salesTaxFrequency } = await import("@/lib/books-settings");
  const freq = salesTaxFrequency((await getSettings()) as unknown as Record<string, unknown>);
  const nextDue = [...salesTaxPeriods(Number(today.slice(0, 4)) - 1, freq), ...salesTaxPeriods(Number(today.slice(0, 4)), freq), ...salesTaxPeriods(Number(today.slice(0, 4)) + 1, freq)].map((p) => p.due).filter((d) => d >= today).sort()[0];
  if (bs.taxPayable > 0 && nextDue && nextDue <= end) flows.push({ date: nextDue, cents: -bs.taxPayable, what: "Sales tax owed" });
  const weeks: { from: string; to: string; inCents: number; outCents: number; endCents: number }[] = [];
  let cash = bs.cash;
  for (let w = 0; w * 7 < days; w++) {
    const from = addDays(today, w * 7);
    const to = addDays(today, w * 7 + 6);
    const f = flows.filter((x) => x.date >= from && x.date <= to);
    const inC = f.filter((x) => x.cents > 0).reduce((t, x) => t + x.cents, 0);
    const outC = f.filter((x) => x.cents < 0).reduce((t, x) => t - x.cents, 0);
    cash += inC - outC;
    weeks.push({ from, to, inCents: inC, outCents: outC, endCents: cash });
  }
  return {
    startCents: bs.cash,
    weeks,
    lowCents: Math.min(bs.cash, ...weeks.map((w) => w.endCents)),
    assumptions: [
      `Starts from the books' cash on ${today}${bs.openingDate ? ` (opening balance ${bs.openingDate})` : " (no opening balance set: only what the books recorded)"}.`,
      "Balances due on upcoming bookings come in on the event day; open invoices on their due date (overdue ones this week).",
      "Open bills go out on their due date; recurring expenses on their next dates.",
      `Sales tax owed (${(bs.taxPayable / 100).toFixed(2)}) goes out on the next return due date.`,
      "Not in it: bookings not made yet, late payments, refunds, card fees and anything not entered in the books.",
    ],
  };
}

export async function freeToSpend(today: string) {
  const { balanceSheet } = await import("@/lib/books-reports");
  const bs = await balanceSheet(today);
  const { openBills } = await import("@/lib/books");
  const { parseDays } = await import("@/lib/books-list-parse");
  const billDays = parseDays(await (await import("@/lib/books-options")).booksOptionNow("booksFreeToSpendDays"), 1, 90).days ?? 30; // rule R2: empty = 30 (today)
  const end = addDays(today, billDays);
  const bills = (await openBills()).filter((b) => b.balanceCents > 0 && b.dueDate <= end).reduce((t, b) => t + b.balanceCents, 0);
  const { heldDeposits } = await import("@/lib/books-deposits-held");
  const held = (await heldDeposits(today))?.totalCents ?? 0;
  const cushion = parseMoney((await (await import("@/lib/books-options")).booksOptionNow("booksCashCushion")).trim() || "0") ?? 0;
  const free = bs.cash - bills - bs.taxPayable - held - cushion;
  return {
    cashCents: bs.cash,
    billsCents: bills,
    billDays,
    taxCents: bs.taxPayable,
    heldCents: held,
    cushionCents: cushion,
    freeCents: free,
    warning: "An estimate from the books, not the bank balance. Check the bank before spending.",
  };
}
