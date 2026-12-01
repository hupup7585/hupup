import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 21:00 E11 (texts): Send works again on a campaign stopped partway after 10 minutes. A run
   that was still texting after 10 minutes (a slow Twilio, many customers) could be taken over by a second Send, and
   both runs texted the same customers. The running campaign now keeps its claim fresh. */
const h = vi.hoisted(() => ({ sent: [] as string[], second: null as null | Promise<unknown>, secondError: null as null | string, start: null as null | (() => Promise<unknown>) }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  // each text takes 4 minutes; after the third, someone presses Send again (12 minutes after the first press)
  getTwilio: () => ({
    messages: {
      create: async (p: { to: string }) => {
        h.sent.push(p.to);
        vi.setSystemTime(Date.now() + 4 * 60_000);
        if (h.sent.length === 3 && h.start) h.second = h.start().catch((e: Error) => void (h.secondError = e.message));
        return { sid: `SM${h.sent.length}`, status: "queued" };
      },
    },
  }),
}));

import { db, schema } from "@/lib/db";
import { approveCampaign, createCampaign, sendCampaign } from "@/lib/campaigns";

// Wed Jan 13, 2027, 11:00 AM ET: well inside promo hours
const START = new Date("2027-01-13T16:00:00Z");
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(START);
afterAll(() => void vi.useRealTimers());
const phones = ["+18455550911", "+18455550912", "+18455550913", "+18455550914", "+18455550915"];

beforeAll(async () => {
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  for (const phone of phones) {
    const [c] = await db.insert(schema.customers).values({ name: `Promo ${phone}`, phone, marketingOptIn: true, marketingOptInAt: new Date("2026-11-10T17:00:00Z"), timeZone: "America/New_York" }).returning();
    await db.insert(schema.smsConsents).values({ customerId: c.id, phone, scope: "marketing", action: "opt_in", source: "web", method: "checkbox", wording: "x" });
  }
});

describe("E11 a second Send while the first run is still texting", () => {
  it("is refused, and every customer gets the campaign once", async () => {
    const c = await createCampaign({ name: "Slow run", body: "Winter special! 10% off laser tag booked by Jan 31." }, 1);
    await approveCampaign(c.id, 1);
    h.start = () => sendCampaign(c.id, 1, new Date());
    await sendCampaign(c.id, 1, new Date());
    await h.second;
    expect(h.secondError).toMatch(/Only an approved campaign/);
    expect(h.sent.sort()).toEqual([...phones].sort());
    const sends = await db.select().from(schema.smsCampaignSends);
    expect(sends.filter((s) => s.status === "sent")).toHaveLength(phones.length);
  });
});
