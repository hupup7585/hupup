import { describe, expect, it, vi } from "vitest";

/* dc1130: decision 45 on the set-up error path (outer catch in handleVoice): the prompts were loaded fine (the shared
 * "Bye for now!" has its recording on the line), but the error goodbye is built with empty prompts, so the computer
 * voice says "Bye for now!" instead of the shared goodbye_bye_for_now recording. */
const h = vi.hoisted(() => ({ overrides: { goodbye_bye_for_now: { recordingId: 4545 }, goodbye_thanks_calling: { recordingId: 4546 }, tech_error: { recordingId: 4547 } } as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));

import { handleVoice } from "@/lib/ivr/flow";

describe("Deep check Nov 30 W: dc1130 decision 45: set-up error path plays the shared recording", () => {
  it("prompts loaded with the shared Bye for now! recording; the step's set-up fails (session read)", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    const xml = await handleVoice({ action: "book", query: new URLSearchParams(), body: { CallSid: "CAerr45b" }, callSid: null as unknown as string, from: "+18455550145" });
    expect(xml).toContain("<Hangup/>");
    expect(xml).toContain("/api/voice-audio/prompt/4545"); // the shared goodbye_bye_for_now recording
    expect(xml).not.toContain(">Bye for now!</Say>");
  });
});
