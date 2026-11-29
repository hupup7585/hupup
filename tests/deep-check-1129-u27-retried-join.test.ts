import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 29, 2026 05:58 U27: Twilio's retry of a JOIN whose first handling failed after the text was saved
   finishes the sign-up (only STOP and NOPROMO were finished before); a further retry records nothing twice. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleInboundSms } from "@/lib/sms-inbound";
import { promosThisYear } from "@/lib/sms";

const text = (from: string, body: string, sid: string) => handleInboundSms({ From: from, To: "+18454157585", Body: body, MessageSid: sid });
const rows = (phone: string) => db.select().from(schema.customers).where(eq(schema.customers.phone, phone)).orderBy(schema.customers.id);
void readFileSync; void promosThisYear;

describe("U27: a retried JOIN", () => {
  it("first try saved the text then failed: the retry signs the number up once", async () => {
    const phone = "+18455550627";
    const [c] = await db.insert(schema.customers).values({ phone, name: "J" }).returning();
    await db.insert(schema.messages).values({ direction: "in", fromNumber: phone, contactPhone: phone, body: "JOIN", kind: "inbound", event: "keyword_join", twilioSid: "SMU27a", status: "received", customerId: c.id });
    await text(phone, "JOIN", "SMU27a");
    expect((await rows(phone))[0].marketingOptIn).toBe(true);
    const ins = await db.select().from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.action, "opt_in")));
    expect(ins.length).toBe(1);
    await text(phone, "JOIN", "SMU27a");
    expect((await db.select().from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.action, "opt_in")))).length).toBe(1);
    expect(await db.select().from(schema.messages).where(eq(schema.messages.twilioSid, "SMU27a"))).toHaveLength(1);
  });
});
