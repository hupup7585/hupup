import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* Card payment not confirmed (Abraham, Sun Nov 29, 2026, 12:01-12:02 AM ET), slot "Card payment not confirmed"
   (card_not_confirmed). It plays when Sola PhonePay does not pick up, or when Sola takes the card but gives neither
   approved nor declined: then Sola is looked at once more with hold music first (approved = paid, declined = the usual
   declined path, no answer or no record = this line). The items stay held, staff get an alert (held over Shabbes and
   Yom Tov) with the caller's number, the cart, the total and "card payment not confirmed"; key 1 texts the secure
   payment link (which checks Sola first, so nobody pays twice); no key in 5 seconds ends the call. Every path is a
   simulated call. */
const h = vi.hoisted(() => ({ sms: [] as { to: string; body: string; event?: string }[], emails: [] as { subject: string; text: string }[], real: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test" }), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => {
  const real = await orig<typeof import("@/lib/notify")>();
  return {
    ...real,
    sendSms: async (to: string, body: string, opts: { event?: string } = {}) => {
      h.sms.push({ to, body, event: opts.event });
      return h.real ? real.sendSms(to, body, opts as never) : { sent: true };
    },
    sendEmail: async (_to: string, subject: string, text: string) => (h.emails.push({ subject, text }), { sent: true }),
  };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { caller, eastern, pendingOrder, redirect } from "./helpers/payment-check2-common";

const LINE = "We apologize, but we are unable to process your payment at this time. Your items have been reserved for you. A customer service representative will contact you shortly to complete your order. To receive a secure payment link by text message instead, please press 1 now. We are sorry for the inconvenience, and we are working to make sure this does not happen again. Thank you for your understanding, and thank you for calling Hup Up Attractions.";
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const FROM = "+18455550177";

/** Sola's report: "down" (every look fails), or these approved rows (none = declined). */
let sola: "down" | Record<string, string>[] = "down";
const fetcher = (async (_u: string, init: { body: string }) => {
  if (sola === "down") throw new Error("Sola down");
  const cmd = JSON.parse(init.body).xCommand;
  if (cmd === "cc:void" || cmd === "cc:voidrefund") return new Response(JSON.stringify({ xResult: "A" }));
  return new Response(JSON.stringify({ xResult: "S", xReportData: cmd === "Report:Declined" ? [] : sola }));
}) as unknown as typeof fetch;

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
  process.env.ADMIN_PHONE = "+18457777585";
  process.env.ADMIN_EMAIL = "owner@example.test";
  globalThis.fetch = fetcher;
});
afterEach(() => {
  h.sms = [];
  h.emails = [];
  h.real = false;
  vi.useRealTimers();
});

let n = 0;
async function cardTry(sid: string, opts: { solaSeen?: string } = {}) {
  n++;
  const o = await pendingOrder(`2027-05-${String(n + 2).padStart(2, "0")}`, sid);
  const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, startedAt: new Date(Date.now() - 90_000), tryNumber: 1, callerPhone: FROM, solaSeen: opts.solaSeen ?? null }).returning();
  return { o, a: a.id, call: caller(sid, FROM) };
}
const order = async (o: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, o)))[0];

/** The caller hears the line: it waits 5 seconds for key 1 (Admin timer), then the call ends; staff are alerted. */
function expectLine(xml: string, o: number) {
  expect(said(xml)).toBe(LINE);
  expect(xml).toMatch(new RegExp(`<Gather [^>]*action="[^"]*pay-unconfirmed-key\\?o=${o}"[^>]*`));
  expect(xml.match(/<Gather [^>]*timeout="(\d+)"/)?.[1]).toBe("5");
  expect(xml).toMatch(/<\/Gather><Hangup\/>/); // no key: the call ends, no loop
}

/** Abraham, Dec 1, 2026, 12:17 PM ET: a card that did not go through comes back to the payment line (press 1). */
function expectRetry(xml: string, o: number, q = "n=1") {
  expect(redirect(xml)).toBe(`phonepay-retry?o=${o}&${q}`);
  expect(xml).not.toContain("<Hangup");
}

describe("card payment not confirmed: every path is a simulated call", () => {
  it("Sola PhonePay does not pick up (line and backup): not a try, back to the retry line (Abraham, Dec 1); the not-confirmed line (items held, staff alerted) only once the line could not be reached as many times as tries", async () => {
    const { o, a, call } = await cardTry("CAcnc1");
    const first = redirect(await call("phonepay-done", { DialCallStatus: "no-answer" }, `o=${o}&a=${a}&b=1`));
    expect(first).toBe(`phonepay-retry?o=${o}&n=0&nc=1`);
    expect(h.sms).toHaveLength(0);
    // the not-confirmed line itself (reached after the payment line could not be reached 6 times), as before
    const next = `pay-unconfirmed?o=${o}&a=${a}&nr=1`;
    const before = (await order(o)).holdExpiresAt!.getTime();
    const xml = await call("pay-unconfirmed", {}, next.split("?")[1]);
    expectLine(xml, o);
    const after = await order(o);
    expect(after.status).toBe("PENDING_PAYMENT"); // still reserved
    expect(after.holdExpiresAt!.getTime()).toBeGreaterThanOrEqual(before);
    expect(after.paidCents).toBe(0);
    expect(after.paymentResult).not.toBe("declined");
    expect(h.sms).toHaveLength(1);
    expect(h.sms[0]).toMatchObject({ to: "+18457777585", event: "owner_alert" });
    expect(h.sms[0].body).toMatch(/^Card payment not confirmed, order #\d+: caller \(845\) 555-0177, 1 Soft Hop \(2027-05-\d\d\), total \$150\.00\./);
    expect(h.emails.some((e) => e.subject.includes("card payment not confirmed") && e.text.includes("Check Sola for this amount"))).toBe(true);
  });

  it("Q-P4b (parked for Abraham, Off = today): with the Admin switch on, no key after the not-confirmed line plays the P4 pieces, then the call ends", async () => {
    const { saveSetting } = await import("@/lib/settings");
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    expect(SETTING_DEFAULTS.unconfirmedTryAgainEnding).toBe(false);
    const { o, a, call } = await cardTry("CAcnc9");
    await saveSetting("unconfirmedTryAgainEnding" as never, true as never);
    try {
      const xml = await call("pay-unconfirmed", {}, `o=${o}&a=${a}&nr=1`);
      expect(xml).toMatch(new RegExp(`<Gather [^>]*action="[^"]*pay-unconfirmed-key\\?o=${o}"`));
      const after = xml.split("</Gather>")[1];
      expect(said(after)).toBe("Please try again later. Thank you for calling Hup Up Attractions Bye for now!");
      expect(after).toContain("<Hangup/>");
      expect((await order(o)).paidCents).toBe(0);
    } finally {
      await saveSetting("unconfirmedTryAgainEnding" as never, false as never);
    }
  });

  it("Sola gives no clear answer, then approved on the second look (hold music meanwhile): paid, the approved lines, no alert", async () => {
    const { o, a, call } = await cardTry("CAcnc2");
    sola = "down";
    const next = redirect(await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${a}`));
    expect(next).toBe(`pay-unconfirmed?o=${o}&a=${a}&n=1`);
    const music = await call("pay-unconfirmed", {}, next!.split("?")[1]);
    expect(said(music)).toBe(""); // nothing said while Sola is looked at again
    expect(music).toMatch(/<Play>|<Pause length="\d+"\/>/);
    expect(redirect(music)).toBe(`pay-unconfirmed?o=${o}&a=${a}&n=1&c=1`);
    sola = [{ xRefNum: "LATE1", xAmount: "150.00", xEnteredDate: eastern(new Date(Date.now() - 60_000)), xInvoice: "8455550177" }];
    const look = await call("pay-unconfirmed", {}, `o=${o}&a=${a}&n=1&c=1`);
    expect(redirect(look)).toBe(`pay-approved?o=${o}`);
    expect((await order(o)).paidCents).toBe(15000);
    expect(h.sms.filter((m) => m.body.startsWith("Card payment not confirmed"))).toHaveLength(0);
  });

  it("no clear answer, then declined on the second look: the usual declined / try again path, no alert", async () => {
    const { o, a, call } = await cardTry("CAcnc3");
    sola = "down";
    expect(redirect(await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${a}`))).toBe(`pay-unconfirmed?o=${o}&a=${a}&n=1`);
    sola = [];
    const look = await call("pay-unconfirmed", {}, `o=${o}&a=${a}&n=1&c=1`);
    expect(redirect(look)).toBe(`phonepay-retry?o=${o}&n=1`);
    const retry = await call("phonepay-retry", {}, `o=${o}&n=1`);
    expect(said(retry)).toContain("We are sorry, your card did not go through.");
    expect(h.sms).toHaveLength(0);
  });

  it("no clear answer, and still nothing on the second look: back to the retry line (Abraham, Dec 1); the try keeps its result for the later checks", async () => {
    const { o, a, call } = await cardTry("CAcnc4");
    sola = "down";
    expect(redirect(await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${a}`))).toBe(`pay-unconfirmed?o=${o}&a=${a}&n=1`);
    const xml = await call("pay-unconfirmed", {}, `o=${o}&a=${a}&n=1&c=1`);
    expectRetry(xml, o, "n=1&u=1");
    const [t] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a));
    expect(t.result).toBe("check_failed");
    expect(t.note).toMatch(/Card payment not confirmed/);
    expect(h.sms).toHaveLength(0); // the caller is still trying: no staff alert yet
    // Deep check Nov 30 15:00 C13: the second look does not send the same "could not be checked" email again
    const subjects = h.emails.map((e) => e.subject);
    expect(new Set(subjects).size).toBe(subjects.length);
  });

  it("the silence check (no Sola voice, no record): Sola looked at again, nothing: a failed try, back to the retry line (Abraham, Dec 1)", async () => {
    const { o, a, call } = await cardTry("CAcnc5", { solaSeen: "silence" });
    sola = [];
    expect(redirect(await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${a}`))).toBe(`pay-unconfirmed?o=${o}&a=${a}&n=1`);
    const xml = await call("pay-unconfirmed", {}, `o=${o}&a=${a}&n=1&c=1`);
    expectRetry(xml, o);
  });

  it("press 1: the secure payment link by text (the usual link steps); another key: the line again with no second alert; no key: the call ends", async () => {
    const { o, call } = await cardTry("CAcnc6");
    expect(redirect(await call("pay-unconfirmed-key", { Digits: "1" }, `o=${o}`))).toBe(`tx-which?p=pay&o=${o}`);
    const which = await call("tx-which", {}, `p=pay&o=${o}`);
    expect(which).toMatch(/<Gather /); // the usual "this number or another" step for the payment link
    const wrong = await call("pay-unconfirmed-key", { Digits: "7" }, `o=${o}`);
    expect(redirect(wrong)).toBe(`pay-unconfirmed?o=${o}&nr=1&k=1`);
    expectLine(await call("pay-unconfirmed", {}, `o=${o}&nr=1&k=1`), o);
    expect(h.sms).toHaveLength(0); // k=1: no second alert
    const none = await call("pay-unconfirmed-key", {}, `o=${o}`);
    expect(none).toBe('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
  });

  it("the payment link after a late Sola approval: the link checks Sola first, counts the charge and takes nothing (no double charge)", async () => {
    const { o, a, call } = await cardTry("CAcnc7");
    sola = "down";
    await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${a}`);
    await call("pay-unconfirmed", {}, `o=${o}&a=${a}&n=1&c=1`);
    expect((await order(o)).paidCents).toBe(0);
    // the charge shows up in Sola later; the caller opens the texted link and presses pay
    sola = [{ xRefNum: "LATE7", xAmount: "150.00", xEnteredDate: eastern(new Date(Date.now() - 80_000)), xInvoice: "8455550177" }];
    process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
    const { payToken } = await import("@/lib/rental-terms");
    const { agreeAndPayAction } = await import("@/app/pay/[orderId]/actions");
    const r = await agreeAndPayAction(o, payToken(o), true).catch((e: { url?: string }) => ({ redirected: e.url }));
    expect(r).toEqual({ error: "This order is not waiting for payment. Please call us." }); // the existing wording: never sent to Sola
    const after = await order(o);
    expect(after.paidCents).toBe(15000);
    expect(after.status).not.toBe("PENDING_PAYMENT");
  });

  it("deep check Nov 29 T1: the LIVE pay page (Terms still a draft, straight to Sola) checks Sola first too: a late approval counts and the customer is never sent to pay again", async () => {
    const { o, a, call } = await cardTry("CAcnc7b");
    sola = "down";
    await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${a}`);
    await call("pay-unconfirmed", {}, `o=${o}&a=${a}&n=1&c=1`);
    expect((await order(o)).paidCents).toBe(0);
    sola = [{ xRefNum: "LATE7B", xAmount: "150.00", xEnteredDate: eastern(new Date(Date.now() - 80_000)), xInvoice: "8455550177" }];
    process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
    const was = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    try {
      const { payToken } = await import("@/lib/rental-terms");
      const PayPage = (await import("@/app/pay/[orderId]/page")).default;
      const r = await PayPage({ params: Promise.resolve({ orderId: String(1000 + o) }), searchParams: Promise.resolve({ t: payToken(o) }) }).catch((e: { url?: string; message?: string }) => (e.url ? { redirected: e.url } : { error: e.message }));
      expect(r).not.toHaveProperty("error");
      expect(r).not.toHaveProperty("redirected"); // never on to Sola for the same amount again
    } finally {
      if (was === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = was;
    }
    const after = await order(o);
    expect(after.paidCents).toBe(15000);
    expect(after.status).not.toBe("PENDING_PAYMENT");
  });

  it("the payment link when Sola still shows nothing: the link goes on to pay as usual", async () => {
    const { o, a, call } = await cardTry("CAcnc8");
    sola = "down";
    await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${a}`);
    sola = [];
    const { payToken } = await import("@/lib/rental-terms");
    const { agreeAndPayAction } = await import("@/app/pay/[orderId]/actions");
    const r = await agreeAndPayAction(o, payToken(o), true).catch((e: { url?: string }) => ({ redirected: e.url }));
    expect(r).toHaveProperty("redirected"); // on to the Sola payment page
    expect(String((r as { redirected: string }).redirected)).toContain("hupuptest");
  });

  it("over Shabbes the staff text is held (sent right after) and no email goes out", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-16T19:00:00Z")); // Saturday 2:00 PM ET
    h.real = true;
    const { o, a, call } = await cardTry("CAcnc9");
    const xml = await call("pay-unconfirmed", {}, `o=${o}&a=${a}&nr=1`);
    expect(said(xml)).toBe(LINE);
    const rows = await db.select().from(schema.messages).where(eq(schema.messages.toNumber, "+18457777585"));
    const alert = rows.find((m) => m.body.startsWith("Card payment not confirmed"));
    expect(alert?.status).toBe("held");
    expect(alert?.sendAfter).toBeTruthy();
    expect(h.emails).toHaveLength(0);
  });

  it("never a card number: the alert and the log hold only the caller's number, the items and the total", async () => {
    const { o, a, call } = await cardTry("CAcnc10");
    await call("pay-unconfirmed", {}, `o=${o}&a=${a}&nr=1`);
    for (const t of [...h.sms.map((m) => m.body), ...h.emails.map((e) => e.text)]) expect(t).not.toMatch(/\d{13,19}/);
  });

  it("the slot is in Admin as \"Card payment not confirmed\" with Abraham's exact words", async () => {
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    expect((PROMPTS as Record<string, { label: string; text: string }>).card_not_confirmed).toMatchObject({ label: "Card payment not confirmed", text: LINE });
  });
});

describe("deep check Nov 29 (new code review, high): an ended hold is never brought back over someone else's booking", () => {
  it("the hold ran out during the Sola call and the last units were booked meanwhile: no 'reserved' line, the goodbye; the hold stays ended; staff are told", async () => {
    const date = "2027-06-14";
    const sid = "CAunconf-taken";
    const o = await pendingOrder(date, sid);
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, o)); // ended during the call
    const { product } = await import("./helpers/payment-check2-common");
    const pid = await product();
    for (let i = 0; i < 5; i++) {
      const [x] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: date, pickupDate: "2027-06-15", subtotalCents: 15000 }).returning();
      await db.insert(schema.orderItems).values({ orderId: x.id, productId: pid, qty: 1, unitPriceCents: 15000 });
    }
    const xml = await caller(sid, FROM)("pay-unconfirmed", {}, `o=${o}&nr=1`);
    expect(said(xml)).not.toContain("Your items have been reserved");
    expect(redirect(xml)).toBe("goodbye");
    expect((await order(o)).holdExpiresAt!.getTime()).toBeLessThan(Date.now());
    expect(h.sms.some((m) => /booked by someone else/.test(m.body))).toBe(true);
  });
  it("the hold ran out but everything is still free: held again, the usual line", async () => {
    const sid = "CAunconf-free";
    const o = await pendingOrder("2027-06-21", sid);
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, o));
    const xml = await caller(sid, FROM)("pay-unconfirmed", {}, `o=${o}&nr=1`);
    expectLine(xml, o);
    expect((await order(o)).holdExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });
});

describe("deep check S45 re-opened (Dec 1, 2026): the hold is released (3-hourly run) between a card try and the second Sola look", () => {
  async function releasedDuringCall(sid: string, date: string, taken: boolean) {
    const o = await pendingOrder(date, sid);
    const [t] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, startedAt: new Date(Date.now() - 90_000), tryNumber: 1, callerPhone: FROM, solaSeen: "silence" }).returning();
    const a = t.id;
    const call = caller(sid, FROM);
    sola = [];
    expect(redirect(await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${a}`))).toBe(`pay-unconfirmed?o=${o}&a=${a}&n=1`);
    // the hold runs out and the every-3-hours run releases it while Sola is looked at again
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, o));
    const { releaseExpired } = await import("@/lib/orders");
    await releaseExpired();
    const released = await order(o);
    expect(released.status).toBe("CANCELLED");
    expect(released.notes).toMatch(/Expired hold released/);
    if (taken) {
      const { product } = await import("./helpers/payment-check2-common");
      const pid = await product();
      for (let i = 0; i < 5; i++) {
        const [x] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: released.eventDate, pickupDate: released.pickupDate, subtotalCents: 15000 }).returning();
        await db.insert(schema.orderItems).values({ orderId: x.id, productId: pid, qty: 1, unitPriceCents: 15000 });
      }
    }
    return { o, xml: await call("pay-unconfirmed", {}, `o=${o}&a=${a}&n=1&c=1`) };
  }

  it("released and the last units booked by someone else: never 'your items have been reserved', the goodbye; staff told an item was booked meanwhile", async () => {
    const { o, xml } = await releasedDuringCall("CAs45-released-taken", "2027-07-12", true);
    expect(said(xml)).not.toContain("Your items have been reserved");
    expect(redirect(xml)).toBe("goodbye");
    expect((await order(o)).status).toBe("CANCELLED");
    const alert = h.sms.find((m) => m.body.startsWith("Card payment not confirmed"));
    expect(alert?.body).toMatch(/booked by someone else/);
    expect(alert?.body).not.toMatch(/The items are held/);
  });

  it("released but everything is still free: claimed back (Payment pending, held again), back to the retry line", async () => {
    const { o, xml } = await releasedDuringCall("CAs45-released-free", "2027-07-13", false);
    expect(redirect(xml)).toMatch(new RegExp(`^phonepay-retry\\?o=${o}&n=`));
    const after = await order(o);
    expect(after.status).toBe("PENDING_PAYMENT");
    expect(after.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("renewPaymentHold: a released unpaid order is counted as taken unless claimed back; a staff-cancelled order is left alone", async () => {
    const { renewPaymentHold } = await import("@/lib/ivr/flow");
    const o1 = await pendingOrder("2027-07-14", "CAs45-unit-1");
    await db.update(schema.orders).set({ status: "CANCELLED", notes: "Staff cancelled. " }).where(eq(schema.orders.id, o1));
    expect(await renewPaymentHold([o1], 10)).toEqual([]);
    expect((await order(o1)).status).toBe("CANCELLED");
  });
});

describe("S45 gap (Hark's hand-off): held only when truly held again", () => {
  it("a released order whose lines are gone is 'claimed back' without being Payment pending: counted taken, the goodbye, never 'reserved'", async () => {
    const sid = "CAs45-gap-nolines";
    const o = await pendingOrder("2027-07-19", sid);
    await db.delete(schema.orderItems).where(eq(schema.orderItems.orderId, o));
    await db.update(schema.orders).set({ status: "CANCELLED", notes: "Expired hold released. ", holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, o));
    const { renewPaymentHold } = await import("@/lib/ivr/flow");
    expect(await renewPaymentHold([o], 10)).toEqual([o]);
    const xml = await caller(sid, FROM)("pay-unconfirmed", {}, `o=${o}&nr=1`);
    expect(said(xml)).not.toContain("Your items have been reserved");
    expect(redirect(xml)).toBe("goodbye");
  });
  it("the 3-hourly run releases the order between the read and the renewal: counted taken, the hold is not set on a cancelled order", async () => {
    const o = await pendingOrder("2027-07-20", "CAs45-gap-race");
    const { renewPaymentHold } = await import("@/lib/ivr/flow");
    const orig = db.update.bind(db);
    let fired = false;
    const spy = vi.spyOn(db, "update").mockImplementation(((t: typeof schema.orders) => {
      if (t === schema.orders && !fired) {
        fired = true;
        spy.mockRestore();
        // the release lands first (as releaseExpired writes it), then the renewal runs
        return {
          set: (v: never) => ({
            where: (c: never) =>
              orig(schema.orders)
                .set({ status: "CANCELLED", notes: "Expired hold released. " })
                .where(eq(schema.orders.id, o))
                .then(() => orig(schema.orders).set(v).where(c)),
          }),
        };
      }
      return orig(t);
    }) as never);
    try {
      expect(await renewPaymentHold([o], 10)).toEqual([o]);
    } finally {
      spy.mockRestore();
    }
    expect(fired).toBe(true);
    expect((await order(o)).status).toBe("CANCELLED");
  });
});
