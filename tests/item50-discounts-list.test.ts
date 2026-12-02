import { describe, expect, it, vi } from "vitest";

/*
 * New plan item 50 (Abraham, Dec 2, 2026, 1:34 AM ET): Admin > Discounts as a list. Besides one phone number's
 * discount: for everyone (items, a whole category, days, a date range), a first booking, a school or organization
 * (its phone numbers), and a coupon code (saved as "Needs Claude to connect": no box to type it yet). Each with a
 * minimum order and combine Yes/No. With nothing set, prices are exactly as before.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { offerChoice } from "@/lib/offers";
import { COUPON_PENDING, describeOffer, offerFromForm, parseOffers, whoMatches, type CustomOffer } from "@/lib/custom-offers";

const TUE = "2027-03-02";
const rule: CustomOffer = { id: "r", name: "Spring Discount", on: true, combine: false, kinds: [], categoryIds: [], weekdays: [], start: "", end: "", type: "percent", value: 10, setNumber: 0, minOrderCents: 0, needsClaude: "" };
const ls = [{ id: 1, productId: 1, qty: 1, unitPriceCents: 10000, category: "Jumping Balloons", categoryId: null }];
const choose = (rules: CustomOffer[], customerId: number | null, id = 0) =>
  offerChoice(db as never, { id, customerId, eventDate: TUE, pickupDate: TUE, spanDays: 0 }, ls, { discountRules: JSON.stringify(rules) }, async () => null);

describe("item 50: discounts for groups and everyone", () => {
  it("everyone, in a date range: applies inside it only", async () => {
    expect((await choose([{ ...rule, start: "2027-03-01", end: "2027-03-31" }], null)).discountCents).toBe(1000);
    expect((await choose([{ ...rule, start: "2027-04-01" }], null)).discountCents).toBe(0);
    expect((await choose([], null)).discountCents).toBe(0);
  });

  it("first booking: a new customer gets it; a customer with a paid booking does not", async () => {
    const first = { ...rule, who: "firstBooking" as const };
    expect((await choose([first], null)).discountCents).toBe(1000);
    const [c] = await db.insert(schema.customers).values({ phone: "+18455550101", name: "Test" } as never).returning();
    expect((await choose([first], c.id)).discountCents).toBe(1000);
    await db.insert(schema.orders).values({ customerId: c.id, status: "CONFIRMED", channel: "phone", eventDate: "2027-02-01", pickupDate: "2027-02-02" } as never);
    expect((await choose([first], c.id)).discountCents).toBe(0);
  });

  it("a school or organization: only its phone numbers", async () => {
    const [school] = await db.insert(schema.customers).values({ phone: "+18455550202", name: "School" } as never).returning();
    const [other] = await db.insert(schema.customers).values({ phone: "+18455550303", name: "Other" } as never).returning();
    const org = { ...rule, who: "organization" as const, phones: ["+18455550202"] };
    expect(await choose([org], school.id)).toMatchObject({ discountCents: 1000, note: "Spring Discount" });
    expect((await choose([org], other.id)).discountCents).toBe(0);
  });

  it("a coupon code is saved as Needs Claude to connect and never applies", async () => {
    const r = offerFromForm((k) => ({ name: "Welcome", type: "percent", value: "10", who: "coupon", code: "welcome10" })[k] ?? "", () => [], "c");
    expect("offer" in r).toBe(true);
    const o = (r as { offer: CustomOffer }).offer;
    expect(o).toMatchObject({ who: "coupon", code: "WELCOME10", needsClaude: COUPON_PENDING });
    expect(describeOffer(o)).toContain("code WELCOME10");
    expect(whoMatches(o, { firstBooking: true, phone: null })).toBe(false);
    expect((await choose([{ ...o, on: true }], null)).discountCents).toBe(0);
  });

  it("the form: organization phones are checked and stored as +1 numbers", () => {
    const f = (m: Record<string, string>) => offerFromForm((k) => m[k] ?? "", () => [], "x");
    expect(f({ name: "School", value: "10", who: "organization", phones: "" })).toHaveProperty("errors");
    expect(f({ name: "School", value: "10", who: "organization", phones: "845-555-0202\n12" })).toHaveProperty("errors");
    const ok = f({ name: "School", value: "10", who: "organization", phones: "845-555-0202, (845) 555-0202\n18455550404" });
    expect((ok as { offer: CustomOffer }).offer.phones).toEqual(["+18455550202", "+18455550404"]);
    expect(parseOffers(JSON.stringify([(ok as { offer: CustomOffer }).offer]))[0].phones).toEqual(["+18455550202", "+18455550404"]);
  });

  it("the Discounts page lists them with Undo, and turned-off phone discounts can be turned back on", () => {
    const page = readFileSync("src/app/admin/(app)/discounts/page.tsx", "utf8");
    expect(page).toContain("data-discount-rules");
    expect(page).toContain("undoDiscountRulesAction");
    expect(page).toContain("Turn Back On");
  });
});
