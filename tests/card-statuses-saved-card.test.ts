import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Card statuses, open question Q3 (Dec 2, 2026): should a charge to a saved card also wait for Sola's records? Built
 * behind an Admin setting, Off by default. Off: counted at once, as before. On: Card Approved until Sola's records
 * show the sale; a second charge is refused while one waits. Sola (the gateway and its report) is simulated.
 */
const h = vi.hoisted(() => ({ sales: [] as Record<string, string>[], inReport: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/orders";
import { saveSetting } from "@/lib/settings";
import * as sc from "@/lib/saved-card";

const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
let n = 0;

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  process.env.SOLA_API_KEY = "test";
  globalThis.fetch = (async (u: string, init: { body: string }) => {
    const b = JSON.parse(init.body);
    if (String(u).includes("gatewayjson") && b.xCommand === "cc:sale") {
      const ref = `SC${100 + h.sales.length}`;
      h.sales.push({ xRefNum: ref, xAmount: b.xAmount, xInvoice: b.xInvoice, xCommand: "cc:sale", xEnteredDate: eastern(new Date(Date.now() - 2000)) });
      return new Response(JSON.stringify({ xResult: "A", xRefNum: ref }));
    }
    // Sola's report: the sales, only once "in Sola's records"
    const rows = b.xCommand === "Report:Approved" && h.inReport ? h.sales : [];
    return new Response(JSON.stringify({ xResult: "S", xReportData: rows }));
  }) as unknown as typeof fetch;
  sc._approveWordsForTest(true);
  await sc.setSavedCardOn(true, null);
});

/** A paid booking with items added (a balance due) and a saved card on it. */
async function booking() {
  n++;
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: `2027-10-${String(n).padStart(2, "0")}`, pickupDate: `2027-10-${String(n + 1).padStart(2, "0")}`, subtotalCents: 20000, totalCents: 20000 } as never).returning();
  await db.update(schema.orders).set({ paymentGroupId: o.id }).where(eq(schema.orders.id, o.id));
  await db.update(schema.orders).set({ paidCents: 15000, solaRefNum: `PAID${n}` }).where(eq(schema.orders.id, o.id)); // 50.00 still due for the added items
  await sc.recordSavedCardAgreement([o.id], sc.SAVED_CARD_AGREE_PROPOSED, "1.2.3.4", "test");
  expect(await sc.keepSolaToken([o.id], `tok_${n}`, "4242", "Visa")).toBe(true);
  return o.id;
}

describe("Q3: a saved card charge and Sola's records (Admin setting, Off by default)", () => {
  it("Off (the default): counted at once, as before", async () => {
    expect(await sc.savedCardWaitsForSola()).toBe(false);
    const id = await booking();
    const r = await sc.chargeSavedCard(id, 5000, null);
    expect(r).toEqual({ ok: true, message: "Charged $50.00 to the saved card ending 4242." });
    expect((await get(id)).paidCents).toBe(20000);
  });

  it("On: Card Approved, nothing counted, no second charge; counted once Sola's records show it", async () => {
    await saveSetting("savedCardWaitsForSola" as never, true as never);
    expect(await sc.savedCardWaitsForSola()).toBe(true);
    const id = await booking();
    h.inReport = false;
    const before = h.sales.length;
    const r = await sc.chargeSavedCard(id, 5000, null);
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/^Card Approved: \$50\.00 on the saved card ending 4242 \(Sola ref SC\d+\)/);
    expect((await get(id)).paidCents).toBe(15000); // not counted yet
    // a second press (after the 30-second guard): refused while the first waits; Sola is not called again
    await db.execute(`UPDATE audit_log SET created_at = created_at - interval '1 minute' WHERE action = 'order.saved_card_charge_try'` as never);
    const again = await sc.chargeSavedCard(id, 5000, null);
    expect(again.ok).toBe(false);
    expect(again.message).toContain("waiting for Sola's records");
    expect(h.sales.length).toBe(before + 1);
    // Sola's records now show it: the order check records it, for Sola's own amount, once
    h.inReport = true;
    const { confirmFromSola } = await import("@/lib/sola-confirm");
    expect((await confirmFromSola(id, { source: "test" })).result).toBe("recorded");
    const o = await get(id);
    expect(o.paidCents).toBe(20000);
    expect(o.solaRefNum).toBe(h.sales[h.sales.length - 1].xRefNum);
    expect((await confirmFromSola(id, { source: "test" })).result).not.toBe("recorded"); // never twice
    await saveSetting("savedCardWaitsForSola" as never, false as never);
  });

  it("On, found in Sola's records right away: counted at once with the found message", async () => {
    await saveSetting("savedCardWaitsForSola" as never, true as never);
    const id = await booking();
    h.inReport = true;
    const r = await sc.chargeSavedCard(id, 5000, null);
    expect(r).toEqual({ ok: true, message: "Charged $50.00 to the saved card ending 4242; found in Sola's records." });
    expect((await get(id)).paidCents).toBe(20000);
    expect(orderNumber(id)).toBeTruthy();
    await saveSetting("savedCardWaitsForSola" as never, false as never);
  });
});

describe("Books Spec P0-1: the Money Guard on a saved card charge (Off = today)", () => {
  it("On: a job or a non-Owner is stopped before Sola is asked; nothing is charged or counted", async () => {
    await saveSetting("savedCardWaitsForSola" as never, false as never);
    const id = await booking();
    const before = h.sales.length;
    await saveSetting("booksMoneyGuard" as never, "on" as never);
    const r = await sc.chargeSavedCard(id, 5000, null);
    expect(r).toEqual({ ok: false, message: "Stopped: only the Owner can approve this, and no person approved it. Nothing was charged." });
    expect(h.sales.length).toBe(before);
    expect((await get(id)).paidCents).toBe(15000);
    await saveSetting("booksMoneyGuard" as never, "" as never);
    expect((await sc.chargeSavedCard(id, 5000, null)).ok).toBe(true); // Off again: as today
  });
});
