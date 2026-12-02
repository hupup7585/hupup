import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9C item 30 (Abraham, Dec 2, 2026): Phone settings > Hotline Voice. Only the Chirp3 HD voices Twilio accepts;
   blank = today's voice (IVR_VOICE, Puck). Owner only, in the settings history, with Undo. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { readFileSync } from "node:fs";
import { handleVoice } from "@/lib/ivr/flow";
import { getSettings } from "@/lib/settings";
import { saveHotlineVoiceAction, undoHotlineVoiceAction } from "@/app/admin/(app)/phone/settings/voice-actions";

const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: "CA930" }, callSid: "CA930", from: "+18455550930" });
const voices = (xml: string) => [...new Set([...xml.matchAll(/<Say voice="([^"]+)"/g)].map((m) => m[1]))];
const form = (v: string) => {
  const f = new FormData();
  f.set("hotlineVoice", v);
  return f;
};

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  delete process.env.IVR_VOICE;
});

describe("9C item 30: hotline voice", () => {
  it("default is today's: Puck", async () => {
    expect((await getSettings()).hotlineVoice).toBe("");
    expect(voices(await call("menu"))).toEqual(["Google.en-US-Chirp3-HD-Puck"]);
  });
  it("Kore chosen: lines with no recording are said in Kore; Undo goes back to Puck", async () => {
    await expect(saveHotlineVoiceAction(form("Google.en-US-Chirp3-HD-Kore"))).rejects.toThrow(/Saved/);
    expect(voices(await call("menu"))).toEqual(["Google.en-US-Chirp3-HD-Kore"]);
    await expect(undoHotlineVoiceAction()).rejects.toThrow(/Undone/);
    expect(voices(await call("menu"))).toEqual(["Google.en-US-Chirp3-HD-Puck"]);
  });
  it("speed: 1.2 wraps lines with no recording in a 120% rate; 1 (default) leaves them as today; out of range saves nothing", async () => {
    expect((await getSettings()).hotlineVoiceRate).toBe("1");
    expect(await call("menu")).not.toContain("<prosody");
    const f = form("");
    f.set("hotlineVoiceRate", "1.2");
    await expect(saveHotlineVoiceAction(f)).rejects.toThrow(/Saved/);
    const xml = await call("menu");
    expect(xml).toContain('<prosody rate="120%">For reservations and bookings, press 1.</prosody>');
    f.set("hotlineVoiceRate", "3");
    await expect(saveHotlineVoiceAction(f)).rejects.toThrow(/from 0.75 to 1.5/);
    f.set("hotlineVoiceRate", "1"); // (Undo groups saves made within 10 seconds, so the test saves back instead)
    await expect(saveHotlineVoiceAction(f)).rejects.toThrow(/Saved/);
    expect(await call("menu")).not.toContain("<prosody");
  });
  it("a voice not on the list saves nothing", async () => {
    await expect(saveHotlineVoiceAction(form("Google.en-US-Chirp3-HD-Achird"))).rejects.toThrow(/choose one of the voices/);
    expect((await getSettings()).hotlineVoice).toBe("");
  });
  it("Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/settings/voice-actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(2);
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner()");
  });
});
