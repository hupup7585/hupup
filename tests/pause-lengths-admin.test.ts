import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan 9A item 8 (Abraham, Dec 2, 2026): the fixed pauses' lengths in Admin (half 500 ms, short 750 ms, the gap
 * before "Bye for now!" 300 ms). Today's lengths play today's files; another length plays a silent clip of that length.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { ensureSession } from "@/lib/ivr/session";
import { silencePath, silenceWav } from "@/lib/ivr/silence";
import { GET } from "@/app/api/voice-audio/silence/[ms]/route";

const sid = "CApauses";
const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: sid }, callSid: sid, from: "+18455550133" });
const set = (k: string, v: string) => saveSetting(k as never, v as never, null, "test");

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await ensureSession(sid, "+18455550133");
});

describe("9A item 8: pause lengths", () => {
  it("today: the main menu's half pauses play pause-500ms.wav", async () => {
    const xml = await call("menu");
    expect(xml).toContain("/audio/pause-500ms.wav");
    expect(xml).not.toContain("/api/voice-audio/silence/");
  });
  it("a half pause of 800 ms plays an 800 ms clip, inside the menu's key wait too", async () => {
    await set("timerHalfPauseMs", "800");
    const xml = await call("menu");
    expect(xml).toContain("/api/voice-audio/silence/800");
    expect(xml).not.toContain("/audio/pause-500ms.wav");
    await set("timerHalfPauseMs", "500");
  });
  it("the gap before Bye for now: 300 ms file today; 1200 from Admin", async () => {
    const t0 = String(Date.now() - 60_000);
    const call2 = (a: string, q: Record<string, string>) => handleVoice({ action: a, query: new URLSearchParams(q), body: { CallSid: sid }, callSid: sid, from: "+18455550133" });
    expect(await call2("no-key", { to: "menu", np: "3", t0 })).toContain("/audio/pause-300ms.wav");
    await set("timerByeGapMs", "1200");
    expect(await call2("no-key", { to: "menu", np: "3", t0 })).toContain("/api/voice-audio/silence/1200");
    await set("timerByeGapMs", "300");
  });
  it("the silent clip: the same format as the files, exactly that long; out-of-range lengths are refused", async () => {
    const w = silenceWav(800);
    expect(new TextDecoder().decode(w.slice(0, 4))).toBe("RIFF");
    expect(new DataView(w.buffer).getUint32(24, true)).toBe(8000);
    expect(w.length - 44).toBe(800 * 8 * 2); // 8 samples a millisecond, 2 bytes each
    expect(silencePath(500)).toBe("/audio/pause-500ms.wav");
    expect(silencePath(1234)).toBe("/api/voice-audio/silence/1234");
    const ok = await GET(new Request("https://x/"), { params: Promise.resolve({ ms: "800" }) });
    expect(ok.headers.get("Content-Type")).toBe("audio/wav");
    expect((await ok.arrayBuffer()).byteLength).toBe(44 + 12800);
    expect((await GET(new Request("https://x/"), { params: Promise.resolve({ ms: "99999" }) })).status).toBe(404);
  });
});
