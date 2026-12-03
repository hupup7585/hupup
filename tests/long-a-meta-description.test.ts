import { describe, expect, it } from "vitest";
import { cutAtWord } from "@/lib/meta-description";
import { DRAFT_A11Y_STATEMENT } from "@/lib/a11y-statement";

describe("long list A: search descriptions are cut after a whole word", () => {
  it("short words stay as they are", () => {
    expect(cutAtWord("Call us any time.")).toBe("Call us any time.");
  });
  it("long words end on a whole word, at most 160 characters, nothing added", () => {
    const d = cutAtWord(DRAFT_A11Y_STATEMENT.text);
    expect(d.length).toBeLessThanOrEqual(160);
    expect(DRAFT_A11Y_STATEMENT.text.startsWith(d)).toBe(true);
    expect(DRAFT_A11Y_STATEMENT.text[d.length]).toBe(" ");
    expect(d).toBe("We want everyone to be able to use our website. If anything on this site is hard to read or use, please call us and we will gladly help you by phone and share");
  });
  it("one very long word is cut at the limit", () => {
    expect(cutAtWord("x".repeat(200))).toHaveLength(160);
  });
});

describe("town pages: search description kept to 160 characters at a word (long list A)", () => {
  it("uses cutAtWord for the meta description only", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/areas/[town]/page.tsx", "utf8");
    expect(src).toContain("description: cutAtWord(townDescription(");
    expect(src).toContain("<p className=\"mt-6 text-lg leading-relaxed\">{townDescription(s, town.name)}</p>");
  });
});

describe("item and category pages: search description kept to 160 characters at a word (long list A)", () => {
  it("uses cutAtWord for the meta description only", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/rentals/[item]/page.tsx", "utf8")).toContain("description: cutAtWord(itemDescription(");
    expect(readFileSync("src/app/categories/[category]/page.tsx", "utf8")).toContain("description: cutAtWord(seo.description) || null");
    expect(cutAtWord("")).toBe("");
  });
});
