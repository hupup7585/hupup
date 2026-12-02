import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * One discount per order (Abraham, Dec 2, 2026, 12:04 AM), the laser every 3rd pack (Q30, 12:10 AM) and which discounts
 * may combine (12:10 AM, updated 12:11 AM). An order gets the one discount that saves the most (free 4th Sunday,
 * personal discount, laser every 3rd pack), unless the Owner lets two combine (each must tick the other). Abraham's
 * approved lines show only when the customer qualified for a discount that was left out.
 */
const h = vi.hoisted(() => ({ role: "owner" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireOwner: async () => {
    if (h.role !== "owner") throw new Error("owner only");
    return { userId: null, role: "owner", name: "Owner" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { bestOfferFor, offerChoice, OFFER_NOTES } from "@/lib/offers";
import { laserAddonPrices, refreshOrderTotals, reserveItem } from "@/lib/orders";
import { saveSetting } from "@/lib/settings";
import { ONE_DISCOUNT_TEXT, oneDiscountNotice, parseCombine, canCombine } from "@/lib/discount-combine";

const PHONE = "+18455550778";
let fourth = 0;
let customerId = 0;
let castle = 0;
beforeAll(async () => {
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 30000, quantity: 5, active: true }).returning())[0].id;
  customerId = (await db.insert(schema.customers).values({ phone: PHONE, name: "Sunday, Sara" }).returning())[0].id;
  // three Sundays in a row booked and paid, then the 4th
  for (const d of ["2027-01-03", "2027-01-10", "2027-01-17", "2027-01-24"]) {
    const r = await reserveItem({ orderId: null, productId: castle, qty: 1, eventDate: d, channel: "POS", status: "CONFIRMED" });
    if (!r.ok) throw new Error("no order");
    await db.update(schema.orders).set({ customerId }).where(eq(schema.orders.id, r.orderId));
    fourth = r.orderId;
  }
});

const pct = (p: number) => async () => ({ kind: "percent", amount_cents: null, percent: p, note: "", ends_on: null });
const castles = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, productId: castle, qty: 1, unitPriceCents: 30000, category: "Jumping balloons", name: "Castle" }));
const choice = async (lines: number, percent: number, extra: Record<string, unknown> = {}) => {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, fourth));
  return offerChoice(db as never, { id: o.id, customerId, eventDate: o.eventDate, pickupDate: o.pickupDate, spanDays: 1 }, castles(lines), { offerFourthSundayOn: true, ...extra } as never, pct(percent));
};

describe("one discount per order: whichever saves the customer more", () => {
  it("both qualify, the free 4th Sunday saves more: only it applies, the personal discount is left out", async () => {
    const r = await choice(2, 10); // $300 free Sunday item vs 10% of $600 = $60
    expect([r.discountCents, r.note]).toEqual([30000, OFFER_NOTES.fourthSunday]);
    expect(r.applied).toEqual(["fourthSunday"]);
    expect(r.leftOut).toEqual(["personal"]);
  });
  it("both qualify, the personal discount saves more: only it applies, the 4th Sunday is left out", async () => {
    const r = await choice(2, 60); // 60% of $600 = $360 vs $300
    expect([r.discountCents, r.note]).toEqual([36000, "Customer discount: 60% off"]);
    expect(r.leftOut).toEqual(["fourthSunday"]);
  });
  it("only one qualifies: nothing left out, no line", async () => {
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, fourth));
    const r = await offerChoice(db as never, { id: o.id, customerId, eventDate: o.eventDate, pickupDate: o.pickupDate, spanDays: 1 }, castles(2), { offerFourthSundayOn: true } as never, async () => null);
    expect(r.leftOut).toEqual([]);
    const { oneDiscountKind } = await import("@/lib/discount-combine");
    expect(oneDiscountKind(r.applied, r.leftOut)).toBeNull();
  });
  it("Abraham's approved lines, with the order total", async () => {
    const { oneDiscountText } = await import("@/lib/discount-combine");
    expect(oneDiscountText("fourthSunday", 12345)).toBe("Your free fourth Sunday was applied. Only one discount can be used per order. Your order total will be $123.45.");
    expect(oneDiscountText("personal", 5000)).toBe("Your discount was applied. Only one discount can be used per order. Your order total will be $50.00.");
  });
});

describe("which discounts may combine (each must tick the other)", () => {
  const both = { personal: { combine: true, with: ["fourthSunday"] }, fourthSunday: { combine: true, with: ["personal"] } };
  it("every discount starts on No", () => {
    const c = parseCombine(null);
    for (const k of Object.keys(c)) expect(c[k as keyof typeof c]).toEqual({ combine: false, with: [] });
  });
  it("both Yes and each ticks the other: both apply, nothing left out (no line)", async () => {
    const r = await choice(2, 10, { discountCombine: JSON.stringify(both) });
    expect(r.discountCents).toBe(36000);
    expect(r.applied.sort()).toEqual(["fourthSunday", "personal"]);
    expect(r.leftOut).toEqual([]);
  });
  it("only one side ticks: they never combine", async () => {
    const one = { personal: { combine: true, with: ["fourthSunday"] }, fourthSunday: { combine: true, with: [] } };
    expect(canCombine(parseCombine(one), "personal", "fourthSunday")).toBe(false);
    const r = await choice(2, 10, { discountCombine: JSON.stringify(one) });
    expect(r.applied).toEqual(["fourthSunday"]);
    expect(r.leftOut).toEqual(["personal"]);
  });
  it("Yes without the tick (or a No on the other side) still stands alone", async () => {
    const r = await choice(2, 10, { discountCombine: JSON.stringify({ personal: { combine: true, with: ["fourthSunday"] } }) });
    expect(r.applied).toEqual(["fourthSunday"]);
  });
  it("the older 'add' setting keeps working until the Owner saves the new page", async () => {
    const r = await choice(2, 10, { offersStacking: "add" });
    expect(r.discountCents).toBe(36000);
  });
  it("Thursday to Sunday stands alone by default: a personal discount never joins it; both ticked, it does", async () => {
    const thu = { id: 0, customerId: null, eventDate: "2027-01-21", pickupDate: "2027-01-25", spanDays: 0 };
    const alone = await offerChoice(db as never, thu, castles(1), { offerThuSunOn: true } as never, pct(10));
    expect([alone.discountCents, alone.note, alone.leftOut]).toEqual([-15000, OFFER_NOTES.thuSun, ["personal"]]);
    const cfg = { thuSun: { combine: true, with: ["personal"] }, personal: { combine: true, with: ["thuSun"] } };
    const joined = await offerChoice(db as never, thu, castles(1), { offerThuSunOn: true, discountCombine: cfg } as never, pct(10));
    expect([joined.discountCents, joined.leftOut]).toEqual([-15000 + 3000, []]);
  });
});

describe("Admin: Discount Combining (Owner only)", () => {
  it("saves each discount's Yes/No and ticks; a No keeps no ticks; a Secretary is refused", async () => {
    const { saveCombineAction } = await import("@/app/admin/(app)/owner-settings/discount-combine/actions");
    const f = new FormData();
    f.set("personal.combine", "yes");
    f.append("personal.with", "fourthSunday");
    f.set("fourthSunday.combine", "no");
    f.append("fourthSunday.with", "personal");
    const url = await saveCombineAction(f).catch((e: { url?: string }) => e.url);
    expect(String(url)).toContain("/admin/owner-settings/discount-combine");
    const row = (await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "discountCombine")))[0];
    const saved = parseCombine(row.value);
    expect(saved.personal).toEqual({ combine: true, with: ["fourthSunday"] });
    expect(saved.fourthSunday).toEqual({ combine: false, with: [] });
    h.role = "secretary";
    await expect(saveCombineAction(f)).rejects.toThrow(/owner only/);
    h.role = "owner";
    await saveSetting("discountCombine" as never, "" as never);
    const page = readFileSync("src/app/admin/(app)/owner-settings/discount-combine/CombineForm.tsx", "utf8");
    expect(page).toContain("Can Combine with Other Discounts");
    expect(page).toContain("May Combine With");
  });
});

describe("Q30: laser every 3rd pack (switch, percent and N in Admin), part of the one-discount rule", () => {
  let maze = 0;
  let addon6 = 0;
  let guns6 = 0;
  let guns4 = 0;
  beforeAll(async () => {
    const [lt] = await db.insert(schema.categories).values({ name: "Laser Tag", sortOrder: 2, active: true }).returning();
    const [ad] = await db.insert(schema.categories).values({ name: "Laser tag add-ons", sortOrder: 3, active: true }).returning();
    maze = (await db.insert(schema.products).values({ categoryId: lt.id, name: "Inflatable Maze with 6 Guns", priceCents: 40000, quantity: 3, active: true }).returning())[0].id;
    guns6 = (await db.insert(schema.products).values({ categoryId: lt.id, name: "6 Laser Guns", priceCents: 11000, quantity: 9, active: true }).returning())[0].id;
    guns4 = (await db.insert(schema.products).values({ categoryId: lt.id, name: "4 Laser Guns", priceCents: 7500, quantity: 9, active: true }).returning())[0].id;
    addon6 = (await db.insert(schema.products).values({ categoryId: ad.id, name: "Additional 6-Pack", priceCents: 7500, quantity: 9, active: true }).returning())[0].id;
  });
  const rows = (xs: [string, string, number][]) => xs.map(([name, cat, price], i) => ({ key: i + 1, name, cat, priceCents: price }));

  it("with a maze: the 3rd pack (the maze's own guns count first) is half the Additional pack price ($37.50)", async () => {
    const r = await laserAddonPrices(db, rows([["Inflatable Maze with 6 Guns", "Laser Tag", 40000], ["Additional 6-Pack", "Laser tag add-ons", 7500], ["Additional 6-Pack", "Laser tag add-ons", 7500]]), true);
    expect(r.get(3)).toBe(3750);
    expect(r.get(2)).toBe(7500);
  });
  it("without a maze: half the guns-only price ($55 for 6 guns, $37.50 for 4 guns); 6th and 9th too", async () => {
    const six = await laserAddonPrices(db, rows(Array.from({ length: 9 }, () => ["6 Laser Guns", "Laser Tag", 11000] as [string, string, number])), true);
    expect([3, 6, 9].map((k) => six.get(k))).toEqual([5500, 5500, 5500]);
    expect([1, 2, 4, 5].map((k) => six.get(k))).toEqual([11000, 11000, 11000, 11000]);
    const four = await laserAddonPrices(db, rows(Array.from({ length: 3 }, () => ["4 Laser Guns", "Laser Tag", 7500] as [string, string, number])), true);
    expect(four.get(3)).toBe(3750);
  });
  it("the percent and the every-Nth count are Admin settings (50% and 3 to start); the switch turns it off", async () => {
    const { configDef } = await import("@/lib/config-registry");
    expect(configDef("laserPackEvery")).toMatchObject({ mode: "edit", type: "int" });
    expect(configDef("laserPackPercent")).toMatchObject({ mode: "edit", type: "number" });
    await saveSetting("laserPackEvery" as never, "2" as never);
    await saveSetting("laserPackPercent" as never, "25" as never);
    const r = await laserAddonPrices(db, rows([["6 Laser Guns", "Laser Tag", 11000], ["6 Laser Guns", "Laser Tag", 11000], ["6 Laser Guns", "Laser Tag", 11000], ["6 Laser Guns", "Laser Tag", 11000]]), true);
    expect([1, 2, 3, 4].map((k) => r.get(k))).toEqual([11000, 8250, 11000, 8250]);
    await saveSetting("laserPackEvery" as never, "3" as never);
    await saveSetting("laserPackPercent" as never, "50" as never);
    const off = await laserAddonPrices(db, rows([["6 Laser Guns", "Laser Tag", 11000], ["6 Laser Guns", "Laser Tag", 11000], ["6 Laser Guns", "Laser Tag", 11000]]), false);
    expect(off.get(3)).toBe(11000);
  });
  it("rule 1: it never stacks: a bigger personal discount replaces it (left out), a smaller one is left out", async () => {
    const ls = [
      { id: 1, productId: guns6, qty: 1, unitPriceCents: 11000, category: "Laser Tag", name: "6 Laser Guns" },
      { id: 2, productId: guns6, qty: 1, unitPriceCents: 11000, category: "Laser Tag", name: "6 Laser Guns" },
      { id: 3, productId: guns6, qty: 1, unitPriceCents: 5500, category: "Laser Tag", name: "6 Laser Guns" },
    ];
    const o = { id: 0, customerId: null, eventDate: "2027-02-09", pickupDate: "2027-02-10", spanDays: 1 };
    const small = await offerChoice(db as never, o, ls, {} as never, pct(10)); // 10% of $330 = $33 < $55
    expect([small.discountCents, small.applied, small.leftOut]).toEqual([0, ["laserPack"], ["personal"]]);
    const big = await offerChoice(db as never, o, ls, {} as never, pct(50)); // $165 > $55: the lines go back to full price
    expect([big.discountCents, big.applied, big.leftOut]).toEqual([16500 - 5500, ["personal"], ["laserPack"]]);
    expect(33000 - 5500 - big.discountCents).toBe(33000 - 16500);
  });
  it("rule 2: it stays on in Chanukah and Chol Hamoed weeks (no other discount then)", async () => {
    const ls = [
      { id: 1, productId: guns4, qty: 1, unitPriceCents: 7500, category: "Laser Tag", name: "4 Laser Guns" },
      { id: 2, productId: guns4, qty: 1, unitPriceCents: 7500, category: "Laser Tag", name: "4 Laser Guns" },
      { id: 3, productId: guns4, qty: 1, unitPriceCents: 3750, category: "Laser Tag", name: "4 Laser Guns" },
    ];
    // Chanukah 2027 (Kislev 25 = Dec 25, 2027): a Monday during Chanukah
    const r = await bestOfferFor(db as never, { id: 0, customerId: null, eventDate: "2027-12-27", pickupDate: "2027-12-28", spanDays: 1 }, ls, {} as never, pct(50));
    expect(r).toEqual({ discountCents: 0, note: null }); // the half price stays in the lines; the personal discount is off that week
    void maze;
    void addon6;
  });
});

describe("where the lines show: pay page, receipt, /paid, staff booking and the phone read-back", () => {
  it("a saved order keeps what was left out; the line has the order total", async () => {
    await saveSetting("offerFourthSundayOn" as never, true as never);
    await db.insert(schema.customerDiscounts).values({ phone: PHONE, kind: "percent", percent: "10", note: "" });
    await refreshOrderTotals(fourth);
    const n = await oneDiscountNotice([fourth], 12000);
    expect(n).toEqual({ kind: "fourthSunday", text: ONE_DISCOUNT_TEXT.fourthSunday.replace("{total}", "$120.00") });
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, fourth));
    expect(o.offerNote).toBe(OFFER_NOTES.fourthSunday);
  });
  it("the pay page, /paid, the receipt, the staff booking screen and the phone use it", () => {
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain("data-one-discount");
    expect(readFileSync("src/app/paid/page.tsx", "utf8")).toContain("data-one-discount");
    expect(readFileSync("src/lib/phone-receipt.ts", "utf8")).toContain("oneDiscountNotice(");
    expect(readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8")).toContain("data-pos-one-discount");
    expect(readFileSync("src/lib/order-pricing.ts", "utf8")).toContain("oneDiscount:");
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    // right before the total, Abraham's slots
    expect(flow).toMatch(/one_discount_free_sunday" : "one_discount_personal", \{ total: spokenMoney\(totals\.totalCents\) \}\);\n\s+sp\(vr, ctx, "checkout_total"/);
  });
  it("the phone slots have Abraham's words (the clip up to 'will be', then the total)", async () => {
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    expect(PROMPTS.one_discount_free_sunday.text).toBe(ONE_DISCOUNT_TEXT.fourthSunday);
    expect(PROMPTS.one_discount_personal.text).toBe(ONE_DISCOUNT_TEXT.personal);
  });
});
