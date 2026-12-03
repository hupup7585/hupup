import crypto from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Decision D30 (Abraham, Sun Nov 29, 2026, 3:03 PM ET): when a phone card payment could not be confirmed and the
   customer then pays by the link (also when the items were taken meanwhile and the order is refunded or moved), every
   unconfirmed phone charge on that order is voided in Sola, so the customer is never charged twice. Each void is logged
   in the order history and the audit log; a void that fails alerts the Owner. Through the real Sola notice. */
const h = vi.hoisted(() => ({ emails: [] as string[], voids: [] as string[], report: [] as Record<string, string>[], voidFails: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }), sendSms: async () => ({ sent: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceFor } from "@/lib/sola";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";
import { saveSetting } from "@/lib/settings";

process.env.SOLA_WEBHOOK_PIN = "pin";
process.env.SOLA_API_KEY = "test";
process.env.ADMIN_EMAIL = "owner@example.com";
const eastern = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", hour12: true });
const post = (fields: Record<string, string>) => {
  const lowered = Object.entries(fields).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : 1));
  const sig = crypto.createHash("md5").update(lowered.map(([, v]) => v).join("") + "pin").digest("hex");
  return solaWebhook(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams(fields).toString(), headers: { "ck-signature": sig } }));
};
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
globalThis.fetch = (async (_u: string, init: { body: string }) => {
  const b = JSON.parse(init.body);
  if (b.xCommand === "cc:void" || b.xCommand === "cc:voidrefund") {
    h.voids.push(b.xRefNum);
    return new Response(JSON.stringify(h.voidFails ? { xResult: "E", xError: "Original transaction not found" } : { xResult: "A" }));
  }
  return new Response(JSON.stringify({ xResult: "S", xReportData: b.xCommand === "Report:Declined" ? [] : h.report }));
}) as unknown as typeof fetch;

let n = 0;
async function booking(phone: string, holdMinutes = 10) {
  const [c] = await db.insert(schema.categories).values({ name: `Bounce D30 ${++n}`, sortOrder: n }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle D30 ${n}`, priceCents: 15000, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Chana", phone }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: cu.id, eventDate: day(20), pickupDate: day(21), deliveryAddress: "1 Main St, Kiryas Joel, NY", subtotalCents: 15000, totalCents: 15000, holdExpiresAt: new Date(Date.now() + holdMinutes * 60_000) })
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
  return { o, p };
}
const charge = (ref: string, invoice: string, minutesAgo = 5) => ({ xRefNum: ref, xAmount: "150.00", xEnteredDate: eastern(new Date(Date.now() - minutesAgo * 60_000)), xInvoice: invoice, xResponseResult: "Approved" });
const history = async (orderId: number) => (await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, orderId))).map((r) => r.reason ?? "");
const audits = async (orderId: number) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "phonepay.unconfirmed_void"), eq(schema.auditLog.entityId, String(orderId))));

beforeEach(() => {
  h.emails.length = 0;
  h.voids.length = 0;
  h.voidFails = false;
});

describe("D30: unconfirmed phone charges voided after the link payment", () => {
  // long list item 8 (Dec 2, 2026): the Owner's switch, Off by default; these tests run with it On
  beforeAll(async () => saveSetting("linkPayVoidPhoneCharges" as never, true as never));
  it("the items were taken meanwhile (the link payment lands as Needs attention): the phone charge is still voided, and logged", async () => {
    const { o, p } = await booking("+18455550301", -1); // the hold ran out
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: day(20), pickupDate: day(21), subtotalCents: 15000, totalCents: 15000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
    h.report = [charge("PH-A", "8455550301")];
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAd30a", amountCents: 15000, startedAt: new Date(Date.now() - 6 * 60_000), endedAt: new Date(Date.now() - 4 * 60_000), tryNumber: 1, callerPhone: "+18455550301", result: "unclear", unclearRefs: "PH-A" });
    const r = await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "LINK-A", xAmount: "150.00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111" });
    expect(r.status).toBe(200);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.status).not.toBe("CONFIRMED"); // items taken: staff attention (refund or move)
    expect(h.voids).toEqual(["PH-A"]); // before the decision: nothing voided, charged twice
    expect((await history(o.id)).some((x) => /Unconfirmed phone charge \$150\.00 voided in Sola \(reference PH-A\)/.test(x))).toBe(true);
    expect((await audits(o.id)).map((a) => (a.after as { ref: string; voided: boolean }))).toEqual([expect.objectContaining({ ref: "PH-A", voided: true })]);
  });

  it("a try the watcher saw approved (kept no references): its charge with the caller's number is found and voided", async () => {
    const { o } = await booking("+18455550302");
    h.report = [charge("PH-B", "8455550302")];
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAd30b", amountCents: 15000, startedAt: new Date(Date.now() - 6 * 60_000), endedAt: new Date(Date.now() - 4 * 60_000), tryNumber: 1, callerPhone: "+18455550302", result: "unclear", solaSeen: "approved" });
    await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "LINK-B", xAmount: "150.00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111" });
    expect(h.voids).toEqual(["PH-B"]);
    expect(h.voids).not.toContain("LINK-B"); // never the link's own charge
  });

  it("a void Sola refuses: the Owner is alerted ('NOT voided'), and it is written on the order", async () => {
    const { o } = await booking("+18455550303");
    h.voidFails = true;
    h.report = [charge("PH-C", "8455550303")];
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAd30c", amountCents: 15000, startedAt: new Date(Date.now() - 6 * 60_000), endedAt: new Date(Date.now() - 4 * 60_000), tryNumber: 1, callerPhone: "+18455550303", result: "unclear", unclearRefs: "PH-C" });
    await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "LINK-C", xAmount: "150.00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111" });
    expect(h.emails.some((s) => s.includes("phone charge NOT voided"))).toBe(true);
    expect((await history(o.id)).some((x) => /could NOT be voided in Sola \(reference PH-C\)/.test(x))).toBe(true);
    expect((await audits(o.id))[0].after).toMatchObject({ ref: "PH-C", voided: false });
  });

  it("a charge in the try's time with no number while another caller was paying the same amount: left alone (never guessed)", async () => {
    const { o } = await booking("+18455550304");
    h.report = [charge("RIVAL", "")];
    const start = new Date(Date.now() - 6 * 60_000);
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAd30d", amountCents: 15000, startedAt: start, endedAt: new Date(Date.now() - 4 * 60_000), tryNumber: 1, callerPhone: "+18455550304", result: "check_failed" });
    await db.insert(schema.phonepayAttempts).values({ orderId: null, callSid: "CAother", amountCents: 15000, startedAt: new Date(start.getTime() + 30_000), tryNumber: 1, callerPhone: "+18455550399", result: "paid" });
    await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "LINK-D", xAmount: "150.00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111" });
    expect(h.voids).toEqual([]);
  });
});

describe("D30 switch (long list item 8): Off by default, nothing voided", () => {
  beforeAll(async () => saveSetting("linkPayVoidPhoneCharges" as never, false as never));
  it("Off: the charge is found and listed for the Owner, never voided; written on the order; kept as unclear", async () => {
    const { o } = await booking("+18455550305");
    h.report = [charge("PH-E", "8455550305")];
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAd30e", amountCents: 15000, startedAt: new Date(Date.now() - 6 * 60_000), endedAt: new Date(Date.now() - 4 * 60_000), tryNumber: 1, callerPhone: "+18455550305", result: "unclear", unclearRefs: "PH-E" });
    await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "LINK-E", xAmount: "150.00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111" });
    expect(h.voids).toEqual([]);
    expect(h.emails.some((s) => s.includes("phone charge NOT voided"))).toBe(true);
    expect((await history(o.id)).some((x) => /not voided \(switch off; reference PH-E\)/.test(x))).toBe(true);
    expect((await audits(o.id))[0].after).toMatchObject({ ref: "PH-E", voided: false, reason: "switch_off" });
    const [t] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.callSid, "CAd30e"));
    expect(t.unclearRefs).toBe("PH-E");
    const [paid] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(paid.paidCents).toBe(15000); // the link payment itself is counted as before
  });

  it("the default with no saved setting is Off", async () => {
    await db.delete(schema.appSettings).where(eq(schema.appSettings.key, "linkPayVoidPhoneCharges"));
    const { getSettings } = await import("@/lib/settings");
    expect((await getSettings() as Record<string, unknown>).linkPayVoidPhoneCharges).toBe(false);
  });
});

describe("Payments deep check Dec 2 item 6: a no-invoice sale in a declined try's time (D30 switch On)", () => {
  beforeAll(async () => saveSetting("linkPayVoidPhoneCharges" as never, true as never));
  // each test is its own caller: the earlier tests' calls (all "now") ended long ago, so none is "another caller paying"
  beforeEach(async () => {
    await db.update(schema.phonepayAttempts).set({ startedAt: new Date(Date.now() - 3 * 3600_000), endedAt: new Date(Date.now() - 3 * 3600_000) });
  });
  const declinedTry = async (o: { id: number }, sid: string, phone: string) =>
    db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: sid, amountCents: 15100, startedAt: new Date(Date.now() - 6 * 60_000), endedAt: new Date(Date.now() - 4 * 60_000), tryNumber: 1, callerPhone: phone, result: "declined" });

  it("default (On, today): the no-invoice sale is voided", async () => {
    const { o } = await booking("+18455550311");
    h.report = [{ ...charge("WALK-A", ""), xAmount: "151.00" }];
    await declinedTry(o, "CAd6a", "+18455550311");
    await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "LINK-6A", xAmount: "150.00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111" });
    expect(h.voids).toEqual(["WALK-A"]);
  });

  it("Off: not voided; listed for the Owner to check; a charge with the caller's number is still voided", async () => {
    await saveSetting("voidNoInvoiceAfterDecline" as never, false as never);
    try {
      const { o } = await booking("+18455550312");
      h.report = [{ ...charge("WALK-B", ""), xAmount: "151.00" }, { ...charge("PH-6B", "8455550312"), xAmount: "151.00" }];
      await declinedTry(o, "CAd6b", "+18455550312");
      await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "LINK-6B", xAmount: "150.00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111" });
      expect(h.voids).toEqual(["PH-6B"]);
      expect(h.emails.some((x) => x.includes("phone charge NOT voided"))).toBe(true);
    } finally {
      await saveSetting("voidNoInvoiceAfterDecline" as never, true as never);
    }
  });
});

describe("Payments deep check Dec 2 item 8: the void step once per payment", () => {
  beforeAll(async () => saveSetting("linkPayVoidPhoneCharges" as never, true as never));
  it("the notice sent twice at the same moment: one void, one Owner email; a booking with no phone try: no Sola call", async () => {
    await db.update(schema.phonepayAttempts).set({ startedAt: new Date(Date.now() - 3 * 3600_000), endedAt: new Date(Date.now() - 3 * 3600_000) });
    const { o } = await booking("+18455550321");
    h.report = [charge("PH-8A", "8455550321")];
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAd8a", amountCents: 15000, startedAt: new Date(Date.now() - 6 * 60_000), endedAt: new Date(Date.now() - 4 * 60_000), tryNumber: 1, callerPhone: "+18455550321", result: "unclear", unclearRefs: "PH-8A" });
    const notice = { xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "LINK-8A", xAmount: "150.00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111" };
    await Promise.all([post(notice), post(notice)]);
    await post(notice);
    expect(h.voids).toEqual(["PH-8A"]);
    expect(h.emails.filter((x) => x.includes("unclear phone payment checked"))).toHaveLength(1);

    const { o: plain } = await booking("+18455550322");
    let reports = 0;
    const was = globalThis.fetch;
    globalThis.fetch = (async (u: string, init: { body: string }) => (reports++, was(u, init as never))) as unknown as typeof fetch;
    try {
      await post({ ...notice, xRefNum: "LINK-8B", xInvoice: invoiceFor(plain.id) });
    } finally {
      globalThis.fetch = was;
    }
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, plain.id)))[0].paidCents).toBe(15000);
    expect(reports).toBeLessThanOrEqual(1); // at most the order check's own look, never the void step's
  });
});
