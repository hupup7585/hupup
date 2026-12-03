import { afterAll, describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 10 (M): the closed greeting said only the weekday ("Sunday at 7:45 PM"). Options, both
   off by default: closedGreetingSaysDate (draft words with the date, live only once approved) and reopenNameAfterYomTov
   ("weekday" today, or "Mutze Yom Tov" for the evening a weekday Yom Tov ends). Simulated calls. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { saveSetting } from "@/lib/settings";
import { handleVoice, reopenDay } from "@/lib/ivr/flow";

const PINNED = process.env.HUP_CALENDAR_NOW;
afterAll(() => {
  process.env.HUP_CALENDAR_NOW = PINNED;
  delete process.env.VERCEL_ENV;
});
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");
let n = 0;
const greet = () => {
  const sid = `CAcd${++n}`;
  return handleVoice({ action: "incoming", query: new URLSearchParams(), body: { CallSid: sid }, callSid: sid, from: "+18455550785" }).then(said);
};

describe("deep check Dec 2 item 10: the date in the closed greeting", () => {
  it("default: today's greeting, the weekday only", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    process.env.HUP_CALENDAR_NOW = new Date("2027-01-16T17:00:00Z").toISOString(); // Shabbes Jan 16, 2027
    const t = await greet();
    expect(t).toContain("we will be open again on Mutze Shabbes at");
    expect(t).not.toContain("January");
  });
  it("on (preview): the draft with the date; the live line keeps today's greeting until the draft is approved", async () => {
    await saveSetting("closedGreetingSaysDate" as never, true as never);
    expect(await greet()).toContain("we will be open again on Mutze Shabbes, January sixteenth, at");
    process.env.VERCEL_ENV = "production";
    expect(await greet()).toContain("we will be open again on Mutze Shabbes at");
    delete process.env.VERCEL_ENV;
    await saveSetting("closedGreetingSaysDate" as never, false as never);
  });
  it("Mutze Yom Tov: the evening a weekday Yom Tov ends, only when chosen; Saturday evening stays Mutze Shabbes; midnight is fine", () => {
    const tue = new Date("2027-04-27T23:45:00Z"); // Tuesday 7:45 PM ET
    expect(reopenDay(tue)).toBe("Tuesday");
    expect(reopenDay(tue, true)).toBe("Mutze Yom Tov");
    expect(reopenDay(new Date("2027-01-17T00:45:00Z"), true)).toBe("Mutze Shabbes");
    expect(reopenDay(new Date("2027-01-18T05:00:00Z"))).toBe("Monday"); // midnight Eastern
  });
});
