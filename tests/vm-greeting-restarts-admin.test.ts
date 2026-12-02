import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9A item 7 (Abraham, Dec 2, 2026): how many times a key starts a voicemail greeting over (3 today), in Admin. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { ensureSession } from "@/lib/ivr/session";
import { configDef } from "@/lib/config-registry";

const sid = "CAvmrestart";
const call = (n: number) => handleVoice({ action: "vm-greeting-key", query: new URLSearchParams({ x: "2", n: String(n) }), body: { CallSid: sid, Digits: "5" }, callSid: sid, from: "+18455550144" });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await ensureSession(sid, "+18455550144");
});

describe("9A item 7: voicemail greeting restarts", () => {
  it("3 today: keys 1 to 3 start it over (a new greeting with n+1), the 4th goes to the tone", async () => {
    expect(await call(2)).toContain("n=3");
    const fourth = await call(3);
    expect(fourth).not.toContain("<Gather");
    expect(fourth).toContain("<Record");
  });
  it("1 from Admin: one restart only; 0: the tone straight away", async () => {
    await saveSetting("timerVmGreetingRestarts" as never, "1" as never, null, "test");
    expect(await call(0)).toContain("n=1");
    expect(await call(1)).not.toContain("<Gather");
    await saveSetting("timerVmGreetingRestarts" as never, "0" as never, null, "test");
    expect(await call(0)).not.toContain("<Gather");
    expect(configDef("timerVmGreetingRestarts")!.mode).toBe("edit");
  });
});
