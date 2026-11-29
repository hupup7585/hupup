import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V20 (= N4 still open): a campaign run cut off after claiming a customer; the
   customer then sent NOPROMO; on the resume they were rightly not texted but stayed "pending" in the campaign's history
   for good. Now that row is skipped, with the reason. */
const h = vi.hoisted(() => ({ sent: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ messages: { create: async (p: { to: string }) => (h.sent.push(p.to), { sid: `SM${h.sent.length}`, status: "queued" }) } }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { approveCampaign, createCampaign, sendCampaign } from "@/lib/campaigns";

const NOON = new Date("2026-11-10T17:00:00Z");

describe("V20 resumed campaign, customer sent NOPROMO in between", () => {
  it("not texted, and the history row is 'skipped' with the reason (never left pending)", async () => {
    process.env.TWILIO_PHONE_NUMBER = "+18454157585";
    const [gone] = await db.insert(schema.customers).values({ name: "Gitty", phone: "+18455550720", marketingOptIn: false, timeZone: "America/New_York" }).returning();
    const c = await createCampaign({ name: "Cut off", body: "Winter deal: 10% off slides booked this week." }, null);
    await approveCampaign(c.id, null);
    await db.insert(schema.smsCampaignSends).values({ campaignId: c.id, customerId: gone.id, phone: "+18455550720", status: "pending" });
    await db.update(schema.smsCampaigns).set({ status: "sending", sentAt: new Date(Date.now() - 60 * 60_000) }).where(eq(schema.smsCampaigns.id, c.id));
    await sendCampaign(c.id, null, NOON);
    expect(h.sent).not.toContain("+18455550720");
    const [row] = await db.select().from(schema.smsCampaignSends).where(eq(schema.smsCampaignSends.campaignId, c.id));
    expect(row).toMatchObject({ status: "skipped", reason: "No longer signed up for promotions" });
  });
});
