import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58: a pieced line (e.g. remove_count_one = "You have in your cart" + "one, item") with only
   one piece recorded played that piece and left the other silent; the missing piece is now said in the live voice. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { PROMPTS, composeMixed, loadPromptOverrides } from "@/lib/ivr/prompts";
import * as P from "@/lib/ivr/prompts";

describe("pieced lines: a piece with no recording still speaks", () => {
  it("only 'You have in your cart' recorded: 'one, item' is still said", async () => {
    const [rec] = await db.insert(schema.promptRecordings).values({ promptKey: "remove_count#1", source: "upload", fileName: "a.mp3", contentType: "audio/mpeg", sizeBytes: 10, complete: true } as never).returning();
    await db.insert(schema.voicePrompts).values({ key: "remove_count#1", recordingId: rec.id } as never);
    const out = composeMixed(await loadPromptOverrides(), "remove_count_one", {})!;
    expect(out).toHaveLength(2);
    expect("url" in out[0]).toBe(true);
    expect(out[1]).toEqual({ say: "one, item" });
  });
  it("every piece of every pieced slot has words", () => {
    const f = (P as unknown as { pieceFallbackText: (o: object, k: string) => string }).pieceFallbackText;
    for (const [key, def] of Object.entries(PROMPTS) as [string, { parts?: string[] }][]) {
      for (const k of def.parts ?? []) expect(f({}, k), `${key} ${k}`).not.toBe("");
    }
  });
});
