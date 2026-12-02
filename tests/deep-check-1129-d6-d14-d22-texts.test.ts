import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 D6, D14, D22 (texts). The T4 state: STOP, then JOIN. JOIN clears smsOptOut (promotions back
 * on); order texts stay stopped (last order-text record = the STOP). Each test failed before the fix. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9", "user-agent": "vitest" }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleInboundSms } from "@/lib/sms-inbound";
import { saveSetting } from "@/lib/settings";

let n = 0;
const text = (from: string, body: string, sid = `SMdc0858-${++n}`) => handleInboundSms({ From: from, To: "+18454157585", Body: body, MessageSid: sid });
const out = async (phone: string) => (await db.select().from(schema.messages).where(and(eq(schema.messages.toNumber, phone), eq(schema.messages.direction, "out")))).map((m) => m.event);
const pending = (phone: string) => db.select().from(schema.smsReenrollRequests).where(and(eq(schema.smsReenrollRequests.phone, phone), eq(schema.smsReenrollRequests.status, "pending")));

describe("D6: STOP, JOIN, NOPROMO, START (one pending request per number)", () => {
  it("START (decision U26, Nov 30, 2026): order texts back at once, no question (no crash; Twilio's retry does nothing twice)", async () => {
    const p = "+18455558801";
    await text(p, "STOP");
    await text(p, "JOIN");
    await text(p, "NOPROMO");
    await text(p, "START", "SMdc0858-start-1");
    await text(p, "START", "SMdc0858-start-1"); // Twilio's retry: nothing twice
    expect(await pending(p)).toEqual([]);
    const { orderTextsStopped } = await import("@/lib/sms-consent");
    expect(await orderTextsStopped(db as never, p)).toBe(false);
  });
  it("a promotions YES question waiting when START comes in is closed: START signs up", async () => {
    const p = "+18455558804";
    await text(p, "STOP");
    await text(p, "JOIN");
    await text(p, "NOPROMO");
    const { requestPromoByCustomer } = await import("@/lib/sms-reenroll");
    await requestPromoByCustomer(p, "test: website box");
    await text(p, "START");
    expect(await pending(p)).toEqual([]);
    expect((await db.select().from(schema.customers).where(eq(schema.customers.phone, p)))[0].marketingOptIn).toBe(true);
  });
});

describe("D14: /text-alerts order box after STOP then JOIN", () => {
  it("says the number replied STOP (no error page)", async () => {
    const p = "+18455558802";
    await text(p, "STOP");
    await text(p, "JOIN");
    // phone check (Nov 30, 2026): the code is texted (JOIN lifted the block on the number), then the order box is refused
    const { signUpWithCode } = await import("./helpers/signup-with-code");
    const f = new FormData();
    f.set("phone", "8455558802");
    f.set("transactional", "on");
    expect(await signUpWithCode(f)).toEqual({ stopped: true });
  });
});

describe("D22: a retried YES webhook", () => {
  it("forwards the customer's text to the Owner once", async () => {
    await saveSetting("smsForwardPhone" as never, "+18455559999" as never);
    await saveSetting("smsForwardEnabled" as never, true as never);
    const p = "+18455558803";
    await text(p, "YES", "SMdc0858-dupe-yes");
    await text(p, "YES", "SMdc0858-dupe-yes");
    const fwd = (await db.select().from(schema.messages).where(and(eq(schema.messages.toNumber, "+18455559999"), eq(schema.messages.event, "owner_forward")))).length;
    expect(fwd).toBe(1);
  });
});
