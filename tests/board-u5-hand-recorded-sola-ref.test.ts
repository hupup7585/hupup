import { beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/* U5 (05:58 deep check, Admin column): a card payment recorded by hand as "card (Sola)" and then Sola's own notice for
   the same charge counted the money twice (the hand record had no reference). Record payment with card (Sola) now
   takes the Sola reference number, so the notice is matched as the same payment. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceFor } from "@/lib/sola";
import { recordPaymentAction } from "@/app/admin/(app)/orders/actions";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";

const PIN = "test-pin";
const sign = (f: Record<string, string>) => crypto.createHash("md5").update(Object.entries(f).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v).join("") + PIN).digest("hex");
const post = (f: Record<string, string>) => solaWebhook(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams(f).toString(), headers: { "ck-signature": sign(f) } }));
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
async function pending(total = 23247) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-03-15", pickupDate: "2027-03-16", subtotalCents: total, totalCents: total } as never).returning();
  return o.id;
}

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_WEBHOOK_PIN = PIN;
});

describe("U5: card (Sola) recorded by hand, then Sola's notice", () => {
  it("with the Sola reference: the notice is the same payment, paid once", async () => {
    const id = await pending();
    expect((await recordPaymentAction(id, "232.47", "sola", "5001")).ok).toBe(true);
    await post({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: invoiceFor(id), xAuthAmount: "232.47", xMaskedCardNumber: "4xxxxxxxxxxx1111", xRefNum: "5001" });
    expect((await order(id)).paidCents).toBe(23247);
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect(books.filter((b) => b.kind === "income").reduce((t, b) => t + b.amountCents, 0)).toBe(23247);
  });
  it("card (Sola) without the reference is refused (staff are asked for it); cash, check and other need none", async () => {
    const id = await pending();
    const r = await recordPaymentAction(id, "232.47", "sola");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Sola reference number/);
    expect((await order(id)).paidCents).toBe(0);
    expect((await recordPaymentAction(id, "100.00", "cash")).ok).toBe(true);
    expect((await recordPaymentAction(id, "5.00", "sola", "abc")).ok).toBe(false); // digits only
  });
  it("a different reference is a different charge: both counted (the second goes to the overpayment rules)", async () => {
    const id = await pending(10000);
    expect((await recordPaymentAction(id, "100.00", "sola", "6001")).ok).toBe(true);
    await post({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: invoiceFor(id), xAuthAmount: "100.00", xMaskedCardNumber: "4xxxxxxxxxxx1111", xRefNum: "6002" });
    expect((await order(id)).paidCents).toBe(20000);
  });
});
