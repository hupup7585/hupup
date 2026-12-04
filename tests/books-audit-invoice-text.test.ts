import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Books (Abraham, Nov 29, 2026: "By text waits for approved words"): Send Invoice by Text, only once Abraham approves
   the words on Settings, New Plan Words, Invoice by Text. Empty to start: nothing is texted. Never on Shabbos or Yom
   Tov; a STOP number is never texted; every send logged on the order. */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[], stop: new Set<string>() }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async (to: string, body: string) => (h.stop.has(to) ? { sent: false, blocked: "opted_out" } : (h.texts.push({ to, body }), { sent: true })),
}));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { invoiceSends, invoiceTextWords, sendOrderInvoiceText } from "@/lib/invoice-send";

const TUESDAY = new Date("2027-01-19T17:00:00Z");
const FRIDAY_NIGHT = new Date("2027-01-22T23:30:00Z");

async function booking(phone: string | null) {
  const [c] = await db.insert(schema.customers).values({ name: "Leah", phone, email: "l@example.com" } as never).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: 10000, totalCents: 10000, deliveryFeeCents: 0, taxCents: 0 } as never).returning();
  return o.id;
}

beforeAll(() => {
  process.env.AUTH_SECRET ||= "test-secret-for-invoice-links-1234567890";
});

describe("invoice by text", () => {
  it("not approved (today): nothing is texted; the order page shows no button", async () => {
    const id = await booking("+18455550301");
    expect(await invoiceTextWords()).toBeNull();
    await expect(sendOrderInvoiceText(id, null, TUESDAY)).rejects.toThrow(/not approved yet/);
    await saveSetting("invoiceTextMessageWordsDraft" as never, "Draft {number} {link}" as never);
    await expect(sendOrderInvoiceText(id, null, TUESDAY)).rejects.toThrow(/not approved yet/); // a draft alone sends nothing
    expect(h.texts).toHaveLength(0);
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("{textWords ? (");
  });

  it("approved: one text with the invoice number and link, logged on the order", async () => {
    await saveSetting("invoiceTextMessageWords" as never, "Your invoice {number}: {link}" as never);
    const id = await booking("+18455550302");
    const r = await sendOrderInvoiceText(id, null, TUESDAY);
    expect(r).toMatchObject({ how: "text", to: "+18455550302", sent: true });
    expect(h.texts.at(-1)!.body).toMatch(new RegExp(`^Your invoice ${r.number}: https?://\\S+$`));
    expect((await invoiceSends(id))[0]).toMatchObject({ how: "text", number: r.number });
  });

  it("refused on Shabbos, with no phone, and for a number that replied STOP", async () => {
    const id = await booking("+18455550303");
    const before = h.texts.length;
    await expect(sendOrderInvoiceText(id, null, FRIDAY_NIGHT)).rejects.toThrow(/Shabbos or Yom Tov/);
    await expect(sendOrderInvoiceText(await booking(null), null, TUESDAY)).rejects.toThrow(/no phone number/);
    h.stop.add("+18455550304");
    await expect(sendOrderInvoiceText(await booking("+18455550304"), null, TUESDAY)).rejects.toThrow(/STOP/);
    expect(h.texts.length).toBe(before);
  });
});
