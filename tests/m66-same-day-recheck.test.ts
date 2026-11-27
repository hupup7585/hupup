import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check 06:00 M66 (Abraham y, Nov 27, 2026, 10:10 AM ET): past the same-day cut-off later in the call (add, keep
   shopping, checkout, payment): "Sorry, it is too late to book for today. Please choose another day.", only today's
   items come out, the rest of the cart stays, back to the date step. In-memory database; the call session faked. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAm66", fromNumber: "+18455550666", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }, cur?: Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
    if (cur && cur !== h.session) Object.assign(cur, h.session);
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { addDays, todayISO } from "@/lib/dates";
import { localISO } from "@/lib/jewish-calendar";
import { reserveItem } from "@/lib/orders";

const PINNED = process.env.HUP_CALENDAR_NOW;
afterAll(() => void (process.env.HUP_CALENDAR_NOW = PINNED));
const LINE = "Sorry, it is too late to book for today. Please choose another day.";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAm66", ...body }, callSid: "CAm66", from: "+18455550666" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const status = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].status;

// A Monday (no Shabbes or Yom Tov involved): 3:45 PM is past the 3:30 PM cut-off, 10:00 AM is before it
const LATE = "2027-01-11T20:45:00.000Z";
const EARLY = "2027-01-11T15:00:00.000Z";
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date(LATE));
const today = todayISO();
const tomorrow = addDays(today, 1);
let pid = 0;
const sameDay = (iso: string) => localISO(new Date(iso)) === today;
afterAll(() => void vi.useRealTimers());

async function cart(days: string[]) {
  const ids: number[] = [];
  for (const d of days) {
    const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: d, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 10 * 60_000), callSid: "CAm66" });
    if (!r.ok) throw new Error("no hold");
    ids.push(r.orderId);
  }
  h.session.orderId = ids[0];
  h.session.data = { dayOrderIds: ids };
  return ids;
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle Bouncer", priceCents: 12000, quantity: 20, active: true }).returning())[0].id;
});
beforeEach(() => {
  h.session.orderId = null;
  h.session.data = {};
});

describe("M66: same-day cut-off later in the call", () => {
  it("checkout (finalize) past the cut-off: the line, today's day out, the other day kept, back to the date step", async () => {
    if (!sameDay(LATE)) return;
    const [t, n] = await cart([today, tomorrow]);
    process.env.HUP_CALENDAR_NOW = LATE;
    const xml = await call("finalize");
    expect(said(xml)).toContain(LINE);
    expect(redirect(xml)).toBe("date?a=1");
    expect([await status(t), await status(n)]).toEqual(["CANCELLED", "HOLD"]);
    expect(h.session.data.dayOrderIds).toEqual([n]);
    expect(h.session.orderId).toBe(n);
    process.env.HUP_CALENDAR_NOW = PINNED;
  });
  it("only today in the cart: the cart is empty after, back to the date step (star then goes to the bookings menu)", async () => {
    if (!sameDay(LATE)) return;
    const [t] = await cart([today]);
    process.env.HUP_CALENDAR_NOW = LATE;
    const xml = await call("finalize");
    expect(said(xml)).toContain(LINE);
    expect(redirect(xml)).toBe("date");
    expect(await status(t)).toBe("CANCELLED");
    process.env.HUP_CALENDAR_NOW = PINNED;
  });
  it("adding an item for today past the cut-off: nothing held, the line, back to the date step for that item", async () => {
    if (!sameDay(LATE)) return;
    process.env.HUP_CALENDAR_NOW = LATE;
    const xml = await call("add", {}, `p=${pid}&d=${today}`);
    expect(said(xml)).toContain(LINE);
    expect(redirect(xml)).toBe(`date?p=${pid}`);
    expect(await db.select().from(schema.orders).where(eq(schema.orders.eventDate, today)).then((r) => r.filter((o) => o.status === "HOLD"))).toHaveLength(0);
    process.env.HUP_CALENDAR_NOW = PINNED;
  });
  it("adding for another day past the cut-off works as usual", async () => {
    if (!sameDay(LATE)) return;
    process.env.HUP_CALENDAR_NOW = LATE;
    const xml = await call("add", {}, `p=${pid}&d=${tomorrow}`);
    expect(said(xml)).not.toContain(LINE);
    process.env.HUP_CALENDAR_NOW = PINNED;
  });
  it("keep shopping (categories) and every payment step with today in the cart: the line and back to the date step", async () => {
    if (!sameDay(LATE)) return;
    for (const step of ["cats", "paylink-choice", "phonepay-go", "pay-keypad"]) {
      const [t, n] = await cart([today, tomorrow]);
      process.env.HUP_CALENDAR_NOW = LATE;
      const xml = await call(step, { Digits: "1" });
      expect(said(xml), step).toContain(LINE);
      expect(redirect(xml), step).toBe("date?a=1");
      expect([await status(t), await status(n)], step).toEqual(["CANCELLED", "HOLD"]);
      process.env.HUP_CALENDAR_NOW = PINNED;
    }
  });
  it("a day already paid is never taken out", async () => {
    if (!sameDay(LATE)) return;
    const [t] = await cart([today]);
    await db.update(schema.orders).set({ paidCents: 5000 }).where(eq(schema.orders.id, t));
    process.env.HUP_CALENDAR_NOW = LATE;
    const xml = await call("cats");
    expect(said(xml)).not.toContain(LINE);
    expect(await status(t)).toBe("HOLD");
    process.env.HUP_CALENDAR_NOW = PINNED;
  });
  it("before the cut-off: nothing changes", async () => {
    if (!sameDay(EARLY)) return;
    const ids = await cart([today, tomorrow]);
    process.env.HUP_CALENDAR_NOW = EARLY;
    vi.setSystemTime(new Date(EARLY));
    const xml = await call("cats");
    expect(said(xml)).not.toContain(LINE);
    expect((await db.select().from(schema.orders).where(inArray(schema.orders.id, ids))).map((o) => o.status)).toEqual(["HOLD", "HOLD"]);
    process.env.HUP_CALENDAR_NOW = PINNED;
  });
});
