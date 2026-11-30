import { describe, expect, it, vi } from "vitest";
/* Deep check Nov 30 03:00 Z11: a text auto-reply that is the first text a number ever gets ends with Abraham's
   first-text line (Nov 27, item 5), like the catalog and every other text a customer asked for. */
const h = vi.hoisted(() => ({ sent: [] as { to: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ messages: { create: async (p: { to: string; body: string }) => (h.sent.push({ to: p.to, body: p.body }), { sid: `SM${h.sent.length}`, status: "queued" }), list: async () => [] } }),
}));
import { sendMessage } from "@/lib/sms";

describe("Z11: auto-reply first text", () => {
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  it("the first text, an auto-reply, ends with ' Reply STOP to stop, or HELP for help.'", async () => {
    const phone = "+18455550891";
    await sendMessage({ to: phone, body: "Hup Up Attractions: We are open Sunday to Thursday, 11 AM to 9 PM.", kind: "system", event: "auto_reply:5" });
    expect(h.sent.find((m) => m.to === phone)!.body.endsWith(" Reply STOP to stop, or HELP for help.")).toBe(true);
  });
});
