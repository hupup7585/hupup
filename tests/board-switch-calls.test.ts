import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Whole simulated calls for each Owner switch that changes what callers hear or pay (Admin session, Nov 29, 2026, phone only, tests only): each switch flipped, the call to the payment link, and the spoken total checked against the order and the payment link page (deep check Nov 29, 2026, phone only, Hark for Abraham). Each call is
 * played the way Twilio plays it (tests/helpers/call-driver.ts): every Redirect followed, every menu answered with the
 * scripted key (null = no key), every Dial and Record answered. A call must never crash (tech_error), never dead-end
 * (a step with no way on), never loop, and must end with a hang-up or with the caller still on a menu.
 * The clock is an ordinary open weekday: Tuesday, January 12, 2027, 12:00 PM New York time.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));

import { mkdirSync, writeFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const OUT = process.env.PHONE_CALLS_OUT; // optional: write every transcript there (for review)
let n = 0;
const run = async (name: string, keys: (string | null)[], extra: Partial<Parameters<typeof simulateCall>[0]> = {}): Promise<CallResult> => {
  // each step takes a few seconds of the caller's time (the no-key and silence rules count real seconds)
  const t0 = Date.now();
  const r = await simulateCall({ sid: `CAfull${++n}`, from: `+184555${String(60000 + n).padStart(5, "0")}`, keys, before: () => { vi.setSystemTime(new Date(Date.now() + 8000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); }, ...extra });
  vi.setSystemTime(new Date(t0));
  process.env.HUP_CALENDAR_NOW = new Date(t0).toISOString();
  if (OUT) writeFileSync(`${OUT}/${String(n).padStart(3, "0")}-${name.replace(/[^a-z0-9]+/gi, "-")}.txt`, `${r.ended}\n${r.problems.join("\n")}\n${transcript(r)}\n`);
  return r;
};
const ok = (r: CallResult) => {
  expect(r.problems, transcript(r)).toEqual([]);
  expect(["hangup", "script_done"], transcript(r)).toContain(r.ended);
};
const visited = (r: CallResult) => r.steps.map((s) => s.action);
const heard = (r: CallResult) => r.steps.flatMap((s) => s.said).join(" ");

// up to the cart with one item: book (1), category, item, date, confirm
const SOFT_HOP = ["1", "1", "1", null, "1", "0119", "1"];
// checkout: name, house, zip, street, no unit, address correct, no instructions, text updates, terms
const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  if (OUT) mkdirSync(OUT, { recursive: true });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z"; // the business calendar follows the call's clock
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});


import { renderToStaticMarkup } from "react-dom/server";
import { saveSetting } from "@/lib/settings";
import { payToken } from "@/lib/rental-terms";
import { orderNumber } from "@/lib/orders";

process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
const CHECK = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];
const cents = (r: CallResult) => {
  const m = heard(r).match(/Your total is (\d+) dollars(?: and (\d+) cents)?/);
  return m ? Number(m[1]) * 100 + Number(m[2] ?? 0) : null;
};
/** The spoken total = the order's total = the payment link page's Total due. */
async function sameEverywhere(r: CallResult & { sid?: string }) {
  ok(r);
  const spoken = cents(r);
  expect(spoken, transcript(r)).not.toBeNull();
  const sid = r.sid!;
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, sid));
  expect(o.totalCents, "order total").toBe(spoken);
  const { default: PayPage } = await import("@/app/pay/[orderId]/page");
  const html = renderToStaticMarkup(await PayPage({ params: Promise.resolve({ orderId: orderNumber(o.id) }), searchParams: Promise.resolve({ t: payToken(o.id) }) }));
  const due = html.match(/Total due<\/span><span>\$([\d,]+\.\d\d)/)?.[1];
  expect(due, "pay page Total due").toBeDefined();
  expect(Math.round(Number(due!.replace(/,/g, "")) * 100), "pay page Total due").toBe(spoken);
  return { o, spoken: spoken! };
}
const call = async (name: string, keys: (string | null)[], from?: string) => ({ ...(await run(name, keys, from ? { from, sid: `CAsw-${name}` } : { sid: `CAsw-${name}` })), sid: `CAsw-${name}` });

describe("delivery: the extra paddle boat charge (deliveryExtraBoatOn)", () => {
  it("on: 2 paddle boats to Monroe = $15 + $5; off: $15; the phone, the order and the pay page agree", async () => {
    await saveSetting("deliveryExtraBoatOn" as never, true as never);
    const on = await sameEverywhere(await call("boat-on", ["1", "3", null, "1", "0301", "1", "1", ...CHECK, "1", "1", null]));
    expect(on.o.deliveryFeeCents).toBe(2000);
    await saveSetting("deliveryExtraBoatOn" as never, false as never);
    const off = await sameEverywhere(await call("boat-off", ["1", "3", null, "1", "0302", "1", "1", ...CHECK, "1", "1", null]));
    expect(off.o.deliveryFeeCents).toBe(1500);
    expect(on.spoken - off.spoken).toBeGreaterThan(500); // $5 more delivery, plus its tax
    await saveSetting("deliveryExtraBoatOn" as never, true as never);
  });
});

describe("delivery: the extra item charge (deliveryExtraItemOn)", () => {
  it("on: a balloon and a second balloon the same day = $15 + $5; the phone, the order and the pay page agree", async () => {
    await saveSetting("deliveryExtraItemOn" as never, true as never);
    const r = await call("item-on", ["1", "1", "1", null, "1", "0303", "1", "1", "1", "3", null, "1", "0", ...CHECK.slice(1), "1", "1", null]);
    const { o } = await sameEverywhere(r);
    expect(o.deliveryFeeCents).toBe(2000);
    await saveSetting("deliveryExtraItemOn" as never, false as never);
  });
});

describe("laser tag: every third set half price (laserThirdSetHalfOn)", () => {
  it("on: the third gun set is offered at half price and charged so; off: no half price; the phone, the order and the pay page agree", async () => {
    await saveSetting("laserThirdSetHalfOn" as never, true as never);
    const on = await call("laser-on", ["1", "2", "1", null, "1", "0304", "1", "9", "9", "0", ...CHECK.slice(1), "1", "1", null]);
    expect(heard(on)).toMatch(/half price/);
    const a = await sameEverywhere(on);
    await saveSetting("laserThirdSetHalfOn" as never, false as never);
    const off = await call("laser-off", ["1", "2", "1", null, "1", "0305", "1", "9", "9", "0", ...CHECK.slice(1), "1", "1", null]);
    expect(heard(off)).not.toMatch(/half price/);
    const b = await sameEverywhere(off);
    // on: one gun set charged half its catalog price; off: no third set offered, nothing at half price
    const lines = async (id: number) => db.select({ unit: schema.orderItems.unitPriceCents, price: schema.products.priceCents }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(eq(schema.orderItems.orderId, id));
    expect((await lines(a.o.id)).some((l) => l.price > 0 && l.unit * 2 === l.price)).toBe(true);
    expect((await lines(b.o.id)).some((l) => l.price > 0 && l.unit * 2 === l.price)).toBe(false);
    await saveSetting("laserThirdSetHalfOn" as never, true as never);
  });
});

describe("offers: 4th Sunday free (offerFourthSundayOn)", () => {
  it("on, the caller booked and paid the 3 Sundays before: the 4th Sunday's rental is free; the phone, the order and the pay page agree", async () => {
    await saveSetting("offerFourthSundayOn" as never, true as never);
    const from = "+18455567777";
    const [c] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone: from }).returning();
    const [soft] = (await db.select().from(schema.products)).filter((p) => p.name === "Soft Hop");
    for (const d of ["2027-02-07", "2027-02-14", "2027-02-21"]) {
      const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: d, pickupDate: d, subtotalCents: soft.priceCents, totalCents: soft.priceCents, paidCents: soft.priceCents } as never).returning();
      await db.insert(schema.orderItems).values({ orderId: o.id, productId: soft.id, qty: 1, unitPriceCents: soft.priceCents });
    }
    const r = await call("fourth-sunday", ["1", "1", "1", null, "1", "0228", "1", ...CHECK, "1", "1", null], from);
    const { o } = await sameEverywhere(r);
    expect(o.offerNote).toMatch(/4th Sunday free/);
    expect(o.offerDiscountCents).toBe(soft.priceCents);
    await saveSetting("offerFourthSundayOn" as never, false as never);
  });
});

describe("Mutze Shabbes price (Owner setting): never changes a phone booking", () => {
  it("Chanukah set to 50%: a Chol Hamoed Friday kept for Mutze Shabbes (box 149) is still one and a half days; the phone, the order and the pay page agree (decision 38: a Chanukah Friday is never kept for Mutze Shabbes)", async () => {
    vi.setSystemTime(new Date("2028-04-10T16:00:00Z"));
    process.env.HUP_CALENDAR_NOW = "2028-04-10T16:00:00Z";
    await saveSetting("mutzePriceChanukah" as never, "percent:50" as never);
    await saveSetting("mutzePriceCholHamoed" as never, "percent:50" as never);
    const r = await call("mutze-50", ["1", "1", "1", null, "1", "0414", "2", ...CHECK, "1", "1", null]);
    const { o } = await sameEverywhere(r);
    expect(o.offerNote).toBe("Friday and Mutze Shabbes: one and a half days");
    await saveSetting("mutzePriceCholHamoed" as never, "percent:100" as never);
    await saveSetting("mutzePriceChanukah" as never, "percent:100" as never);
    vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
    process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  });
});
