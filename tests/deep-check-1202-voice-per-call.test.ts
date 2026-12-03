import { describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 7 (M): the hotline voice and speed were kept in one shared variable, so two calls
   answered at the same moment (or a voice saved mid-call) could speak in each other's voice. Now each reply keeps its
   own. Two simulated steps at once, each reading a different voice, the first one slower. */
const h = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...(await real.getSettings()), hotlineVoice: (globalThis as { __voice?: string }).__voice ?? "" }) };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({
  ...(await orig<typeof import("@/lib/ivr/prompts")>()),
  // the first call is slower after its voice was chosen: the second call's voice is chosen in between
  loadPromptOverrides: async () => (h.n++ === 0 ? await new Promise((r) => setTimeout(r, 200)) : null, {}),
}));

import { handleVoice } from "@/lib/ivr/flow";

const voices = (xml: string) => [...new Set([...xml.matchAll(/<Say voice="([^"]+)"/g)].map((m) => m[1]))];
const step = (sid: string) => handleVoice({ action: "menu", query: new URLSearchParams(), body: { CallSid: sid }, callSid: sid, from: "+18455550783" });

describe("deep check Dec 2 item 7: each call keeps its own voice", () => {
  it("two steps at once with different voices each speak in their own", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    const g = globalThis as { __voice?: string };
    g.__voice = "Google.en-US-Chirp3-HD-Kore";
    const a = step("CAv1");
    await new Promise((r) => setTimeout(r, 50));
    g.__voice = "Google.en-US-Chirp3-HD-Puck";
    const b = step("CAv2");
    const [xa, xb] = await Promise.all([a, b]);
    expect(voices(xb)).toEqual(["Google.en-US-Chirp3-HD-Puck"]);
    expect(voices(xa)).toEqual(["Google.en-US-Chirp3-HD-Kore"]);
  });
});
