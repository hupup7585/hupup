import { beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 6 (M): every phone step read every recording row again. Admin phoneCacheSeconds
   (0 = off, today) keeps the loaded list; any change (a new wording, "Use this one", a new upload) is seen at once. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { loadPromptOverrides, _resetPromptCacheForTests } from "@/lib/ivr/prompts";

// counts full reads: the full read is the only one that selects every voice_prompts row through the query builder
const spy = vi.spyOn(db, "select");
const fullReads = () => spy.mock.calls.length;

describe("deep check Dec 2 item 6: the phone recordings list", () => {
  beforeEach(async () => {
    _resetPromptCacheForTests();
    await db.delete(schema.voicePrompts);
  });
  it("default is today's: off, every step reads everything", async () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).phoneCacheSeconds).toBe("0");
    await loadPromptOverrides();
    const n = fullReads();
    await loadPromptOverrides();
    expect(fullReads()).toBeGreaterThan(n);
  });
  it("30 seconds: two steps read everything once, and a change is seen on the very next step", async () => {
    await saveSetting("phoneCacheSeconds", "30");
    await db.insert(schema.voicePrompts).values({ key: "greeting", text: "Hello one" } as never);
    await loadPromptOverrides(); // learns the setting
    const first = await loadPromptOverrides(); // builds and keeps it
    const n = fullReads();
    const second = await loadPromptOverrides();
    expect(second).toBe(first);
    expect(fullReads()).toBe(n);
    // an Admin wording change (or "Use this one", which changes the same row) reaches the next step
    await db.update(schema.voicePrompts).set({ text: "Hello two" } as never);
    const third = await loadPromptOverrides();
    expect(third).not.toBe(first);
    expect((third as Record<string, { text?: string | null }>).greeting?.text).toBe("Hello two");
  });
  it("after the time is up it reads again; turned off it reads every time again", async () => {
    await saveSetting("phoneCacheSeconds", "30");
    await loadPromptOverrides();
    const a = await loadPromptOverrides();
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 31_000);
    expect(await loadPromptOverrides()).not.toBe(a);
    vi.restoreAllMocks();
    await saveSetting("phoneCacheSeconds", "0");
    const b = await loadPromptOverrides();
    expect(await loadPromptOverrides()).not.toBe(b);
  });
});
