import { describe, expect, it } from "vitest";
import { BOOKS_OPTIONS } from "@/lib/books-options";
import { titleCase } from "@/lib/title-case";

/* Books deep audit (Dec 3, 2026; Title Case rule and the capitals style guide): every Books Options label is in Title
   Case. Abbreviations keep their capitals (the style guide allows them). */
const ABBREVIATIONS = ["Backup Plan (RPO and RTO)", "Bills Needing the Owner's OK"];

describe("Books Options labels", () => {
  it("are in Title Case", () => {
    const wrong = BOOKS_OPTIONS.map((o) => o.label).filter((l) => !ABBREVIATIONS.includes(l) && titleCase(l) !== l);
    expect(wrong).toEqual([]);
  });
  it("the abbreviation exceptions still exist (remove them here when a label changes)", () => {
    for (const l of ABBREVIATIONS) expect(BOOKS_OPTIONS.map((o) => o.label)).toContain(l);
  });
});
