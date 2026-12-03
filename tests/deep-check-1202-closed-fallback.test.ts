import { afterAll, describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 9 (M): on the live line, a closed greeting still waiting for Abraham's OK let Shabbos
   callers go on to the menus. Owner's choice closedGreetingFallback: "menu" (today) or "voicemail" (the general
   voicemail's own greeting and the tone). Simulated calls on Shabbes Sat Jan 16, 2027, noon ET. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const real = await orig<typeof import("@/lib/ivr/prompts")>();
  (real.PROMPTS.closed_shabbos_greeting as { pending?: boolean }).pending = true; // as if it still waited
  return { ...real, loadPromptOverrides: async () => ({}) };
});

import { getSettings, saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";

const PINNED = process.env.HUP_CALENDAR_NOW;
afterAll(() => {
  process.env.HUP_CALENDAR_NOW = PINNED;
  delete process.env.VERCEL_ENV;
});
const call = (sid: string, action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: sid }, callSid: sid, from: "+18455550784" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

describe("deep check Dec 2 item 9: closed greeting waiting on Shabbes", () => {
  it("default menu: the call goes on (today); voicemail: the general voicemail", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    process.env.HUP_CALENDAR_NOW = new Date("2027-01-16T17:00:00Z").toISOString();
    process.env.VERCEL_ENV = "production";
    expect((await getSettings()).closedGreetingFallback).toBe("menu");
    const a = await call("CAcg1", "incoming");
    expect(redirect(a)).not.toBe("voicemail?x=9");
    await saveSetting("closedGreetingFallback" as never, "voicemail" as never);
    expect(redirect(await call("CAcg2", "incoming"))).toBe("voicemail?x=9");
    await saveSetting("closedGreetingFallback" as never, "menu" as never);
  });
});
