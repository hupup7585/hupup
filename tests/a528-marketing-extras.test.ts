import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan A528 A530 A531 A533 A538 A542 (Dec 3, 2026): customer filters (preview only), add-on offer rules with draft
   words, survey answers taken by phone, referral rewards (record only) and a suggested discount for past customers
   (never applied by itself). Each Off by default; nothing is sent or shown to customers. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as L from "@/lib/marketing-extras";
import { approvedAll } from "./helpers/approved-words";

const D = SETTING_DEFAULTS as unknown as Record<string, unknown>;
const office = { userId: 1, role: "secretary" };
let phoneN = 400;
async function customer(name: string, extra: Record<string, unknown> = {}) {
  const [c] = await db.insert(schema.customers).values({ name, phone: `+18455550${phoneN++}`, ...extra } as never).returning();
  return c.id as number;
}
async function order(customerId: number | null, eventDate: string, status = "CONFIRMED") {
  const [o] = await db.insert(schema.orders).values({ status, channel: "PHONE", customerId, eventDate, pickupDate: eventDate, subtotalCents: 100, totalCents: 100 } as never).returning();
  return o.id as number;
}
async function product(name: string) {
  const [cat] = await db.insert(schema.categories).values({ name: `Cat ${name}`, slug: `cat-${name.toLowerCase().replace(/\W+/g, "-")}` } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name, slug: name.toLowerCase().replace(/\W+/g, "-"), priceCents: 1000 } as never).returning();
  return p.id as number;
}

describe("A528 A530 A531 A533 A538 A542 marketing extras", () => {
  it("every switch is Off by default", () => {
    for (const k of ["campaignFiltersOn", "upsellAfterBookingOn", "upsellAtCheckoutOn", "customerSurveyOn", "referralRewardsOn", "pastCustomerPromoOn"]) expect(D[k], k).toBe(false);
    expect(L.anyMarketingOn(D)).toBe(false);
    expect(D.upsellRules).toBe("");
  });

  it("A528 filters only promotion sign-ups, by event dates, item rented, tag and type", async () => {
    const castle = await product("Filter Castle");
    const a = await customer("Ann Promo", { marketingOptIn: true });
    const b = await customer("Ben Promo", { marketingOptIn: true });
    const stopped = await customer("Cal Stopped", { marketingOptIn: true, smsOptOut: true });
    const noPromo = await customer("Dee No Promo");
    const oa = await order(a, "2026-07-04");
    await order(a, "2026-08-01");
    await order(stopped, "2026-07-04");
    await order(noPromo, "2026-07-04");
    await db.insert(schema.orderItems).values({ orderId: oa, productId: castle, qty: 1, unitPriceCents: 1000 } as never);
    await db.insert(schema.customerProfiles).values({ customerId: b, tags: ["school"] } as never);
    const ids = async (f: L.PromoFilter) => (await L.filterPromoCustomers(f)).people.map((p) => p.customerId);
    expect(await ids({})).toEqual(expect.arrayContaining([a, b]));
    expect(await ids({})).not.toContain(stopped);
    expect(await ids({})).not.toContain(noPromo);
    expect(await ids({ from: "2026-07-01", to: "2026-07-31" })).toEqual([a]);
    expect(await ids({ productId: castle })).toEqual([a]);
    expect(await ids({ tag: "school" })).toEqual([b]);
    expect(await ids({ type: "repeat" })).toEqual([a]);
    expect(await ids({ type: "never" })).toContain(b);
    expect((await L.filterPromoCustomers({ type: "never" })).count).toBeGreaterThan(0);
  });

  it("A530 A531 the Owner's rules suggest add-ons not already chosen; the words are drafts", async () => {
    const st = { upsellAfterBookingOn: true, upsellRules: "Bounce House = Cotton Candy Machine\nbad line\nWater Slide = Generator" };
    const rules = L.upsellRules(st);
    expect(rules).toEqual([{ item: "Bounce House", addon: "Cotton Candy Machine" }, { item: "Water Slide", addon: "Generator" }]);
    expect(L.suggestAddons(["bounce house"], rules)).toEqual([rules[0]]);
    expect(L.suggestAddons(["Bounce House", "Cotton Candy Machine"], rules)).toEqual([]);
    expect(L.draftWords(L.UPSELL_AT_CHECKOUT_DRAFT, rules[1])).toBe("Add the Generator to go with your Water Slide?");
    const bh = await product("Bounce House");
    const o = await order(null, "2099-01-01");
    await db.insert(schema.orderItems).values({ orderId: o, productId: bh, qty: 1, unitPriceCents: 1000 } as never);
    expect(await L.upsellForOrder(o, st)).toEqual([rules[0]]);
    const src = readFileSync("src/lib/marketing-extras.ts", "utf8");
    expect(src).toMatch(/Draft, waits for Abraham's OK\. Never sent or shown to customers\. \*\/\nexport const UPSELL_AFTER_BOOKING_DRAFT/);
    // nothing customer-facing imports the drafts
    for (const f of ["src/lib/notify.ts", "src/lib/sms.ts", "src/app/page.tsx"]) expect(readFileSync(f, "utf8")).not.toContain("marketing-extras");
  });

  it("A533 survey answers by phone: 1 to 5 each, office only, logged; averages", async () => {
    const o = await order(null, "2026-06-01");
    await expect(L.recordSurvey(o, { service: 5, experience: 4, item: 3 }, "", { userId: 9, role: "delivery" })).rejects.toThrow(/Only the Owner/);
    // Admin deep audit Dec 4: nothing is saved until Abraham approves every question
    await expect(L.recordSurvey(o, { service: 5, experience: 4, item: 3 }, "", office)).rejects.toThrow(/wait for Abraham's approval/);
    const { saveSetting } = await import("@/lib/settings");
    for (const [k, v] of Object.entries(approvedAll("survey"))) await saveSetting(k as never, v as never, null, "test");
    await expect(L.recordSurvey(o, { service: 6, experience: 4, item: 3 }, "", office)).rejects.toThrow(/1 to 5/);
    await expect(L.recordSurvey(999999, { service: 5, experience: 5, item: 5 }, "", office)).rejects.toThrow(/not found/);
    await L.recordSurvey(o, { service: 5, experience: 4, item: 3 }, "Great  team", office);
    await L.recordSurvey(o, { service: 4, experience: 4, item: 4 }, "", office);
    const s = await L.surveys();
    expect(s.averages).toEqual({ service: 4.5, experience: 4, item: 3.5 });
    expect(s.rows.some((r) => r.data.comment === "Great team")).toBe(true);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "marketing.survey"))).length).toBe(2);
  });

  it("A538 who referred whom; a reward is marked once, with the Owner's amount; no money moves", async () => {
    const r = await customer("Referred Rita");
    const n = await customer("Not Referred");
    await db.insert(schema.customerProfiles).values({ customerId: r, referredBy: "Sam Smith" } as never);
    const list = await L.referrals();
    expect(list.find((x) => x.customerId === r)?.referredBy).toBe("Sam Smith");
    expect(list.some((x) => x.customerId === n)).toBe(false);
    await expect(L.markRewardGiven(n, "", {}, office)).rejects.toThrow(/no Referred By/);
    await L.markRewardGiven(r, "Credit on next order", { referralRewardDollars: "25" }, office);
    await expect(L.markRewardGiven(r, "", {}, office)).rejects.toThrow(/already marked/);
    const given = (await L.referrals()).find((x) => x.customerId === r)!.reward!;
    expect(given.data).toMatchObject({ rewardDollars: 25, referredBy: "Sam Smith", note: "Credit on next order" });
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "marketing.referral_reward"))).length).toBe(1);
  });

  it("A542 suggests the percent only for enough past orders, only while On, never applied", async () => {
    const c = await customer("Repeat Ruth");
    await order(c, "2025-05-01", "PICKED_UP");
    await order(c, "2025-06-01", "DELIVERED");
    await order(c, "2025-07-01", "CONFIRMED");
    await order(c, "2025-08-01", "CANCELLED");
    const now = await order(c, "2099-01-01", "CONFIRMED");
    const st = { pastCustomerPromoOn: true, pastCustomerMinOrders: "3", pastCustomerPercent: "10" };
    expect(await L.pastCustomerSuggestion(c, {}, now)).toBeNull();
    expect(await L.pastCustomerSuggestion(c, st, now, "2026-12-03")).toEqual({ pastOrders: 3, percent: 10 });
    expect(await L.pastCustomerSuggestion(c, { ...st, pastCustomerMinOrders: "4" }, now, "2026-12-03")).toBeNull();
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, now));
    expect(o.totalCents).toBe(100); // nothing applied
  });

  it("the page and actions need an office login and check the switches", () => {
    const page = readFileSync("src/app/admin/(app)/marketing/page.tsx", "utf8");
    const act = readFileSync("src/app/admin/(app)/marketing/actions.ts", "utf8");
    expect(page).toContain('requireStaff(["owner", "secretary"])');
    expect(page).toContain("notFound()");
    expect(act).toContain('requireStaff(["owner", "secretary"])');
    expect(act).toContain("l.customerSurveyOn(st)");
    expect(act).toContain("l.referralRewardsOn(st)");
    expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain("pastCustomerSuggestion(");
  });
});
