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

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { PROMPTS, RERECORD_FROM, fill, loadPromptOverrides } from "@/lib/ivr/prompts";

const BAD = /saturday night|\bmotzei\b|\bmotzaei\b/i;
/* Hark deep check, Nov 30, 1:55 PM ET: the scan only saw words after a quote or ">", so JSX text on its own line
   (Offers page: "delivered Saturday night after Shabbos") was missed. Now every line outside a comment is scanned,
   including JSX text lines, with the other spellings (Saturday evening, Sat night, Motzi, Motza'ei, Moitzei). Names in
   code (hoursMotzeiOpen, motzei_open) have no word edge around the word, so they never match. Nothing is left on
   purpose. */
const SCAN = /saturday (night|evening)|\bsat\.? night|\bmotz[a-z]*\b|\bmoitz[a-z]*\b|\bmotza.ei\b/i;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) && !f.endsWith(".generated.ts") ? [p] : [];
  });
}
/** The lines of a source file without its comments (block, JSX and line comments); strings and JSX text stay. */
export const noComments = (src: string) =>
  src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, (m) => m.replace(/[^\n]/g, ""))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ""))
    .split("\n")
    .map((l) => (/^\s*\/\//.test(l) ? "" : l.replace(/(^|[^:])\/\/\s.*$/, "$1")));
/** Every visible-text line with the old words, as "file:line: text". */
export const oldWordLines = (f: string, src: string) =>
  noComments(src).flatMap((l, i) => (SCAN.test(l) ? [`${f}:${i + 1}: ${l.trim().slice(0, 140)}`] : []));

describe("Mutze Shabbos everywhere (Abraham, Nov 30, 2026, 1:00 PM)", () => {
  it("no text on the website, pay page, texts, emails, Admin or the phone says 'Saturday night' or 'Motzei'", () => {
    const hits = [...files("src/app"), ...files("src/lib"), ...files("src/components")].flatMap((f) => oldWordLines(f, readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
  it("the scan sees JSX text on its own line (the line it missed), strings and error messages, never comments or names", () => {
    const jsx = `<p className="x">\n  A Mutze Shabbos booking is delivered Saturday night after Shabbos.\n</p>`;
    expect(oldWordLines("a.tsx", jsx)).toHaveLength(1);
    expect(oldWordLines("b.ts", `return { ok: false, reason: "Mutze Shabbos is a Saturday night." };`)).toHaveLength(1);
    expect(oldWordLines("c.ts", `const t = "Motzei Shabbos at {time}";`)).toHaveLength(1);
    expect(oldWordLines("d.ts", `// Saturday night note\n/* Motzei */\nconst hoursMotzeiOpen = 1; const motzei_open = 2;`)).toEqual([]);
    expect(oldWordLines("e.tsx", `{/* Saturday night */}<b>Mutze Shabbos</b>`)).toEqual([]);
  });
  it("phone lines: written labels say Mutze Shabbos, spoken words say Mutze Shabbes", () => {
    for (const [k, p] of Object.entries(PROMPTS)) {
      expect(p.text, k).not.toMatch(BAD);
      expect((p as { label?: string }).label ?? "", k).not.toMatch(BAD);
    }
    expect(PROMPTS.mutze_delivery_lead.text).toBe("We will deliver your rental on Mutze Shabbes, starting about two and a half hours after the zman, at {time}.");
    expect(PROMPTS.shabbes_cutoff_part1.text).toContain("one hour after Shabbes, on Mutze Shabbes, at");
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
  it("mutze_delivery_lead, Abraham's 3:01 PM words: Mutze once, the recorded part ends at 'at', {time} live then a period", async () => {
    const t = PROMPTS.mutze_delivery_lead.text;
    expect(t).toBe("We will deliver your rental on Mutze Shabbes, starting about two and a half hours after the zman, at {time}.");
    expect(t.split("{time}")[0].trim()).toBe("We will deliver your rental on Mutze Shabbes, starting about two and a half hours after the zman, at");
    expect(t.split("{time}")[1]).toBe(".");
    expect(fill(t, { time: "7:05 PM" })).toBe("We will deliver your rental on Mutze Shabbes, starting about two and a half hours after the zman, at 7:05 PM.");
    expect(t.match(/Mutze/g)).toHaveLength(1);
    expect(RERECORD_FROM.mutze_delivery_lead.toISOString()).toBe("2026-11-30T20:01:00.000Z");
    // a recording made between the 1:00 PM change and 3:01 PM says "For Mutze Shabbes, ..." and is not played either,
    // and wording saved in Admin before 3:01 PM is not spoken: the new default is
    const between = new Date("2026-11-30T19:00:00Z");
    const [r] = await db.insert(schema.promptRecordings).values({ promptKey: "mutze_delivery_lead", source: "upload", fileName: "one.mp3", contentType: "audio/mpeg", sizeBytes: 10, complete: true, createdAt: between } as never).returning();
    await db.delete(schema.voicePrompts).where(eq(schema.voicePrompts.key, "mutze_delivery_lead"));
    await db.insert(schema.voicePrompts).values({ key: "mutze_delivery_lead", recordingId: r.id, audioUrl: "https://x/one.mp3", text: "For Mutze Shabbes, we will deliver your rental on Mutze Shabbes, starting about two and a half hours after the zman, at {time}.", updatedAt: between } as never);
    const o = await loadPromptOverrides();
    expect(o.mutze_delivery_lead?.recordingId ?? null).toBeNull();
    expect(o.mutze_delivery_lead?.audioUrl ?? null).toBeNull();
    expect(o.mutze_delivery_lead?.text ?? null).toBeNull();
  });
  it("shabbes_cutoff_part1, Abraham's 3:21 PM words: 'on Mutze Shabbes', the recorded part ends at 'at'; older recordings and wording are not used", async () => {
    const t = PROMPTS.shabbes_cutoff_part1.text;
    expect(t).toBe("Shabbes is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Shabbes, on Mutze Shabbes, at");
    expect(t.endsWith(" at")).toBe(true);
    // the whole line it is part 1 of says the same words, then the time spoken live
    expect(PROMPTS.shabbes_cutoff_saved.text.startsWith(`${t} {time}.`)).toBe(true);
    expect(RERECORD_FROM.shabbes_cutoff_part1.toISOString()).toBe("2026-11-30T20:21:00.000Z");
    expect(RERECORD_FROM.shabbes_cutoff_saved.toISOString()).toBe("2026-11-30T20:21:00.000Z");
    const before = new Date("2026-11-30T20:00:00Z"); // after the 1:00 PM change, before 3:21 PM: the old words
    const [r] = await db.insert(schema.promptRecordings).values({ promptKey: "shabbes_cutoff_part1", source: "upload", fileName: "p1.mp3", contentType: "audio/mpeg", sizeBytes: 10, complete: true, createdAt: before } as never).returning();
    await db.delete(schema.voicePrompts).where(eq(schema.voicePrompts.key, "shabbes_cutoff_part1"));
    await db.insert(schema.voicePrompts).values({ key: "shabbes_cutoff_part1", recordingId: r.id, audioUrl: "https://x/p1.mp3", text: "Shabbes is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Shabbes, Mutze Shabbes, at", updatedAt: before } as never);
    const o = await loadPromptOverrides();
    expect(o.shabbes_cutoff_part1?.recordingId ?? null).toBeNull();
    expect(o.shabbes_cutoff_part1?.audioUrl ?? null).toBeNull();
    expect(o.shabbes_cutoff_part1?.text ?? null).toBeNull();
  });
});
