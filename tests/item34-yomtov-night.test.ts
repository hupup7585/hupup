import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Item 34 (Hark for Abraham, Nov 30, 2026, 12:53 AM ET, final): the evening after a weekday Yom Tov ends is treated
 * exactly like the evening after Shabbes on the phone: same open rule (2 minutes after Rabbeinu Tam) and the same
 * cut-off message with "Yom Tov" in place of "Shabbes". The Yom Tov line names the weekday, so it waits for Abraham's
 * OK in Hotline prompts; until then the cut-off plays the closed message (today), the cart is saved the same way.
 * Test: Pesach 2027, last days Wednesday-Thursday, April 28-29 (ends Thursday night). Simulated calls, in-memory DB. */
const h = vi.hoisted(() => ({ overrides: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";
import { getSettings } from "@/lib/settings";
import { bookingLock, erevCandleLighting } from "@/lib/jewish-calendar";
import { ensureSession } from "@/lib/ivr/session";
import { PROMPTS } from "@/lib/ivr/prompts";

const PINNED = process.env.HUP_CALENDAR_NOW;
afterAll(() => void (process.env.HUP_CALENDAR_NOW = PINNED));
const FROM = "+18455550634";
const call = (sid: string, action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: FROM });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const clock = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

let pid = 0;
let candles: Date;
const EVENT = "2027-05-03"; // Monday after Pesach
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  delete process.env.VERCEL_ENV;
  const c = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  pid = (await db.insert(schema.products).values({ categoryId: c, name: "Castle Bouncer", priceCents: 12000, quantity: 3, active: true }).returning())[0].id;
  candles = erevCandleLighting("2027-04-27", (await getSettings()) as never)!; // Tuesday night, the last days of Pesach start
});

async function cartAtCutoff(sid: string) {
  await ensureSession(sid, FROM);
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: EVENT, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 10 * 60_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.callSessions).set({ orderId: r.orderId, data: { dayOrderIds: [r.orderId] } }).where(eq(schema.callSessions.callSid, sid));
  process.env.HUP_CALENDAR_NOW = new Date(candles.getTime() - 30_000).toISOString(); // inside the closing time (1 minute before candle lighting)
  return r.orderId;
}

describe("item 34: the night a weekday Yom Tov ends works like Saturday night (phone)", () => {
  it("the phone opens 2 minutes after the reopen time, as after Shabbes (Thursday night, April 29, 2027)", async () => {
    const s = (await getSettings()) as never;
    const lock = bookingLock(new Date(candles.getTime() + 60 * 60_000), s);
    expect(lock.reason).toBe("Yom Tov");
    const opens = lock.opensAt!;
    expect(opens.toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" })).toBe("Thursday");
    // the same 2 minutes as Saturday night: Friday night candles -> Saturday night opening, compare both offsets
    const sat = bookingLock(new Date(erevCandleLighting("2027-05-07", s)!.getTime() + 60 * 60_000), s).opensAt!;
    const rawThu = bookingLock(new Date(opens.getTime() - 60_000), s);
    expect(rawThu.locked).toBe(true); // 1 minute before: still closed
    expect(bookingLock(opens, s).locked).toBe(false);
    // the reopen time without the 2 minutes is the Admin reopen time; on both nights the gap is exactly 2 minutes
    const { rabbeinuTamAt } = await import("@/lib/staff-mutze");
    expect(Math.round((opens.getTime() - rabbeinuTamAt("2027-04-29", s).getTime()) / 60_000)).toBe(Math.round((sat.getTime() - rabbeinuTamAt("2027-05-08", s).getTime()) / 60_000));
  });

  // Since the closing line (Abraham, Dec 1, 2026, 11:35 PM to 11:46 PM ET, approved): the Yom Tov closing line replaces
  // the waiting yomtov_cutoff_saved line; the order is held to the reopen time (no 2 minutes) + 2 hours 1 minute
  it("cut-off with a cart: the approved Yom Tov closing line with Thursday and the end time; held until Rabbeinu Tam + 2 hours 1 minute", async () => {
    h.overrides = {};
    const id = await cartAtCutoff("CAi34a");
    const xml = await call("CAi34a", "cart");
    expect(said(xml)).not.toContain("Yom Tov is starting soon");
    const opens = bookingLock(candles, (await getSettings()) as never).opensAt!;
    const until = new Date(opens.getTime() - 2 * 60_000 + 121 * 60_000);
    expect(said(xml)).toContain(`Mutze Yom Tov, Thursday, April twenty-ninth at ${clock(until)}.`);
    expect(said(xml)).toContain("A good Yom Tov!");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect([o.status, o.holdExpiresAt?.getTime()]).toEqual(["HOLD", until.getTime()]);
  });

  it("the older waiting Yom Tov line never plays now, even if approved: the closing line instead; the call ends", async () => {
    expect((PROMPTS.yomtov_cutoff_saved as { pending?: boolean }).pending).toBe(true);
    h.overrides = { yomtov_cutoff_saved: { approvedAt: new Date().toISOString() } };
    await cartAtCutoff("CAi34b");
    const xml = await call("CAi34b", "cart");
    expect(said(xml)).not.toContain("Yom Tov is starting soon");
    expect(said(xml)).toContain("Our orders and payments are closing soon for Yom Tov");
    expect(xml).toContain("<Hangup/>");
    h.overrides = {};
  });
});
