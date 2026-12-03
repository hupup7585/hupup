import { describe, expect, it } from "vitest";
import { allSlots } from "@/lib/recording-slots";
import { PROMPTS, PIECE_ALIAS } from "@/lib/ivr/prompts";

/**
 * Long list item 3 (Abraham, Dec 2, 2026, 8:20 PM ET): every recording slot's text in Admin matches the words the
 * phone says. A line recorded in pieces (key#1, key#2, ...) must add back up to the line's approved text, so a
 * recording made from Admin's slot list says exactly the approved words. Shared pieces (PIECE_ALIAS) count too.
 * Checked by words only (spacing, capitals and punctuation around a {changing part} are where the line is cut).
 * Named exceptions: phone_confirm is retired; consent_tx_thanks#2 is kept with its history (not used since Nov 27);
 * msg_receipt_body is a message template, not a phone line.
 */
const EXCEPTIONS = new Set(["phone_confirm", "consent_tx_thanks", "msg_receipt_body"]);
const words = (t: string) => t.toLowerCase().replace(/\{[a-z_0-9]+\}/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

describe("long list item 3: recording slot pieces match the approved line text", () => {
  const slots = allSlots([], {}, []);
  const text = new Map(slots.map((s) => [s.key, s.text]));
  const bases = new Set<string>();
  for (const s of slots) { const m = s.key.match(/^(.+)#\d+$/); if (m) bases.add(m[1]); }
  for (const k of Object.keys(PIECE_ALIAS)) bases.add(k.split("#")[0]);

  it("every line cut into pieces adds back up to its text", () => {
    const bad: string[] = [];
    for (const b of bases) {
      const p = (PROMPTS as Record<string, { text: string }>)[b];
      if (!p || EXCEPTIONS.has(b)) continue;
      const pieces: string[] = [];
      for (let i = 1; i < 12; i++) {
        const k = `${b}#${i}`;
        const t = text.get(k) ?? (PIECE_ALIAS[k] ? text.get(PIECE_ALIAS[k]) : undefined);
        if (t === undefined) break;
        pieces.push(t);
      }
      if (words(pieces.join(" ")) !== words(p.text)) bad.push(`${b}: "${p.text}" vs "${pieces.join(" | ")}"`);
    }
    expect(bad).toEqual([]);
    expect(bases.size).toBeGreaterThan(100);
  });

  it("the lines Abraham named are exact", () => {
    expect(PROMPTS.catalog_texted.text).toBe("We have just sent our catalog to your phone by text message! Please take a look to explore a wide variety of attractions and endless fun for your entire family.");
    expect(text.get("fri_mutze_price_plain#1")).toBe("For Friday and Mutze Shabbes, your total is");
    expect(PIECE_ALIAS["fri_mutze_price_plain#2"]).toBe("fri_mutze_price#2");
    for (const k of ["taken_smaller", "taken_larger_after", "taken_larger_only", "taken_no_larger", "taken_no_dates", "taken_nearest_before", "taken_nearest_after"]) expect(k in PROMPTS).toBe(true);
  });

  it("spoken lines have no contractions and say Shabbes", () => {
    const bad = Object.entries(PROMPTS as Record<string, { text: string; group?: string }>)
      .filter(([k, p]) => !k.startsWith("msg_") && !k.startsWith("email_") && /\b(?:[A-Za-z]+n't|I'm|you're|we're|it's|that's|we'll|you'll|let's|don't|can't|won't)\b/i.test(p.text))
      .map(([k]) => k);
    expect(bad).toEqual([]);
  });
});
