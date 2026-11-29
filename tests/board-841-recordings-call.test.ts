import { beforeAll, describe, expect, it, vi } from "vitest";

/* Abraham's 8:41 PM test call, check 1 (computer voice instead of the uploaded recordings): with a recording on EVERY
   phone line, the booking path he called (bounce house list, laser tag list, an item, the date, the added screen)
   plays the recordings; whatever is still the computer voice is listed (dynamic parts: names, dates, prices). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const real = await orig<typeof import("@/lib/ivr/prompts")>();
  const all = Object.fromEntries(Object.keys(real.PROMPTS).filter((k) => !real.RETIRED_PROMPTS.has(k) && !k.startsWith("whole_")).map((k) => [k, { text: null, audioUrl: `https://rec.example/${k}.mp3`, recordingId: 1 }]));
  return { ...real, loadPromptOverrides: async () => all };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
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

describe("8:41 PM check 1: recordings on every line", () => {
  it("the booking path plays the recordings; the computer voice says only what has no recording slot", async () => {
    const sayOnly = new Map<string, string[]>();
    for (const [name, keys] of [
      ["bounce house list and an item", ["1", "1", "1", null, "1", "0202", "1", null]],
      ["laser tag list and an item", ["1", "2", "1", null, "1", "0203", "1", null]],
    ] as const) {
      const r = await simulateCall({ sid: `CA841${name.length}`, from: `+184555608${name.length}`, keys: [...keys], before: () => vi.setSystemTime(new Date(Date.now() + 8000)) } as never);
      for (const s of r.steps) {
        const says = [...s.xml.matchAll(/<Say[^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
        if (says.length) sayOnly.set(`${name}: ${s.action.split("?")[0]}`, says);
      }
    }
    console.log("COMPUTER VOICE STILL USED:\n" + [...sayOnly].map(([k, v]) => `- ${k}: ${v.join(" | ")}`).join("\n"));
    // Fixed lines (no changing parts) always play their recording; lines with changing parts (item, number, price) play
    // their recorded pieces and the computer voice only for a piece with no recording yet (pieces are not recorded here)
    // Abraham's examples: none of these whole lines may be the computer voice when they have a recording
    const all = [...sayOnly.values()].flat().join(" | ");
    for (const line of ["We did not get your choice. Please try again.", "Here are our laser tag sets.", "To go to your shopping cart, press 0."]) expect(all).not.toContain(line);
  });
});
