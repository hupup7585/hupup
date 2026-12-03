import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check A-20 (Abraham, Dec 2, 2026, 8:40 PM ET): review requests after pickup. Off by default; approved words only;
   order-text consent only; once per customer per period; never on Shabbos or Yom Tov. */
const sent = vi.hoisted(() => [] as { to: string; body: string }[]);
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  sendSms: async (to: string, body: string) => (sent.push({ to, body }), { sent: true }),
  sendEmail: async (to: string, _s: string, body: string) => (sent.push({ to, body }), { sent: true }),
}));

import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { reviewRules, runReviewRequests } from "@/lib/review-requests";

const wed = new Date("2027-03-03T17:00:00Z"); // Wednesday noon Eastern
const sat = new Date("2027-03-06T17:00:00Z"); // Shabbos
const set = (k: string, v: unknown) => saveSetting(k as never, v as never, null);
beforeAll(async () => {
  const cust = async (name: string, phone: string, consent: boolean) => {
    const id = (await db.insert(schema.customers).values({ name, phone }).returning())[0].id;
    if (consent) await db.insert(schema.smsConsents).values({ customerId: id, phone, scope: "transactional", action: "opt_in", source: "keyword" });
    await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "POS", customerId: id, eventDate: "2027-03-01", pickupDate: "2027-03-02", totalCents: 1, paidCents: 1 });
    return id;
  };
  await cust("Yes Family", "+18455554001", true);
  await cust("No Consent", "+18455554002", false);
});

describe("A-20: review requests after pickup", () => {
  it("default off: nothing sent", async () => {
    const D = SETTING_DEFAULTS as Record<string, unknown>;
    expect(reviewRules(D)).toMatchObject({ on: false, words: null, daysAfter: 1, months: 6, channel: "text" });
    expect(await runReviewRequests(wed)).toMatchObject({ skipped: "switch off", sent: 0 });
  });
  it("on but words a draft (or {link} with no link): nothing sent", async () => {
    await set("reviewAskOn", true);
    await set("reviewWordsDraft", "Thank you! Please review us: {link}");
    expect((await runReviewRequests(wed)).skipped).toMatch(/not approved/);
    await set("reviewWordsApproved", true);
    expect((await runReviewRequests(wed)).skipped).toMatch(/no review link/);
    expect(sent).toEqual([]);
  });
  it("never on Shabbos; then only the customer with order-text consent, once per period", async () => {
    await set("reviewLink", "https://g.page/r/example");
    expect((await runReviewRequests(sat)).skipped).toBe("Shabbos or Yom Tov");
    const r = await runReviewRequests(wed);
    expect(r.sent).toBe(1);
    expect(sent).toEqual([{ to: "+18455554001", body: "Thank you! Please review us: https://g.page/r/example" }]);
    expect((await runReviewRequests(new Date("2027-03-04T17:00:00Z"))).sent).toBe(0); // asked already
  });
});
