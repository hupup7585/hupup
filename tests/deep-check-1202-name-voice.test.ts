import { describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 23: names and live lines were always Puck. Admin "nameVoice" (default Puck, today):
   the name audio is made in the chosen voice, and audio made in another voice is never reused. */
const h = vi.hoisted(() => ({ voices: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/prompt-recordings", async (orig) => ({
  ...(await orig<typeof import("@/lib/prompt-recordings")>()),
  synthesize: async (_t: string, voice: string) => {
    h.voices.push(voice);
    return Buffer.from(`audio-${voice}`);
  },
}));

import { keyFor, NAME_VOICE, nameVoiceAudio } from "@/lib/name-voice";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

describe("deep check Dec 2 item 23: the voice for names", () => {
  it("default is today's (Puck), with the same kept-copy name as before", () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).nameVoice).toBe(NAME_VOICE);
    expect(keyFor("Cohen", 1)).toBe(keyFor("Cohen", 1, "en-US-Chirp3-HD-Puck"));
  });
  it("made in Puck, then kept", async () => {
    await nameVoiceAudio("Cohen", 1);
    await nameVoiceAudio("Cohen", 1);
    expect(h.voices).toEqual(["en-US-Chirp3-HD-Puck"]);
  });
  it("switched to Achird: made again in Achird (the Puck copy is not reused)", async () => {
    await saveSetting("nameVoice", "en-US-Chirp3-HD-Achird");
    expect(String(await nameVoiceAudio("Cohen", 1))).toBe("audio-en-US-Chirp3-HD-Achird");
    expect(h.voices).toEqual(["en-US-Chirp3-HD-Puck", "en-US-Chirp3-HD-Achird"]);
  });
  it("a value that is not a Google voice name is ignored (Puck)", async () => {
    await saveSetting("nameVoice", "Polly.Matthew");
    await nameVoiceAudio("Levi", 1);
    expect(h.voices.at(-1)).toBe("en-US-Chirp3-HD-Puck");
  });
});
