import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { CHECKLIST, FEATURE_REGISTER_DOC, FEATURE_SECTIONS, FEATURE_STATUSES, REGISTER_MAP, featureRegisterMarkdown, registerRows, switchOf } from "@/lib/feature-register";

/*
 * Main WF-215 / CR-B112 / CR-B157 (Dec 3, 2026): the feature register covers all 849 numbered items of Appendix A of the
 * Complete Rental System specification, so none disappears silently. Out of date? Run: npx tsx scripts/feature-register.ts
 * The number of "Needs section check" rows can only go down: when a section checks its rows, lower BASELINE.
 */
const BASELINE = 70; // Dec 3, 2026: 408 at the first register (Main); 311 after the Main proof branches and the 22:46 batch (Books, Website, Phone Line rows); 302 after Main register 9; 70 after Main proof + Admin (Admin section rows checked)

const ids = Array.from({ length: 849 }, (_, i) => `A${i + 1}`);

describe("WF-215 feature register", () => {
  it("the parsed checklist has A1 to A849 exactly once each, in order, with the section counts of Appendix A", () => {
    expect(CHECKLIST.map((x) => x.id)).toEqual(ids);
    const per = Object.fromEntries(FEATURE_SECTIONS.map((s) => [s, CHECKLIST.filter((x) => x.section === s).length]));
    expect(per).toEqual({ "Phone Line": 54, Payments: 55, Admin: 526, Website: 105, Books: 45, Other: 64 });
    for (const x of CHECKLIST) {
      expect(x.name.length, x.id).toBeGreaterThan(2);
      expect(x.description.length, x.id).toBeGreaterThan(2);
      expect(x.programs.length, x.id).toBeGreaterThan(0);
      for (const p of x.programs) expect(["IO", "ERS", "GS", "BQ"], x.id).toContain(p);
    }
  });

  it("the map has every id exactly once and no unknown id", () => {
    const keys = Object.keys(REGISTER_MAP);
    expect(keys.filter((k) => !ids.includes(k))).toEqual([]);
    expect(ids.filter((k) => !(k in REGISTER_MAP))).toEqual([]);
    expect(keys.length).toBe(849);
    const raw = readFileSync("docs/feature-register-map.json", "utf8");
    for (const id of ids) expect(raw.split(`"${id}":`).length - 1, id).toBe(1); // a repeated key would be lost by JSON.parse
  });

  it("every status is from the allowed list, and every row has its four fields", () => {
    for (const [id, e] of Object.entries(REGISTER_MAP)) {
      expect(FEATURE_STATUSES as readonly string[], id).toContain(e.status);
      for (const f of ["where", "test", "note"] as const) expect(typeof e[f], `${id}.${f}`).toBe("string");
    }
  });

  it("every Behind switch row names a key that exists in SETTING_DEFAULTS", () => {
    const bad = Object.entries(REGISTER_MAP)
      .filter(([, e]) => e.status === "Behind switch")
      .filter(([, e]) => !(switchOf(e.where) in (SETTING_DEFAULTS as Record<string, unknown>)))
      .map(([id, e]) => `${id}: ${e.where}`);
    expect(bad).toEqual([]);
  });

  it("evidence only: an Included row names where, a Needs section check row names its section, a Rejected row cites Part 0", () => {
    for (const [id, e] of Object.entries(REGISTER_MAP)) {
      if (e.status === "Included") expect(e.where.trim().length, id).toBeGreaterThan(3);
      if (e.status === "Needs section check") expect(e.note, id).toMatch(/^Owner: (Main|Phone Line|Payments|Admin|Website|Books|Other)$/);
      if (e.status === "Rejected") expect(e.note, id).toMatch(/^Abraham, Part 0/);
    }
  });

  it("every test file and repository path named in the map exists", () => {
    const missing: string[] = [];
    for (const [id, e] of Object.entries(REGISTER_MAP)) {
      for (const t of e.test ? e.test.split(", ") : []) if (!existsSync(t)) missing.push(`${id}: ${t}`);
      for (const part of e.where.split("; ")) {
        const p = part.split(" (")[0];
        if (/^(src|docs|tests|scripts)\//.test(p) && !existsSync(p)) missing.push(`${id}: ${p}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("docs/feature-register.md matches the generator (run: npx tsx scripts/feature-register.ts)", () => {
    const text = featureRegisterMarkdown(registerRows());
    expect(readFileSync(FEATURE_REGISTER_DOC, "utf8"), `${FEATURE_REGISTER_DOC} is out of date: run npx tsx scripts/feature-register.ts`).toBe(text);
    expect(text).toMatch(/\| A1 \| Phone Line \| Caller pop-up/);
    expect(text).toMatch(/\| A849 \| Other \| Hardware requirements and label printers/);
    expect(text).toMatch(/## Counts per Status/);
    expect(text).toMatch(/## Counts per Section/);
    expect(text).toMatch(/\| \*\*Total\*\* \| \*\*849\*\* \|/);
  });

  it(`the count of "Needs section check" rows only goes down (baseline ${BASELINE})`, () => {
    const n = Object.values(REGISTER_MAP).filter((e) => e.status === "Needs section check").length;
    expect(n).toBeLessThanOrEqual(BASELINE);
  });

  it("the Owner's page is Owner only, read only, and gone while featureRegisterPageOn is Off", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).featureRegisterPageOn).toBe(false);
    const page = readFileSync("src/app/admin/(app)/owner-settings/feature-register/page.tsx", "utf8");
    expect(page).toContain('await requireOwner("/admin/owner-settings/feature-register")');
    expect(page).toContain("st.featureRegisterPageOn !== true) notFound()");
    expect(page).not.toMatch(/"use server"|<form[^>]*action=|method="post"/i);
    expect(page).toContain('name="section"');
    expect(page).toContain('name="status"');
  });
});
