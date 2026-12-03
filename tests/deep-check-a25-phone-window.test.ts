import { describe, expect, it, vi } from "vitest";

/* Deep check A-25 (Abraham, Dec 2, 2026, 8:40 PM ET): the phone booking window from Admin is connected behind the
   switch "Phone booking window: the phone uses the months or days set in Admin" (Off = three months, as today).
   Simulated call: a date five months ahead is refused while Off and taken once the Owner sets six months and turns it On. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { lastPhoneDate, parseDateInput } from "@/lib/ivr/parse";
import { saveSetting } from "@/lib/settings";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const call = () => handleVoice({ action: "welcome", query: new URLSearchParams(), body: { CallSid: "CAa25w" }, callSid: "CAa25w", from: "+18455550926" });
const TODAY = "2031-01-07";

describe("A-25: the phone booking window from Admin", () => {
  it("Off (default): three months, as today, even with other numbers saved", async () => {
    await saveSetting("phoneBookAheadMonths" as never, "6" as never);
    await call();
    expect(lastPhoneDate(TODAY)).toBe("2031-04-07");
    expect(parseDateInput({ digits: "06072031" } as never, TODAY)).toEqual({ ok: false, reason: "too_far" });
  });
  it("On: the Admin months, or days when set; back to three months when Off again", async () => {
    await saveSetting("phoneWindowFromAdmin" as never, true as never);
    await call();
    expect(lastPhoneDate(TODAY)).toBe("2031-07-07");
    await saveSetting("phoneBookAheadDays" as never, "10" as never);
    await call();
    expect(lastPhoneDate(TODAY)).toBe("2031-01-17");
    expect(lastPhoneDate(TODAY, 3)).toBe("2031-04-07"); // an explicit number of months is never changed
    await saveSetting("phoneWindowFromAdmin" as never, false as never);
    await call();
    expect(lastPhoneDate(TODAY)).toBe("2031-04-07");
  });
});
