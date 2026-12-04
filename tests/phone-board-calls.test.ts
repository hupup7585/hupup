import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone work board, deep-check column 2 (Sun Nov 29, 2026): full simulated calls (tests/helpers/call-driver.ts) for
 * (a) card payment not confirmed (Abraham, Nov 29, 12:01 AM): the payment line not answering; Sola not checkable on
 * the first look and then approved / no charge / still unknown on the second look (with hold music); key 1, no key and
 * a wrong key on the "Card payment not confirmed" line;
 * (b) ocean balls on a two-day booking through checkout (second day at 50% off, Abraham, Nov 29, 12:51 AM);
 * (c) a Friday booking whose payment link is opened after the cut-off: refused for Shabbes, open at Shabbes end, expired
 * 61 minutes after (Abraham, Nov 29, 12:09 AM);
 * (S list) phone items marked fixed on branches, verified by simulated calls on the merged code: S8, S21. (S19 and S20
 * were verified on Nov 29; live has since changed the Chanukah Friday and Shabbes-date rules they covered.)
 * Ordinary weekday clock: Tuesday, January 12, 2027, 12:00 PM New York time.
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string; event?: string }[], emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({
  sendSms: async (to: string, body: string, o?: { event?: string }) => (h.texts.push({ to, body, event: o?.event }), { sent: true }),
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
}));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { PROMPTS } from "@/lib/ivr/prompts";

let n = 0;
const tick = () => {
  vi.setSystemTime(new Date(Date.now() + 8000));
  process.env.HUP_CALENDAR_NOW = new Date().toISOString();
};
const at = (iso: string) => {
  vi.setSystemTime(new Date(iso));
  process.env.HUP_CALENDAR_NOW = iso;
};
const run = async (keys: (string | null)[], extra: Partial<Parameters<typeof simulateCall>[0]> = {}) => {
  const r = await simulateCall({ sid: `CAboard${++n}`, from: `+184555${String(70000 + n)}`, keys, before: tick, ...extra });
  const out = process.env.PHONE_CALLS_OUT; // optional: every transcript, for review
  if (out) {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(out, { recursive: true });
    writeFileSync(`${out}/board-${String(n).padStart(3, "0")}-${extra.sid ?? ""}.txt`, `${r.ended}\n${r.problems.join("\n")}\n${transcript(r)}\n`);
  }
  return r;
};
const ok = (r: CallResult) => {
  expect(r.problems, transcript(r)).toEqual([]);
  expect(["hangup", "script_done"], transcript(r)).toContain(r.ended);
};
const heard = (r: CallResult) => r.steps.flatMap((s) => s.said).join(" ");
const visited = (r: CallResult) => r.steps.map((s) => s.action);
const ordersOf = (sid: string) => db.select().from(schema.orders).where(eq(schema.orders.callSid, sid));

const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];
const BOOK = (mmdd: string) => ["1", "1", "1", null, "1", mmdd, "1"];
const NOT_CONFIRMED = PROMPTS.card_not_confirmed.text.slice(0, 40);

const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
/** Sola's report: fail the first `failFirst` looks, then show this order's charge (approve) or nothing. */
function sola(opts: { failFirst?: number; approve?: boolean; failAll?: boolean }) {
  let looks = 0;
  vi.stubGlobal("fetch", (async (_u: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string };
    if (body.xCommand === "cc:void") return new Response(JSON.stringify({ xResult: "A" }));
    looks++;
    if (opts.failAll || looks <= (opts.failFirst ?? 0)) return new Response(JSON.stringify({ xResult: "E", xError: "Sola is down" }));
    const [a] = (await db.select().from(schema.phonepayAttempts)).sort((x, y) => y.id - x.id);
    const rows = opts.approve && a ? [{ xRefNum: `NC${a.id}`, xAmount: (a.amountCents / 100).toFixed(2), xEnteredDate: eastern(new Date(Date.now() - 5000)), xInvoice: a.callerPhone ?? "" }] : [];
    return new Response(JSON.stringify({ xResult: "S", xReportData: rows }));
  }) as unknown as typeof fetch);
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.ADMIN_EMAIL = "owner@example.com";
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2027-01-12T17:00:00Z");
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("(a) card payment not confirmed", () => {
  beforeAll(() => {
    process.env.SOLA_PHONEPAY_PIN = "1234";
    process.env.SOLA_API_KEY = "test";
  });
  afterAll(() => {
    delete process.env.SOLA_PHONEPAY_PIN;
  });

  it("the payment line and the backup do not answer (Abraham, Dec 1, 2026): not a try, the retry line; key 1 = the payment line again", async () => {
    at("2027-01-12T17:00:00Z");
    sola({});
    h.texts.length = 0;
    const r = await run([...BOOK("0301"), ...CHECKOUT, null, "1", null, null], { dial: () => ({ DialCallStatus: "no-answer" }) });
    ok(r);
    expect(heard(r)).toContain("We are sorry, your card did not go through. To try again, press 1.");
    expect(heard(r)).not.toContain(NOT_CONFIRMED);
    const [o] = await ordersOf(`CAboard${n}`);
    expect(o.paidCents).toBe(0);
    expect(o.status).toBe("PENDING_PAYMENT");
  });
  it("Sola cannot be checked, then approved on the second look: the approved lines, paid once", async () => {
    at("2027-01-12T17:00:00Z");
    sola({ failFirst: 3, approve: true });
    const r = await run([...BOOK("0302"), ...CHECKOUT, null, null, null, null, null, null]);
    ok(r);
    expect(visited(r)).toContain("pay-unconfirmed");
    expect(heard(r)).toContain("Your payment was approved, and your booking is confirmed");
    const [o] = await ordersOf(`CAboard${n}`);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", o.totalCents]);
  });
  it("Sola cannot be checked, then no charge on the second look: the usual declined path", async () => {
    at("2027-01-12T17:00:00Z");
    sola({ failFirst: 3, approve: false });
    const r = await run([...BOOK("0303"), ...CHECKOUT, null, null, null, null, null, null, null, null]);
    ok(r);
    expect(visited(r)).toContain("phonepay-retry");
    expect(heard(r)).not.toContain(NOT_CONFIRMED);
  });
  it("Sola still cannot be checked on the second look (Abraham, Dec 1, 2026): the retry line; a silent caller: asked twice, then the call ends; nothing paid", async () => {
    at("2027-01-12T17:00:00Z");
    sola({ failAll: true });
    h.emails.length = 0;
    const r = await run([...BOOK("0304"), ...CHECKOUT, null, null, null, null]);
    ok(r);
    expect(heard(r)).toContain("We are sorry, your card did not go through. To try again, press 1.");
    expect(r.ended).toBe("hangup");
    const [o] = await ordersOf(`CAboard${n}`);
    expect(o.paidCents).toBe(0);
    expect(o.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now()); // the items stay reserved for the call back
  });
  it("a wrong key on the retry line: not valid, the same question again (Abraham, Dec 1, 2026)", async () => {
    at("2027-01-12T17:00:00Z");
    sola({ failAll: true });
    const r = await run([...BOOK("0305"), ...CHECKOUT, null, "5", null, null]);
    ok(r);
    expect(heard(r)).toContain("Sorry, that is not a valid selection.");
    expect(r.steps.filter((s) => s.action === "phonepay-retry" && s.said.join(" ").includes("We are sorry, your card did not go through. To try again, press 1.")).length).toBeGreaterThanOrEqual(2);
  });
});

describe("(b) ocean balls on a two-day booking", () => {
  it("Soft Hop with the next day too (Box 18 key 2), 200 ocean balls: the second day at 50% off for both, through checkout", async () => {
    at("2027-01-12T17:00:00Z");
    const r = await run(["1", "1", "1", null, "1", "0308", "2", "9", "1", ...CHECKOUT, "1", "1", null]);
    ok(r);
    const all = heard(r);
    expect(all).toContain("Successfully added to your cart: 200 ocean balls.");
    // Soft Hop $165 x 1.5 = $247.50; 200 ocean balls $10 x 1.5 = $15; rental total $262.50
    expect(all).toContain("262 dollars and 50 cents");
    const [o] = await ordersOf(`CAboard${n}`);
    expect(o.subtotalCents).toBe(26250);
    expect(all).toContain("Done! We just sent you"); // the payment link line (live wording)
  });
});

describe("(c) Friday: the payment link sent before the cut-off, opened during Shabbes, after Shabbes, and 61 minutes after", () => {
  it("refused for Shabbes (items kept), open at Shabbes end, expired 61 minutes after unless paid", async () => {
    // written with the times before the closing line (Dec 1, 2026): cut-off 15 minutes before candle lighting
    const { oldClosingTimes } = await import("./helpers/old-closing-times");
    await oldClosingTimes();
    at("2027-01-15T21:08:00Z"); // Friday 4:08 PM; candle lighting 4:37 PM, cut-off 4:22 PM
    const r = await run([...BOOK("0119"), ...CHECKOUT, "1", "1", null]);
    ok(r);
    expect(heard(r)).toContain("Done! We just sent you"); // the payment link line (live wording)
    const [o] = await ordersOf(`CAboard${n}`);
    expect(o.status).toBe("PENDING_PAYMENT");
    const { paymentsClosed, holdRefusedLinkForShabbes } = await import("@/lib/payments-closed");
    const { linkExpired } = await import("@/lib/late-payment");
    const { getPaymentGroup } = await import("@/lib/orders");
    // 4:23 PM, still inside the link's hold: the page refuses (Shabbes words) and keeps the items until one hour after
    at("2027-01-15T21:23:00Z");
    const closed = await paymentsClosed(new Date());
    expect(closed?.reason).toBe("Shabbes");
    await holdRefusedLinkForShabbes([o.id], closed!.until!); // what the page does when it refuses
    const end = closed!.reopens!;
    // Shabbes end: open again, not expired
    at(end.toISOString());
    expect(await paymentsClosed(new Date())).toBeNull();
    expect(await linkExpired((await getPaymentGroup(o.id))!.orders, new Date())).toBe(false);
    // 119 minutes after: still open (two hours, Abraham, Dec 1, 2026, 11:04 PM ET)
    at(new Date(end.getTime() + 119 * 60_000).toISOString());
    expect(await linkExpired((await getPaymentGroup(o.id))!.orders, new Date())).toBe(false);
    // 121 minutes after: expired (not paid)
    at(new Date(end.getTime() + 121 * 60_000).toISOString());
    expect(await linkExpired((await getPaymentGroup(o.id))!.orders, new Date())).toBe(true);
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("phoneClosingMinutes" as never, "16" as never, null, "test");
    await saveSetting("closingLinkOpenAfterMinutes" as never, "1" as never, null, "test");
  });
});

describe("(S list) phone items marked fixed on branches, verified by simulated calls on the merged code", () => {
  afterAll(() => at("2027-01-12T17:00:00Z"));
  it("S8 (= M45): Friday 4:33 PM, the first item is added just after the 4:36 PM cut-off with an empty cart: the closed greeting, nothing held", async () => {
    at("2027-01-15T21:33:40Z"); // 8 seconds a step: the add step lands at about 4:36:20 PM (16 minutes before shkiah since Dec 1)
    const r = await run(["1", "1", "1", null, "1", "0120", "1", null, null], { sid: "CAs8", from: "+18455550908" });
    ok(r);
    const add = r.steps.find((s) => s.action === "add");
    expect(add?.said.join(" ")).toContain("We are closed now for Shabbes");
    expect((await ordersOf("CAs8")).filter((o) => o.status === "HOLD" || o.status === "PENDING_PAYMENT")).toEqual([]);
  });
  it("S21: star on a balloon reached from the 'free that day' list goes back to that same list", async () => {
    // the item-taken screen before v2 (Abraham, Dec 3, 2026 replaced it; v2 has its own tests)
    await (await import("@/lib/settings")).saveSetting("itemTakenMenuV2" as never, false as never);
    at("2027-01-12T17:00:00Z");
    const byName = Object.fromEntries((await db.select().from(schema.products)).map((p) => [p.name, p]));
    const [taken] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-03-10", pickupDate: "2027-03-11" }).returning();
    await db.insert(schema.orderItems).values({ orderId: taken.id, productId: byName["Sunlight Spot"].id, qty: 1, unitPriceCents: 17500 });
    // Sunlight Spot (key 2) taken on 0310: item taken, key 1 (sizes: none) = the free-that-day list; key 1 (Soft Hop), star
    const r = await run(["1", "1", "2", "1", "0310", "1", "1", "1", null, "*", null], { sid: "CAs21", from: "+18455550921" });
    ok(r);
    const lists = r.steps.filter((s) => s.action === "balloons").map((s) => s.query);
    expect(lists.length).toBeGreaterThanOrEqual(2);
    expect(lists.at(-1)).toContain("f=2027-03-10");
    await (await import("@/lib/settings")).saveSetting("itemTakenMenuV2" as never, true as never);
  });
});
