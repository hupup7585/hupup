import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/* Phone work board, website item 3 (Nov 29, 2026): the page after Sola (/paid) never shows a pay button or pay link, in
   any state (approved, declined, late approval of a "card not confirmed" call, the old test link), so a customer is
   never asked to pay twice. It shows no order details: Sola sends only the plain invoice number back (not signed). */
import Paid from "@/app/paid/page";

const render = async (sp: Record<string, string>) => renderToStaticMarkup(await Paid({ searchParams: Promise.resolve(sp) }));

describe("/paid after Sola (board website 3)", () => {
  for (const [name, sp] of [
    ["approved", { invoice: "HU-1077", xResult: "A" }],
    ["approved, no result field (late approval)", { invoice: "HU-1077" }],
    ["declined", { invoice: "HU-1077", xResult: "D" }],
    ["error", { invoice: "HU-1077", xResult: "E" }],
    ["old test link on the live site", { invoice: "HU-1077", dev: "1" }],
    ["no invoice at all", {}],
  ] as const) {
    it(`${name}: no pay button, no pay link, no form, one H1`, async () => {
      const html = await render(sp as Record<string, string>);
      expect(html).not.toMatch(/<form|<button|href="[^"]*\/pay\/|Pay now|Continue to secure payment/i);
      expect(html.match(/<h1/g)).toHaveLength(1);
      // the invoice number is never used to look up and show order details (it is not signed)
      expect(html).not.toMatch(/Total due|Delivery:|Pickup:/);
    });
  }
  it("the approved page names the order by its number only", async () => {
    expect(await render({ invoice: "HU-1077", xResult: "A" })).toContain("Order #1077");
  });
});
