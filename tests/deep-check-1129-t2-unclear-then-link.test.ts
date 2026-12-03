import crypto from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 3:00 AM, T2: a phone card try that could not be confirmed (another caller was paying the
   same amount, so the charge was set aside as unclear), then the customer pays the texted link. The link payment
   confirms the booking; the phone charge set aside must be voided (as after a later phone try that goes through) and
   the Owner emailed, never left charged twice. Through the real Sola notice. */
const h = vi.hoisted(() => ({ emails: [] as string[], voids: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));

import { eq } from "drizzle-orm";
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

describe("deep check Nov 29 T2", () => {
  // the void after a link payment runs only with the Owner's switch On (long list item 8, Off by default)
  beforeAll(async () => saveSetting("linkPayVoidPhoneCharges" as never, true as never));
  it("an unclear phone charge is voided once the booking is paid by the link (charged once, Owner emailed)", async () => {
    const phoneCharge = { xRefNum: "PHONE1", xAmount: "150.00", xEnteredDate: eastern(new Date(Date.now() - 5 * 60_000)), xInvoice: "8457777585", xResponseResult: "Approved" };
    globalThis.fetch = (async (_u: string, init: { body: string }) => {
      const b = JSON.parse(init.body);
      if (b.xCommand === "cc:void" || b.xCommand === "cc:voidrefund") return h.voids.push(b.xRefNum), new Response(JSON.stringify({ xResult: "A" }));
      return new Response(JSON.stringify({ xResult: "S", xReportData: b.xCommand === "Report:Declined" ? [] : [phoneCharge] }));
    }) as unknown as typeof fetch;
    const [c] = await db.insert(schema.categories).values({ name: "Bounce T2", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle T2", priceCents: 15000, quantity: 1 }).returning();
    const [cu] = await db.insert(schema.customers).values({ name: "Chana", phone: "+18455550299" }).returning();
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: cu.id, eventDate: day(20), pickupDate: day(21), deliveryAddress: "1 Main St, Kiryas Joel, NY", subtotalCents: 15000, totalCents: 15000, holdExpiresAt: new Date(Date.now() + 10 * 60_000) })
      .returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
    // the phone try that could not be confirmed: its charge is set aside as unclear
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAt2", amountCents: 15000, startedAt: new Date(Date.now() - 6 * 60_000), endedAt: new Date(Date.now() - 4 * 60_000), tryNumber: 1, callerPhone: "+18455550299", result: "unclear", unclearRefs: "PHONE1" });
    const r = await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "LINK1", xAmount: "150.00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111" });
    expect(r.status).toBe(200);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.status).toBe("CONFIRMED");
    expect(h.voids).toEqual(["PHONE1"]); // the phone charge is given back: the customer is charged once
    expect(h.emails.some((s) => s.includes("unclear phone payment checked"))).toBe(true);
    const [a] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.callSid, "CAt2"));
    expect(a.unclearRefs).toBeNull();
  });
});

describe("deep check Nov 29 T26", () => {
  it("a phone card payment notice (the caller's number in Invoice) sends no 'could not be matched' email", async () => {
    h.emails.length = 0;
    const r = await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "PH26", xAmount: "150.00", xInvoice: "8455550299" });
    expect(r.status).toBe(200);
    expect(h.emails.filter((s) => s.includes("could not be matched"))).toHaveLength(0);
  });
  it("a notice with no invoice at all still emails the Owner (as before)", async () => {
    h.emails.length = 0;
    await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "NOINV26", xAmount: "150.00" });
    expect(h.emails.some((s) => s.includes("could not be matched"))).toBe(true);
  });
});
