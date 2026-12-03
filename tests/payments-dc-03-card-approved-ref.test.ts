import { describe, expect, it, vi } from "vitest";

/* Payments deep check (Dec 2, 2026) item 3: the /paid link carries the pay link's own token, so a customer could add
   a made-up Sola reference and keep the items held. Two Admin settings, both today's behavior by default:
   cardApprovedVerifyRef (Off) checks the reference in Sola first; cardApprovedMaxPerOrder (0 = no limit). The visitor's
   IP and browser are written on the audit line. Sola is simulated. In-memory database. */
const h = vi.hoisted(() => ({ known: new Map<string, { invoice: string; status: string }>(), down: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { invoiceFor } from "@/lib/sola";
import { markCardApproved } from "@/lib/card-status";

process.env.SOLA_API_KEY = "test";
const fetcher = (async (_u: string, init: { body: string }) => {
  if (h.down) throw new Error("timeout");
  const b = JSON.parse(init.body);
  const t = h.known.get(b.xRefNum);
  if (!t) return new Response(JSON.stringify({ xResult: "S", xReportData: [] }));
  return new Response(JSON.stringify({ xResult: "S", xReportData: [{ xRefNum: b.xRefNum, xInvoice: t.invoice, xResponseResult: t.status, xAmount: "150.00" }] }));
}) as unknown as typeof fetch;
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
let n = 0;
async function waiting() {
  n++;
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "WEB", eventDate: day(50 + n), pickupDate: day(51 + n), subtotalCents: 15000, totalCents: 15000, holdExpiresAt: new Date(Date.now() + 5 * 60_000) }).returning();
  return o.id;
}
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const refused = async (id: number) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "payment.card_approved_refused"), eq(schema.auditLog.entityId, String(id))));

describe("item 3: Card Approved from /paid", () => {
  it("default (today): any reference marks Card Approved; a second, different one too; IP and browser logged", async () => {
    const id = await waiting();
    expect(await markCardApproved(id, { ref: "111", cents: 15000, source: "test", ip: "1.2.3.4", userAgent: "UA", fetcher })).toEqual([id]);
    expect(await markCardApproved(id, { ref: "112", cents: 15000, source: "test", fetcher })).toEqual([id]);
    const [line] = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "payment.card_approved"), eq(schema.auditLog.entityId, String(id))));
    expect(line.after).toMatchObject({ solaRef: "111", ip: "1.2.3.4", userAgent: "UA" });
  });

  it("verify on: a made-up reference holds nothing (logged); a real one for this invoice marks it", async () => {
    await saveSetting("cardApprovedVerifyRef" as never, true as never);
    try {
      const id = await waiting();
      const before = (await get(id)).holdExpiresAt!.getTime();
      expect(await markCardApproved(id, { ref: "999", cents: 15000, source: "test", fetcher })).toEqual([]);
      expect((await get(id)).holdExpiresAt!.getTime()).toBe(before);
      expect((await get(id)).paymentResult).toBeNull();
      expect((await refused(id))[0].after).toMatchObject({ solaRef: "999", reason: "Sola does not know this reference" });
      h.known.set("201", { invoice: invoiceFor(id + 1000), status: "Approved" }); // another booking's sale
      expect(await markCardApproved(id, { ref: "201", cents: 15000, source: "test", fetcher })).toEqual([]);
      h.known.set("202", { invoice: invoiceFor(id), status: "Declined" });
      expect(await markCardApproved(id, { ref: "202", cents: 15000, source: "test", fetcher })).toEqual([]);
      h.down = true;
      expect(await markCardApproved(id, { ref: "203", cents: 15000, source: "test", fetcher })).toEqual([]);
      h.down = false;
      h.known.set("204", { invoice: invoiceFor(id), status: "Approved" });
      expect(await markCardApproved(id, { ref: "204", cents: 15000, source: "test", fetcher })).toEqual([id]);
      expect((await get(id)).paymentResult).toBe("card_approved");
    } finally {
      await saveSetting("cardApprovedVerifyRef" as never, false as never);
    }
  });

  it("max 1 per booking: a second, different reference is refused and holds nothing", async () => {
    await saveSetting("cardApprovedMaxPerOrder" as never, "1" as never);
    try {
      const id = await waiting();
      expect(await markCardApproved(id, { ref: "301", cents: 15000, source: "test", fetcher })).toEqual([id]);
      const held = (await get(id)).holdExpiresAt!.getTime();
      expect(await markCardApproved(id, { ref: "302", cents: 15000, source: "test", fetcher })).toEqual([]);
      expect((await get(id)).holdExpiresAt!.getTime()).toBe(held);
      expect((await refused(id))[0].after).toMatchObject({ solaRef: "302" });
    } finally {
      await saveSetting("cardApprovedMaxPerOrder" as never, "0" as never);
    }
  });
});
