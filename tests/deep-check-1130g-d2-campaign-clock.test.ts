import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 17:58 D2: a campaign (and the held-texts run) judged the Shabbos / Yom Tov hold and the
   8 AM - 9 PM window by the moment Send was pressed, for every customer. Texting everyone takes minutes, so a customer
   reached after 9 PM (or after candle lighting) still got the promo. Now each text is judged at its own moment. */
const h = vi.hoisted(() => ({ sent: [] as { to: string; at: number }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  // each text takes 5 minutes of real time (a slow run)
  getTwilio: () => ({ messages: { create: async (p: { to: string }) => (h.sent.push({ to: p.to, at: Date.now() }), vi.setSystemTime(Date.now() + 5 * 60_000), { sid: `SM${h.sent.length}`, status: "queued" }) } }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { approveCampaign, createCampaign, sendCampaign } from "@/lib/campaigns";

// Tue Jan 12, 2027, 8:52 PM ET: inside promo hours; 9:00 PM comes during the run
const START = new Date("2027-01-13T01:52:00Z");
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(START);
afterAll(() => void vi.useRealTimers());
const phones = ["+18455550901", "+18455550902", "+18455550903"];

beforeAll(async () => {
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  for (const phone of phones) {
    const [c] = await db.insert(schema.customers).values({ name: `Promo ${phone}`, phone, marketingOptIn: true, marketingOptInAt: new Date("2026-11-10T17:00:00Z"), timeZone: "America/New_York" }).returning();
    await db.insert(schema.smsConsents).values({ customerId: c.id, phone, scope: "marketing", action: "opt_in", source: "web", method: "checkbox", wording: "x" });
  }
});

describe("D2 campaign texts judged at their own moment", () => {
  it("customers reached after 9 PM wait for the next window; the ones before 9 PM are sent", async () => {
    const c = await createCampaign({ name: "Late run", body: "Winter special! 10% off laser tag booked by Dec 31." }, 1);
    await approveCampaign(c.id, 1);
    await sendCampaign(c.id, 1, new Date(START));
    // 8:52 and 8:57 PM go out; the third customer is reached at 9:02 PM: held
    expect(h.sent).toHaveLength(2);
    expect(h.sent.every((s) => s.at < new Date("2027-01-13T02:00:00Z").getTime())).toBe(true);
    const sends = await db.select().from(schema.smsCampaignSends).where(eq(schema.smsCampaignSends.campaignId, c.id));
    expect(sends.map((s) => s.status).sort()).toEqual(["held", "sent", "sent"]);
  });
});
