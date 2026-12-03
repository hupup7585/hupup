import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Wait for Sola before saying not approved (Abraham, Dec 3, 2026, 3:19 PM ET; switch solaWaitBeforeDeclineOn, Off by
 * default). Simulated calls with a fake Sola (reports only; voids are mocked and counted), the in-memory test database,
 * no text or email leaves. The wait's seconds run on a test clock (the same steps as the real 2-second looks).
 */
const h = vi.hoisted(() => ({ later: [] as (() => Promise<unknown>)[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<unknown>) => void h.later.push(fn) }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { pollWaitingTry, solaWaitSeconds, waitState } from "@/lib/sola-wait";
import { processSolaNotice } from "@/lib/sola-notice";

const PHONE = "+18455550177";
const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

/** The fake Sola: approved charges that appear once the test clock reaches `fromMs`. Voids are counted, never real. */
let virt = 0;
let charges: { ref: string; cents: number; fromMs: number; invoice?: string }[] = [];
let voids: string[] = [];
let reports = 0;
const fetcher = (async (_u: string, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string; xRefNum?: string };
  if (body.xCommand === "cc:void") return (voids.push(String(body.xRefNum)), new Response(JSON.stringify({ xResult: "A" })));
  if (!String(body.xCommand).startsWith("Report:")) throw new Error(`the fake Sola refuses ${body.xCommand}`);
  reports++;
  const rows = charges.filter((c) => virt >= c.fromMs && !voids.includes(c.ref)).map((c) => ({ xRefNum: c.ref, xAmount: (c.cents / 100).toFixed(2), xEnteredDate: eastern(new Date(Date.now() - 10_000)), xInvoice: c.invoice ?? "8455550177", xMaskedCardNumber: "4xxxxxxxxxxx4242" }));
  return new Response(JSON.stringify({ xResult: "S", xReportData: body.xCommand === "Report:Declined" ? [] : rows }));
}) as unknown as typeof fetch;

let pid = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://preview.example";
  process.env.SOLA_API_KEY = "test";
  process.env.ADMIN_EMAIL = "owner@example.test";
  globalThis.fetch = fetcher;
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 15000, quantity: 20, active: true }).returning())[0].id;
});
afterEach(async () => {
  h.later = [];
  charges = [];
  voids = [];
  virt = 0;
  await saveSetting("solaWaitBeforeDeclineOn" as never, false as never);
});

let day = 1;
let cents = 13000;
/** A caller on our line whose card call to Sola just hung up (one open try). */
async function caller() {
  const sid = `CAwait${day}`;
  cents += 1; // each caller's own amount (no two callers' charges look alike)
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: `2027-06-${String(day++).padStart(2, "0")}`, channel: "PHONE", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.orders).set({ totalCents: cents, subtotalCents: cents }).where(eq(schema.orders.id, r.orderId));
  await db.insert(schema.callSessions).values({ callSid: sid, fromNumber: PHONE, orderId: r.orderId, data: {}, status: "in_progress" } as never).catch(() => undefined);
  // the other callers' tries are long over (never "another caller paying the same amount")
  await db.update(schema.phonepayAttempts).set({ startedAt: new Date(Date.now() - 5 * 3600_000), endedAt: new Date(Date.now() - 5 * 3600_000) });
  const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: r.orderId, callSid: sid, tryNumber: 1, amountCents: cents, startedAt: new Date(Date.now() - 60_000), callerPhone: PHONE, bridgedAt: new Date(Date.now() - 50_000) }).returning();
  const call = (action: string, q: string, body: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: PHONE });
  return { sid, o: r.orderId, a: a.id, cents, call };
}
const order = async (o: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, o)))[0];
const attempt = async (a: number) => (await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)))[0];

/** The background look on the test clock: each 2-second sleep moves the clock; returns what it ended with and when. */
async function waitOut(c: Awaited<ReturnType<typeof caller>>, onTick?: () => Promise<void>) {
  const start = Date.now();
  const sent: string[] = [];
  const st = await waitState(c.a);
  const res = await pollWaitingTry(
    { orderId: c.o, attemptId: c.a, callSid: c.sid, n: 1, cents: c.cents, until: start + ((st?.until ?? start + 15_000) - start) },
    {
      fetcher,
      now: () => start + virt,
      sleep: async (ms) => {
        virt += ms;
        await onTick?.();
      },
      redirect: async (_sid, step, p) => void sent.push(`${step}?o=${p.o}&a=${p.a}&n=${p.n}`),
    },
  );
  return { res, at: virt, sent };
}

/** Switch On, nothing in Sola at the first check: the caller is sent to the wait (hold music), nothing said yet. */
async function toWait(c: Awaited<ReturnType<typeof caller>>) {
  expect(redirect(await c.call("phonepay-done", `o=${c.o}&a=${c.a}`, { DialCallStatus: "completed" }))).toBe(`pay-wait?o=${c.o}&a=${c.a}&n=1`);
  const xml = await c.call("pay-wait", `o=${c.o}&a=${c.a}&n=1`);
  expect(xml).not.toContain("<Say"); // no spoken line: the hold music only
  expect(xml).toMatch(/<Play>|<Pause/);
  expect(redirect(xml)).toBe(`pay-wait?o=${c.o}&a=${c.a}&n=1`);
}

describe("the switch", () => {
  it("Off by default (today), Admin Payments; 15 seconds to start (5 to 60)", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(d.solaWaitBeforeDeclineOn).toBe(false);
    expect(d.solaWaitBeforeDeclineSeconds).toBe("15");
    expect(configDef("solaWaitBeforeDeclineOn")).toMatchObject({ mode: "edit", group: "Payments", type: "bool" });
    expect(configDef("solaWaitBeforeDeclineSeconds")).toMatchObject({ mode: "edit", group: "Payments", type: "int", min: 5, max: 60 });
    expect(solaWaitSeconds({})).toBe(15);
    expect(solaWaitSeconds({ solaWaitBeforeDeclineSeconds: "4" })).toBe(15);
    expect(solaWaitSeconds({ solaWaitBeforeDeclineSeconds: "20" })).toBe(20);
  });

  it("Off = today: one check, nothing found = the retry line at once, the try recorded declined, no wait", async () => {
    const c = await caller();
    expect(redirect(await c.call("phonepay-done", `o=${c.o}&a=${c.a}`, { DialCallStatus: "completed" }))).toBe(`phonepay-retry?o=${c.o}&n=1`);
    expect((await attempt(c.a)).result).toBe("declined");
    expect(h.later).toHaveLength(0);
    expect(await waitState(c.a)).toBeNull();
  });
});

describe("On: the approval shows up during the wait (report only): the music stops at once, the approved step", () => {
  for (const secs of [0, 3, 8, 14]) {
    it(`approval at ${secs} seconds`, async () => {
      await saveSetting("solaWaitBeforeDeclineOn" as never, true as never);
      const c = await caller();
      await toWait(c);
      expect((await attempt(c.a)).result).toBeNull(); // nothing written as declined while waiting
      expect((await order(c.o)).paymentResult).not.toBe("declined");
      expect(h.later).toHaveLength(1); // one background look
      expect(h.later.length).toBe(1);
      await c.call("pay-wait", `o=${c.o}&a=${c.a}&n=1`); // the next music piece: no second background look
      expect(h.later).toHaveLength(1);
      charges = [{ ref: `R${secs}`, cents: c.cents, fromMs: secs * 1000 }];
      const w = await waitOut(c);
      expect(w.res).toBe("paid");
      expect(w.at).toBeGreaterThanOrEqual(secs * 1000);
      expect(w.at).toBeLessThan(secs * 1000 + 2_000); // found at the first look after it shows up (looks every 2 s)
      expect(w.at).toBeLessThan(15_000); // never waits out the 15 seconds
      expect(w.sent).toEqual([`pay-wait-done?o=${c.o}&a=${c.a}&n=1`]); // the music is stopped right away
      expect(redirect(await c.call("pay-wait-done", `o=${c.o}&a=${c.a}&n=1`))).toBe(`pay-approved?o=${c.o}`);
      const row = await order(c.o);
      expect(row.paidCents).toBe(c.cents);
      expect(row.solaRefNum).toBe(`R${secs}`);
      // a music piece that ends after that goes to the approved step too (never a second check or charge)
      expect(redirect(await c.call("pay-wait", `o=${c.o}&a=${c.a}&n=1`))).toBe(`pay-approved?o=${c.o}`);
      expect(voids).toEqual([]);
    });
  }
});

describe("On: Sola's own notice for the phone payment (notice only)", () => {
  const notice = (ref: string, amount: number, invoice: string) => ({ xCommand: "cc:sale", xResult: "A", xRefNum: ref, xAmount: (amount / 100).toFixed(2), xInvoice: invoice, xMaskedCardNumber: "4xxxxxxxxxxx1111", xCardType: "Visa" });

  it("the notice arrives at 4 seconds, the report never shows it: paid on that notice, this order and this try", async () => {
    await saveSetting("solaWaitBeforeDeclineOn" as never, true as never);
    const c = await caller();
    await toWait(c);
    let sent = false;
    const w = await waitOut(c, async () => {
      if (virt >= 4_000 && !sent) {
        sent = true;
        expect(await (await processSolaNotice(notice("NOTE1", c.cents, "8455550177"))).text()).toBe("ok (phone payment)");
      }
    });
    expect(w.res).toBe("paid");
    expect(w.at).toBeLessThan(6_000);
    expect(redirect(await c.call("pay-wait-done", `o=${c.o}&a=${c.a}&n=1`))).toBe(`pay-approved?o=${c.o}`);
    expect((await order(c.o)).solaRefNum).toBe("NOTE1");
    expect((await order(c.o)).paidCents).toBe(c.cents);
  });

  it("a notice from another caller's phone (same amount) is not this try's: still waiting, then the retry line", async () => {
    await saveSetting("solaWaitBeforeDeclineOn" as never, true as never);
    const c = await caller();
    await toWait(c);
    await processSolaNotice(notice("OTHER1", c.cents, "8455550999"));
    const w = await waitOut(c);
    expect(w.res).toBe("waited");
    expect((await order(c.o)).paidCents).toBe(0);
  });

  it("switch Off: the notice is only logged, as today (not kept)", async () => {
    await processSolaNotice(notice("OFFNOTE", 9999, "8455550177"));
    const kept = await db.execute(sql`SELECT key FROM app_settings WHERE key = 'sola-phone-notice:OFFNOTE'`);
    expect(kept.rows).toHaveLength(0);
  });
});

describe("On: nothing ever shows", () => {
  it("the whole 15 seconds, then today's retry line; the try recorded declined; never a void", async () => {
    await saveSetting("solaWaitBeforeDeclineOn" as never, true as never);
    const c = await caller();
    await toWait(c);
    const w = await waitOut(c);
    expect(w.res).toBe("waited");
    expect(w.at).toBeGreaterThanOrEqual(12_000);
    expect(w.at).toBeLessThanOrEqual(15_000);
    expect(w.sent).toEqual([`pay-wait-done?o=${c.o}&a=${c.a}&n=1`]);
    expect(redirect(await c.call("pay-wait-done", `o=${c.o}&a=${c.a}&n=1`))).toBe(`phonepay-retry?o=${c.o}&n=1`);
    expect((await attempt(c.a)).result).toBe("declined");
    expect(voids).toEqual([]);
  });

  it("the retry double-charge case: the approval lands after the wait; pressing 1 finds it first: paid once, no new try", async () => {
    await saveSetting("solaWaitBeforeDeclineOn" as never, true as never);
    const c = await caller();
    await toWait(c);
    await waitOut(c);
    expect(redirect(await c.call("pay-wait-done", `o=${c.o}&a=${c.a}&n=1`))).toBe(`phonepay-retry?o=${c.o}&n=1`);
    await db.update(schema.phonepayAttempts).set({ endedAt: new Date(Date.now() - 5_000) }).where(eq(schema.phonepayAttempts.id, c.a));
    charges = [{ ref: "LATEAFTER", cents: c.cents, fromMs: 0 }];
    expect(redirect(await c.call("phonepay-go", `o=${c.o}`))).toBe(`pay-approved?o=${c.o}`);
    expect((await order(c.o)).paidCents).toBe(c.cents);
    expect((await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.callSid, c.sid))).length).toBe(1); // no second card try
  });

  it("the caller's call goes to the wait's end when a music piece ends after the wait is over (no second look started)", async () => {
    await saveSetting("solaWaitBeforeDeclineOn" as never, true as never);
    const c = await caller();
    await toWait(c);
    await db.execute(sql`UPDATE app_settings SET value = jsonb_set(value, '{until}', ${String(Date.now() - 1000)}::jsonb) WHERE key = ${`pay-wait:${c.a}`}`);
    expect(redirect(await c.call("pay-wait", `o=${c.o}&a=${c.a}&n=1`))).toBe(`pay-wait-done?o=${c.o}&a=${c.a}&n=1`);
    expect(h.later).toHaveLength(1);
  });
});

describe("On: a charge of another amount during the wait = today's handling (no new voids)", () => {
  it("handled once by today's wrong-amount rule; the wait's end never handles it again", async () => {
    await saveSetting("solaWaitBeforeDeclineOn" as never, true as never);
    const c = await caller();
    await toWait(c);
    charges = [{ ref: "WRONG1", cents: c.cents + 500, fromMs: 2_000 }];
    const w = await waitOut(c);
    expect(w.res).toBe("wrong_amount");
    const voidsAfterWait = [...voids];
    expect(redirect(await c.call("pay-wait-done", `o=${c.o}&a=${c.a}&n=1`))).toBe(`phonepay-retry?o=${c.o}&n=1`);
    expect(voids).toEqual(voidsAfterWait); // nothing more at the wait's end
    expect(voids.length).toBeLessThanOrEqual(1); // today's rule (this caller's own wrong amount), at most once
    expect((await order(c.o)).paidCents).toBe(0);
  });
});
