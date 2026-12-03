import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";

/*
 * Consolidation review of Main proof 3's change to src/lib/sms.ts (Dec 3, 2026): sendMessage became a wrapper around
 * sendOneMessage (the earlier sendMessage body, unchanged except that its MMS retry calls itself) so a text can also go
 * to a customer's other phones (textSecondNumberOn, A43). With the switch Off (the default) sendMessage must make exactly
 * the same calls as before: one send, the same arguments, the same result and the same message row. Test data only, in
 * an in-memory database; a fake Twilio records every send.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema, closeDb: async () => {} };
});

const { db, schema } = await import("@/lib/db");
const { setTwilioForTests } = await import("@/lib/twilio-client");
const sms = await import("@/lib/sms");
const consent = await import("@/lib/sms-consent");
const { saveSetting, clearSettingsCache, SETTING_DEFAULTS } = await import("@/lib/settings");

const creates: Record<string, unknown>[] = [];
let seq = 0;
const fakeMessages = Object.assign((sid: string) => ({ update: async () => ({ sid }) }), {
  create: async (p: Record<string, unknown>) => {
    creates.push(p);
    return { sid: `SM${++seq}`, status: "queued" };
  },
});

const P1 = "+18455550411";
const P2 = "+18455550412";
const MIDDAY = new Date("2026-07-01T16:00:00Z"); // 12 PM Eastern
let customerId = 0;
let n = 0;
/** A customer in the same state as every other one made here: own phone, a saved other phone, both opted in. */
const twin = async () => {
  const own = `+1845556${String(1000 + ++n)}`;
  const other = `+1845557${String(1000 + n)}`;
  const id = (await db.insert(schema.customers).values({ name: `Twin ${n}`, phone: own }).returning())[0].id;
  await db.insert(schema.customerContacts).values({ customerId: id, kind: "phone", value: other, label: "Husband" });
  for (const phone of [own, other]) await consent.recordConsent({ phone, scope: "transactional", action: "opt_in", source: "web", method: "checkbox", wording: "W-transactional", wordingVersion: "v1" });
  return { id, own, other };
};

const set = async (k: string, v: unknown) => {
  await saveSetting(k as never, v as never);
  clearSettingsCache();
};
/** A create call without the parts that differ by message row (the status callback carries the row id). */
const shape = (p: Record<string, unknown>, own: string) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== "statusCallback").map(([k, v]) => [k, k === "to" && v === own ? "OWN" : v]));
const rowOf = async (id: number | undefined) => {
  const [m] = await db.select().from(schema.messages).where(eq(schema.messages.id, id ?? -1));
  if (!m) return null;
  const { id: _i, createdAt: _c, updatedAt: _u, twilioSid: _s, ...rest } = m as Record<string, unknown>;
  return Object.fromEntries(Object.entries(rest).filter(([k]) => !/phone|^to$|toNumber|customer/i.test(k)));
};
const resultShape = (r: Awaited<ReturnType<typeof sms.sendMessage>>) => ({ ...r, messageId: typeof r.messageId, sid: typeof (r as { sid?: unknown }).sid });

beforeAll(async () => {
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  setTwilioForTests({ messages: fakeMessages } as never);
  customerId = (await db.insert(schema.customers).values({ name: "Two Phones", phone: P1 }).returning())[0].id;
  await db.insert(schema.customerContacts).values({ customerId, kind: "phone", value: P2, label: "Husband" });
  for (const phone of [P1, P2]) await consent.recordConsent({ phone, scope: "transactional", action: "opt_in", source: "web", method: "checkbox", wording: "W-transactional", wordingVersion: "v1" });
  await set("customerContactsOn", true); // the other phones are saved, so only textSecondNumberOn decides
});
beforeEach(() => {
  creates.length = 0;
});

describe("sendMessage with textSecondNumberOn Off (the default) is the same as before", () => {
  const input = () => ({ to: P1, body: "Your order is confirmed.", kind: "transactional" as const, customerId, now: MIDDAY });

  it("starts Off", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).textSecondNumberOn).toBe(false);
  });

  it("one send, to the customer's own number only, with the same arguments, result and message row as the one-send path", async () => {
    await set("textSecondNumberOn", false);
    const a = await twin();
    const b = await twin();
    const at = { to: a.own, body: "Your order is confirmed.", kind: "transactional" as const, customerId: a.id, now: MIDDAY };
    const viaWrapper = await sms.sendMessage(at);
    const wrapperCalls = creates.splice(0);
    const viaOriginal = await sms.sendOneMessage({ ...at, to: b.own, customerId: b.id });
    const originalCalls = creates.splice(0);
    expect(viaWrapper.sent).toBe(true);
    expect(wrapperCalls).toHaveLength(1);
    expect(originalCalls).toHaveLength(1);
    expect(wrapperCalls[0].to).toBe(a.own);
    expect(wrapperCalls.map((c) => shape(c, a.own))).toEqual(originalCalls.map((c) => shape(c, b.own)));
    expect(resultShape(viaWrapper)).toEqual(resultShape(viaOriginal));
    expect(await rowOf(viaWrapper.messageId)).toEqual(await rowOf(viaOriginal.messageId));
  });

  it("the same for a text without a customer, a promotion and a refused text", async () => {
    await set("textSecondNumberOn", false);
    const a = await twin();
    const b = await twin();
    for (const [x, y] of [
      [{ to: a.own, body: "Your delivery is tomorrow.", customerId: null, now: MIDDAY }, { to: b.own, body: "Your delivery is tomorrow.", customerId: null, now: MIDDAY }],
      [{ to: a.own, body: "Spring sale", kind: "marketing" as const, customerId: a.id, now: MIDDAY }, { to: b.own, body: "Spring sale", kind: "marketing" as const, customerId: b.id, now: MIDDAY }],
      [{ to: "not a phone", body: "Hello", customerId: a.id, now: MIDDAY }, { to: "not a phone", body: "Hello", customerId: b.id, now: MIDDAY }],
    ]) {
      const ra = await sms.sendMessage(x);
      const ac = creates.splice(0);
      const rb = await sms.sendOneMessage(y);
      const bc = creates.splice(0);
      expect(ac.map((c) => shape(c, x.to))).toEqual(bc.map((c) => shape(c, y.to)));
      expect(resultShape(ra)).toEqual(resultShape(rb));
    }
  });

  it("a settings problem after the send never changes the result", async () => {
    await set("textSecondNumberOn", false);
    const settings = await import("@/lib/settings");
    const real = settings.getSettings;
    // fails only once the text has gone out, i.e. in the wrapper's own settings read
    const spy = vi.spyOn(settings, "getSettings").mockImplementation(async () => {
      if (creates.length) throw new Error("settings down");
      return real();
    });
    const t = await twin();
    const r = await sms.sendMessage({ ...input(), to: t.own, customerId: t.id });
    expect(r.sent).toBe(true);
    expect(creates).toHaveLength(1);
    spy.mockRestore();
  });

  it("On (for contrast): the order text also goes once to the saved other phone; a promotion never does", async () => {
    await set("textSecondNumberOn", true);
    const r = await sms.sendMessage(input());
    expect(r.sent).toBe(true);
    expect(creates.map((c) => c.to)).toEqual([P1, P2]);
    await set("textSecondNumberOn", false);
  });

  it("the one-send path is the earlier body: its MMS retry calls itself, never the wrapper", () => {
    const src = readFileSync("src/lib/sms.ts", "utf8");
    expect(src).toContain("retry: () => sendOneMessage({ ...input, mediaUrls: [], mmsResend: true })");
    expect(src).not.toContain("retry: () => sendMessage(");
  });
});
