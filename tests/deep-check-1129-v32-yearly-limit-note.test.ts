import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V32 (staff note only): a promo refused for the yearly limit said "already got 5"
   even when the Owner set the limit to 6 in Admin. The note now names the Owner's own limit. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => ({ messages: { create: async () => ({ sid: "SM1", status: "queued" }) } }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { sendMessage } from "@/lib/sms";

describe("V32 yearly limit note", () => {
  it("limit 6 in Admin, 6 promos this year: the note says 6", async () => {
    process.env.TWILIO_PHONE_NUMBER = "+18454157585";
    await saveSetting("promosPerYear" as never, "6" as never);
    const NOON = new Date("2026-11-10T17:00:00Z");
    const [c] = await db.insert(schema.customers).values({ name: "Busy", phone: "+18455550732", marketingOptIn: true, timeZone: "America/New_York" }).returning();
    await db.insert(schema.smsConsents).values({ customerId: c.id, phone: "+18455550732", scope: "marketing", action: "opt_in", source: "web", method: "checkbox", wording: "x" });
    for (let i = 0; i < 6; i++)
      await db.insert(schema.messages).values({ direction: "out", toNumber: "+18455550732", contactPhone: "+18455550732", body: "promo", kind: "marketing", status: "delivered", customerId: c.id, createdAt: new Date(`2026-0${i + 1}-15T17:00:00Z`) });
    const r = await sendMessage({ to: "+18455550732", body: "Another deal", kind: "marketing", now: NOON });
    expect(r).toMatchObject({ sent: false, blocked: "yearly_limit" });
    expect(r.error).toContain("already got 6 promotional texts");
  });
});
