import { describe, expect, it, vi } from "vitest";

/* Books deep check B-15 (Dec 3, 2026): "Reuse a Customer's Exempt Certificate" (Off to start, accountant's OK). Off:
   a new tax exempt booking has no certificate and the form goes out (today). Same number: the certificate of the
   customer's booking with that exempt number is attached and no form is sent. Any: the latest certificate on file. */
const h = vi.hoisted(() => ({ emails: 0, texts: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async () => (h.emails++, { sent: true }),
  sendSms: async () => (h.texts++, { sent: true }),
}));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), bookingLock: () => ({ locked: false }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { setTaxExempt } from "@/lib/tax-exempt";
import { saveSetting } from "@/lib/settings";

const order = async (customerId: number, extra: Partial<typeof schema.orders.$inferInsert> = {}) =>
  (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId, eventDate: "2027-05-02", pickupDate: "2027-05-02", subtotalCents: 10_000, ...extra }).returning())[0];
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("reuse a customer's exempt certificate", async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Monroe School", phone: "+18455550912", email: "office@example.com" }).returning();
  const [file] = await db.insert(schema.bookFiles).values({ name: "st119.pdf", contentType: "application/pdf", sizeBytes: 3, data: Buffer.from("pdf") }).returning();
  const first = await order(c.id, { taxExempt: true, exemptNumber: "EX-123456", exemptFileId: file.id });

  it("Off (today): no certificate, and the form is sent", async () => {
    const o = await order(c.id);
    const r = await setTaxExempt(o.id, true, "EX-123456", null);
    expect(r.message).toBe("Saved: tax exempt, no sales tax.");
    expect((await get(o.id)).exemptFileId).toBeNull();
    expect(h.emails + h.texts).toBeGreaterThan(0);
  });

  it("the switch needs the accountant's OK", async () => {
    await saveSetting("booksReuseExemptCert", "same-number");
    const o = await order(c.id);
    await setTaxExempt(o.id, true, "EX-123456", null);
    expect((await get(o.id)).exemptFileId).toBeNull();
    await saveSetting("booksOptionsAccountantOk", "booksReuseExemptCert");
  });

  it("Same number: attached from the matching booking, no form sent; another number gets nothing", async () => {
    const sent = h.emails + h.texts;
    const o = await order(c.id);
    const r = await setTaxExempt(o.id, true, "123456", null);
    expect((await get(o.id)).exemptFileId).toBe(file.id);
    expect(r.message).toContain("The customer's certificate on file");
    expect(h.emails + h.texts).toBe(sent);
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(o.id)));
    expect(audit.find((a) => a.action === "order.tax_exempt")?.after).toMatchObject({ certificateReused: { fileId: file.id, fromOrder: first.id } });
    const other = await order(c.id);
    await setTaxExempt(other.id, true, "EX-654321", null);
    expect((await get(other.id)).exemptFileId).toBeNull();
    const none = await order(c.id);
    await setTaxExempt(none.id, true, "", null);
    expect((await get(none.id)).exemptFileId).toBeNull();
  });

  it("Any: the latest certificate, and its number when none was given; never another customer's", async () => {
    await saveSetting("booksReuseExemptCert", "customer");
    const o = await order(c.id);
    await setTaxExempt(o.id, true, "", null);
    expect(await get(o.id)).toMatchObject({ exemptFileId: file.id, exemptNumber: "EX-123456" });
    const [c2] = await db.insert(schema.customers).values({ name: "Other", phone: "+18455550913" }).returning();
    const x = await order(c2.id);
    await setTaxExempt(x.id, true, "", null);
    expect((await get(x.id)).exemptFileId).toBeNull();
  });
});
