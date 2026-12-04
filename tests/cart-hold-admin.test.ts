import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan 9A item 11 (Abraham, Dec 2, 2026): the phone cart hold in Admin. The minutes (15, renewed by every key), and a
 * time to keep a hung-up cart held for a call back (0 today: released when the call ends). Simulated calls.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";
import { ensureSession, getSession, updateSession } from "@/lib/ivr/session";
import { saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

const at = (iso: string) => {
  vi.setSystemTime(new Date(iso));
  process.env.HUP_CALENDAR_NOW = iso;
};
const set = (k: string, v: string) => saveSetting(k as never, v as never, null, "test");
let castle = 0;
let n = 0;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 1 }).returning();
  castle = p.id;
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const freeStock = async () => {
  const rows = await db.select({ id: schema.orders.id }).from(schema.orders).where(inArray(schema.orders.status, ["HOLD", "PENDING_PAYMENT"]));
  if (rows.length) await db.update(schema.orders).set({ status: "CANCELLED" }).where(inArray(schema.orders.id, rows.map((r) => r.id)));
};
/** A call that puts a Castle in its cart the way the booking steps do (via a step, so the hold minutes come from Admin). */
async function cartCall() {
  const sid = `CAhold${++n}`;
  const from = `+184555512${String(n).padStart(2, "0")}`;
  await ensureSession(sid, from);
  const r = await reserveItem({ orderId: null, productId: castle, qty: 1, eventDate: "2027-01-20", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 60_000), callSid: sid } as never);
  if (!r.ok) throw new Error("not reserved");
  await updateSession(sid, { orderId: r.orderId, outcome: "carted", data: { dayOrderIds: [r.orderId], day: "2027-01-20" } });
  return { sid, from, id: r.orderId! };
}
const key = (sid: string, from: string) => handleVoice({ action: "cart", query: new URLSearchParams(), body: { CallSid: sid, Digits: "1" }, callSid: sid, from });

describe("9A item 11: the phone cart hold", () => {
  it("15 minutes today, renewed by a key; 25 from Admin", async () => {
    at("2027-01-13T17:00:00Z");
    await freeStock();
    const a = await cartCall();
    await key(a.sid, a.from);
    expect((await order(a.id)).holdExpiresAt!.getTime() - Date.now()).toBe(15 * 60_000);
    await set("timerCartHoldMinutes", "25");
    await key(a.sid, a.from);
    expect((await order(a.id)).holdExpiresAt!.getTime() - Date.now()).toBe(25 * 60_000);
    await set("timerCartHoldMinutes", "15");
    await handleCallStatus(a.sid, "completed");
    expect((await order(a.id)).status).toBe("CANCELLED"); // today: released when the call ends
  });
  it("kept 30 minutes after hang-up: still held, another caller cannot book it; after 30 minutes it is free", async () => {
    at("2027-01-13T18:00:00Z");
    await freeStock();
    await set("timerCartKeepAfterHangup", "30");
    const a = await cartCall();
    await handleCallStatus(a.sid, "completed");
    const kept = await order(a.id);
    expect(kept.status).toBe("HOLD");
    expect(kept.holdExpiresAt!.getTime() - Date.now()).toBe(30 * 60_000);
    expect((await getSession(a.sid))!.status).toBe("completed");
    const other = await reserveItem({ orderId: null, productId: castle, qty: 1, eventDate: "2027-01-20", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 60_000), callSid: "CAother" } as never);
    expect(other.ok).toBe(false);
    at("2027-01-13T18:31:00Z");
    const later = await reserveItem({ orderId: null, productId: castle, qty: 1, eventDate: "2027-01-20", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 60_000), callSid: "CAother2" } as never);
    expect(later.ok).toBe(true);
    await set("timerCartKeepAfterHangup", "0");
  });
  it("a call back within the kept minutes: welcome back, and key 1 puts the Castle in the new call's cart", async () => {
    at("2027-01-13T19:00:00Z");
    await freeStock();
    await set("timerCartKeepAfterHangup", "30");
    const a = await cartCall();
    await handleCallStatus(a.sid, "completed");
    at("2027-01-13T19:10:00Z");
    const back = `CAback${n}`;
    await ensureSession(back, a.from);
    const call = (action: string, body: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: back, ...body }, callSid: back, from: a.from });
    const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
    expect(redirect(await call("book"))).toBe("resume");
    await call("resume");
    expect(redirect(await call("resume-choice", { Digits: "1" }))).toBe("resume-items");
    expect(redirect(await call("resume-items"))).toMatch(/^resume-added\?d=2027-01-20/);
    const sess = await getSession(back);
    const now = await order(sess!.orderId!);
    expect(now.status).toBe("HOLD");
    expect(now.callSid).toBe(back);
    await set("timerCartKeepAfterHangup", "0");
  });
  it("Admin: both on All settings with limits", () => {
    expect(configDef("timerCartHoldMinutes")!.rule!("4")).toMatch(/5 to 60/);
    expect(configDef("timerCartKeepAfterHangup")!.rule!("0")).toBeNull();
  });
});

// Abraham's Dec 3, 2026 phone batch changed the starting value; this file checks the behavior before it
import { beforeAll as batchBefore } from "vitest";
batchBefore(async () => {
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("cartHoldP30" as never, false as never); // P30 (Dec 3, 2026): this test checks the behavior before it
});
