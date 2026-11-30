import { describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 30, 2026, 10:45 PM ET (approved, final, update to 10:38 PM): "Please make sure someone is home to receive
 * it." ALSO goes at the end of the delivery details in every booking confirmation text and email for delivery orders
 * (not pickup orders). Exact words, sentence case. One shared sentence with the phone slot delivery_someone_home.
 */
const h = vi.hoisted(() => ({ texts: [] as string[], emails: [] as { subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendSms: async (_to: string, body: string) => (h.texts.push(body), { sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
  // Nov 30, 12:56 PM: the key facts (ending with the someone-home line) are the email's summary card, after the sentence
  sendEmail: async (_to: string, subject: string, text: string, _a?: unknown, o?: { card?: { text: string } | null }) => (h.emails.push({ subject, text: o?.card ? `${text}\n\n${o.card.text}` : text }), { sent: true }),
}));

import { db, schema } from "@/lib/db";
import { confirmationText, paymentReceivedNotices } from "@/lib/payment-result";
import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";

async function paidOrder(deliveryAddress: string | null) {
  const [c] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone: `+1845555${String(Math.floor(Math.random() * 9000) + 1000)}`, email: "customer@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-12-22", pickupDate: "2026-12-23", deliveryAddress, subtotalCents: 20000, totalCents: 20000, paidCents: 20000 }).returning();
  return o.id;
}

describe("the someone-home line in confirmation texts and emails (10:45 PM ET)", () => {
  it("the exact words", () => {
    expect(DELIVERY_SOMEONE_HOME).toBe("Please make sure someone is home to receive it.");
  });
  it("a delivery order: the text and the email end with it, once", async () => {
    h.texts.length = 0;
    h.emails.length = 0;
    const id = await paidOrder("12 Forest Road, Monroe, NY 10950");
    await paymentReceivedNotices(id, 20000);
    const customerText = h.texts.find((t) => t.includes("payment received for order"))!;
    expect(customerText.endsWith(`We will deliver that day and pick up Wednesday, December 23. ${DELIVERY_SOMEONE_HOME}`) || customerText.endsWith(DELIVERY_SOMEONE_HOME)).toBe(true);
    expect(customerText.split(DELIVERY_SOMEONE_HOME).length - 1).toBe(1);
    const email = h.emails.find((e) => /confirmed$/.test(e.subject))!;
    expect(email.text.trim().endsWith(DELIVERY_SOMEONE_HOME)).toBe(true);
    expect((await confirmationText(id))!.endsWith(DELIVERY_SOMEONE_HOME)).toBe(true);
  });
  it("an order with no delivery (picked up from us): no someone-home line", async () => {
    h.texts.length = 0;
    h.emails.length = 0;
    const id = await paidOrder(null);
    await paymentReceivedNotices(id, 20000);
    expect(h.texts.join(" ")).not.toContain(DELIVERY_SOMEONE_HOME);
    expect(h.emails.map((e) => e.text).join(" ")).not.toContain(DELIVERY_SOMEONE_HOME);
    expect(await confirmationText(id)).not.toContain(DELIVERY_SOMEONE_HOME);
  });
});
