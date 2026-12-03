import { describe, expect, it } from "vitest";
import { paidSummary, paidSummaryHtml, paidSummaryText } from "@/lib/paid-summary";
import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";
import { brandedEmail } from "@/lib/email-brand";

/* Abraham, Nov 30, 2026, 12:56 and 12:57 PM ET (Hark): the paid page, the confirmation text and the confirmation email
   show the order number, items, amount paid and balance, delivery date and time (Mutze Shabbos: the clock time),
   pickup date and time, the delivery address and "Please make sure someone is home to receive it." (delivery only).
   The text is plain, one key fact per line; the email has a calm summary card with semibold values. */
const day = (o: Partial<{ eventDate: string; pickupDate: string; deliveryTime: string | null; deliveryAddress: string | null; paidCents: number; totalCents: number }> = {}, items = [{ qty: 1, name: "Castle Bounce House" }]) => ({
  order: { id: 1098, eventDate: "2026-12-06", pickupDate: "2026-12-07", deliveryTime: null, deliveryAddress: "12 Forest Road, Monroe", paidCents: 14597, totalCents: 14597, subtotalCents: 12500, status: "CONFIRMED", ...o },
  items,
});

describe("paid summary (Nov 30, 12:56 PM)", () => {
  it("a delivered order: every fact on its own line, the someone-home line last and once", () => {
    const t = paidSummaryText(paidSummary("1098", [day()]));
    const lines = t.split("\n");
    expect(lines[0]).toBe("Order #1098");
    expect(lines).toContain("Item: Castle Bounce House");
    expect(lines.some((l) => /^Delivery: .*December 6.*, 9:00 AM – 12:00 PM$/.test(l))).toBe(true);
    expect(lines).toContain("12 Forest Road, Monroe");
    expect(lines.some((l) => /^Pickup: .*December 7.*, 9:00 AM$/.test(l))).toBe(true);
    expect(lines).toContain("Paid: $145.97");
    expect(lines.some((l) => l.startsWith("Total due"))).toBe(false);
    expect(lines.at(-1)).toBe(DELIVERY_SOMEONE_HOME);
    expect(t.split(DELIVERY_SOMEONE_HOME).length - 1).toBe(1);
  });

  it("a balance left shows as Total due", () => {
    const t = paidSummaryText(paidSummary("1098", [day({ paidCents: 5000 })]));
    expect(t).toContain("Paid: $50.00");
    expect(t).toContain("Total due: $95.97");
  });

  it("Mutze Shabbos: the clock time saved on the order is the delivery time; written text says Shabbos", () => {
    const s = paidSummary("1099", [day({ eventDate: "2026-12-05", pickupDate: "2026-12-06", deliveryTime: "7:05 PM" }, [{ qty: 2, name: "Shabbes Table Game" }])]);
    const t = paidSummaryText(s);
    expect(t).toMatch(/Delivery: .*December 5.*, 7:05 PM/);
    expect(t).toContain("Item: 2 × Shabbos Table Game");
    expect(t).not.toContain("Shabbes");
  });

  it("no delivery address (pickup by the customer): no address and no someone-home line", () => {
    const s = paidSummary("1100", [day({ deliveryAddress: null })]);
    expect(s.someoneHome).toBeNull();
    expect(paidSummaryText(s)).not.toContain(DELIVERY_SOMEONE_HOME);
    expect(paidSummaryHtml(s)).not.toContain(DELIVERY_SOMEONE_HOME);
  });

  it("the email: the approved sentence, then the summary card (semibold values, brand colors), no ALL CAPS, no new exclamation marks", () => {
    const s = paidSummary("1098", [day()]);
    const card = { html: paidSummaryHtml(s), text: paidSummaryText(s) };
    const e = brandedEmail("Hup Up Attractions: payment received for order #1098.", { baseUrl: "https://hupupattractions.com", card });
    expect(e.html).toContain("font-weight:600"); // the items
    // Abraham via Main (Dec 2, 2026): the key facts in bold, the words unchanged
    for (const k of ["#1098", "Paid"]) expect(card.html).toContain(k);
    expect(card.html).toMatch(/Order<\/td><td style="[^"]*font-weight:700"><strong>#1098<\/strong>/);
    expect(card.html).toMatch(/Delivery<\/td><td style="[^"]*font-weight:700"><strong>/);
    expect(card.html).toMatch(/Pickup<\/td><td style="[^"]*font-weight:700"><strong>/);
    expect(card.html).toMatch(/Paid<\/td><td style="[^"]*font-weight:700"><strong>\$/);
    expect(card.html).toMatch(/Item<\/td><td style="[^"]*font-weight:600">[^<]/);
    expect(card.text.split("\n").every((l) => l.trim().length > 0)).toBe(true); // the text: one fact per line
    expect(e.html).toContain("#123D73");
    expect(e.html).toContain(DELIVERY_SOMEONE_HOME);
    expect(e.text).toContain("Order #1098\nItem: Castle Bounce House");
    expect(card.html).not.toContain("!");
    expect(card.text).not.toContain("!");
    expect(card.html).not.toMatch(/text-transform:\s*uppercase/i);
    // no word in capitals (brand-free facts)
    expect(card.text.replace(/AM|PM/g, "")).not.toMatch(/\b[A-Z]{3,}\b/);
  });

  it("several days: each day's delivery, address and pickup; the line once at the end", () => {
    const t = paidSummaryText(paidSummary("1101", [day(), day({ eventDate: "2026-12-13", pickupDate: "2026-12-14" })]));
    expect(t.match(/^Delivery: /gm)?.length).toBe(2);
    expect(t.match(/^Pickup: /gm)?.length).toBe(2);
    expect(t.split(DELIVERY_SOMEONE_HOME).length - 1).toBe(1);
  });
});
