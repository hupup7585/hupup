import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { docMarksOn, marksToHtml, parseMarks } from "@/lib/doc-marks";
import MarkedText from "@/components/MarkedText";

/* Abraham's list (Dec 3, 2026) A405: **bold** and ==highlight== in document templates and the Owner's Terms text,
   behind docMarksOn (Off = the words exactly as typed). Never HTML from the text. */
describe("A405 bold and highlight marks", () => {
  it("is Off by default and then shows the text as typed", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).docMarksOn).toBe(false);
    expect(docMarksOn(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toBe(false);
    expect(renderToStaticMarkup(createElement(MarkedText, { text: "Pay **in full**", on: false }))).toBe("Pay **in full**");
    expect(marksToHtml("Pay **in full** <b>", false)).toBe("Pay **in full** &lt;b&gt;");
  });

  it("splits bold and highlight pieces; unclosed marks stay", () => {
    expect(parseMarks("Pay **in full** by ==Friday== please")).toEqual([{ text: "Pay " }, { text: "in full", bold: true }, { text: " by " }, { text: "Friday", mark: true }, { text: " please" }]);
    expect(parseMarks("a ** b")).toEqual([{ text: "a ** b" }]);
  });

  it("On: React and the printable copy show <b> and <mark> and nothing else from the text", () => {
    const out = renderToStaticMarkup(createElement(MarkedText, { text: "**<script>x</script>** ==hi==", on: true }));
    expect(out).toBe("<b>&lt;script&gt;x&lt;/script&gt;</b><span> </span><mark>hi</mark>");
    expect(marksToHtml('**a"b** ==<i>==', true)).toBe("<b>a&quot;b</b> <mark>&lt;i&gt;</mark>");
  });

  it("is used on the document page, the printable bundle and the Terms page", () => {
    expect(readFileSync("src/app/admin/(app)/documents/[id]/page.tsx", "utf8")).toContain("<MarkedText text={s.body} on={marks} />");
    expect(readFileSync("src/lib/sign-docs.ts", "utf8")).toContain("marksToHtml(s.body, marks)");
    expect(readFileSync("src/app/terms/page.tsx", "utf8")).toContain("docMarksOn");
  });
});
