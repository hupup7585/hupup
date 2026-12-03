import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

/*
 * Payments open question PA-02 (Dec 2, 2026): the payment-received text for a payment recorded during Shabbos or Yom
 * Tov. Default "send" (at once, today); "afterShabbos", "nextMorning" (9:00 AM) or "none" (email only). The payment is
 * recorded at once in every option; a held text is checked for STOP again before it goes out, and goes out once.
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string; opts: Record<string, unknown> }[], emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema, closeDb: async () => {} };
});
vi.mock("@/lib/r2", () => ({ r2Ready: () => false, r2Put: async () => undefined, r2Delete: async () => undefined, r2Get: async () => new Response(null, { status: 404 }) }));
vi.mock("@/lib/notify", () => ({
  sendSms: async (to: string, body: string, opts: Record<string, unknown> = {}) => (h.texts.push({ to, body, opts }), { sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
}));

const { db, schema } = await import("@/lib/db");
const sms = await import("@/lib/sms");
const { setTwilioForTests } = await import("@/lib/twilio-client");
const { recordConsent } = await import("@/lib/sms-consent");
const { saveSetting, SETTING_DEFAULTS } = await import("@/lib/settings");
const { paymentReceivedNotices } = await import("@/lib/payment-result");

const sat2pm = new Date("2026-12-05T19:00:00Z"); // Shabbos, Saturday December 5, 2026, 2:00 PM Eastern
const tue = new Date("2026-12-08T17:00:00Z"); // Tuesday noon Eastern
const sent: { to: string; body: string }[] = [];
let seq = 0;
beforeAll(() => {
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  setTwilioForTests({ messages: Object.assign(() => ({ update: async () => ({}) }), { create: async (p: { to: string; body: string }) => (sent.push(p), { sid: `SM${++seq}`, status: "queued" }) }) });
});
beforeEach(() => {
  sent.length = 0;
  h.texts.length = 0;
  h.emails.length = 0;
});
afterEach(async () => {
  vi.useRealTimers();
  await saveSetting("paymentReceivedTextOnShabbos" as never, "send" as never);
});

let n = 0;
const phone = async () => {
  const p = `+1845557${String(1000 + ++n)}`;
  await recordConsent({ phone: p, scope: "transactional", action: "opt_in", source: "web", method: "checkbox", wording: "W", wordingVersion: "v1" } as never);
  return p;
};

describe("PA-02: the payment received text on Shabbos", () => {
  it("default: send at once (today)", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).paymentReceivedTextOnShabbos).toBe("send");
    expect(await sms.paymentTextHold("send", sat2pm)).toBeNull();
  });

  it("not Shabbos: every option sends at once", async () => {
    for (const m of ["afterShabbos", "nextMorning", "none"]) expect(await sms.paymentTextHold(m, tue)).toBeNull();
  });

  it("afterShabbos: when the hotline opens again on Saturday night; nextMorning: Sunday 9:00 AM; none: no text", async () => {
    const after = (await sms.paymentTextHold("afterShabbos", sat2pm)) as Date;
    expect(after).toBeInstanceOf(Date);
    expect(after.getTime()).toBeGreaterThan(sat2pm.getTime());
    expect(after.toLocaleString("sv-SE", { timeZone: "America/New_York" }).slice(0, 10)).toBe("2026-12-05");
    expect(sms.restNow(after)).toBe(false);
    expect(((await sms.paymentTextHold("nextMorning", sat2pm)) as Date).toISOString()).toBe("2026-12-06T14:00:00.000Z");
    expect(await sms.paymentTextHold("none", sat2pm)).toBe("none");
  });

  it("a held text is not sent on Shabbos, goes out once after, and STOP in between cancels it", async () => {
    const p = await phone();
    const until = (await sms.paymentTextHold("afterShabbos", sat2pm)) as Date;
    const r = await sms.sendMessage({ to: p, body: "Payment received", kind: "transactional", event: "payment_confirmation", holdUntil: until, now: sat2pm });
    expect(r.held).toBe(true);
    expect(sent).toHaveLength(0);
    await sms.processHeldPromotions(new Date(until.getTime() - 60_000));
    expect(sent).toHaveLength(0);
    await sms.processHeldPromotions(new Date(until.getTime() + 60_000));
    await sms.processHeldPromotions(new Date(until.getTime() + 120_000));
    expect(sent.filter((s) => s.to === p)).toHaveLength(1);

    const q = await phone();
    const r2 = await sms.sendMessage({ to: q, body: "Payment received", kind: "transactional", event: "payment_confirmation", holdUntil: until, now: sat2pm });
    await recordConsent({ phone: q, scope: "transactional", action: "opt_out", source: "sms", method: "keyword", wording: "STOP", wordingVersion: "stop" } as never);
    await sms.processHeldPromotions(new Date(until.getTime() + 60_000));
    expect(sent.filter((s) => s.to === q)).toHaveLength(0);
    const [row] = await db.select().from(schema.messages).where(eq(schema.messages.id, r2.messageId!));
    expect(row.status).toBe("canceled");
  });

  it("review fix: a held payment text whose run was cut off is recovered: sent once, or marked failed, never stuck", async () => {
    const list: { sid: string; body: string; status: string; dateCreated: Date }[] = [];
    setTwilioForTests({ messages: Object.assign(() => ({ update: async () => ({}) }), { create: async (x: { to: string; body: string }) => (sent.push(x), { sid: `SM${++seq}`, status: "queued" }), list: async () => list }) } as never);
    const p = await phone();
    const until = (await sms.paymentTextHold("afterShabbos", sat2pm)) as Date;
    const r = await sms.sendMessage({ to: p, body: "Payment received (cut off)", kind: "transactional", event: "payment_confirmation", holdUntil: until, now: sat2pm });
    // a run claimed it ("sending") at the time it was due, then was cut off before Twilio answered
    await db.update(schema.messages).set({ status: "sending", sendAfter: until }).where(eq(schema.messages.id, r.messageId!));
    await sms.processHeldPromotions(new Date(until.getTime() + 20 * 60_000));
    const [row] = await db.select().from(schema.messages).where(eq(schema.messages.id, r.messageId!));
    expect(sent.filter((x) => x.to === p)).toHaveLength(1);
    expect(row.status).not.toBe("sending");
    // cut off while being handed to Twilio ("submitting"): the result is unknown, so it is marked failed, not resent
    const q = await phone();
    const r2 = await sms.sendMessage({ to: q, body: "Payment received (unknown)", kind: "transactional", event: "payment_confirmation", holdUntil: until, now: sat2pm });
    await db.update(schema.messages).set({ status: "submitting", sendAfter: until }).where(eq(schema.messages.id, r2.messageId!));
    await sms.processHeldPromotions(new Date(until.getTime() + 20 * 60_000));
    const [row2] = await db.select().from(schema.messages).where(eq(schema.messages.id, r2.messageId!));
    expect(row2.status).toBe("failed");
    expect(sent.filter((x) => x.to === q)).toHaveLength(0);
    setTwilioForTests({ messages: Object.assign(() => ({ update: async () => ({}) }), { create: async (x: { to: string; body: string }) => (sent.push(x), { sid: `SM${++seq}`, status: "queued" }) }) } as never);
  });

  it("wired: the payment notices hold the text or skip it, the email always goes out", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "Test", phone: "+18455571999", email: "c@example.com" }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-12-22", pickupDate: "2026-12-23", subtotalCents: 20000, totalCents: 20000, paidCents: 20000 }).returning();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(sat2pm);
    await paymentReceivedNotices(o.id, 20000);
    const cust = () => h.texts.filter((t) => t.to === "+18455571999");
    expect(cust()).toHaveLength(1);
    expect(cust()[0].opts.holdUntil).toBeUndefined(); // default: at once
    h.texts.length = 0;
    await saveSetting("paymentReceivedTextOnShabbos" as never, "nextMorning" as never);
    await paymentReceivedNotices(o.id, 20000);
    expect((cust()[0].opts.holdUntil as Date).toISOString()).toBe("2026-12-06T14:00:00.000Z");
    h.texts.length = 0;
    h.emails.length = 0;
    await saveSetting("paymentReceivedTextOnShabbos" as never, "none" as never);
    await paymentReceivedNotices(o.id, 20000);
    expect(cust()).toHaveLength(0);
    expect(h.emails.some((s) => /confirmed$/.test(s))).toBe(true);
  });
});
