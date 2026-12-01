import { describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 22: on the "customer service is closed" message (bookings key 0 after hours), pound skips
   to the tone as on every voicemail greeting (it said "not a valid selection" and replayed the message, with no
   limit). Wrong keys replay the message at most 3 times, then the tone. Simulated call. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAcs22", fromNumber: "+18455550622", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAcs22", ...body }, callSid: "CAcs22", from: "+18455550622" });
const plain = (x: string) => x.replace(/&apos;/g, "'").replace(/&amp;/g, "&");

describe("Hotline A item 22: pound on the customer-service-closed message", () => {
  it("pound: straight to the tone (the recording), never 'not a valid selection'", async () => {
    const xml = plain(await call("cs-closed-key", { Digits: "#" }));
    expect(xml).toMatch(/<Record [^>]*playBeep="true"/);
    expect(xml).not.toContain(PROMPTS.not_valid.text);
  });
  it("wrong keys replay the message at most 3 times, then the tone", async () => {
    let q = "";
    for (let i = 1; i <= 3; i++) {
      const xml = plain(await call("cs-closed-key", { Digits: "7" }, q));
      expect(xml).toContain(PROMPTS.not_valid.text);
      const next = xml.match(/<Redirect method="POST">[^<]*\/api\/voice\/(cs-closed[^<]*)<\/Redirect>/)?.[1];
      expect(next).toBe(`cs-closed?n=${i}`);
      const again = plain(await call("cs-closed", {}, `n=${i}`));
      expect(again).toContain(`cs-closed-key?n=${i}`);
      q = `n=${i}`;
    }
    const last = plain(await call("cs-closed-key", { Digits: "7" }, q));
    expect(last).toMatch(/<Record /);
    expect(last).not.toContain(PROMPTS.not_valid.text);
  });
  it("1 and star still work as before", async () => {
    expect(plain(await call("cs-closed-key", { Digits: "1" }))).toContain("/api/voice/cats");
    expect(plain(await call("cs-closed-key", { Digits: "*" }))).toContain("/api/voice/book");
  });
});
