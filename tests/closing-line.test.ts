import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* Shabbos / Yom Tov closing line, cut-off timing and call-back line (Hark for Abraham, Dec 1, 2026, 11:35 PM to 11:46 PM
   ET, approved, exact). Simulated calls, in-memory database, the calendar clock pinned (Monroe NY 10950). */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string }[], ov: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.ov }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async () => ({ sent: true }),
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: true }),
}));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 1500, kind: "area" }),
}));

import { and, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { reserveItem } from "@/lib/orders";
import { SETTING_DEFAULTS, getSettings, saveSetting } from "@/lib/settings";
import { bookingCutoff, erevCandleLighting, shabbesEndsAt, sunsetOn } from "@/lib/jewish-calendar";
import { checkBookable } from "@/lib/availability";
import { ensureSession } from "@/lib/ivr/session";
import { cutoffMinutesBeforeCandles } from "@/lib/closing-line";
import { allSlots } from "@/lib/recording-slots";

const PINNED = process.env.HUP_CALENDAR_NOW;
afterEach(() => void (process.env.HUP_CALENDAR_NOW = PINNED));
afterAll(() => void (process.env.HUP_CALENDAR_NOW = PINNED));

let nFrom = 0;
const newFrom = () => `+1845555${String(700 + ++nFrom).padStart(4, "0")}`;
const call = (sid: string, from: string, action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const at = (d: Date) => void (process.env.HUP_CALENDAR_NOW = d.toISOString());
const clock = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

const P1 = "Our orders and payments are closing soon for Shabbes, so we are not able to take an order or card payment at this time. Your order is reserved for you until two hours after the zman of Mutze Shabbes,";
const P3 = "You can call us back right after Shabbes to finish your order, or we can send you a secure payment link by text or email. The link will open right after Shabbes, and will stay open for two hours, until";
const P4 = "To receive a payment link by text or email, press 1 now. To hear this message again, press the star key.";
const yt = (s: string) => s.replace("Mutze Shabbes", "Mutze Yom Tov").replace(/Shabbes/g, "Yom Tov");

let pid = 0;
let evDay = 0;
const FRIDAY = "2027-01-15";
let candles: Date, sunset: Date, END: Date;

/** A caller with one item in the cart (HOLD) on a call. */
async function cartCall(sid: string, from: string, data: Record<string, unknown> = {}) {
  await ensureSession(sid, from);
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: `2027-02-${String(++evDay).padStart(2, "0")}`, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(candles.getTime() + 60 * 60_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.callSessions).set({ orderId: r.orderId, data: { dayOrderIds: [r.orderId], ...data } }).where(eq(schema.callSessions.callSid, sid));
  return r.orderId;
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
  delete process.env.VERCEL_ENV;
  const c = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  pid = (await db.insert(schema.products).values({ categoryId: c, name: "Castle Bouncer", priceCents: 12000, quantity: 40, active: true }).returning())[0].id;
  const st = (await getSettings()) as never;
  candles = erevCandleLighting(FRIDAY, st)!;
  sunset = sunsetOn(FRIDAY, st);
  // item 6: Rabbeinu Tam (the default zman, item 7) + 2 hours 1 minute
  END = new Date(shabbesEndsAt("2027-01-16", st)!.getTime() + 121 * 60_000);
});

describe("1. timing: 16 minutes before shkiah (1 minute before candle lighting), editable in Admin", () => {
  it("closes at shkiah minus 16, not a minute before; Admin's minutes move it", async () => {
    const st = (await getSettings()) as never;
    expect(sunset.getTime() - candles.getTime()).toBe(15 * 60_000); // Monroe: candle lighting 15 minutes before shkiah
    const m = cutoffMinutesBeforeCandles(st);
    expect(m).toBe(1);
    expect(bookingCutoff(new Date(sunset.getTime() - 17 * 60_000), st, m).cut).toBe(false);
    expect(bookingCutoff(new Date(sunset.getTime() - 16 * 60_000), st, m).cut).toBe(true);
    const m30 = cutoffMinutesBeforeCandles({ ...(st as object), phoneClosingMinutes: "30" } as never);
    expect(m30).toBe(15);
    expect(bookingCutoff(new Date(sunset.getTime() - 30 * 60_000), st, m30).cut).toBe(true);
  });
});

describe("2. new callers from that moment: the existing closed greeting", () => {
  it("a call that starts 16 minutes before shkiah hears the Shabbes closed greeting", async () => {
    at(new Date(sunset.getTime() - 15 * 60_000));
    const xml = await call("CAnew1", newFrom(), "incoming");
    expect(said(xml)).toContain("We are closed now for Shabbes");
  });
  it("17 minutes before shkiah: the normal start of the call", async () => {
    at(new Date(sunset.getTime() - 17 * 60_000));
    const xml = await call("CAnew2", newFrom(), "incoming");
    expect(said(xml)).not.toContain("closed now");
  });
});

describe("3 and 4. a caller on the line at that moment: the closing line, wherever they are, then the call ends", () => {
  it("the closing line word for word: the date, the end time (zman + 2 hours 1 minute), a 2-second wait, A good Shabbes!, hang up; the order held to the end time", async () => {
    const from = newFrom();
    const id = await cartCall("CAcl1", from);
    at(new Date(sunset.getTime() - 15 * 60_000));
    const xml = await call("CAcl1", from, "cart");
    expect(said(xml)).toBe(`${P1} Mutze Shabbes, January sixteenth at ${clock(END)}. ${P3} ${clock(END)}. ${P4} A good Shabbes!`);
    expect(xml).toMatch(/<Gather [^>]*timeout="2"[^>]*action="[^"]*closing-key\?r=0"/);
    expect(xml).toContain("<Hangup/>");
    const o = await order(id);
    expect([o.status, o.holdExpiresAt?.getTime()]).toEqual(["HOLD", END.getTime()]);
    // hanging up keeps it reserved for them
    await handleCallStatus("CAcl1", "completed");
    expect((await order(id)).status).toBe("HOLD");
  });

  it("the same from any step of the call (a menu, a question)", async () => {
    const from = newFrom();
    await cartCall("CAcl2", from);
    at(new Date(sunset.getTime() - 10 * 60_000));
    expect(said(await call("CAcl2", from, "menu"))).toContain(P1);
    const from3 = newFrom();
    await cartCall("CAcl3", from3);
    expect(said(await call("CAcl3", from3, "ask", {}, "f=name"))).toContain(P1);
  });

  it("star: the whole line once more, then the call ends (no third time)", async () => {
    const from = newFrom();
    await cartCall("CAst", from);
    at(new Date(sunset.getTime() - 15 * 60_000));
    await call("CAst", from, "cart");
    const again = await call("CAst", from, "closing-key", { Digits: "*" }, "r=0");
    expect(said(again)).toBe(`${P1} Mutze Shabbes, January sixteenth at ${clock(END)}. ${P3} ${clock(END)}. ${P4} A good Shabbes!`);
    expect(again).toContain("closing-key?r=1");
    expect(again).toContain("<Hangup/>");
    const third = await call("CAst", from, "closing-key", { Digits: "*" }, "r=1");
    expect(said(third)).toBe("A good Shabbes!");
    expect(third).toContain("<Hangup/>");
  });

  it("no key: A good Shabbes! after the wait and the call ends; another key: the same", async () => {
    const from = newFrom();
    await cartCall("CAnk", from);
    at(new Date(sunset.getTime() - 15 * 60_000));
    const xml = await call("CAnk", from, "cart");
    // the gather has no empty-result action: with no key Twilio goes on to the line after it and the hang-up
    expect(xml).not.toContain("actionOnEmptyResult");
    expect(xml.indexOf("A good Shabbes!")).toBeGreaterThan(xml.indexOf("</Gather>"));
    const other = await call("CAnk", from, "closing-key", { Digits: "5" }, "r=0");
    expect(said(other)).toBe("A good Shabbes!");
    expect(other).toContain("<Hangup/>");
  });

  it("an empty cart at that moment: the closed greeting, as today", async () => {
    const from = newFrom();
    await ensureSession("CAempty", from);
    await db.update(schema.callSessions).set({ data: {} }).where(eq(schema.callSessions.callSid, "CAempty"));
    at(new Date(sunset.getTime() - 15 * 60_000));
    const xml = await call("CAempty", from, "add", {}, `p=${pid}&d=2027-03-01`);
    expect(said(xml)).toContain("We are closed now for Shabbes");
  });
});

describe("3. a card payment already processing finishes first", () => {
  it("approved: the call goes on normally (the approved lines, no closing line)", async () => {
    const from = newFrom();
    const id = await cartCall("CApay1", from);
    await db.update(schema.orders).set({ status: "CONFIRMED", paidCents: 13000, totalCents: 13000 }).where(eq(schema.orders.id, id));
    at(new Date(sunset.getTime() - 15 * 60_000));
    const xml = await call("CApay1", from, "pay-approved", {}, `o=${id}`);
    expect(said(xml)).toContain("Your payment was approved");
    expect(said(xml)).not.toContain(P1);
  });

  it("deep check Dec 2 item 2: paid a moment after the closing line read the cart: stays Confirmed, the paid line, no closing line", async () => {
    const from = newFrom();
    const id = await cartCall("CApay2", from);
    at(new Date(sunset.getTime() - 15 * 60_000));
    // the payment comes in between the closing line's read of the cart and its update (the link webhook)
    const real = db.selectDistinct.bind(db);
    const spy = vi.spyOn(db, "selectDistinct").mockImplementationOnce(((...a: unknown[]) => {
      void db.update(schema.orders).set({ status: "CONFIRMED", paidCents: 12000, totalCents: 12000 }).where(eq(schema.orders.id, id)).then(() => undefined);
      return (real as (...x: unknown[]) => unknown)(...a);
    }) as never);
    const xml = await call("CApay2", from, "cart");
    spy.mockRestore();
    const o = await order(id);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", 12000]);
    expect(said(xml)).not.toContain(P1);
  });

  it("declined: the closing line (no retry line, no extra minutes)", async () => {
    const from = newFrom();
    const id = await cartCall("CApay2", from);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT", totalCents: 13000, holdExpiresAt: new Date(sunset.getTime() + 5 * 60_000) }).where(eq(schema.orders.id, id));
    at(new Date(sunset.getTime() - 15 * 60_000));
    const xml = await call("CApay2", from, "phonepay-retry", {}, `o=${id}&n=1`);
    expect(said(xml)).toContain(P1);
    expect(said(xml)).not.toContain("did not go through");
    const o = await order(id);
    expect([o.status, o.holdExpiresAt?.getTime()]).toEqual(["HOLD", END.getTime()]);
  });
});

describe("5. key 1: the existing payment-link steps, the order stays held", () => {
  it("a checked-out order: box 141 (text or email); by email the link goes out and the order stays held to the end time, opening after Shabbes", async () => {
    const from = newFrom();
    const id = await cartCall("CAk1", from);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT", totalCents: 13000, subtotalCents: 12000, holdExpiresAt: new Date(sunset.getTime() + 5 * 60_000) }).where(eq(schema.orders.id, id));
    at(new Date(sunset.getTime() - 15 * 60_000));
    expect(said(await call("CAk1", from, "paylink-choice", { Digits: "1" }, `o=${id}`))).toContain(P1);
    // the closing line put the day back to HOLD (as a cart); key 1 prices it again (checkout) and goes to the link steps
    await db.update(schema.callSessions).set({ data: { dayOrderIds: [id], closingLine: { reason: "Shabbes", until: END.toISOString(), ids: [id] }, name: "Sara Klein", address: "12 Forest Rd, Monroe, NY 10950", town: "Monroe", phone: from, termsAccepted: true, smsConsent: "no" } }).where(eq(schema.callSessions.callSid, "CAk1"));
    const k1 = await call("CAk1", from, "closing-key", { Digits: "1" }, "r=0");
    expect(redirect(k1)).toBe("finalize");
    const fin = await call("CAk1", from, "finalize");
    expect(redirect(fin)).toBe(`paylink?o=${id}`); // never a card payment
    expect((await order(id)).holdExpiresAt?.getTime()).toBe(END.getTime());
    expect(said(await call("CAk1", from, "paylink", {}, `o=${id}`))).toContain("press 1");
    expect(redirect(await call("CAk1", from, "paylink-choice", { Digits: "2" }, `o=${id}`))).toBe(`catalog-email?p=pay&o=${id}`);
    const s = (await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, "CAk1")))[0];
    await db.update(schema.callSessions).set({ data: { ...s.data, catLocal: "sara.klein", catDomain: "gmail.com", emailFor: "pay", payOrder: id } }).where(eq(schema.callSessions.callSid, "CAk1"));
    h.emails = [];
    const sent = await call("CAk1", from, "catalog-final-choice", { Digits: "1" });
    expect(h.emails.some((e) => e.to === "sara.klein@gmail.com")).toBe(true);
    expect(redirect(sent)).toBe("promo-consent");
    const o = await order(id);
    expect([o.status, o.holdExpiresAt?.getTime()]).toEqual(["PENDING_PAYMENT", END.getTime()]);
    const rec = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "pay.link_refused_shabbes"), eq(schema.auditLog.entityId, String(id))));
    expect((rec[0]?.after as { until?: string })?.until).toBe(END.toISOString());
  });

  it("key 1 never adds an item past the cut-off", async () => {
    const from = newFrom();
    await cartCall("CAk1b", from);
    at(new Date(sunset.getTime() - 15 * 60_000));
    await call("CAk1b", from, "cart");
    await call("CAk1b", from, "closing-key", { Digits: "1" }, "r=0");
    const add = await call("CAk1b", from, "add", {}, `p=${pid}&d=2027-03-02`);
    expect(said(add)).toContain(P1);
  });
});

describe("8. the call-back line after Shabbes", () => {
  async function heldOver(sid: string, from: string) {
    const id = await cartCall(sid, from, { name: "Leah Weiss", address: "12 Forest Rd, Monroe, NY 10950", town: "Monroe", phone: from, termsAccepted: true, smsConsent: "no" });
    at(new Date(sunset.getTime() - 15 * 60_000));
    await call(sid, from, "cart");
    await handleCallStatus(sid, "completed");
    return id;
  }

  it("the same number after Shabbes: the call-back line first; no key: the normal start and main menu, the order still held", async () => {
    const from = newFrom();
    const id = await heldOver("CAcb1", from);
    at(new Date(END.getTime() - 100 * 60_000)); // Mutze Shabbes, the phone open again
    expect(redirect(await call("CAcb1b", from, "incoming"))).toBe("callback");
    const line = await call("CAcb1b", from, "callback");
    expect(said(line)).toBe("Welcome back. We kept your order from before Shabbes reserved, and it is still waiting for you. To finish your order and pay, please press 1.");
    expect(redirect(line)).toBe("incoming?cb=1");
    const start = await call("CAcb1b", from, "incoming", {}, "cb=1");
    expect(redirect(start)).toBe("menu?first=1");
    expect((await order(id)).status).toBe("HOLD");
    expect((await order(id)).holdExpiresAt?.getTime()).toBe(END.getTime());
  });

  it("press 1: straight to that order's payment step (the total read back); its own held item never counts as taken", async () => {
    const from = newFrom();
    const id = await heldOver("CAcb2", from);
    // the last one left is this caller's own: every other test's cart is let go, and the stock is just this one
    await db.update(schema.orders).set({ status: "CANCELLED" }).where(and(ne(schema.orders.id, id), inArray(schema.orders.status, ["HOLD", "PENDING_PAYMENT"])));
    await db.update(schema.products).set({ quantity: 1 }).where(eq(schema.products.id, pid));
    try {
      at(new Date(END.getTime() - 100 * 60_000));
      expect(redirect(await call("CAcb2b", from, "callback-choice", { Digits: "1" }))).toBe("finalize");
      const fin = await call("CAcb2b", from, "finalize");
      expect(redirect(fin)).not.toMatch(/^booked/);
      expect(said(fin)).toMatch(/total/i);
      expect((await order(id)).status).toBe("PENDING_PAYMENT");
      expect((await order(id)).holdExpiresAt!.getTime()).toBeGreaterThanOrEqual(END.getTime());
    } finally {
      await db.update(schema.products).set({ quantity: 40 }).where(eq(schema.products.id, pid));
    }
  });

  it("new plan WF p.5: identity check off (today), or on but its words not approved: press 1 goes straight on", async () => {
    const from = newFrom();
    await heldOver("CAcv1", from);
    at(new Date(END.getTime() - 100 * 60_000));
    expect(redirect(await call("CAcv1b", from, "callback-choice", { Digits: "1" }))).toBe("finalize");
    await saveSetting("callbackVerify" as never, "order" as never);
    try {
      const from2 = newFrom();
      await heldOver("CAcv2", from2);
      at(new Date(END.getTime() - 100 * 60_000));
      expect(redirect(await call("CAcv2b", from2, "callback-choice", { Digits: "1" }))).toBe("finalize"); // draft words: as today
    } finally {
      await saveSetting("callbackVerify" as never, "none" as never);
    }
  });

  it("new plan WF p.5: identity check by order number or house number (approved words): a match goes on, no match goes to customer service", async () => {
    h.ov = { callback_verify_order: { approvedAt: new Date().toISOString() }, callback_verify_house: { approvedAt: new Date().toISOString() }, callback_verify_fail: { approvedAt: new Date().toISOString() } };
    try {
      await saveSetting("callbackVerify" as never, "order" as never);
      const from = newFrom();
      const id = await heldOver("CAcv3", from);
      at(new Date(END.getTime() - 100 * 60_000));
      expect(redirect(await call("CAcv3b", from, "callback-choice", { Digits: "1" }))).toBe("callback-verify");
      const ask = await call("CAcv3b", from, "callback-verify");
      expect(said(ask)).toBe(PROMPTS.callback_verify_order.text);
      const bad = await call("CAcv3b", from, "callback-verify-check", { Digits: "0000" });
      expect(said(bad)).toBe(PROMPTS.callback_verify_fail.text);
      expect(redirect(bad)).toBe("ring?k=4");
      expect((await order(id)).status).toBe("HOLD"); // still held for staff
      const last4 = String(1000 + id).slice(-4);
      expect(redirect(await call("CAcv3b", from, "callback-verify-check", { Digits: last4 }))).toBe("finalize");

      await saveSetting("callbackVerify" as never, "house" as never);
      const from2 = newFrom();
      await heldOver("CAcv4", from2);
      at(new Date(END.getTime() - 100 * 60_000));
      expect(said(await call("CAcv4b", from2, "callback-verify"))).toBe(PROMPTS.callback_verify_house.text);
      expect(redirect(await call("CAcv4b", from2, "callback-verify-check", { Digits: "13" }))).toBe("ring?k=4");
      expect(redirect(await call("CAcv4b", from2, "callback-verify-check", { Digits: "12" }))).toBe("finalize");
    } finally {
      h.ov = {};
      await saveSetting("callbackVerify" as never, "none" as never);
    }
  });

  it("new plan WF p.5: the check's lines are drafts and the setting is in Admin, off by default", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).callbackVerify).toBe("none");
    for (const k of ["callback_verify_order", "callback_verify_house", "callback_verify_fail"] as const) expect((PROMPTS[k] as { pending?: boolean }).pending).toBe(true);
    for (const k of ["callback_verify_order", "callback_verify_house", "callback_verify_fail"] as const) expect(PROMPTS[k].text).not.toMatch(/\b\w+'(s|t|re|ll|ve|d)\b/);
  });

  it("another number, or after the end time: no call-back line", async () => {
    const from = newFrom();
    const id = await heldOver("CAcb3", from);
    at(new Date(END.getTime() - 100 * 60_000));
    expect(redirect(await call("CAcb3b", newFrom(), "incoming"))).not.toBe("callback");
    expect(redirect(await call("CAcb3c", from, "incoming"))).toBe("callback");
    // the end time passed (holds run on the real clock): the order is no longer held, so no call-back line
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    expect(redirect(await call("CAcb3d", from, "incoming"))).not.toBe("callback");
  });
});

describe("Yom Tov and back-to-back days", () => {
  it("weekday Yom Tov (last days of Pesach 2027, ends Thursday night): the Yom Tov words and its own end", async () => {
    const st = (await getSettings()) as never;
    const erev = erevCandleLighting("2027-04-27", st)!;
    const ss = sunsetOn("2027-04-27", st);
    const end = new Date(shabbesEndsAt("2027-04-29", st)!.getTime() + 121 * 60_000); // Thursday, the last day
    const from = newFrom();
    await ensureSession("CAyt", from);
    const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: "2027-05-03", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(erev.getTime() + 60 * 60_000), callSid: "CAyt" });
    if (!r.ok) throw new Error("no hold");
    await db.update(schema.callSessions).set({ orderId: r.orderId, data: { dayOrderIds: [r.orderId] } }).where(eq(schema.callSessions.callSid, "CAyt"));
    at(new Date(ss.getTime() - 15 * 60_000));
    const xml = await call("CAyt", from, "cart");
    expect(said(xml)).toBe(`${yt(P1)} Thursday, April twenty-ninth at ${clock(end)}. ${yt(P3)} ${clock(end)}. ${P4} A good Yom Tov!`);
    expect((await order(r.orderId)).holdExpiresAt?.getTime()).toBe(end.getTime());
    // the call-back line after Yom Tov
    at(new Date(end.getTime() - 100 * 60_000));
    expect(said(await call("CAyt2", from, "callback"))).toBe("Welcome back. We kept your order from before Yom Tov reserved, and it is still waiting for you. To finish your order and pay, please press 1.");
  });

  it("back to back (Shabbes, then Shavuos Sunday and Monday, May 2029): the end of the last day", async () => {
    const st = (await getSettings()) as never;
    const ss = sunsetOn("2029-05-18", st);
    const last = shabbesEndsAt("2029-05-21", st)!; // Shavuos second day, Monday
    const end = new Date(last.getTime() + 121 * 60_000);
    const from = newFrom();
    await ensureSession("CAb2b", from);
    const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: "2029-06-04", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(ss.getTime() + 60 * 60_000), callSid: "CAb2b" });
    if (!r.ok) throw new Error("no hold");
    await db.update(schema.callSessions).set({ orderId: r.orderId, data: { dayOrderIds: [r.orderId] } }).where(eq(schema.callSessions.callSid, "CAb2b"));
    at(new Date(ss.getTime() - 15 * 60_000));
    const xml = await call("CAb2b", from, "cart");
    expect(said(xml)).toContain(`Monday, May twenty-first at ${clock(end)}`);
    expect((await order(r.orderId)).holdExpiresAt?.getTime()).toBe(end.getTime());
  });

  it("7. the zman is an Admin choice: tzeis moves the end time to nightfall + 2 hours 1 minute", async () => {
    await saveSetting("closingLinkZman", "tzeis");
    try {
      const st = (await getSettings()) as never;
      const end = new Date(shabbesEndsAt("2027-01-16", { ...(st as object), reopenAfter: "tzeis" } as never)!.getTime() + 121 * 60_000);
      expect(end.getTime()).toBeLessThan(END.getTime());
      const from = newFrom();
      const id = await cartCall("CAtz", from);
      at(new Date(sunset.getTime() - 15 * 60_000));
      expect(said(await call("CAtz", from, "cart"))).toContain(`at ${clock(end)}.`);
      expect((await order(id)).holdExpiresAt?.getTime()).toBe(end.getTime());
    } finally {
      await saveSetting("closingLinkZman", "rabbeinu_tam");
    }
  });
});

describe("Admin: every slot, time and number", () => {
  it("the slots Hark uploads to, with exactly the approved words", () => {
    const slot = new Map(allSlots().map((s) => [s.key, s.text]));
    expect(slot.get("closing_p1")).toBe(P1);
    expect(slot.get("closing_p2_at")).toBe("at");
    expect(slot.get("closing_p3")).toBe(P3);
    expect(slot.get("closing_p4")).toBe(P4);
    expect(slot.get("closing_p5")).toBe("A good Shabbes!");
    expect(slot.get("yt_closing_p1")).toBe(yt(P1));
    expect(slot.get("yt_closing_p2_at")).toBe("at");
    expect(slot.get("yt_closing_p3")).toBe(yt(P3));
    expect(slot.get("yt_closing_p4")).toBe(P4);
    expect(slot.get("yt_closing_p5")).toBe("A good Yom Tov!");
    expect(slot.get("callback_shabbes")).toBe(PROMPTS.callback_shabbes.text);
    expect(slot.get("callback_yomtov")).toBe(PROMPTS.callback_yomtov.text);
    for (const k of ["closing_line#1", "closing_line#2", "closing_line#3", "closing_line#4"]) expect(slot.has(k)).toBe(false); // listed once, under Hark's names
    for (const k of ["closing_line", "yt_closing_line", "closing_p1", "callback_shabbes"] as const) expect((PROMPTS[k] as { pending?: boolean }).pending).toBeFalsy();
  });

  it("the minutes, the zman and the 2-second wait are Admin settings", async () => {
    const { configDef } = await import("@/lib/config-registry");
    expect(configDef("phoneClosingMinutes")).toMatchObject({ mode: "edit", type: "int" });
    expect(configDef("closingLinkZman")).toMatchObject({ mode: "edit", type: "choice", choices: ["rabbeinu_tam", "tzeis", "phone_reopen"] });
    expect(configDef("closingLinkOpenAfterMinutes")).toMatchObject({ mode: "edit", type: "int" });
    const st = (await getSettings()) as Record<string, unknown>;
    expect([st.phoneClosingMinutes, st.closingLinkZman, st.closingLinkOpenAfterMinutes]).toEqual(["16", "rabbeinu_tam", "1"]);
    const { PHONE_TIMERS } = await import("@/lib/ivr/timers");
    expect(PHONE_TIMERS.find((t) => t.key === "timerClosingPause")?.default).toBe(2);
    expect(await checkBookable(pid, 1, "2030-01-01")).toBeGreaterThan(0);
  });
});

describe("item 10: the next working day closing line (draft, waiting for Abraham)", () => {
  // runs once Main's payment link reopen rule (fcf9816f, payLinkReopenRule) is merged in
  it.runIf("payLinkReopenRule" in (SETTING_DEFAULTS as object))("rule on: today's line until the new one is approved; then the new words, never \"right after Shabbes\"", async () => {
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    await saveSetting("payLinkReopenRule" as never, "next_working_day" as never);
    try {
      const from = newFrom();
      await cartCall("CAnwd1", from);
      at(new Date(sunset.getTime() - 15 * 60_000));
      expect(said(await call("CAnwd1", from, "cart"))).toContain(P3);
      h.ov = { closing_line_nwd: { text: PROMPTS.closing_line_nwd.text, approvedAt: new Date() } };
      const from2 = newFrom();
      await cartCall("CAnwd2", from2);
      const x = said(await call("CAnwd2", from2, "cart"));
      expect(x).toContain("The link will open when our office opens");
      expect(x).not.toContain("right after Shabbes");
    } finally {
      h.ov = {};
      await saveSetting("payLinkReopenRule" as never, "q21" as never);
    }
  });
});
