import { describe, expect, it, vi } from "vitest";

/*
 * New plan item 49 (Abraham, Dec 2, 2026, 1:34 AM ET): Admin > Offers as a list. New offers from building blocks
 * (items or types, days or dates, % / $ / times, every Nth item, minimum order), On/Off, priority, combine Yes/No,
 * "Needs Claude to connect" for what the blocks can't say; every number of the 3 current offers editable; Undo the
 * last change. With nothing set, prices are exactly as before (R5).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db } from "@/lib/db";
import { offerChoice, thuSunAdjustment } from "@/lib/offers";
import { describeOffer, offerCents, offerFromForm, parseOffers, type CustomOffer } from "@/lib/custom-offers";
import { getSettings, saveSetting } from "@/lib/settings";
import { pageSaveTag, undoLastPageChange, UndoError } from "@/lib/page-undo";

const TUE = "2027-03-02"; // a Tuesday
const WED = "2027-03-03";
const line = (id: number, cents: number, qty = 1, category = "Jumping Balloons", categoryId: number | null = null) => ({ id, productId: id, qty, unitPriceCents: cents, category, categoryId });
const base: CustomOffer = { id: "a", name: "Tuesday Special", on: true, combine: false, kinds: [], categoryIds: [], weekdays: [], start: "", end: "", type: "percent", value: 10, setNumber: 0, minOrderCents: 0, needsClaude: "" };
const order = (eventDate = TUE) => ({ id: 0, customerId: null, eventDate, pickupDate: eventDate, spanDays: 0 });
const noCustomer = async () => null;
const personal = async () => ({ kind: "percent", amount_cents: null, percent: 15, note: "", ends_on: null }) as never;
const choose = (offers: CustomOffer[], ls = [line(1, 10000)], eventDate = TUE, cd: () => Promise<never | null> = noCustomer) =>
  offerChoice(db as never, order(eventDate), ls, { customOffers: JSON.stringify(offers) }, cd as never);

describe("item 49: the Owner's own offers", () => {
  it("R5: with no offers (empty or never set), the price is exactly as before", async () => {
    const none = await offerChoice(db as never, order(), [line(1, 10000)], {}, noCustomer);
    expect(none).toEqual({ discountCents: 0, note: null, applied: [], leftOut: [] });
    expect(await choose([])).toEqual(none);
  });

  it("a percent off on chosen weekdays applies only on those days; its name is the note", async () => {
    const tue = { ...base, weekdays: [2] };
    expect(await choose([tue])).toMatchObject({ discountCents: 1000, note: "Tuesday Special" });
    expect((await choose([tue], [line(1, 10000)], WED)).discountCents).toBe(0);
  });

  it("dates, minimum order, every Nth item, items by type or category", async () => {
    const ls = [line(1, 10000, 2), line(2, 6000, 1, "Paddle Boats", 7)];
    expect(offerCents({ ...base, start: "2027-03-03" }, TUE, ls, 26000)).toBe(0);
    expect(offerCents({ ...base, end: "2027-03-01" }, TUE, ls, 26000)).toBe(0);
    expect(offerCents({ ...base, minOrderCents: 30000 }, TUE, ls, 26000)).toBe(0);
    expect(offerCents({ ...base, minOrderCents: 26000 }, TUE, ls, 26000)).toBe(2600);
    // every 3rd unit: units are 10000, 10000, 6000 -> the 3rd (6000)
    expect(offerCents({ ...base, setNumber: 3, type: "percent", value: 50 }, TUE, ls, 26000)).toBe(3000);
    expect(offerCents({ ...base, categoryIds: [7], type: "dollar", value: 2500 }, TUE, ls, 26000)).toBe(2500);
    expect(offerCents({ ...base, kinds: ["paddle_boat"], type: "dollar", value: 99999 }, TUE, ls.map((l) => ({ ...l, kind: l.categoryId ? "paddle_boat" : "jumping_balloon" })), 26000)).toBe(6000);
    expect(offerCents({ ...base, type: "multiplier", value: 0.8 }, TUE, ls, 26000)).toBe(5200);
  });

  it("combine No: competes with the personal discount, the bigger saving wins; combine Yes adds on top", async () => {
    const small = { ...base, value: 10 };
    const won = await choose([small], [line(1, 10000)], TUE, personal);
    expect(won.discountCents).toBe(1500); // 15% personal beats 10%
    expect(won.note).not.toContain("Tuesday Special");
    const big = await choose([{ ...base, value: 20 }], [line(1, 10000)], TUE, personal);
    expect(big).toMatchObject({ discountCents: 2000, note: "Tuesday Special" });
    expect(big.leftOut).toContain("personal");
    const both = await choose([{ ...small, combine: true }], [line(1, 10000)], TUE, personal);
    expect(both.discountCents).toBe(2500);
    expect(both.note).toContain("Tuesday Special");
  });

  it("off, or 'Needs Claude to connect', never applies; never more off than the rentals", async () => {
    expect((await choose([{ ...base, on: false }])).discountCents).toBe(0);
    expect((await choose([{ ...base, needsClaude: "Buy a balloon, get ocean balls free" }])).discountCents).toBe(0);
    expect((await choose([{ ...base, type: "dollar", value: 8000, combine: true }, { ...base, id: "b", name: "B", type: "dollar", value: 8000, combine: true }])).discountCents).toBe(10000);
  });

  it("the form: plain problems, dollars to cents, pending entries save without an amount", () => {
    const f = (m: Record<string, string>, all: Record<string, string[]> = {}) => offerFromForm((k) => m[k] ?? "", (k) => all[k] ?? [], "x");
    expect(f({ name: "", value: "10" })).toHaveProperty("errors");
    expect(f({ name: "Big", type: "percent", value: "150" })).toHaveProperty("errors");
    expect(f({ name: "Big", type: "dollar", value: "abc" })).toHaveProperty("errors");
    const ok = f({ name: "Ten Off", type: "dollar", value: "10.50", minOrder: "100", on: "on", combine: "yes" }, { weekdays: ["2", "9"] });
    expect(ok).toEqual({ offer: expect.objectContaining({ value: 1050, minOrderCents: 10000, on: true, combine: true, weekdays: [2] }) });
    const pending = f({ name: "Odd", needsClaude: "Free ocean balls with two balloons" });
    expect("offer" in pending && pending.offer.needsClaude).toBeTruthy();
    expect(describeOffer((pending as { offer: CustomOffer }).offer)).toMatch(/^Needs Claude to connect/);
    expect(describeOffer({ ...base, weekdays: [2], setNumber: 3 })).toBe("10% off every 3rd item of every rental item on Tuesday. Not with other discounts: the bigger saving wins.");
    expect(parseOffers("not json")).toEqual([]);
  });
});

describe("item 49: the numbers of the current offers", () => {
  it("Thursday to Sunday times: 1.5 is the same as before; 2 doubles", () => {
    const ls = [line(1, 10000), line(2, 3333)];
    expect(thuSunAdjustment(ls)).toBe(-(5000 + 1667));
    expect(thuSunAdjustment(ls, undefined, 1.5)).toBe(thuSunAdjustment(ls));
    expect(thuSunAdjustment(ls, undefined, 2)).toBe(-13333);
  });

  it("Undo the last change reverses one whole save, then the one before", async () => {
    const keys = ["thuSunTimes", "fourthSundayAfter"];
    const t1 = pageSaveTag("Offers page");
    await saveSetting("thuSunTimes" as never, "2" as never, null, t1);
    await saveSetting("fourthSundayAfter" as never, "5" as never, null, t1);
    await saveSetting("thuSunTimes" as never, "2.5" as never, null, pageSaveTag("Offers page"));
    expect(await undoLastPageChange(keys, null)).toEqual(["thuSunTimes"]);
    expect(String((await getSettings()).thuSunTimes)).toBe("2");
    expect((await undoLastPageChange(keys, null)).sort()).toEqual(["fourthSundayAfter", "thuSunTimes"]);
    const s = await getSettings();
    expect([String(s.thuSunTimes), String(s.fourthSundayAfter)]).toEqual(["1.5", "3"]);
    await expect(undoLastPageChange(keys, null)).rejects.toBeInstanceOf(UndoError);
  });
});
