import { beforeEach, describe, expect, it, vi } from "vitest";

/* O-10 (deep check, Dec 2, 2026): Twilio has no API for its HELP reply (Console only), so the Admin HELP words reach
   customers through an Admin switch: helpReplyByApp (off by default = today, Twilio answers HELP). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/sms", async (orig) => ({ ...(await orig<typeof import("@/lib/sms")>()), sendMessage: async () => ({ sent: true, messageId: 0 }) }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { publishNow } from "@/lib/setting-publish";
import { HELP_REPLY, handleInboundSms } from "@/lib/sms-inbound";

process.env.TWILIO_PHONE_NUMBER = "+18454157585";
let n = 0;
let phone = "";
const text = (Body: string) => handleInboundSms({ From: phone, To: "+18454157585", Body, MessageSid: `SMo10${++n}` });
beforeEach(() => {
  phone = `+1845559${String(1000 + ++n).slice(-4)}`;
});

describe("HELP answered by the app (switch)", () => {
  it("off (default): Twilio answers HELP, the app sends nothing (no double reply)", async () => {
    expect(SETTING_DEFAULTS.helpReplyByApp).toBe(false);
    expect((await text("HELP")).reply).toBe(null);
  });
  it("on: the app answers HELP with today's words, or the Admin HELP words when set", async () => {
    await publishNow("helpReplyByApp", "true", null, "test");
    clearSettingsCache();
    expect((await text("HELP")).reply).toBe(HELP_REPLY);
  });
});
