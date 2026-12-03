import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-6 (Website-First p.7: "require a reason and permission for manual price/tax override", Dec 3, 2026).
   Owner switch "Tax exempt: needs the Mark Orders Tax-Exempt tick and a certificate number", default Off = as today. */
const who = vi.hoisted(() => ({ role: "secretary" as string }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: who.role === "owner" ? null : 501, role: who.role, name: who.role }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { setTaxExemptAction } from "@/app/admin/(app)/orders/actions";
import { ACTIONS } from "@/lib/permissions";

let customerId = 0;
const newOrder = async () =>
  (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId, eventDate: "2027-02-02", pickupDate: "2027-02-03", subtotalCents: 10000, deliveryFeeCents: 1000, taxPercent: "8.125", taxCents: 894, totalCents: 11894 }).returning())[0].id;
const exempt = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].taxExempt;

beforeAll(async () => {
  customerId = (await db.insert(schema.customers).values({ name: "School", phone: "+18455550777" }).returning())[0].id;
});

describe("tax exempt needs a tick and a certificate number (WF-6, switch Off by default)", () => {
  it("Off: as today, the Secretary can mark an order tax-exempt without a number", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).taxExemptRulesOn).toBe(false);
    expect(ACTIONS.find((a) => a.key === "action:taxExempt")?.label).toBe("Mark Orders Tax-Exempt");
    who.role = "secretary";
    const id = await newOrder();
    expect((await setTaxExemptAction(id, true, "")).ok).toBe(true);
    expect(await exempt(id)).toBe(true);
  });
  it("On: the Secretary without the tick is refused; the Owner needs the certificate number", async () => {
    await saveSetting("taxExemptRulesOn" as never, true as never);
    try {
      who.role = "secretary";
      const id = await newOrder();
      const r = await setTaxExemptAction(id, true, "EX-123456");
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/Mark Orders Tax-Exempt/);
      expect(await exempt(id)).toBe(false);
      who.role = "owner";
      const noNumber = await setTaxExemptAction(id, true, "");
      expect(noNumber.ok).toBe(false);
      expect(noNumber.message).toMatch(/certificate number/);
      expect(await exempt(id)).toBe(false);
      expect((await setTaxExemptAction(id, true, "EX-123456")).ok).toBe(true);
      expect(await exempt(id)).toBe(true);
    } finally {
      await saveSetting("taxExemptRulesOn" as never, false as never);
    }
  });
});
