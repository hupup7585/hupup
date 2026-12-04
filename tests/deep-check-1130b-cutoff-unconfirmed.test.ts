import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET, B1 and B2.
   B1: at the Shabbos / Yom Tov booking cut-off, a day with a card try by phone that could not be confirmed (it may
   already be charged) is never saved as a plain cart (HOLD), which the tidy-up later cancels without asking Sola: it
   goes to Needs attention and the Owner is emailed, as the same-day cut-off does (V2).
   B2: keeping the cart held on later steps never shortens a hold (a cart saved until after Yom Tov stays saved). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
const mail = vi.hoisted(() => ({ sent: [] as { subject: string; body: string }[] }));
vi.mock("@/lib/ops-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/ops-alerts")>()), alertOwner: async (subject: string, body: string) => (mail.sent.push({ subject, body }), true) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { keepCartHeld, reserveItem } from "@/lib/orders";
import { getSettings } from "@/lib/settings";
import { erevCandleLighting } from "@/lib/jewish-calendar";
import { ensureSession } from "@/lib/ivr/session";
const PINNED = process.env.HUP_CALENDAR_NOW;
afterAll(() => void (process.env.HUP_CALENDAR_NOW = PINNED));

const FROM = "+18455550716";
const call = (sid: string, action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: FROM });

let pid = 0, candles: Date;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  delete process.env.VERCEL_ENV;
  const c = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  pid = (await db.insert(schema.products).values({ categoryId: c, name: "Castle Bouncer", priceCents: 12000, quantity: 3, active: true }).returning())[0].id;
  candles = erevCandleLighting("2027-01-15", (await getSettings()) as never)!;
});

async function cart(sid: string, eventDate: string) {
  await ensureSession(sid, FROM);
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 10 * 60_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.callSessions).set({ orderId: r.orderId, data: { dayOrderIds: [r.orderId] } }).where(eq(schema.callSessions.callSid, sid));
  return r.orderId;
}

describe("deep check 11:58 B1: cut-off with an unconfirmed card try", () => {
  it("the day goes to Needs attention (never a plain cart the tidy-up cancels) and the Owner is emailed", async () => {
    const sid = "CAb1cut";
    const id = await cart(sid, "2027-01-18");
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT", paymentGroupId: id, totalCents: 13000 }).where(eq(schema.orders.id, id));
    await db.insert(schema.phonepayAttempts).values({ orderId: id, callSid: sid, amountCents: 13000, result: "unclear", unclearRefs: "R1", startedAt: new Date(Date.now() - 2 * 60_000), endedAt: new Date(Date.now() - 60_000) });
    process.env.HUP_CALENDAR_NOW = new Date(candles.getTime() - 30_000).toISOString(); // inside the cut-off (1 minute before candle lighting since Dec 1)
    await call(sid, "cart");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.status).toBe("NEEDS_ATTENTION");
    expect(o.holdExpiresAt).toBeNull();
    expect(mail.sent.some((m) => m.subject.includes("unconfirmed card payment"))).toBe(true);
  });

  it("a cart with no card try is still saved as before", async () => {
    const sid = "CAb1plain";
    const id = await cart(sid, "2027-01-19");
    process.env.HUP_CALENDAR_NOW = new Date(candles.getTime() - 30_000).toISOString(); // inside the cut-off (1 minute before candle lighting since Dec 1)
    await call(sid, "cart");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.status).toBe("HOLD");
    expect(o.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 60 * 60_000);
  });
});

describe("deep check 11:58 B2: keepCartHeld never shortens a hold", () => {
  it("a hold saved for 30 hours stays 30 hours; a short one is renewed to 15 minutes", async () => {
    const sid = "CAb2";
    const id = await cart(sid, "2027-01-20");
    const long = new Date(Date.now() + 30 * 3600_000);
    await db.update(schema.orders).set({ holdExpiresAt: long }).where(eq(schema.orders.id, id));
    await keepCartHeld([id]);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.getTime()).toBe(long.getTime());
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() + 60_000) }).where(eq(schema.orders.id, id));
    await keepCartHeld([id]);
    const t = (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.getTime();
    expect(t).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect(t).toBeLessThan(Date.now() + 16 * 60_000);
  });
});

// Abraham's Dec 3, 2026 phone batch changed the starting value; this file checks the behavior before it
import { beforeAll as batchBefore } from "vitest";
batchBefore(async () => {
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("cartHoldP30" as never, false as never); // P30 (Dec 3, 2026): this test checks the behavior before it
});
