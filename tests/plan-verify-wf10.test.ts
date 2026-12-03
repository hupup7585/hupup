import { describe, expect, it, vi } from "vitest";

/* Main's plan, section 7 row 26 (WF-10, built by Website/Admin as website_inquiries + submitInquiry, the forms behind
   siteInquiryFormOn / siteInquiryOrgFormOn, default Off; Admin's Inquiries queue): "A website inquiry creates a lead;
   stock for that date is unchanged." Mocks copied from tests/new-plan-website-inquiries.test.ts. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.171", "user-agent": "UA" }) }));
vi.mock("@/lib/owner-alert-routes", async (orig) => ({
  ...(await orig<typeof import("@/lib/owner-alert-routes")>()),
  ownerAlertEmail: async () => ({ sent: true }),
}));

import { count, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { submitInquiry } from "@/lib/inquiries";
import { checkBookable } from "@/lib/availability";

const n = async (t: typeof schema.orders | typeof schema.orderItems | typeof schema.unitBookings) => Number((await db.select({ n: count() }).from(t))[0].n);

describe("WF-10: a website inquiry is a lead only", () => {
  it("both website forms start Off", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteInquiryFormOn).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteInquiryOrgFormOn).toBe(false);
  });
  it("an inquiry for the only bounce house on a date creates a lead; that date's stock is unchanged", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons" }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Only Castle", priceCents: 15000, quantity: 1, active: true }).returning();
    const day = "2027-06-08";
    const free = await checkBookable(p.id, 1, day);
    const before = { orders: await n(schema.orders), lines: await n(schema.orderItems), units: await n(schema.unitBookings) };
    expect(free).toBe(1);

    for (const kind of ["contact", "organization"] as const) {
      const r = await submitInquiry(kind, { name: "Lead Person", phone: kind === "contact" ? "845-555-0341" : "845-555-0342", interest: "Only Castle", orgName: "Verify School", eventDate: day }, { ip: "203.0.113.41", userAgent: "UA", page: "/contact" });
      expect(r).toMatchObject({ ok: true });
    }
    const leads = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.eventDate, day));
    expect(leads.map((l) => [l.kind, l.status])).toEqual([["contact", "new"], ["organization", "new"]]);
    expect(leads.every((l) => l.customerId === null)).toBe(true); // never linked to a customer by itself

    expect(await checkBookable(p.id, 1, day)).toBe(free);
    expect({ orders: await n(schema.orders), lines: await n(schema.orderItems), units: await n(schema.unitBookings) }).toEqual(before);
  });
});
