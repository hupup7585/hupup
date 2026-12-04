import { entriesBetween, parseQbAccounts, qbDiscounts, qbSplits } from "@/lib/books-reports";
import { orderNumber } from "@/lib/order-number"; // the order number staff and the accountant see (display only)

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
const memo = (e: Entry) => (e.notes || `${e.kind}${e.orderId ? ` booking ${orderNumber(e.orderId)}` : ""}`).replace(/[\r\n]/g, " ").slice(0, 200);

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

/* ------------------------------------------------------------------ CR-B122 sync safeguards (proof pass, Dec 3, 2026)
 * Free, and ready for the day a sync is approved (D1, a paid subscription, waits for Abraham's yes). While an
 * accounting sync choice is set:
 *  - every entry has a stable id (B + its number) and an idempotency key (the id with a fingerprint of what is sent),
 *    so sending the same thing twice is recognised and skipped;
 *  - "Record as Sent" keeps a sync log (Books Records, kind sync_log: the keys, the dates, who, when; logged);
 *  - the next plan sorts each entry as new, unchanged (skipped), or changed; a changed entry that is already matched
 *    to the bank (reconciled) is never overwritten: it goes to the exception list for a person to look at.
 * Nothing is sent anywhere. */
const SYNC_LOG = "sync_log";

export function syncKey(e: { id: number }, item: unknown): string {
  // a small, stable fingerprint (FNV-1a) of what would be sent
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(item)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `B${e.id}:${h.toString(16)}`;
}

async function sentKeys(): Promise<Map<number, string>> {
  const { db, schema } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const m = new Map<number, string>();
  const logs = (await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, SYNC_LOG))).sort((a, b) => a.id - b.id);
  for (const l of logs) for (const k of String(l.details.keys ?? "").split(",").filter(Boolean)) m.set(Number(k.slice(1, k.indexOf(":"))), k);
  return m;
}

async function reconciledIds(): Promise<Set<number>> {
  const { db, schema } = await import("@/lib/db");
  const { ne } = await import("drizzle-orm");
  const s = new Set<number>();
  for (const l of await db.select({ ids: schema.bookBankLines.matchedEntryIds }).from(schema.bookBankLines).where(ne(schema.bookBankLines.status, "unmatched"))) for (const id of l.ids ?? []) s.add(id);
  return s;
}

export type SyncPlanRow = { id: number; key: string; action: "new" | "unchanged" | "update" | "exception"; why: string };

/** What a sync would do now, entry by entry. Null while no sync choice is set. */
export async function syncPlan(from: string, to: string): Promise<SyncPlanRow[] | null> {
  const target = await syncTarget();
  if (!target) return null;
  const { getSettings } = await import("@/lib/settings");
  const { booksOption } = await import("@/lib/books-options");
  const names = parseQbAccounts(booksOption((await getSettings()) as unknown as Record<string, unknown>, "booksQuickbooksAccounts"));
  const entries = await entriesBetween(from, to);
  const disc = await qbDiscounts(entries);
  const make = target === "qbo" ? toQbo : toXero;
  const sent = await sentKeys();
  const rec = await reconciledIds();
  return entries.map((e) => {
    const key = syncKey(e, make(e, names, disc.get(e.id) ?? 0));
    const before = sent.get(e.id);
    if (!before) return { id: e.id, key, action: "new", why: "Not sent yet" };
    if (before === key) return { id: e.id, key, action: "unchanged", why: "Sent already: skipped" };
    if (rec.has(e.id)) return { id: e.id, key, action: "exception", why: "Changed after it was sent, and it is matched to the bank: never overwritten; check it by hand" };
    return { id: e.id, key, action: "update", why: "Changed after it was sent" };
  });
}

/** The Owner records that the new and changed entries of these dates were sent (by file or, later, by a sync). */
export async function recordSyncSent(from: string, to: string, s: { role: string; userId: number | null }) {
  const { BooksError, bookAudit } = await import("@/lib/books");
  if (s.role !== "owner") throw new BooksError("Only the Owner records a sync as sent.");
  const plan = await syncPlan(from, to);
  if (!plan) throw new BooksError("No accounting sync is chosen in Books Options.");
  const keys = plan.filter((p) => p.action === "new" || p.action === "update").map((p) => p.key);
  if (!keys.length) throw new BooksError("Nothing new to record: every entry was sent already, or waits in the exception list.");
  const { db, schema } = await import("@/lib/db");
  const [r] = await db.insert(schema.bookRecords).values({ kind: SYNC_LOG, title: `Sync ${from} to ${to}`, details: { keys: keys.join(","), from, to, target: String(await syncTarget()) }, startsOn: from, endsOn: to, status: "done", createdBy: s.userId, decidedBy: s.userId, decidedAt: new Date() }).returning();
  await bookAudit(s.userId, "sync_recorded", "book_record", r.id, { from, to, count: keys.length });
  return keys.length;
}
