import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 17:58 D1: past the same-day cut-off, V2 kept today's day in Needs attention when a card try by
   phone could not be confirmed, but the booking's OTHER unpaid days (the try was for the whole booking) went back to the
   cart as plain holds: payable a second time on this call, or cancelled at hang-up. Now they go to Needs attention too. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAd1dc", fromNumber: "+18455550711", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
const mail = vi.hoisted(() => ({ sent: [] as { subject: string; body: string }[] }));
vi.mock("@/lib/ops-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/ops-alerts")>()), alertOwner: async (subject: string, body: string) => (mail.sent.push({ subject, body }), true) }));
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
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAd1dc", ...body }, callSid: "CAd1dc", from: "+18455550711" });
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
    const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: d, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 10 * 60_000), callSid: "CAd1dc" });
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

describe("D1 same-day cut-off: the other days of an unconfirmed card try", () => {
  it("phonepay-go at 3:45 PM after an unclear try on a two-day booking: tomorrow is kept too, not put back in the cart", async () => {
    if (!sameDay(LATE)) return;
    mail.sent.length = 0;
    const [t, n] = await cart([today, tomorrow]);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT", paymentGroupId: t, totalCents: 13000, deliveryFeeCents: 0, taxCents: 1000 }).where(inArray(schema.orders.id, [t, n]));
    await db.insert(schema.phonepayAttempts).values({ orderId: t, callSid: "CAd1dc", amountCents: 26000, result: "unclear", unclearRefs: "R1", startedAt: new Date(Date.now() - 2 * 60_000), endedAt: new Date(Date.now() - 60_000) });
    process.env.HUP_CALENDAR_NOW = LATE;
    const xml = await call("phonepay-go", {}, `o=${t}`);
    expect(said(xml)).toContain(LINE);
    expect(await status(t)).toBe("NEEDS_ATTENTION");
    expect(await status(n)).toBe("NEEDS_ATTENTION");
    expect((h.session.data.dayOrderIds as number[]) ?? []).not.toContain(n);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].body).toContain(`#${1000 + n}`);
  });

  it("adding for today with only a later unconfirmed day in the cart: that day is kept, not put back in the cart", async () => {
    if (!sameDay(LATE)) return;
    mail.sent.length = 0;
    const [n] = await cart([tomorrow]);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT", paymentGroupId: n, totalCents: 13000, deliveryFeeCents: 0, taxCents: 1000 }).where(eq(schema.orders.id, n));
    await db.insert(schema.phonepayAttempts).values({ orderId: n, callSid: "CAd1dc", amountCents: 13000, result: "check_failed", startedAt: new Date(Date.now() - 2 * 60_000), endedAt: new Date(Date.now() - 60_000) });
    process.env.HUP_CALENDAR_NOW = LATE;
    const xml = await call("add", {}, `d=${today}&p=${pid}&q=1`);
    expect(said(xml)).toContain(LINE);
    expect(await status(n)).toBe("NEEDS_ATTENTION");
    expect(mail.sent).toHaveLength(1);
  });

  it("no card try: the other day goes back to the cart as before", async () => {
    if (!sameDay(LATE)) return;
    mail.sent.length = 0;
    const [t, n] = await cart([today, tomorrow]);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT", paymentGroupId: t, totalCents: 13000, deliveryFeeCents: 0, taxCents: 1000 }).where(inArray(schema.orders.id, [t, n]));
    process.env.HUP_CALENDAR_NOW = LATE;
    await call("phonepay-go", {}, `o=${t}`);
    expect(await status(t)).toBe("CANCELLED");
    expect(await status(n)).toBe("HOLD");
    expect(mail.sent).toHaveLength(0);
  });
});
