import crypto from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026, 14:58, V41 (the 14:58 and 08:58 fixes together on live 2312a9d): after the link payment, D30
   also voids charges found in the time of a phone try that kept none; that search took every row of Sola's report, so a
   refund (or an already voided sale) of the same amount in that window was "voided", which would cancel that refund.
   Only a card sale that still stands is voided now. */
const h = vi.hoisted(() => ({ emails: [] as string[], voids: [] as string[], report: [] as Record<string, string>[], voidFails: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }), sendSms: async () => ({ sent: true }) }));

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

beforeEach(() => {
  h.emails.length = 0;
  h.voids.length = 0;
  h.voidFails = false;
});

describe("V41 the time-window search voids only real sales", () => {
  // the void after a link payment runs only with the Owner's switch On (long list item 8, Off by default)
  beforeAll(async () => saveSetting("linkPayVoidPhoneCharges" as never, true as never));
  it("a refund and a voided sale of the same amount in the try's time are left alone; the phone sale is voided", async () => {
    const { o } = await booking("+18455550341");
    h.report = [
      charge("PH-SALE", "8455550341"),
      { ...charge("REFUND-X", "", 4), xCommand: "cc:refund" },
      { ...charge("VOIDED-X", "", 4), xVoid: "1" },
    ];
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAv41", amountCents: 15000, startedAt: new Date(Date.now() - 6 * 60_000), endedAt: new Date(Date.now() - 3 * 60_000), tryNumber: 1, callerPhone: "+18455550341", result: "check_failed" });
    const r = await post({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: "LINK-V41", xAmount: "150.00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111" });
    expect(r.status).toBe(200);
    expect(h.voids).toEqual(["PH-SALE"]);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].paidCents).toBe(15000);
  });
});
