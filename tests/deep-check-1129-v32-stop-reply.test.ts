import { describe, expect, it, vi } from "vitest";

/* Deep check 14:58 V32 (Nov 29, 2026), texts to the hotline number:
 *  - a STOP phrase ("Please stop texting me") from a number already under STOP got the opt-out confirmation again;
 *    now only the first one is answered;
 *  - the opt-out and NOPROMO confirmations we send as the reply were never kept with the customer's texts; now each
 *    is saved (direction out, event opt_out_confirmation / nopromo_confirmation).
 * Whole inbound texts through handleInboundSms, the same function the signed Twilio webhook calls. In-memory DB. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleInboundSms, NOPROMO_CONFIRMATION, OPT_OUT_CONFIRMATION } from "@/lib/sms-inbound";

const text = (from: string, body: string, sid: string) => handleInboundSms({ From: from, To: "+18454157585", Body: body, MessageSid: sid });
const outTo = (phone: string) => db.select().from(schema.messages).where(and(eq(schema.messages.contactPhone, phone), eq(schema.messages.direction, "out")));

describe("V32: STOP phrase and NOPROMO replies", () => {
  it("a STOP phrase is confirmed once; a second one from the same number gets no reply", async () => {
    const phone = "+18455550711";
    await db.insert(schema.customers).values({ phone, name: "A" });
    const first = await text(phone, "Please stop texting me", "SMv32s1");
    expect(first.reply).toBe(OPT_OUT_CONFIRMATION);
    const again = await text(phone, "stop texting me please", "SMv32s2");
    expect(again.reply).toBeNull();
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone));
    expect(c.smsOptOut).toBe(true); // still under STOP
  });

  it("the opt-out confirmation reply is saved with the customer's texts, once", async () => {
    const phone = "+18455550712";
    await db.insert(schema.customers).values({ phone, name: "B" });
    await text(phone, "Please stop texting me", "SMv32s3");
    await text(phone, "please stop", "SMv32s4");
    const out = await outTo(phone);
    expect(out.map((m) => [m.event, m.body, m.status])).toEqual([["opt_out_confirmation", OPT_OUT_CONFIRMATION, "replied"]]);
  });

  it("the NOPROMO confirmation reply is saved too", async () => {
    const phone = "+18455550713";
    await db.insert(schema.customers).values({ phone, name: "C", marketingOptIn: true });
    const r = await text(phone, "NOPROMO", "SMv32s5");
    expect(r.reply).toBe(NOPROMO_CONFIRMATION);
    const out = await outTo(phone);
    expect(out.map((m) => [m.event, m.body])).toEqual([["nopromo_confirmation", NOPROMO_CONFIRMATION]]);
  });

  it("an exact STOP (answered by Twilio itself) still gets no reply from us and nothing saved", async () => {
    const phone = "+18455550714";
    await db.insert(schema.customers).values({ phone, name: "D" });
    const r = await text(phone, "STOP", "SMv32s6");
    expect(r.reply).toBeNull();
    expect(await outTo(phone)).toHaveLength(0);
  });
});
