import { afterEach, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 60 (Dec 2026): the Shabbes cut-off in the middle of a booking, when the closed greeting
   cannot play (waiting for approval on the live line), said "Sorry, that is not a valid selection." although the caller
   pressed nothing wrong. Now it goes straight to the main menu. Simulated call (setup from shabbes-mid-booking). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const real = await orig<typeof import("@/lib/ivr/prompts")>();
  // the closed greeting waiting for approval (as a new or changed greeting would be)
  (real.PROMPTS as unknown as Record<string, { pending?: boolean }>).closed_shabbos_greeting.pending = true;
  return { ...real, loadPromptOverrides: async () => ({}) };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
const PINNED = process.env.HUP_CALENDAR_NOW;
const ENV = process.env.VERCEL_ENV;
afterEach(() => {
  process.env.HUP_CALENDAR_NOW = PINNED;
  if (ENV === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = ENV;
});

describe("item 60: the Shabbes cut-off mid-booking never says 'not a valid selection'", () => {
  it("Friday night, checkout, closed greeting not playable: the main menu, no wrong-key line", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    process.env.HUP_CALENDAR_NOW = "2027-01-15T23:30:00Z"; // Friday, Jan 15, 2027, 6:30 PM: after candle lighting
    process.env.VERCEL_ENV = "production";
    const xml = await handleVoice({ action: "finalize", query: new URLSearchParams(), body: { CallSid: "CAcut60", Digits: "1" }, callSid: "CAcut60", from: "+18455550560" });
    expect(xml).not.toContain("not a valid selection");
    expect(xml).toMatch(/\/api\/voice\/menu<\/Redirect>/);
  });
});
