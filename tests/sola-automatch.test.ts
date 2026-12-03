import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Sola auto-match right away (Abraham, Thu Dec 3, 2026, 10:45 and 10:46 AM ET, decided): "Every time I order. On admin
 * page is booked, and paid. Match it right away. With the solas reference number. And Mark confirmed and paid."
 * Orders 11004 (Ref 11233348838) and 11001 (Ref 11232973936) were approved in Sola and not matched. Sola is simulated;
 * every path runs through the real recording code (Sola's notice handling).
 */
const h = vi.hoisted(() => ({ sms: [] as string[], emails: [] as string[], alerts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async (_to: string, text: string) => (h.sms.push(text), { sent: true }),
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
  sendMessage: async () => ({ sent: true }),
}));
vi.mock("@/lib/ops-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/ops-alerts")>()), alertOwner: async (subject: string) => void h.alerts.push(subject) }));

import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/orders";
import { markCardApproved } from "@/lib/card-status";
import { paymentResultLabel } from "@/lib/payment-result";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { approvedSalesOnUnpaidOrders, autoMatchOrder, clearStaleCardBanners, staleBannersCleared, txnFromRow } from "@/lib/sola-automatch";
import type { SolaTxn } from "@/lib/sola-phonepay";
import { pendingOrder } from "./helpers/payment-check2-common";

const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const logs = async (id: number, action: string) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, String(id)), eq(schema.auditLog.action, action)));
let day = 1;
const nextDate = () => `2027-03-${String(day++).padStart(2, "0")}`;
const sale = (id: number, ref: string, cents: number, extra: Partial<SolaTxn> = {}): SolaTxn => ({ refNum: ref, amountCents: cents, at: new Date(), invoice: `HU-${orderNumber(id)}`, last4: "4242", cardType: "Visa", approved: true, command: "cc:sale", voided: false, ...extra });
const settings = { ...(SETTING_DEFAULTS as unknown as Record<string, unknown>) };
const match = (id: number, byRef: (r: string) => Promise<SolaTxn | null>, list: SolaTxn[] = []) => autoMatchOrder(id, { source: "test", settings, byRef, list: async () => list });

beforeEach(() => {
  h.sms.length = 0;
  h.emails.length = 0;
  h.alerts.length = 0;
});

describe("the switch", () => {
  it("On by default (Abraham's decision); Off = the older checks only", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).solaAutoMatchOn).toBe(true);
    const id = await pendingOrder(nextDate(), "AM-0");
    expect((await autoMatchOrder(id, { source: "test", settings: { ...settings, solaAutoMatchOn: false }, byRef: async () => null, list: async () => [] })).result).toBe("off");
  });
});

describe("(a) matched right away: Paid in full and Confirmed with the Ref #, no staff typing", () => {
  it("found by Sola's reference", async () => {
    const id = await pendingOrder(nextDate(), "AM-A", 14597);
    await markCardApproved(id, { ref: "11233348838", cents: 14597, source: "test" });
    expect((await get(id)).paymentResult).toBe("card_approved");
    const r = await match(id, async (ref) => (ref === "11233348838" ? sale(id, ref, 14597) : null));
    expect(r.result).toBe("recorded");
    const o = await get(id);
    expect([o.status, o.paidCents, o.solaRefNum, o.paymentMethod, o.paymentResult, o.cardLast4]).toEqual(["CONFIRMED", 14597, "11233348838", "sola", "approved", "4242"]);
    expect(await logs(id, "payment.sola_auto_matched")).toHaveLength(1);
    // the same reference is never recorded twice
    expect((await match(id, async (ref) => sale(id, ref, 14597))).result).toBe("not_waiting");
    expect((await get(id)).paidCents).toBe(14597);
  });
  it("found in Sola's list of approved sales when the reference lookup does not know it yet", async () => {
    const id = await pendingOrder(nextDate(), "AM-A2", 15000);
    await markCardApproved(id, { ref: "55500000001", cents: 15000, source: "test" });
    expect((await match(id, async () => null, [sale(id, "55500000001", 15000)])).result).toBe("recorded");
    expect((await get(id)).status).toBe("CONFIRMED");
  });
});

describe("(b) Sola's record appears late", () => {
  it("still matched (tried again every 30 seconds), never Needs staff attention", async () => {
    const id = await pendingOrder(nextDate(), "AM-B", 15000);
    await markCardApproved(id, { ref: "55500000002", cents: 15000, source: "test" });
    let calls = 0;
    // 3 minutes late: six 30-second tries find nothing
    const byRef = async (ref: string) => (++calls > 6 ? sale(id, ref, 15000) : null);
    for (let i = 0; i < 6; i++) expect((await match(id, byRef)).result).toBe("waiting");
    expect((await get(id)).status).toBe("PENDING_PAYMENT");
    expect((await match(id, byRef)).result).toBe("recorded");
    const o = await get(id);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", 15000]);
    expect(await logs(id, "payment.card_approved_not_found")).toHaveLength(0);
  });
});

describe("(c) Declined and Error tries first", () => {
  it("only the approved sale is recorded", async () => {
    const id = await pendingOrder(nextDate(), "AM-C", 23247);
    await markCardApproved(id, { ref: "11232973936", cents: 23247, source: "test" });
    const list = [sale(id, "11232970001", 23247, { approved: false }), sale(id, "11232970002", 23247, { approved: false }), sale(id, "11232970003", 23247, { approved: false }), sale(id, "11232973936", 23247)];
    expect((await match(id, async () => null, list)).result).toBe("recorded");
    const o = await get(id);
    expect([o.paidCents, o.solaRefNum, o.status]).toEqual([23247, "11232973936", "CONFIRMED"]);
  });
  it("Sola's report rows: Declined and Error are not approved", () => {
    expect(txnFromRow({ xRefNum: "1", xResponseResult: "Declined", xAmount: "10" }).approved).toBe(false);
    expect(txnFromRow({ xRefNum: "2", xResponseResult: "Error", xAmount: "10" }).approved).toBe(false);
    expect(txnFromRow({ xRefNum: "3", xResponseResult: "Approved", xAmount: "10.50", xInvoice: "HU-11004", xMaskedCardNumber: "4xxxxxxxxxxx1111", xCardType: "Visa" })).toMatchObject({ approved: true, amountCents: 1050, invoice: "HU-11004", last4: "1111", cardType: "Visa" });
  });
});

describe("a sale refunded or voided inside Sola (the same checks as the sweep)", () => {
  it("never recorded, whether marked voided or undone by a later void on the same invoice", async () => {
    const id = await pendingOrder(nextDate(), "AM-V", 15000);
    await markCardApproved(id, { ref: "55500000020", cents: 15000, source: "test" });
    expect((await match(id, async (ref) => sale(id, ref, 15000, { voided: true }))).result).toBe("waiting");
    const voidRow = sale(id, "55500000021", 15000, { command: "cc:void", at: new Date(Date.now() + 60_000) });
    expect((await match(id, async (ref) => sale(id, ref, 15000), [voidRow])).result).toBe("waiting");
    const o = await get(id);
    expect([o.status, o.paidCents]).toEqual(["PENDING_PAYMENT", 0]);
  });
});

describe("(d) a partial amount", () => {
  it("recorded; the balance stays due", async () => {
    const id = await pendingOrder(nextDate(), "AM-D", 15000);
    await markCardApproved(id, { ref: "55500000004", cents: 5000, source: "test" });
    expect((await match(id, async (ref) => sale(id, ref, 5000))).result).toBe("recorded");
    const o = await get(id);
    expect([o.paidCents, o.totalCents]).toEqual([5000, 15000]);
    expect(o.solaRefNum).toBe("55500000004");
  });
  it("the Card Approved line stays while not paid in full, and goes once it is", () => {
    const at = new Date("2026-12-02T23:43:23Z");
    expect(paymentResultLabel({ paymentResult: "card_approved", paymentResultAt: at, cardLast4: null, paidCents: 5000, totalCents: 15000 })).toMatch(/^Card Approved, waiting for Sola's records/);
    expect(paymentResultLabel({ paymentResult: "card_approved", paymentResultAt: at, cardLast4: "1111", paidCents: 14597, totalCents: 14597 })).toMatch(/^Paid Dec 2, 2026, 6:43 PM, card ending 1111$/);
  });
});

describe("(e) two matching approved sales", () => {
  it("Needs staff attention with both listed; nothing recorded; flagged once", async () => {
    const id = await pendingOrder(nextDate(), "AM-E", 15000);
    await markCardApproved(id, { ref: "55500000005", cents: 15000, source: "test" });
    const list = [sale(id, "55500000005", 15000), sale(id, "55500000006", 15000)];
    expect((await match(id, async () => null, list)).result).toBe("ambiguous");
    const o = await get(id);
    expect([o.status, o.paidCents, o.solaRefNum]).toEqual(["NEEDS_ATTENTION", 0, null]);
    expect(o.notes).toMatch(/Sola shows 2 approved sales that could be this payment \(Ref 55500000005 \$150\.00 card ending 4242; Ref 55500000006 \$150\.00 card ending 4242\)\. None was recorded/);
    await match(id, async () => null, list);
    expect(await logs(id, "payment.sola_auto_match_ambiguous")).toHaveLength(1);
  });
});

describe("(f) the stale banner (order 11004)", () => {
  it("cleared on an order already paid in full; payment, amount and status unchanged", async () => {
    const id = await pendingOrder(nextDate(), "AM-F", 14597);
    await db.update(schema.orders).set({ status: "CONFIRMED", paidCents: 14597, paymentMethod: "sola", solaRefNum: "11233348838", paymentResult: "card_approved", paymentResultAt: new Date("2026-12-02T23:43:00Z") }).where(eq(schema.orders.id, id));
    const unpaid = await pendingOrder(nextDate(), "AM-F2", 15000);
    await db.update(schema.orders).set({ paymentResult: "card_approved", paymentResultAt: new Date() }).where(eq(schema.orders.id, unpaid));
    const before = await staleBannersCleared();
    const cleared = await clearStaleCardBanners();
    expect(cleared).toContain(id);
    expect(cleared).not.toContain(unpaid);
    const o = await get(id);
    expect([o.status, o.paidCents, o.totalCents, o.solaRefNum, o.paymentResult]).toEqual(["CONFIRMED", 14597, 14597, "11233348838", "approved"]);
    expect((await get(unpaid)).paymentResult).toBe("card_approved");
    expect(await staleBannersCleared()).toBe(before + cleared.length);
    expect(await clearStaleCardBanners()).toEqual([]);
  });
});

describe("(g) no customer message from the matching or the backfill", () => {
  it("waiting, two sales and the backfill send nothing", async () => {
    const id = await pendingOrder(nextDate(), "AM-G", 15000);
    await markCardApproved(id, { ref: "55500000007", cents: 15000, source: "test" });
    await match(id, async () => null);
    await match(id, async () => null, [sale(id, "55500000007", 15000), sale(id, "55500000008", 15000)]);
    await clearStaleCardBanners();
    expect([h.sms, h.emails]).toEqual([[], []]);
  });
  it("nothing is charged, voided or refunded: the matching only reads Sola's reports", () => {
    const src = readFileSync("src/lib/sola-automatch.ts", "utf8");
    expect(src).not.toMatch(/cc:(sale|void|refund)|"xCommand": "cc/);
    expect(src.match(/xCommand: "([^"]+)"/g)).toEqual(['xCommand: "Report:Transaction"']);
  });
});

describe("Fix 3: approved Sola sales on orders not paid in full (read-only)", () => {
  it("lists them with the customer, amount and Ref #; records nothing", async () => {
    const id = await pendingOrder(nextDate(), "AM-H", 23247);
    const paid = await pendingOrder(nextDate(), "AM-H2", 15000);
    await db.update(schema.orders).set({ status: "CONFIRMED", paidCents: 15000 }).where(eq(schema.orders.id, paid));
    const rows = await approvedSalesOnUnpaidOrders(30, { txns: [sale(id, "11232973936", 23247), sale(paid, "55500000010", 15000), sale(id, "55500000011", 23247, { approved: false })] });
    expect(rows.map((r) => [r.orderNumber, r.refNum, r.cents])).toEqual([[orderNumber(id), "11232973936", 23247]]);
    expect((await get(id)).paidCents).toBe(0);
  });
});

describe("wiring", () => {
  it("right away on the card return page, every 30 seconds then 5 minutes on the order page, the scheduler, and once more at the hold's end", () => {
    expect(readFileSync("src/app/paid/page.tsx", "utf8")).toContain('autoMatchOrder(orderId, { source: "card return page" })');
    const poller = readFileSync("src/app/admin/(app)/orders/[id]/SolaAutoMatchPoller.tsx", "utf8");
    expect(poller).toContain("const FAST_EVERY_MS = 30_000;");
    expect(poller).toContain("const FAST_FOR_MS = 10 * 60_000;");
    expect(poller).toContain("const SLOW_EVERY_MS = 5 * 60_000;");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("<SolaAutoMatchPoller orderId={o.id} />");
    const cron = readFileSync("src/app/api/cron/frequent/route.ts", "utf8");
    expect(cron).toContain('wakeDue("card-approved")');
    expect(cron).toContain("clearStaleCardBanners()");
    expect(readFileSync("src/lib/card-status.ts", "utf8")).toContain('autoMatchOrder(c.id, { source: "hold ending" })');
  });
  it("Sola's list of approved sales reaches 6 hours past now, so a sale made minutes ago is in it", async () => {
    const { solaSalesSince } = await import("@/lib/sola-confirm");
    let body: Record<string, string> = {};
    const fetcher = (async (_u: string, init: { body: string }) => ((body = JSON.parse(init.body)), new Response(JSON.stringify({ xResult: "S", xReportData: [] })))) as unknown as typeof fetch;
    const now = new Date("2026-12-02T23:43:00Z"); // 6:43 PM New York
    await solaSalesSince(new Date(now.getTime() - 3600_000), { fetcher, env: { SOLA_API_KEY: "k" }, now });
    expect(body.xEndDate).toBe("2026-12-03 00:43:00");
  });
});
