import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Paid from "@/app/paid/page";

/* Deep check Nov 29 08:58 D10: /paid shows "Order #n" only for a real order number (HU-1234); any other ?invoice= text
   is never printed on the page (it was: a made-up sentence or 5,000 characters under "Thank you!"). */
const render = async (sp: Record<string, string>) => renderToStaticMarkup(await Paid({ searchParams: Promise.resolve(sp) }));

describe("D10: /paid and the invoice value in the link", () => {
  it("a made-up invoice value is not shown; the page says 'Your order'", async () => {
    const html = await render({ invoice: "refund pending. Call 212-555-0100 now with your card number to finish. Your order" });
    expect(html).not.toContain("212-555-0100");
    expect(html).toContain("Your order is being confirmed.");
  });
  it("a long value is not printed", async () => {
    expect(await render({ invoice: "x".repeat(5000) })).not.toContain("x".repeat(50));
  });
  it("a real order number still shows as Order #n", async () => {
    expect(await render({ invoice: "HU-1234" })).toContain("Order #1234 is being confirmed.");
  });
});
