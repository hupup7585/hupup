import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const at = (d: Date) => {
  vi.setSystemTime(d);
  process.env.HUP_CALENDAR_NOW = d.toISOString();
};
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  vi.useFakeTimers({ toFake: ["Date"] });
  at(new Date("2026-11-30T20:20:00Z"));
  await seedPhoneCatalog();
});
/* Deep check Nov 30 15:00 C11 (the next item after the same-day cut-off asked quantity for today, skipping the date) and C12 (a stray key on the closed message before candle lighting went to the tone). */
describe("C11, C12 whole calls", () => {
  it("C11: after the same-day cut-off takes today's items out, the next item asks for a date (not qty for today)", async () => {
    at(new Date("2026-11-30T20:20:00Z")); // Mon 3:20 PM ET
    let cut = false;
    const r = await simulateCall({
      sid: "CAprobeA1", from: "+18455550199",
      keys: ["1", "1", "1", null, "1", "1130", "1", "1", "*", "1", "2", null, "1", null],
      before: (a) => { if (!cut && a === "cats") { cut = true; at(new Date("2026-11-30T20:40:00Z")); } else at(new Date(Date.now() + 5000)); },
    });
    const i = r.steps.findIndex((s) => s.action === "balloon-choice" && s.query.includes("p=5"));
    expect(r.steps[i + 1].action, transcript(r)).toBe("date"); // got: qty?p=5&d=2026-11-30, then add -> "too late for today"
  });
  it("C12: a key during the closed message in the 15-minute pre-candle window plays the message again", async () => {
    // Fri Dec 4: inside the closing mode (16 minutes before shkiah = 1 minute before candle lighting, since Dec 1), candles not yet lit
    const { erevCandleLighting } = await import("@/lib/jewish-calendar");
    const { getSettings } = await import("@/lib/settings");
    at(new Date(erevCandleLighting("2026-12-04", (await getSettings()) as never)!.getTime() - 40_000));
    const r = await simulateCall({ sid: "CAprobeA2", from: "+18455550198", keys: ["1", "5", null], before: () => at(new Date(Date.now() + 3000)) });
    const i = r.steps.findIndex((s) => s.action === "closed-key");
    expect(r.steps[i].said.join(" "), transcript(r)).toMatch(/closed now for Shabbes/); // got: no message, straight to the tone (vm-recorded)
  });
});
