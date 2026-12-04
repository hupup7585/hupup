import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DRAFT_WORDS, NEW_PLAN_WORD_GROUPS, approvedWords, draftGroupWords } from "@/lib/draft-words";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { approvedAll } from "./helpers/approved-words";

/* Admin deep audit (Dec 4, 2026): the new plan words customers would read were fixed in the code and could show
   before Abraham approved them once a switch was On. Now each line is a draft and an approved copy on Settings, New
   Plan Words, and a part shows to customers only with every line approved. */
const D = SETTING_DEFAULTS as unknown as Record<string, unknown>;
const groups = Object.keys(NEW_PLAN_WORD_GROUPS) as (keyof typeof NEW_PLAN_WORD_GROUPS)[];

describe("Admin deep audit: new plan words wait for Abraham's approval", () => {
  it("nothing is approved to start, so no part shows to customers", () => {
    for (const g of groups) expect(approvedWords(g, D), g).toBeNull();
  });
  it("the drafts start as the words built with each part, for the Owner to change", () => {
    expect(draftGroupWords("quoteAccept", D).heading).toBe("Accept This Quote");
    expect(draftGroupWords("pickupSheet", D).title).toBe("Customer Pickup Sheet");
    for (const g of groups) for (const v of Object.values(draftGroupWords(g, D))) expect(v.length, g).toBeGreaterThan(0);
  });
  it("every line approved shows the approved words; one line missing shows nothing", () => {
    for (const g of groups) {
      const all = approvedAll(g);
      expect(approvedWords(g, all), g).not.toBeNull();
      const first = NEW_PLAN_WORD_GROUPS[g][0];
      const key = DRAFT_WORDS[`${g}${first[0].toUpperCase()}${first.slice(1)}` as keyof typeof DRAFT_WORDS].approvedKey;
      expect(approvedWords(g, { ...all, [key]: "   " }), g).toBeNull();
    }
    expect(approvedWords("docView", approvedAll("docView", { guests: "Guests" }))?.guests).toBe("Guests");
  });
  it("each line has a setting pair on the Owner's New Plan Words page", () => {
    const page = readFileSync("src/app/admin/(app)/owner-settings/new-plan-words/page.tsx", "utf8");
    expect(page).toContain('await requireOwner("/admin/owner-settings/new-plan-words")');
    for (const g of groups) for (const f of NEW_PLAN_WORD_GROUPS[g]) {
      const d = DRAFT_WORDS[`${g}${f[0].toUpperCase()}${f.slice(1)}` as keyof typeof DRAFT_WORDS];
      expect(d.page).toBe("/admin/owner-settings/new-plan-words");
      expect(D[d.approvedKey], d.approvedKey).toBe("");
      expect(page).toContain(d.draftKey);
    }
    expect(readFileSync("src/lib/settings-tiles.ts", "utf8")).toContain('"/admin/owner-settings/new-plan-words"');
  });
  it("the customer pages read only the approved words", () => {
    const inv = readFileSync("src/app/invoice/[id]/page.tsx", "utf8");
    expect(inv).toContain('approvedWords("quoteAccept", st)');
    expect(inv).toContain('approvedWords("eventPlan", st)');
    expect(readFileSync("src/lib/doc-view.ts", "utf8")).toContain('approvedWords("docView"');
    expect(inv + readFileSync("src/lib/quote-accept.ts", "utf8")).not.toContain("QUOTE_ACCEPT_DRAFT");
  });
});
