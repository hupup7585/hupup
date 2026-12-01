import { describe, expect, it } from "vitest";
import { businessOrderEmail } from "@/lib/order-email";

/*
 * The Owner's "New paid order" email says how the order was booked (Admin session's report, Dec 1, 2026): a website
 * order said "booked in person". Now: phone, website, or in person (staff New booking), as the Admin order page says.
 */
const full = (channel: "PHONE" | "POS" | "WEB") =>
  ({
    order: { id: 102, channel, eventDate: "2026-12-20", pickupDate: "2026-12-21", deliveryTime: null, deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 20000, totalCents: 21625, taxCents: 1625, deliveryFeeCents: 0, servicesCents: 0, paidCents: 21625, notes: null },
    customer: { name: "Test Customer", phone: "+18455550101", email: "c@example.com" },
    items: [],
  }) as never;

describe("Owner's New paid order email: how it was booked", () => {
  it("phone, website, in person", () => {
    const first = (ch: "PHONE" | "POS" | "WEB") => businessOrderEmail(full(ch), 21625).text.split("\n")[0];
    expect(first("PHONE")).toBe("New paid order #1102 (booked by phone)");
    expect(first("WEB")).toBe("New paid order #1102 (booked on the website)");
    expect(first("POS")).toBe("New paid order #1102 (booked in person)");
  });
});
