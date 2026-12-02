import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Full simulated calls through the phone paths (deep check Nov 29, 2026, phone only, Hark for Abraham). Each call is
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

describe("main menu: every key, wrong key, no key", () => {
  for (const k of ["2", "3", "4", "5", "6", "7", "8", "9", "0", "*", "#"]) {
    it(`key ${k}`, async () => ok(await run(`main-${k}`, [k, null, null, null])));
  }
  it("no key at all", async () => ok(await run("main-nokey", [null, null, null, null, null])));
  it("an extension (3 digits)", async () => ok(await run("main-ext", ["101", null, null])));
});

describe("bookings menu", () => {
  for (const k of ["1", "2", "3", "8", "9", "0", "*", "#", "7", null]) {
    it(`key ${k ?? "none"}`, async () => ok(await run(`book-${k ?? "none"}`, ["1", k, null, null])));
  }
});

describe("booking each category to the payment link", () => {
  it("jumping balloon, date MMDD, payment link by text", async () => {
    const r = await run("balloon-paylink", [...SOFT_HOP, ...CHECKOUT, "1", "1"]);
    ok(r);
    expect(heard(r)).toContain("Your total is 194 dollars and 63 cents");
    expect(heard(r)).toContain("We just sent you your payment link");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, `CAfull${n}`));
    expect([o.status, o.totalCents]).toEqual(["PENDING_PAYMENT", 19463]);
  });
  it("laser tag list", async () => ok(await run("laser-list", ["1", "2", null, null])));
  it("8:41 PM check 2 (Abraham's call): each laser tag key books exactly the item the list named for that key", async () => {
    const text = heard(await run("laser-list-keys", ["1", "2", null]));
    const named = new Map<string, string>();
    for (const m of text.matchAll(/For (?:the |a )?([^.]*?laser guns[^.]*?), press (\d)/gi)) named.set(m[2], m[1].trim());
    expect([...named.keys()]).toEqual(["1", "2", "3", "4"]);
    const kind = (t: string) => `${/maze/i.test(t) && !/without the maze/i.test(t) ? "maze" : "guns"}-${/six|6/i.test(t) ? 6 : 4}`;
    let day = 0; // Monday Feb 1 to Thursday Feb 4, 2027 (no Shabbes offer in between)
    for (const [key, desc] of named) {
      const date = `2027-02-0${++day}`;
      const r = await run(`laser-key-${key}`, ["1", "2", key, null, "1", `020${day}`, "1", null]);
      ok(r);
      const [o] = await db.select().from(schema.orders).where(eq(schema.orders.eventDate, date)).limit(1);
      expect(o, `key ${key} (${desc}) booked nothing on ${date}:\n${transcript(r)}`).toBeTruthy();
      const items = await db.select({ name: schema.products.name }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(eq(schema.orderItems.orderId, o.id));
      expect(items.map((i) => kind(i.name)), `key ${key}: the list said "${desc}"`).toEqual([kind(desc)]);
      // 8:41 PM check 4: after a gun pack the second pack is offered with its price (key 9)
      if (key === "3") expect(heard(r)).toContain("To add a second six-pack of laser guns for 110 dollars, press 9."); // decision 29: the real price, in words
    }
  });
  it("laser tag: the first item, then its add-ons", async () => ok(await run("laser-item", ["1", "2", "1", null, "1", "0119", "1", null, null, null])));
  it("paddle boats", async () => ok(await run("paddle", ["1", "3", null, "1", "0119", "1", null, null])));
  it("balloon with ocean balls (9 after adding)", async () => ok(await run("balloon-ocean", [...SOFT_HOP, "1", "9", null, null, null])));
});

describe("dates", () => {
  for (const [label, d] of [["8 digits", "01192027"], ["3 digits", "119"], ["a Shabbes date", "0116"], ["a past date", "0105"], ["today", "0112"], ["tomorrow", "0113"], ["bad month", "1319"], ["Friday", "0115"], ["one digit", "1"]] as const) {
    it(label, async () => ok(await run(`date-${label}`, ["1", "1", "1", null, "1", d, null, null, null])));
  }
  it("star on the date step goes back", async () => ok(await run("date-star", ["1", "1", "1", null, "1", "*", null, null])));
});

describe("checkout: payment link by email and to another number", () => {
  it("by email", async () => ok(await run("paylink-email", [...SOFT_HOP, ...CHECKOUT, "2", "say:yossi at gmail dot com", "1", null, null])));
  it("to a different number", async () => ok(await run("paylink-other", [...SOFT_HOP, ...CHECKOUT, "1", "2", "8455550123", "1", null, null])));
});

describe("add-ons and offers", () => {
  it("laser maze, then key 9 for a second six-pack, then key 9 for a third (half price)", async () => {
    const r = await run("laser-sets", ["1", "2", "1", "0125", "1", "9", "9", "0", null]);
    ok(r);
    expect(heard(r)).toContain("To add a second six-pack of laser guns for only 75 dollars, press 9."); // decision 29
  });
  it("six laser guns without the maze, key 9 for a second set", async () => ok(await run("laser-nomaze", ["1", "2", "3", "0125", "1", "9", "0", null])));
  it("paddle boat: a second one (key 1)", async () => ok(await run("paddle-second", ["1", "3", "1", "0125", "1", "1", "0", null])));
  it("ocean balls: key 9, then each amount", async () => ok(await run("ocean-amounts", [...SOFT_HOP.slice(0, 5), "0126", "1", "9", "1", null, "0", null])));
  it("description and dimensions (key 2 on a balloon)", async () => ok(await run("balloon-details", ["1", "1", "1", null, "2", null, "1", "0126", "1", null])));
});

describe("item taken", () => {
  it("the only Sunlight Spot is booked that day: the item taken menu, then each of its keys", async () => {
    const { byName } = await (async () => ({ byName: Object.fromEntries((await db.select().from(schema.products)).map((p) => [p.name, p])) }))();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-01-27", pickupDate: "2027-01-28" }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: byName["Sunlight Spot"].id, qty: 1, unitPriceCents: 17500 });
    for (const k of ["1", "2", "3", "0", "*", "#", null]) {
      const r = await run(`taken-${k ?? "none"}`, ["1", "1", "2", "1", "0127", "1", k, null, null]);
      ok(r);
      expect(visited(r)).toContain("booked");
    }
  });
});

describe("delivery charge on the total", () => {
  it("a balloon and 2 paddle boats to Monroe: one flat charge, $15 + $5 for the extra boat (Abraham, Nov 27, 10:13-10:30 AM)", async () => {
    const r = await run("two-items", [...SOFT_HOP.slice(0, 5), "0128", "1", "1", "3", "1", "1", ...CHECKOUT, null]);
    ok(r);
    expect(heard(r)).toContain("20 dollars for delivery");
    expect(heard(r)).toContain("Your total is 394 dollars and 66 cents");
  });
});

describe("Sola card payment by phone", () => {
  const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
  /** Sola's report: this order's charge made just now (approved), or nothing. */
  const sola = (approve: boolean) =>
    vi.stubGlobal("fetch", (async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string };
      if (body.xCommand === "cc:void") return new Response(JSON.stringify({ xResult: "A" }));
      const [a] = (await db.select().from(schema.phonepayAttempts)).sort((x, y) => y.id - x.id);
      const rows = approve && a ? [{ xRefNum: `SOLA${a.id}`, xAmount: (a.amountCents / 100).toFixed(2), xEnteredDate: eastern(new Date(Date.now() - 5000)), xInvoice: a.callerPhone ?? "" }] : [];
      return new Response(JSON.stringify({ xResult: "S", xReportData: rows }));
    }) as unknown as typeof fetch);
  beforeAll(() => {
    process.env.SOLA_PHONEPAY_PIN = "1234";
    process.env.SOLA_API_KEY = "test";
  });
  afterAll(() => {
    delete process.env.SOLA_PHONEPAY_PIN;
    vi.unstubAllGlobals();
  });
  const PAY = [...SOFT_HOP.slice(0, 5)];
  it("approved: the approved lines, the order confirmed and paid", async () => {
    sola(true);
    const r = await run("sola-approved", [...PAY, "0202", "1", ...CHECKOUT, null, null, null, null, null, null]);
    ok(r);
    expect(heard(r)).toContain("Your payment was approved, and your booking is confirmed");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, `CAfull${n}`));
    expect(o.status).toBe("CONFIRMED");
    expect(o.paidCents).toBe(o.totalCents);
  });
  it("no charge each time: three tries, then the closing line; nothing paid", async () => {
    sola(false);
    const r = await run("sola-none", [...PAY, "0203", "1", ...CHECKOUT, null, null, null, null, null, null]);
    ok(r);
    expect(r.ended).toBe("hangup");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, `CAfull${n}`));
    expect(o.paidCents).toBe(0);
  });
  it("the payment line does not answer (main and backup)", async () => {
    sola(false);
    const r = await run("sola-noanswer", [...PAY, "0204", "1", ...CHECKOUT, null, null, null, null, null], { dial: () => ({ DialCallStatus: "no-answer" }) });
    ok(r);
  });
  it("key 0 before the card: the payment link instead", async () => {
    sola(false);
    const r = await run("sola-link", [...PAY, "0205", "1", ...CHECKOUT, "0", "1", "1", null]);
    ok(r);
    expect(heard(r)).toContain("We just sent you your payment link");
  });
  for (const k of ["*", "#", "5"]) {
    it(`key ${k} before the card`, async () => {
      sola(false);
      ok(await run(`sola-key-${k}`, [...PAY, "0208", "1", ...CHECKOUT, k, null, null, null]));
    });
  }
});

describe("Shabbes, Motzei Shabbes and the same-day cut-off (New York times, January 2027)", () => {
  const at = (iso: string) => {
    vi.setSystemTime(new Date(iso));
    process.env.HUP_CALENDAR_NOW = iso; // the business calendar follows the call's clock (tests/setup.ts pins it otherwise)
  };
  afterAll(() => at("2027-01-12T17:00:00Z"));
  it("Friday 4:31 PM: a booking crossing the cut-off (4:36 PM, 16 minutes before shkiah since Dec 1) is saved, the call ends", async () => {
    at("2027-01-15T21:31:00Z");
    const r = await run("shabbes-cutoff", [...SOFT_HOP.slice(0, 5), "0119", "1", "0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", null], { sid: "CAshabbesSave", from: "+18455550777" });
    ok(r);
    expect(r.ended, transcript(r)).toBe("hangup");
    expect(visited(r).at(-1)).toBe("addr-unit-ask-choice"); // the closing line, no key: A good Shabbes! and the call ends
    expect(heard(r)).toContain("Your order is reserved for you until two hours after the zman of Mutze Shabbes, Mutze Shabbes, January sixteenth at 8:06 PM.");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAshabbesSave"));
    expect(o.status).toBe("HOLD");
    // saved until Rabbeinu Tam (6:05 PM; the phone opens 2 minutes later, 6:07 PM) + 2 hours 1 minute (the closing line, Dec 1)
    expect(Math.abs(o.holdExpiresAt!.getTime() - (new Date("2027-01-16T23:07:12Z").getTime() - 2 * 60_000 + 121 * 60_000))).toBeLessThan(1000);
  });
  it("Shabbes noon: the closed greeting; nothing to book", async () => {
    at("2027-01-16T17:00:00Z");
    const r = await run("shabbes-noon", [null, "1", null, null]);
    ok(r);
    expect(visited(r)).not.toContain("book");
  });
  it("Motzei Shabbes 6:05 PM (before the phone opens): still closed", async () => {
    at("2027-01-16T23:05:00Z");
    ok(await run("motzei-early", [null, "1", null, null]));
  });
  it("Motzei Shabbes 6:30 PM: the caller with the saved order hears the call-back line and presses 1 to finish it", async () => {
    at("2027-01-16T23:30:00Z");
    const r = await run("motzei-welcome", ["1", null, null, null], { sid: "CAmotzeiBack", from: "+18455550777" });
    ok(r);
    // the call-back line (Abraham, Dec 1, 2026, 11:46 PM ET), then key 1 goes on with the held order
    expect(visited(r).slice(0, 3)).toEqual(["incoming", "callback", "callback-choice"]);
    expect(heard(r)).toContain("We kept your order from before Shabbes reserved, and it is still waiting for you.");
  });
  it("same-day cut-off: Tuesday 4:00 PM, booking for today is refused with the approved line", async () => {
    at("2027-01-12T21:00:00Z");
    const r = await run("same-day-late", ["1", "1", "1", null, "1", "0112", null, null]);
    ok(r);
    expect(visited(r)).not.toContain("add");
  });
  it("same-day before the cut-off: Tuesday 10:00 AM, booking for today works", async () => {
    at("2027-01-12T15:00:00Z");
    const r = await run("same-day-early", ["1", "1", "1", null, "1", "0112", "1", null]);
    ok(r);
    expect(visited(r)).toContain("add");
  });
  it("same-day cut-off reached later in the call (3:26 PM start, item added before 3:30 PM, checkout after)", async () => {
    at("2027-01-12T20:26:00Z");
    const r = await run("same-day-crossing", ["1", "1", "1", null, "1", "0112", "1", ...CHECKOUT, null, null]);
    ok(r);
  });
});

describe("voicemail: leave a message, and staff boxes with a password (key 9, then *74)", () => {
  let boxNumber = "";
  beforeAll(async () => {
    const [u] = await db.insert(schema.adminUsers).values({ email: "owner-vm@example.com", phone: "+18455559001", name: "Owner", role: "owner", active: true }).returning();
    const { ensurePersonalBoxes, setBoxPin } = await import("@/lib/vm-boxes");
    const boxes = await ensurePersonalBoxes();
    const mine = boxes.find((b) => b.ownerUserId === u.id)!;
    boxNumber = mine.boxNumber!;
    await setBoxPin(mine.id, "4321");
  });
  it("key 9: leave a message, then each option (send, listen, re-record)", async () => {
    for (const k of ["1", "2", "3", "#", null]) ok(await run(`vm-leave-${k ?? "none"}`, ["9", null, k, null, null]));
  });
  it("*74, box number, the right password: the box menu, then each of its keys", async () => {
    for (const k of ["1", "2", "3", "4", "5", "9", "0", "*", "#", null]) {
      const r = await run(`vm-box-${k ?? "none"}`, ["9", "*74", boxNumber, "4321", k, null, null, null]);
      ok(r);
      expect(visited(r)).toContain("vm-main");
    }
  });
  it("a wrong password: asked again; three wrong: locked and the call ends", async () => {
    const r = await run("vm-wrong-pin", ["9", "*74", boxNumber, "1111", "2222", "3333", null]);
    ok(r);
    expect(r.ended).toBe("hangup");
    expect(visited(r)).not.toContain("vm-main");
    // locked: the right password does not open it now
    const again = await run("vm-locked", ["9", "*74", boxNumber, "4321", null]);
    ok(again);
    expect(visited(again)).not.toContain("vm-main");
  });
  it("a box number that does not exist", async () => ok(await run("vm-no-box", ["9", "*74", "999", null, null])));
});

describe("more paths: sub-menus, ringing staff, cart keys, offers through checkout", () => {
  for (const [label, keys] of [
    ["instructions 1", ["2", "1", null, null]],
    ["instructions 2", ["2", "2", null, null]],
    ["instructions 3", ["2", "3", null, null]],
    ["instructions star", ["2", "*", null]],
    ["learn 1", ["6", "1", null, null]],
    ["learn 2", ["6", "2", null, null]],
    ["learn 3", ["6", "3", null, null]],
    ["catalog by text", ["8", "1", "1", null, null]],
    ["catalog by text, another number", ["8", "1", "2", "8455550144", "1", null, null]],
  ] as const) {
    it(label, async () => ok(await run(`sub-${label}`, [...keys])));
  }
  it("customer service (3): nobody answers, the line's voicemail", async () => {
    const r = await run("ring-noanswer", ["3", null, null, null, null], { dial: () => ({ DialCallStatus: "no-answer" }) });
    ok(r);
  });
  it("cart: remove the item (3), start over (4), keep shopping (2), star", async () => {
    for (const k of ["3", "4", "2", "*"]) ok(await run(`cart-${k}`, [...SOFT_HOP.slice(0, 5), "0209", "1", "0", k, "1", null, null]));
  });
  it("box 18 key 2 (the next day too) through checkout: the total includes the half day", async () => {
    const r = await run("nextday-checkout", ["1", "1", "1", null, "1", "0210", "2", ...CHECKOUT, "1", "1"]);
    ok(r);
    expect(heard(r)).toContain("Your total is");
  });
  it("box 18 next day too + 200 ocean balls through checkout: the caller hears $15 for the balls and pays exactly $15 (decision 29, Abraham Nov 29, 2026, 3:48 PM)", async () => {
    const r = await run("nextday-ocean", ["1", "1", "1", null, "1", "0222", "2", "9", "1", null, ...CHECKOUT, "1", "1"]);
    ok(r);
    expect(heard(r)).toContain("To add 200 balls for only 15 dollars, press 1.");
    expect(heard(r)).toContain("Your total is");
    const { db, schema } = await import("@/lib/db");
    const { desc, eq } = await import("drizzle-orm");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.eventDate, "2027-02-22")).orderBy(desc(schema.orders.id)).limit(1);
    const items = await db.select({ qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents, pid: schema.orderItems.productId }).from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
    const ocean = items.find((i) => i.unit === 1000)!;
    expect(ocean).toBeTruthy();
    const rentals = items.filter((i) => i !== ocean).reduce((t, i) => t + i.qty * i.unit, 0);
    expect(o.offerDiscountCents).toBe(-(Math.round(rentals / 2) + 500)); // both second days: the balloon's and the balls' ($5)
    expect(o.subtotalCents).toBe(rentals + 1000 + Math.round(rentals / 2) + 500); // the balls: $15, as heard
  });
  it("Shabbes date: book the Friday-to-Sunday offer (1) through checkout", async () => {
    const r = await run("closed-offer-checkout", ["1", "1", "1", null, "1", "0213", "1", ...CHECKOUT, "1", "1"]);
    ok(r);
    expect(heard(r)).toContain("Your total is");
  });
  it("street by keypad search (2)", async () => ok(await run("street-keypad", [...SOFT_HOP.slice(0, 5), "0211", "1", "0", "1", "say:Yossi Friedman", "1", "12", "1", "2", "3673", null, null, null])));
  it("delivery instructions recorded (1)", async () => ok(await run("directions", [...SOFT_HOP.slice(0, 5), "0216", "1", "0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "1", "1", null, null])));
  it("no text updates (no key at sms consent), then the payment link", async () => ok(await run("no-sms", [...SOFT_HOP.slice(0, 5), "0217", "1", "0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", null, "#", "1", "1", null])));
  it("welcome back: 2 starts a new order", async () => {
    // leave a cart, hang up, call back from the same number
    await run("leave-cart", [...SOFT_HOP.slice(0, 5), "0218", "1", null], { sid: "CAleave1", from: "+18455550888" });
    const r = await run("welcome-2", ["1", "2", null, null], { sid: "CAleave2", from: "+18455550888" });
    ok(r);
    expect(visited(r)).toContain("resume");
  });
});

describe("two days in one booking, two-digit keys, the four-gun maze, a Chanukah Friday", () => {
  const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
  afterAll(() => {
    delete process.env.SOLA_PHONEPAY_PIN;
    vi.unstubAllGlobals();
  });
  it("Soft Hop on one day, Mega Mountain (key 10) on another, one Sola charge for both: both days confirmed", async () => {
    process.env.SOLA_PHONEPAY_PIN = "1234";
    process.env.SOLA_API_KEY = "test";
    vi.stubGlobal("fetch", (async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string };
      if (body.xCommand === "cc:void") return new Response(JSON.stringify({ xResult: "A" }));
      const [a] = (await db.select().from(schema.phonepayAttempts)).sort((x, y) => y.id - x.id);
      return new Response(JSON.stringify({ xResult: "S", xReportData: a ? [{ xRefNum: `TWO${a.id}`, xAmount: (a.amountCents / 100).toFixed(2), xEnteredDate: eastern(new Date(Date.now() - 5000)), xInvoice: a.callerPhone ?? "" }] : [] }));
    }) as unknown as typeof fetch);
    // day 1: Soft Hop; "for another day" (2): the date, then the categories, balloons, key 1 then 0 = 10 (Mega Mountain)
    const r = await run("two-days-sola", [...SOFT_HOP.slice(0, 5), "0302", "1", "2", "0303", "1", "1", "1", "0", "1", "1", ...CHECKOUT, null, null, null, null, null, null]);
    ok(r);
    expect(heard(r)).toContain("Your payment was approved, and your booking is confirmed");
    const days = await db.select().from(schema.orders).where(eq(schema.orders.callSid, `CAfull${n}`));
    expect(days.length).toBe(2);
    for (const d of days) expect([d.status, d.paidCents]).toEqual(["CONFIRMED", d.totalCents]);
    delete process.env.SOLA_PHONEPAY_PIN;
    vi.unstubAllGlobals();
  });
  it("balloon key 1 then 2 (12: Bounce Blast is not in this catalog): not valid, the list again", async () => ok(await run("balloon-12", ["1", "1", "1", "2", null, null])));
  it("the maze with four guns (key 2) and its key 9 offer", async () => ok(await run("maze-4", ["1", "2", "2", "0304", "1", "9", "0", null])));
  it("a Chanukah Friday: 2 keeps it for Mutze Shabbes (box 150)", async () => {
    vi.setSystemTime(new Date("2027-12-20T17:00:00Z"));
    process.env.HUP_CALENDAR_NOW = "2027-12-20T17:00:00Z";
    const r = await run("chanukah-friday", ["1", "1", "1", null, "1", "1231", "2", "0", null]);
    ok(r);
    vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
    process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  });
});
