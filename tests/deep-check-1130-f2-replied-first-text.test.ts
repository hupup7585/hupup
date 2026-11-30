import { describe, expect, it, vi } from "vitest";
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
import { handleInboundSms, NOPROMO_CONFIRMATION } from "@/lib/sms-inbound";
import { sendMessage } from "@/lib/sms";

describe("Deep check Nov 30 W-F2: a saved NOPROMO reply is not the first text", () => {
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  it("a new number texts 'Can you stop by at 5?' then asks for the catalog: the catalog still carries STOP/HELP", async () => {
    const phone = "+18455550791";
    const r = await handleInboundSms({ From: phone, To: "+18454157585", Body: "Can you stop by at 5?", MessageSid: "SMtmp1" });
    expect(r.reply).toBe(NOPROMO_CONFIRMATION); // TwiML reply, no HELP in it
    await sendMessage({ to: phone, body: "Hup Up Attractions: Here is our catalog!", kind: "system", event: "catalog_request" });
    const cat = h.sent.find((m) => m.to === phone)!;
    expect(cat.body.endsWith(" Reply STOP to stop, or HELP for help.")).toBe(true);
  });
});
