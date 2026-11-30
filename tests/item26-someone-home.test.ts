import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Item 26 (Abraham, Nov 29, 2026, 10:38 PM; Hark, 12:11 AM ET, final): "Please make sure someone is home to receive it."
 * plays ONCE per call, right after the booking flow confirms the delivery date (the added line), never again after
 * payment. Whole simulated calls on the in-memory database.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { PROMPTS } from "@/lib/ivr/prompts";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});

const HOME = PROMPTS.delivery_someone_home.text;
const lines = (r: CallResult) => r.steps.flatMap((s) => s.said);
const count = (r: CallResult) => lines(r).filter((l) => l.includes(HOME)).length;

describe("item 26: someone-home line once per call, after the added line", () => {
  it("one balloon booked for Tuesday Jan 19, 2027: the added line, then the someone-home line, once", async () => {
    const r = await simulateCall({ sid: "CA26one", from: "+18455552601", keys: ["1", "1", "1", null, "1", "0119", "1"], endCall: false, maxSteps: 60 });
    expect(r.problems, transcript(r)).toEqual([]);
    const all = lines(r);
    const added = all.findIndex((l) => /^Successfully added to your cart:/.test(l));
    expect(added, transcript(r)).toBeGreaterThan(-1);
    expect(all[added + 1], transcript(r)).toBe(HOME);
    expect(count(r)).toBe(1);
  });
  it("a second item on the same call: the someone-home line is not said again", async () => {
    const sid = "CA26two";
    const from = "+18455552602";
    const r = await simulateCall({ sid, from, keys: ["1", "1", "1", null, "1", "0119", "1"], endCall: false, maxSteps: 60 });
    expect(count(r)).toBe(1);
    const last = [...r.steps].reverse().find((s) => /<Gather[^>]*action="([^"]+)"/.test(s.xml))!;
    const action = /<Gather[^>]*action="([^"]+)"/.exec(last.xml)![1].replace(/&amp;/g, "&").replace(/^.*\/api\/voice\//, "");
    const [a, q] = action.split("?");
    // keep shopping: another balloon for the same day
    const r2 = await simulateCall({ sid, from, keys: ["1", "1", "2", null, "1"], start: { action: a, query: q ?? "" }, endCall: false, maxSteps: 60 });
    expect(lines(r2).some((l) => /^Successfully added to your cart:/.test(l)), transcript(r2)).toBe(true);
    expect(count(r2), transcript(r2)).toBe(0);
  });
  it("the words are Abraham's, the same sentence as the texts and emails", async () => {
    const { DELIVERY_SOMEONE_HOME } = await import("@/lib/delivery-someone-home");
    expect(HOME).toBe("Please make sure someone is home to receive it.");
    expect(HOME).toBe(DELIVERY_SOMEONE_HOME);
  });

  it("deep check X6: the first time, the added line and the someone-home line play before the keys (a key cannot cut them off); later added lines stay inside the key menu", async () => {
    const r = await simulateCall({ sid: "CA26x6", from: "+18455552606", keys: ["1", "1", "1", null, "1", "0119", "1"], endCall: false, maxSteps: 60 });
    expect(r.problems, transcript(r)).toEqual([]);
    const step = r.steps.find((s) => s.said.some((l) => l.includes(HOME)))!;
    expect(step, transcript(r)).toBeTruthy();
    const xml = step.xml.replace(/&apos;/g, "'");
    const gather = xml.indexOf("<Gather");
    expect(gather).toBeGreaterThan(-1);
    expect(xml.indexOf(HOME)).toBeGreaterThan(-1);
    expect(xml.indexOf(HOME)).toBeLessThan(gather); // outside the key menu
    expect(xml.indexOf("Successfully added to your cart:")).toBeLessThan(xml.indexOf(HOME)); // right after the added line
    // the keys menu itself still follows on the same screen
    expect(xml.slice(gather)).toContain("press");
  });
});
