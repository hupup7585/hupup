import { describe, expect, it, vi } from "vitest";
/* Deep check Nov 30 03:00 Z19: the same keyword texted twice at the same moment (two webhooks at once) is answered once. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => ({ messages: { create: async () => ({ sid: `SM${Math.random()}`, status: "queued" }), list: async () => [] } }) }));
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleAutoReply, saveAutoReply, setAutoReplyOn, type AutoReplyInput } from "@/lib/sms-auto-replies";
const base: AutoReplyInput = { keywords: "", reply: "", enabled: true, isCatalog: false, repeatAmount: null, repeatUnit: "days", afterReplyId: null, afterAmount: 1, afterUnit: "hours" };
describe("Z19: auto-reply twice at once", () => {
  it("two 'hours' texts at the same moment: one reply", async () => {
    process.env.TWILIO_PHONE_NUMBER = "+18454157585";
    const r = await saveAutoReply(null, { ...base, keywords: "HOURS", reply: "We are open Sunday to Thursday." }, null, "Owner");
    await setAutoReplyOn(r.id!, true, null, "Owner"); // the Owner's approval (Nov 30, 12:47 PM)
    const p = "+18455559191";
    await Promise.all([handleAutoReply({ from: p, text: "hours", customerId: null }), handleAutoReply({ from: p, text: "hours", customerId: null })]);
    const sent = (await db.select().from(schema.messages).where(and(eq(schema.messages.toNumber, p), eq(schema.messages.direction, "out")))).filter((m) => m.event === `auto_reply:${r.id}` && m.status !== "ignored");
    expect(sent).toHaveLength(1);
  });
});
