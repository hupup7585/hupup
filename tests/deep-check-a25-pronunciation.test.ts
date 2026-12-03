import { describe, expect, it, vi } from "vitest";

/* Deep check A-25 (Abraham, Dec 2, 2026, 8:40 PM ET): the phone pronunciation list is connected. Each call reads it;
   with nothing saved it is today's two words, so the live voice says exactly what it said before. Simulated call. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice, spokenSpelling } from "@/lib/ivr/flow";
import { applyPronunciations, DEFAULT_PRONUNCIATIONS } from "@/lib/pronunciation";
import { saveSetting } from "@/lib/settings";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const call = () => handleVoice({ action: "welcome", query: new URLSearchParams(), body: { CallSid: "CAa25" }, callSid: "CAa25", from: "+18455550925" });

describe("A-25: the pronunciation list on the phone", () => {
  it("today's two words, exactly as the phone said them before", () => {
    const old = (t: string) => t.replace(/Chanukah/g, "Hanukkah").replace(/Chol Hamoed/g, "Hola moed");
    const line = "Open Chanukah and Chol Hamoed; Chanukah again. chanukah stays.";
    expect(applyPronunciations(line, DEFAULT_PRONUNCIATIONS)).toBe(old(line));
  });
  it("a call uses the saved list; nothing saved = today's", async () => {
    await call();
    expect(spokenSpelling("Chanukah Purim")).toBe("Hanukkah Purim");
    await saveSetting("pronunciations" as never, JSON.stringify([{ written: "Purim", spoken: "Poorim", on: true }, { written: "Chanukah", spoken: "Hanukkah", on: false }]) as never);
    await call();
    expect(spokenSpelling("Chanukah Purim")).toBe("Chanukah Poorim");
    await saveSetting("pronunciations" as never, "" as never);
    await call();
    expect(spokenSpelling("Chanukah Purim")).toBe("Hanukkah Purim");
  });
});
