import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 27, 9:00 AM, P38 (simulated call): at the Terms step, key 1 texts the Terms link. Pressing 1 again
   sent another text every time. Now it is texted once per call; pressing 1 again plays the same line, no new text. */
const h = vi.hoisted(() => ({ texts: [] as { to: string; event?: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({
  sendSms: async (to: string, _b: string, o?: { event?: string }) => (h.texts.push({ to, event: o?.event }), { sent: true }),
  sendEmail: async () => ({ sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
}));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { simulateCall } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});

describe("deep check 09:00 P38: the Terms link is texted once per call", () => {
  it("key 1 three times at the Terms step: one text, the same line each time; then # goes on", async () => {
    const keys = ["1", "1", "1", null, "1", "0119", "1", "0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "1", "1", "1", "#", null];
    const r = await simulateCall({ sid: "CAp38", from: "+18455550338", keys, before: () => { vi.setSystemTime(new Date(Date.now() + 8000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); } });
    expect(r.problems).toEqual([]);
    expect(h.texts.filter((t) => t.event === "terms_link")).toHaveLength(1);
    // Dec 3, 2026: each press of 1 leads to the approved "has been sent" line (terms-link-sent), with no new text
    const lines = r.steps.filter((s) => s.action === "terms-link-sent").map((s) => s.said.join(" "));
    expect(lines).toHaveLength(3);
    for (const l of lines) expect(l).toContain("A link to our Terms and Conditions has been sent to you.");
    expect(r.steps.some((s) => s.action === "finalize" && s.said.join(" ").includes("Your total is"))).toBe(true);
  });
});
