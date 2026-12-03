import { describe, expect, it, vi } from "vitest";

/*
 * Long list C (Dec 3, 2026): four counts that were fixed in the code are now Phone timing settings in Admin, each
 * starting at today's number: months ahead the phone books (3), outside-area tries (3), typed-number tries (3) and
 * spoken-answer tries before the help line (3). In-memory database; simulated calls.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { getSettings, saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { lastPhoneDate } from "@/lib/ivr/parse";
import { PHONE_TIMERS } from "@/lib/ivr/timers";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAcount", ...body }, callSid: "CAcount", from: "+18455550779" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const KEYS = ["timerPhoneMonthsAhead", "timerFieldTries", "timerTypedNumberTries", "timerOutsideAreaTries"];

describe("phone counts editable in Admin", () => {
  it("each starts at today's number (3) with an explanation", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    const s = (await getSettings()) as Record<string, unknown>;
    for (const k of KEYS) {
      expect(s[k]).toBe("3");
      expect(PHONE_TIMERS.find((t) => t.key === k)?.label).toMatch(/a count, not seconds/);
      expect((CONFIG_EXPLANATIONS as Record<string, unknown>)[k]).toBeTruthy();
    }
  });
  it("months ahead: 3 to start; 6 from Admin moves the last bookable date; a number out of range keeps 3", async () => {
    await call("menu");
    expect(lastPhoneDate("2026-11-20")).toBe("2027-02-20");
    await saveSetting("timerPhoneMonthsAhead" as never, "6" as never);
    await call("menu");
    expect(lastPhoneDate("2026-11-20")).toBe("2027-05-20");
    await saveSetting("timerPhoneMonthsAhead" as never, "99" as never);
    await call("menu");
    expect(lastPhoneDate("2026-11-20")).toBe("2027-02-20");
    await saveSetting("timerPhoneMonthsAhead" as never, "3" as never);
  });
  it("outside-area wrong keys: the third goes to customer service by default; with 2, the second does", async () => {
    expect(redirect(await call("addr-outside-choice", { Digits: "5" }, "r=1"))).toBe("addr-outside?r=2");
    expect(redirect(await call("addr-outside-choice", { Digits: "5" }, "r=2"))).not.toMatch(/^addr-outside/);
    await saveSetting("timerOutsideAreaTries" as never, "2" as never);
    expect(redirect(await call("addr-outside-choice", { Digits: "5" }, "r=1"))).not.toMatch(/^addr-outside/);
  });
  it("typed number not valid: the third goes back by default; with 5 the third asks again", async () => {
    expect(redirect(await call("tx-heard", { Digits: "12" }, "p=cat&t=2"))).toMatch(/^tx-which/);
    await saveSetting("timerTypedNumberTries" as never, "5" as never);
    expect(redirect(await call("tx-heard", { Digits: "12" }, "p=cat&t=2"))).toMatch(/^tx-enter\?.*t=3/);
  });
});
