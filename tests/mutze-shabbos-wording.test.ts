import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/* Abraham, Nov 30, 2026, 1:00 PM ET (final, whole system): "Every time it applies Saturday night, change it to Mutze
 * Shabbes." Written text says "Mutze Shabbos", spoken phone text "Mutze Shabbes"; "Motzei Shabbes / Shabbos" become the
 * same "Mutze" spelling. No customer-facing or Admin text says "Saturday night" or "Motzei" (code comments and names
 * are not text). The three phone lines whose words changed play the new words in the live voice until re-recorded. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { PROMPTS, RERECORD_FROM, loadPromptOverrides } from "@/lib/ivr/prompts";

const BAD = /saturday night|\bmotzei\b|\bmotzaei\b/i;
/** Known left for Hark (the words would read as nonsense if replaced): file -> text. */
const LEFT_FOR_HARK: Record<string, string> = { "src/lib/staff-mutze.ts": "Mutze Shabbos is a Saturday night." };

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) && !f.endsWith(".generated.ts") ? [p] : [];
  });
}
/** The text of a source file without its comments (strings and JSX text stay). */
const noComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => (/^\s*\/\//.test(l) ? "" : l.replace(/\s\/\/\s.*$/, ""))).join("\n");

describe("Mutze Shabbos everywhere (Abraham, Nov 30, 2026, 1:00 PM)", () => {
  it("no text on the website, pay page, texts, emails, Admin or the phone says 'Saturday night' or 'Motzei'", () => {
    const hits: string[] = [];
    for (const f of [...files("src/app"), ...files("src/lib"), ...files("src/components")]) {
      for (const line of noComments(readFileSync(f, "utf8")).split("\n")) {
        // only inside a string or JSX text, never a name like hoursMotzeiOpen
        const m = /["'`>][^"'`<]*?(saturday night|\bmotzei\b|\bmotzaei\b)[^"'`<]*/i.exec(line);
        if (!m) continue;
        if (LEFT_FOR_HARK[f] && line.includes(LEFT_FOR_HARK[f])) continue;
        hits.push(`${f}: ${m[0].trim().slice(0, 120)}`);
      }
    }
    expect(hits).toEqual([]);
  });
  it("phone lines: written labels say Mutze Shabbos, spoken words say Mutze Shabbes", () => {
    for (const [k, p] of Object.entries(PROMPTS)) {
      expect(p.text, k).not.toMatch(BAD);
      expect((p as { label?: string }).label ?? "", k).not.toMatch(BAD);
    }
    expect(PROMPTS.mutze_delivery_lead.text).toBe("For Mutze Shabbes, we will deliver your rental on Mutze Shabbes, starting about two and a half hours after the zman, at {time}.");
    expect(PROMPTS.shabbes_cutoff_part1.text).toContain("one hour after Shabbes, Mutze Shabbes, at");
  });
  it("a changed line's old recording is not played (the live voice says the new words); a new upload is", async () => {
    const old = new Date(RERECORD_FROM.mutze_delivery_lead.getTime() - 86_400_000);
    const fresh = new Date(RERECORD_FROM.shabbes_cutoff_part1.getTime() + 60_000);
    const [a] = await db.insert(schema.promptRecordings).values({ promptKey: "mutze_delivery_lead", source: "upload", fileName: "old.mp3", contentType: "audio/mpeg", sizeBytes: 10, complete: true, createdAt: old } as never).returning();
    const [b] = await db.insert(schema.promptRecordings).values({ promptKey: "shabbes_cutoff_part1", source: "upload", fileName: "new.mp3", contentType: "audio/mpeg", sizeBytes: 10, complete: true, createdAt: fresh } as never).returning();
    await db.insert(schema.voicePrompts).values([{ key: "mutze_delivery_lead", recordingId: a.id, audioUrl: "https://x/old.mp3" } as never, { key: "shabbes_cutoff_part1", recordingId: b.id, audioUrl: "https://x/new.mp3" } as never]);
    const o = await loadPromptOverrides();
    expect(o.mutze_delivery_lead?.recordingId ?? null).toBeNull();
    expect(o.mutze_delivery_lead?.audioUrl ?? null).toBeNull();
    expect(o.shabbes_cutoff_part1?.recordingId).toBe(b.id);
  });
});
