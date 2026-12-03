import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import FaqList from "@/app/faq/FaqList";
import { DRAFT_FAQ_WORDS } from "@/lib/faq";

describe("long list A: the FAQ search box label is in Title Case (capitals style guide: form field labels)", () => {
  it("shows Search the Questions, words unchanged", () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ q: `Question ${i}?`, a: "Answer." }));
    const html = renderToStaticMarkup(<FaqList items={items} words={DRAFT_FAQ_WORDS} searchFrom={11} />);
    expect(html).toContain("Search the Questions");
    expect(html).toContain("data-faq-search");
  });
});
