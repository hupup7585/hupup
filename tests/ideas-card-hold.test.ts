import { describe, expect, it, vi } from "vitest";

/*
 * Abraham's ideas list (Dec 4, 2026), Payments #4: damage deposit held on the card (Sola authorization only), released
 * after pickup. Switch cardHoldOn Off = today. Sola is never called here: every gateway call goes to a fake fetcher.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS }) };
});
vi.mock("@/lib/preview-money", async (orig) => ({ ...(await orig<typeof import("@/lib/preview-money")>()), previewBlocksMoney: async () => false }));
process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";
process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
process.env.SOLA_API_KEY = "test-key";

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as H from "@/lib/card-hold";
import { orderIdFromInvoice, isSaleCommand } from "@/lib/sola";
import { processSolaNotice } from "@/lib/sola-notice";

const ON = { cardHoldOn: true };
const owner = { userId: 1, name: "Owner", role: "owner" };
let n = 0;
async function mkOrder(o: { status?: string; eventDate?: string; pickupDate?: string } = {}) {
  n++;
  const [c] = await db.insert(schema.customers).values({ name: "T", phone: `+1845555${String(6000 + n)}`, email: `h${n}@example.com` }).returning();
  const [row] = await db.insert(schema.orders).values({ status: o.status ?? "CONFIRMED", channel: "WEB", customerId: c.id, eventDate: o.eventDate ?? "2027-01-17", pickupDate: o.pickupDate ?? "2027-01-18", subtotalCents: 20000, totalCents: 20000, paidCents: 20000 } as never).returning();
  return row;
}
const fake = (answer: Record<string, string>) => {
  const calls: Record<string, string>[] = [];
  const f = (async (_u: string, init: { body: string }) => (calls.push(JSON.parse(init.body)), new Response(JSON.stringify(answer)))) as unknown as typeof fetch;
  return { f, calls };
};
async function hold(orderId: number, cents = 15000, ref = "R1") {
  const inv = H.holdInvoice(orderId);
  return processSolaNotice({ xCommand: "cc:AuthOnly", xInvoice: inv, xRefNum: ref, xAuthAmount: (cents / 100).toFixed(2), xResult: "A", xMaskedCardNumber: "4xxxxxxxxxxx1111" });
}
const deposits = (id: number) => db.select().from(schema.securityDeposits).where(eq(schema.securityDeposits.orderId, id));

describe("#4 card hold: switches Off by default", () => {
  it("defaults", () => {
    const d = SETTING_DEFAULTS as unknown as Record<string, unknown>;
    expect([d.cardHoldOn, d.cardHoldRelease, d.cardHoldReleaseDays, d.cardHoldWords, d.cardHoldWordsDraft]).toEqual([false, "pickup", "3", "", ""]);
    expect(H.cardHoldRule({})).toEqual({ release: "pickup", days: 3 });
    expect(H.cardHoldRule({ cardHoldRelease: "days", cardHoldReleaseDays: "7" })).toEqual({ release: "days", days: 7 });
    expect(H.cardHoldRule({ cardHoldRelease: "x", cardHoldReleaseDays: "99" })).toEqual({ release: "pickup", days: 3 });
  });
  it("Off: no link, no release, no keep, nothing due", async () => {
    const o = await mkOrder();
    expect(await H.cardHoldLink({}, o.id, 10000)).toEqual({ error: "Card holds are switched off (All Settings, Payments)." });
    const { f, calls } = fake({ xResult: "A" });
    expect((await H.releaseCardHold({}, 1, owner, "x", f)).ok).toBe(false);
    expect((await H.keepFromCardHold({}, 1, 100, "x", owner, f)).ok).toBe(false);
    expect(await H.holdsDueForRelease({})).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe("#4 card hold: the link and Sola's notice", () => {
  it("the hold's own invoice is never read as a payment", async () => {
    const o = await mkOrder();
    const inv = H.holdInvoice(o.id);
    expect(inv).toMatch(/^HU-\d+-H$/);
    expect(orderIdFromInvoice(inv)).toBeNull();
    expect(H.orderIdFromHoldInvoice(inv)).toBe(o.id);
    expect(H.orderIdFromHoldInvoice(`HU-${o.id + 1000}`)).toBeNull();
    expect(isSaleCommand("cc:authonly")).toBe(false);
  });
  it("the link: Sola's card page with authorization only, the hold invoice and the amount; words only when approved", async () => {
    const o = await mkOrder();
    const r = await H.cardHoldLink(ON, o.id, 15000);
    expect("url" in r).toBe(true);
    const u = new URL((r as { url: string }).url);
    expect(u.origin + u.pathname).toBe("https://secure.cardknox.com/hupuptest");
    expect([u.searchParams.get("xCommand"), u.searchParams.get("xAmount"), u.searchParams.get("xInvoice"), u.searchParams.get("xDescription")]).toEqual(["cc:authonly", "150.00", H.holdInvoice(o.id), null]);
    const w = (await H.cardHoldLink({ ...ON, cardHoldWords: "Damage deposit hold", cardHoldWordsDraft: "x" }, o.id, 15000)) as { url: string };
    expect(new URL(w.url).searchParams.get("xDescription")).toBe("Damage deposit hold");
    expect(await H.cardHoldLink(ON, o.id, 0)).toEqual({ error: "Enter the hold amount (more than $0)." });
  });
  it("an approved hold notice is recorded once as the order's security deposit; the order's money is unchanged", async () => {
    const o = await mkOrder();
    expect(await (await hold(o.id)).text()).toBe("ok (hold recorded)");
    expect(await (await hold(o.id)).text()).toBe("ok (hold already recorded)");
    const d = await deposits(o.id);
    expect(d.map((x) => [x.amountCents, x.method, x.status])).toEqual([[15000, "cardHold", "held"]]);
    expect(d[0].note).toBe("Card hold, Sola Ref # R1, card ending 1111");
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.paidCents).toBe(20000);
    // a second link is refused while one is held
    expect(await H.cardHoldLink(ON, o.id, 15000)).toEqual({ error: "A security deposit is already held on this order. Release or keep it first." });
  });
  it("a declined hold records nothing; another authorization is still ignored as before", async () => {
    const o = await mkOrder();
    const r = await processSolaNotice({ xCommand: "cc:authonly", xInvoice: H.holdInvoice(o.id), xRefNum: "R2", xAmount: "150.00", xResult: "D" });
    expect(await r.text()).toBe("ok (hold declined)");
    expect(await deposits(o.id)).toHaveLength(0);
    const other = await processSolaNotice({ xCommand: "cc:authonly", xInvoice: `HU-${o.id + 1000}`, xRefNum: "R3", xAmount: "1.00", xResult: "A" });
    expect(await other.text()).toBe("ignored (cc:authonly)");
  });
});

describe("#4 card hold: release and keep (fake Sola only)", () => {
  it("release: cc:voidrelease with the hold's ref; marked returned; once", async () => {
    const o = await mkOrder();
    await hold(o.id, 15000, "R10");
    const [d] = await deposits(o.id);
    const { f, calls } = fake({ xResult: "A", xRefNum: "V1" });
    expect(await H.releaseCardHold(ON, d.id, owner, "test", f)).toEqual({ ok: true, message: "Card hold of $150.00 released in Sola. Nothing was charged." });
    expect(calls).toEqual([expect.objectContaining({ xCommand: "cc:voidrelease", xRefNum: "R10", xKey: "test-key" })]);
    expect((await deposits(o.id))[0].status).toBe("returned");
    expect((await H.releaseCardHold(ON, d.id, owner, "test", f)).ok).toBe(false);
    expect(calls).toHaveLength(1);
  });
  it("Sola refuses the release: still held, Sola's words shown", async () => {
    const o = await mkOrder();
    await hold(o.id, 15000, "R11");
    const [d] = await deposits(o.id);
    const { f } = fake({ xResult: "E", xError: "Original transaction not found" });
    expect(await H.releaseCardHold(ON, d.id, owner, "test", f)).toEqual({ ok: false, message: "Sola says: Original transaction not found" });
    expect((await deposits(o.id))[0].status).toBe("held");
  });
  it("keep: the Owner only, a reason, never more than held; cc:capture of the exact amount; once", async () => {
    const o = await mkOrder();
    await hold(o.id, 15000, "R12");
    const [d] = await deposits(o.id);
    const { f, calls } = fake({ xResult: "A", xRefNum: "C1" });
    expect((await H.keepFromCardHold(ON, d.id, 5000, "torn", { ...owner, role: "secretary" }, f)).message).toBe("Only the Owner can keep money from a card hold.");
    expect((await H.keepFromCardHold(ON, d.id, 5000, " ", owner, f)).message).toBe("Say why part or all of the hold is kept.");
    expect((await H.keepFromCardHold(ON, d.id, 15001, "torn", owner, f)).message).toBe("Keep between $0.01 and $150.00.");
    expect(calls).toHaveLength(0);
    const r = await H.keepFromCardHold(ON, d.id, 5000, "torn seam", owner, f);
    expect(r).toEqual({ ok: true, message: "Kept $50.00 from the card hold (Sola Ref # C1); the rest, $100.00, drops off the card." });
    expect(calls).toEqual([expect.objectContaining({ xCommand: "cc:capture", xRefNum: "R12", xAmount: "50.00" })]);
    const [after] = await deposits(o.id);
    expect([after.status, after.keptCents]).toEqual(["kept", 5000]);
    expect((await H.keepFromCardHold(ON, d.id, 5000, "again", owner, f)).ok).toBe(false);
    expect(calls).toHaveLength(1);
  });
  it("keep refused by Sola: back to held, nothing kept", async () => {
    const o = await mkOrder();
    await hold(o.id, 15000, "R13");
    const [d] = await deposits(o.id);
    const { f } = fake({ xResult: "D", xError: "Expired authorization" });
    expect(await H.keepFromCardHold(ON, d.id, 5000, "torn", owner, f)).toEqual({ ok: false, message: "Sola says: Expired authorization" });
    const [after] = await deposits(o.id);
    expect([after.status, after.keptCents]).toEqual(["held", 0]);
    expect(after.note).toContain("Not kept: Sola says: Expired authorization");
  });
});

describe("#4 card hold: no answer from Sola on a keep", () => {
  it("stays marked kept (never taken twice), with a note to check Sola", async () => {
    const o = await mkOrder();
    await hold(o.id, 15000, "R14");
    const [d] = await deposits(o.id);
    const f = (async () => {
      throw new Error("timeout");
    }) as unknown as typeof fetch;
    const r = await H.keepFromCardHold(ON, d.id, 5000, "torn", owner, f);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("It stays marked kept");
    const [after] = await deposits(o.id);
    expect([after.status, after.keptCents]).toEqual(["kept", 5000]);
    expect(after.note).toContain("Sola did not answer");
  });
});

describe("#4 card hold: the release rule (daily check)", () => {
  it("after pickup (default): only picked-up orders", async () => {
    const a = await mkOrder({ status: "PICKED_UP" });
    const b = await mkOrder();
    const c = await mkOrder();
    await hold(a.id, 1000, "P1");
    await hold(b.id, 1000, "P2");
    await hold(c.id, 1000, "P3");
    await db.insert(schema.deliveryEvents).values({ orderId: c.id, stop: "pickup", stage: "picked_up" });
    const due = (await H.holdsDueForRelease(ON)).map((x) => x.orderId);
    expect(due).toContain(a.id);
    expect(due).toContain(c.id);
    expect(due).not.toContain(b.id);
    const { f, calls } = fake({ xResult: "A" });
    const r = await H.releaseDueHolds(ON, new Date(), f);
    expect(r.released.length).toBeGreaterThanOrEqual(2);
    expect(calls.every((x) => x.xCommand === "cc:voidrelease")).toBe(true);
    expect((await deposits(b.id))[0].status).toBe("held");
  });
  it("days after the event; and Owner-click-only never releases by itself", async () => {
    const o = await mkOrder({ eventDate: "2027-02-01", pickupDate: "2027-02-02" });
    await hold(o.id, 1000, "D1");
    const s = { ...ON, cardHoldRelease: "days", cardHoldReleaseDays: "3" };
    expect((await H.holdsDueForRelease(s, new Date("2027-02-04T12:00:00Z"))).map((x) => x.orderId)).not.toContain(o.id);
    expect((await H.holdsDueForRelease(s, new Date("2027-02-05T12:00:00Z"))).map((x) => x.orderId)).toContain(o.id);
    expect(await H.holdsDueForRelease({ ...ON, cardHoldRelease: "ownerClick" }, new Date("2027-03-01T12:00:00Z"))).toEqual([]);
  });
});
