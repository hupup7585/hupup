import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* A530 upsell, A533 survey, A538 referral (msg-other, Dec 3, 2026): each Off; words a draft until approved. */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string; kind?: string }[], emails: [] as { to: string; text: string; promo?: boolean }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendSms: async (to: string, body: string, o: { kind?: string }) => (h.texts.push({ to, body, kind: o.kind }), { sent: true }),
  sendEmail: async (to: string, _s: string, text: string, _a: unknown, o: { promo?: boolean } = {}) => (h.emails.push({ to, text, promo: o.promo }), { sent: true }),
}));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { afterSaleRules, referralCode, runAfterSale } from "@/lib/after-sale";

const now = new Date("2026-12-08T17:00:00Z"); // Tue Dec 8, noon New York
const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());
let cust = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "T", phone: "+18455550100", email: "t@example.com" }).returning();
  cust = c.id;
  const base = { customerId: c.id, channel: "POS", deliveryAddress: "1 Test Rd, Monroe NY", subtotalCents: 0 };
  await db.insert(schema.orders).values({ ...base, eventDate: "2026-12-03", pickupDate: "2026-12-04", status: "PICKED_UP" } as never); // 4 days ago
  await db.insert(schema.orders).values({ ...base, eventDate: "2026-12-20", pickupDate: "2026-12-21", status: "CONFIRMED", createdAt: new Date("2026-12-06T15:00:00Z") } as never); // paid 2 days ago
  await db.insert(schema.orders).values({ ...base, eventDate: "2026-12-09", pickupDate: "2026-12-10", status: "CONFIRMED", createdAt: new Date("2026-12-06T15:00:00Z") } as never); // event too close
});
beforeEach(() => {
  h.texts = [];
  h.emails = [];
});

describe("after-sale messages", () => {
  it("every switch Off, words empty and not approved, email by default", () => {
    for (const k of ["survey", "upsell", "referral"]) {
      expect((SETTING_DEFAULTS as Record<string, unknown>)[`${k}On`]).toBe(false);
      expect((SETTING_DEFAULTS as Record<string, unknown>)[`${k}WordsDraft`]).toBe("");
      expect((SETTING_DEFAULTS as Record<string, unknown>)[`${k}WordsApproved`]).toBe(false);
      expect((SETTING_DEFAULTS as Record<string, unknown>)[`${k}Channel`]).toBe("email");
      expect(readFileSync("src/lib/config-explanations.ts", "utf8")).toContain(`${k}On:`);
    }
    expect(readFileSync("src/lib/job-settings.ts", "utf8")).toContain('"After-sale messages"');
  });

  it("a draft is never sent; a survey with {link} and no link is not sent", async () => {
    expect(afterSaleRules({ surveyOn: true, surveyWordsDraft: "How was it? {link}", surveyWordsApproved: false }, "survey").words).toBeNull();
    expect(afterSaleRules({ surveyOn: true, surveyWordsDraft: "How was it? {link}", surveyWordsApproved: true }, "survey").words).toBeNull();
    expect(afterSaleRules({ surveyOn: true, surveyWordsDraft: "How was it? {link}", surveyWordsApproved: true, surveyLink: "https://forms.example/x" }, "survey").words).toBe("How was it? https://forms.example/x");
    await set("surveyOn", true);
    await set("surveyWordsDraft", "How was it?");
    expect((await runAfterSale(now)).survey).toEqual({ skipped: "words not approved (or no survey link)", sent: 0 });
    expect(h.emails).toEqual([]);
  });

  it("approved: survey 3+ days after pickup by email, once per order", async () => {
    await set("surveyWordsApproved", true);
    expect((await runAfterSale(now)).survey).toEqual({ sent: 1 });
    expect(h.emails).toEqual([{ to: "t@example.com", text: "How was it?", promo: undefined }]);
    expect((await runAfterSale(now)).survey).toEqual({ sent: 0 });
    // audit (Dec 3): a second order of the same customer in the window does not bring a second survey the next run
    await db.insert(schema.orders).values({ customerId: cust, channel: "POS", deliveryAddress: "1 Test Rd, Monroe NY", subtotalCents: 0, eventDate: "2026-12-04", pickupDate: "2026-12-05", status: "PICKED_UP" } as never);
    expect((await runAfterSale(now)).survey).toEqual({ sent: 0 });
    expect(h.emails.length).toBe(1);
  });

  it("upsell: a promotion, only while the event is 3+ days away; referral carries the code", async () => {
    await set("upsellOn", true);
    await set("upsellWordsDraft", "Add a cotton candy machine?");
    await set("upsellWordsApproved", true);
    await set("upsellChannel", "both");
    await set("referralOn", true);
    await set("referralWordsDraft", "Tell a friend: code {code}");
    await set("referralWordsApproved", true);
    const r = await runAfterSale(now);
    expect(r.upsell).toEqual({ sent: 1 });
    expect(r.referral).toEqual({ sent: 1 });
    expect(h.texts).toEqual([{ to: "+18455550100", body: "Add a cotton candy machine?", kind: "marketing" }]);
    expect(h.emails).toEqual(expect.arrayContaining([{ to: "t@example.com", text: "Add a cotton candy machine?", promo: true }, { to: "t@example.com", text: `Tell a friend: code ${referralCode(cust)}`, promo: true }]));
  });

  it("nothing on Shabbos", async () => {
    await db.insert(schema.orders).values({ customerId: cust, channel: "POS", deliveryAddress: "x", subtotalCents: 0, eventDate: "2026-12-07", pickupDate: "2026-12-08", status: "PICKED_UP" } as never);
    const r = await runAfterSale(new Date("2026-12-12T17:00:00Z")); // Shabbos noon
    expect(r.survey.skipped).toBe("Shabbos or Yom Tov");
  });
});
