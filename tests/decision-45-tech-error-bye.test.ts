import { describe, expect, it, vi } from "vitest";

/* Decision 45 / V39-9 (Abraham, Nov 29, 2026, 10:14 PM ET): the technical-error goodbye ends with the shared "Bye for
 * now!" recording (slot goodbye_bye_for_now), played right after "Thank you for calling Hup Up Attractions", the same
 * as the other goodbyes. No new recording. Simulated calls that hit the error path (a broken session read). */
const h = vi.hoisted(() => ({ overrides: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));

import { PROMPTS } from "@/lib/ivr/prompts";
import { handleVoice } from "@/lib/ivr/flow";

const brokenCall = () => handleVoice({ action: "book", query: new URLSearchParams(), body: { CallSid: "CAerr45" }, callSid: null as unknown as string, from: "+18455550145" });

describe("decision 45: technical-error goodbye", () => {
  it("the error line, 'Thank you for calling Hup Up Attractions', then 'Bye for now!', then the call ends", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    const xml = await brokenCall();
    const oops = xml.indexOf("Our phone system is having a technical problem right now.");
    const thanks = xml.indexOf(PROMPTS.goodbye_thanks_calling.text);
    const bye = xml.indexOf(PROMPTS.goodbye_bye_for_now.text);
    expect(oops).toBeGreaterThanOrEqual(0);
    expect(thanks).toBeGreaterThan(oops);
    expect(bye).toBeGreaterThan(thanks);
    expect(xml.indexOf("<Hangup/>")).toBeGreaterThan(bye);
    expect(PROMPTS.goodbye_bye_for_now.text).toBe("Bye for now!");
  });
});
