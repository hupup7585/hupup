import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * P21 (Abraham, Dec 3, 2026, 10:59 PM ET, exact words): Box 18 key 4 (a Thursday kept to Sunday) says the weekend special
 * line (Admin "thuSunWeekendWords", on once these tests passed; off = the line before). Simulated calls.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { PIECE_ALIAS, PROMPTS } from "@/lib/ivr/prompts";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const at = (d: Date) => {
  vi.setSystemTime(d);
  process.env.HUP_CALENDAR_NOW = d.toISOString();
};
const tick = () => at(new Date(Date.now() + 8000));
const ordersOf = async (sid: string) => db.select().from(schema.orders).where(eq(schema.orders.callSid, sid)).orderBy(desc(schema.orders.id));
const LINE = "Good news! Our weekend special was applied for you! You will be charged for only one and a half days, a total of 247 dollars and 50 cents. Your rental will be picked up on Monday, January eighteenth. Please make sure it is ready outside on time.";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  delete process.env.VERCEL_ENV;
  vi.useFakeTimers({ toFake: ["Date"] });
  at(new Date("2027-01-04T16:00:00Z"));
  await saveSetting("offerThuSunOn", true);
  await seedPhoneCatalog();
});

describe("P21: the weekend special line", () => {
  it("on by default (Abraham's Dec 3 rule, once these tests passed)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).thuSunWeekendWords).toBe(true);
  });
  it("Thursday, key 4: the line with the 1.5-day total and the pickup date the booking keeps", async () => {
    at(new Date("2027-01-04T16:00:00Z")); // Monday Jan 4; the Soft Hop (165 dollars) for Thursday Jan 14
    const r = await simulateCall({ sid: "CAws1", from: "+18455552101", keys: ["1", "1", "1", null, "1", "0114", "4", null], before: tick });
    expect(r.problems, transcript(r)).toEqual([]);
    expect(transcript(r)).toContain(LINE);
    expect(transcript(r)).not.toContain("For Thursday to Sunday, you will be charged");
    const [o] = await ordersOf("CAws1");
    expect([o.eventDate, o.pickupDate]).toEqual(["2027-01-14", "2027-01-18"]);
  });
  it("switch off: the line before, as today", async () => {
    await saveSetting("thuSunWeekendWords", false);
    clearSettingsCache();
    at(new Date("2027-01-04T17:00:00Z"));
    const r = await simulateCall({ sid: "CAws2", from: "+18455552102", keys: ["1", "1", "1", null, "1", "0114", "4", null], before: tick });
    expect(r.problems, transcript(r)).toEqual([]);
    expect(transcript(r)).toContain("For Thursday to Sunday, you will be charged for only one and a half days, a total of 247 dollars and 50 cents.");
    expect(transcript(r)).not.toContain("weekend special");
    await saveSetting("thuSunWeekendWords", true);
    clearSettingsCache();
  });
  it("a Chanukah week: key 4 is not offered", async () => {
    at(new Date("2026-11-30T16:00:00Z"));
    const r = await simulateCall({ sid: "CAws3", from: "+18455552103", keys: ["1", "1", "1", null, "1", "1210", "4", null], before: tick });
    expect(transcript(r)).toContain("Thursday, December tenth"); // Box 18 for that Thursday did play
    expect(transcript(r)).not.toContain(PROMPTS.box18_thusun.text.split("{")[0]);
    expect(transcript(r)).not.toContain("weekend special");
  });
  it("the slots ws_a, ws_b, ws_c: exact words, no contractions", () => {
    expect([PROMPTS.ws_a.text, PROMPTS.ws_b.text, PROMPTS.ws_c.text]).toEqual([
      "Good news! Our weekend special was applied for you! You will be charged for only one and a half days, a total of",
      "Your rental will be picked up on",
      "Please make sure it is ready outside on time.",
    ]);
    expect(["thusun_weekend#1", "thusun_weekend#2", "thusun_weekend#3"].map((k) => PIECE_ALIAS[k])).toEqual(["ws_a", "ws_b", "ws_c"]);
    expect(PROMPTS.thusun_weekend.text).not.toMatch(/\w'\w/);
  });
});
