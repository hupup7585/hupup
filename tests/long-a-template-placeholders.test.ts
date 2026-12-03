import { describe, expect, it } from "vitest";
import { placeholderPageOn, withTemplatePage } from "@/lib/page-templates";
import { configDef, validateConfig } from "@/lib/config-registry";

describe("long list A: a template page cannot be turned on with its starting words", () => {
  const draft = withTemplatePage("", "text")!;
  it("the new page from a template is off and saves", () => {
    expect(placeholderPageOn(draft)).toBeNull();
    expect(validateConfig(configDef("sitePages")!, draft).ok).toBe(true);
  });
  it("turned on with the starting words or title: refused", () => {
    const on = draft.replace("| off |", "| on |");
    expect(placeholderPageOn(on)).toMatch(/replace the starting words/);
    expect(validateConfig(configDef("sitePages")!, on).ok).toBe(false);
    for (const t of ["faq", "picture"] as const) expect(placeholderPageOn(withTemplatePage("", t)!.replace("| off |", "| on |"))).toMatch(/replace/);
  });
  it("on with the Owner's own title and words: saves", () => {
    const own = "party-tips | Party Tips | on | no menu\nPlan the day with us.\n\n[Button: Call Us | call]";
    expect(placeholderPageOn(own)).toBeNull();
    expect(validateConfig(configDef("sitePages")!, own).ok).toBe(true);
  });
});
