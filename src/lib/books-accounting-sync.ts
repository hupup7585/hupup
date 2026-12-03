import { entriesBetween, parseQbAccounts, qbDiscounts, qbSplits } from "@/lib/books-reports";

/**
 * D1 (built as far as it is free; Abraham's choice and money): an accounting sync. Website-First p9 says an integration is
 * optional and only after his approval; the Complete Rental System names QuickBooks Online first, and Xero. Books Options
 * "Accounting Sync": empty (today) downloaded files only; "qbo" or "xero": Reports shows a preview of exactly what would be
 * sent, in that service's own journal format, from the same lines as the QuickBooks files. Nothing is connected or sent:
 * there is no sign-in, no key and no network call here. Each service is a monthly subscription (see SYNC_COSTS), so
 * connecting waits for Abraham's yes.
 */
export const SYNC_COSTS = {
  qbo: "QuickBooks Online: Simple Start $38 a month (1 user), Essentials $85 a month (3 users); listed prices, December 2026.",
  xero: "Xero (United States): Early $27, Growing $59, Established $97 a month; listed prices, December 2026.",
} as const;
export type SyncTarget = keyof typeof SYNC_COSTS;

export async function syncTarget(): Promise<SyncTarget | null> {
  const v = await (await import("@/lib/books-options")).booksOptionNow("booksAccountingSync");
  return v === "qbo" || v === "xero" ? v : null;
}

type Entry = Awaited<ReturnType<typeof entriesBetween>>[number];
type Names = ReturnType<typeof parseQbAccounts>;
const memo = (e: Entry) => (e.notes || `${e.kind}${e.orderId ? ` booking ${e.orderId}` : ""}`).replace(/[\r\n]/g, " ").slice(0, 200);

/** QuickBooks Online JournalEntry (account names here; the account ids are matched when it is connected). */
export function toQbo(e: Entry, names?: Names, discountCents = 0) {
  const s = qbSplits(e, names ?? undefined, discountCents);
  const lines = [{ account: s.bankAccount, cents: s.bankCents }, ...s.lines].filter((l) => l.cents);
  return {
    DocNumber: `B${e.id}`,
    TxnDate: e.entryDate,
    PrivateNote: memo(e),
    Line: lines.map((l) => ({ DetailType: "JournalEntryLineDetail", Amount: Math.abs(l.cents) / 100, Description: memo(e), JournalEntryLineDetail: { PostingType: l.cents > 0 ? "Debit" : "Credit", AccountRef: { name: l.account } } })),
  };
}

/** Xero ManualJournal (debits positive, credits negative; account names here, codes matched when connected). */
export function toXero(e: Entry, names?: Names, discountCents = 0) {
  const s = qbSplits(e, names ?? undefined, discountCents);
  const lines = [{ account: s.bankAccount, cents: s.bankCents }, ...s.lines].filter((l) => l.cents);
  return { Narration: `B${e.id} ${memo(e)}`.slice(0, 200), Date: e.entryDate, JournalLines: lines.map((l) => ({ AccountName: l.account, LineAmount: l.cents / 100, Description: memo(e) })) };
}

/** What would be sent for these dates (the first `limit`, with the total count). Nothing is sent. */
export async function syncPreview(from: string, to: string, limit = 20) {
  const target = await syncTarget();
  if (!target) return null;
  const { getSettings } = await import("@/lib/settings");
  const { booksOption } = await import("@/lib/books-options");
  const names = parseQbAccounts(booksOption((await getSettings()) as unknown as Record<string, unknown>, "booksQuickbooksAccounts"));
  const entries = await entriesBetween(from, to);
  const disc = await qbDiscounts(entries);
  const make = target === "qbo" ? toQbo : toXero;
  return { target, cost: SYNC_COSTS[target], count: entries.length, items: entries.slice(0, limit).map((e) => make(e, names, disc.get(e.id) ?? 0)) };
}
