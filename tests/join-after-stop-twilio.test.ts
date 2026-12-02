import { describe, expect, it, vi } from "vitest";

/* Other bug 2 (Hark for Abraham, Dec 1, 2026; deep check Nov 29 V3): JOIN is not yet an opt-in keyword in the Twilio
   Console, so after STOP then JOIN Twilio still refuses texts to the number (21610). That 21610 must not undo the JOIN
   sign-up or write a new opt-out; a 21610 with no JOIN after the STOP is still recorded like a STOP. */
const h = vi.hoisted(() => ({ blocked: new Set<string>(), sent: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    messages: {
      create: async (p: { to: string; body: string }) => {
        if (h.blocked.has(p.to)) throw Object.assign(new Error("Attempt to send to unsubscribed recipient"), { code: 21610, status: 400 });
        h.sent.push(p.to);
        return { sid: `SMjoin${h.sent.length}`, status: "queued" };
      },
      list: async () => [],
    },
  }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleInboundSms } from "@/lib/sms-inbound";
import { sendMessage } from "@/lib/sms";
import { joinAfterStopBlockedByTwilio } from "@/lib/catalog-join";

process.env.TWILIO_PHONE_NUMBER = "+18454157585";
const text = (from: string, body: string, sid: string) => handleInboundSms({ From: from, To: "+18454157585", Body: body, MessageSid: sid });
const carrierOuts = (phone: string) => db.select().from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.source, "carrier")));

describe("JOIN after STOP while Twilio still blocks the number", () => {
  it("keeps the JOIN sign-up, writes no carrier opt-out and logs it for Admin", async () => {
    const phone = "+18455550701";
    const [c] = await db.insert(schema.customers).values({ phone, name: "Leah" }).returning();
    await text(phone, "STOP", "SMv3a");
    h.blocked.add(phone); // Twilio's own STOP block, lifted only by START (or a Console opt-in keyword)
    await text(phone, "JOIN", "SMv3b");
    expect(await joinAfterStopBlockedByTwilio(phone)).toBe(true);
    const [after] = await db.select().from(schema.customers).where(eq(schema.customers.id, c.id));
    expect(after.marketingOptIn).toBe(true);
    expect(await carrierOuts(phone)).toHaveLength(0);
    // a later refused text keeps it the same
    await sendMessage({ to: phone, body: "Hello", kind: "system", event: "owner_alert", customerId: c.id });
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, c.id)))[0].marketingOptIn).toBe(true);
    expect(await carrierOuts(phone)).toHaveLength(0);
    const logged = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "sms.join_blocked_by_twilio"));
    expect(logged.length).toBeGreaterThan(0);
    expect(JSON.stringify(logged)).not.toContain(phone); // last 4 only
  });

  it("a 21610 with no JOIN after the STOP is still recorded like a STOP", async () => {
    const phone = "+18455550702";
    const [c] = await db.insert(schema.customers).values({ phone, name: "Rivky", marketingOptIn: true }).returning();
    h.blocked.add(phone);
    expect(await joinAfterStopBlockedByTwilio(phone)).toBe(false);
    await sendMessage({ to: phone, body: "Hello", kind: "system", event: "owner_alert", customerId: c.id });
    const [after] = await db.select().from(schema.customers).where(eq(schema.customers.id, c.id));
    expect([after.smsOptOut, after.marketingOptIn]).toEqual([true, false]);
    expect(await carrierOuts(phone)).toHaveLength(2);
  });

  it("a website catalog request after the JOIN does not hide it (the catalog consent is not a program record)", async () => {
    const phone = "+18455550704";
    const [c] = await db.insert(schema.customers).values({ phone, name: "Esty" }).returning();
    await text(phone, "STOP", "SMv3f");
    h.blocked.add(phone);
    await text(phone, "JOIN", "SMv3g");
    await db.insert(schema.smsConsents).values({ customerId: c.id, phone, scope: "catalog", action: "opt_in", source: "web", method: "checkbox", wording: "catalog text" });
    expect(await joinAfterStopBlockedByTwilio(phone)).toBe(true);
    await sendMessage({ to: phone, body: "Our catalog", kind: "system", event: "owner_alert", customerId: c.id });
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, c.id)))[0].marketingOptIn).toBe(true);
    expect(await carrierOuts(phone)).toHaveLength(0);
  });

  it("a STOP after the JOIN wins again", async () => {
    const phone = "+18455550703";
    await db.insert(schema.customers).values({ phone, name: "Sury" });
    await text(phone, "STOP", "SMv3c");
    await text(phone, "JOIN", "SMv3d");
    await text(phone, "STOP", "SMv3e");
    expect(await joinAfterStopBlockedByTwilio(phone)).toBe(false);
  });
});
