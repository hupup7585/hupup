import { describe, expect, it, vi } from "vitest";

/* Deep check addenda 2 and 3 (Abraham, Dec 2, 2026, 10:49 and 10:50 PM): every choice of every selector shows in
   Admin with a plain-English label and a one-line note, the choice on now and the default marked; each one saves. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { configDefs } from "@/lib/config-registry";
import { CHOICE_LABELS, choiceLabel } from "@/lib/choice-labels";
import { publishDraft, saveDraft } from "@/lib/config-versions";
import { getSettings } from "@/lib/settings";

/** docs/style-guide-capitals.md rule 4: abbreviations that keep their capitals */
const ABBREVIATIONS = new Set(["SMS", "FAQ", "NY", "AM", "PM", "ID", "PDF", "URL", "ZIP", "USA", "JPG", "PNG", "GIF", "HTTP", "PIN", "CSV"]);
const SMALL = new Set(["a", "an", "the", "and", "but", "or", "nor", "for", "to", "at", "by", "in", "of", "on", "up", "as", "per", "via", "so", "yet", "off", "with"]);
const choiceDefs = configDefs().filter((d) => d.type === "choice");

describe("every choice is labeled", () => {
  it("each choice setting has a label and a note for every choice", () => {
    expect(choiceDefs.length).toBeGreaterThan(25);
    for (const d of choiceDefs) for (const c of d.choices ?? []) {
      const l = CHOICE_LABELS[d.key]?.[c];
      expect(l, `${d.key}: ${c}`).toBeTruthy();
      expect(l!.label.length, `${d.key}: ${c}`).toBeGreaterThan(0);
      expect(l!.note.length, `${d.key}: ${c}`).toBeGreaterThan(5);
    }
  });
  it("labels are Title Case with no all-caps words, notes are sentences", () => {
    for (const [k, m] of Object.entries(CHOICE_LABELS)) for (const [c, l] of Object.entries(m)) {
      const words = l.label.split(/\s+/);
      words.forEach((w, i) => {
        const bare = w.replace(/[^A-Za-z]/g, "");
        if (!bare || /^\d/.test(w)) return;
        if (i > 0 && i < words.length - 1 && SMALL.has(bare.toLowerCase())) expect(bare, `${k}.${c}: ${l.label}`).toBe(bare.toLowerCase());
        else expect(bare[0], `${k}.${c}: ${l.label}`).toBe(bare[0].toUpperCase());
        if (bare.length > 1 && !ABBREVIATIONS.has(bare)) expect(bare, `${k}.${c}`).not.toBe(bare.toUpperCase());
      });
      expect(l.note, `${k}.${c}`).toMatch(/^[A-Z].*[.)]$/);
    }
  });
  it("no labels for choices that do not exist", () => {
    const byKey = new Map(choiceDefs.map((d) => [d.key, d.choices ?? []]));
    for (const [k, m] of Object.entries(CHOICE_LABELS)) {
      expect(byKey.has(k), k).toBe(true);
      for (const c of Object.keys(m)) expect(byKey.get(k), `${k}.${c}`).toContain(c);
    }
  });
  it("the label helper falls back to the stored value", () => {
    expect(choiceLabel("extReachedBy", "none").label).toBe("Not Reachable");
    expect(choiceLabel("nope", "x").label).toBe("x");
  });
});

const LOCKED = new Set(["payLinkReopenRule.next_working_day", "takenOldSlots.retire", "voiceSwitchMode.achird_everywhere", "newExtReach.menu_key", "newExtReach.typed"]); // P33: wait for approved main-menu words
describe("every choice saves", () => {
  for (const d of choiceDefs.filter((x) => x.mode === "edit")) {
    it(d.key, async () => {
      for (const c of [...(d.choices ?? []).filter((x) => x !== String(d.default)), String(d.default)]) {
        if (c === String(d.default) && String(((await getSettings()) as Record<string, unknown>)[d.key]) === c) continue; // already live (its other choices were locked)
        const v = await saveDraft(d.key, c, 1, "test");
        // Choices that stay locked until Abraham approves their words (or a paid voice is on): Admin refuses them
        if (LOCKED.has(`${d.key}.${c}`)) {
          await expect(publishDraft(d.key, (v as { id: number }).id, 1, { approveWords: true })).rejects.toThrow(/cannot be turned on/);
          continue;
        }
        await publishDraft(d.key, (v as { id: number }).id, 1, { approveWords: true });
        expect(String(((await getSettings()) as Record<string, unknown>)[d.key]), `${d.key} = ${c}`).toBe(c);
      }
    });
  }
});
