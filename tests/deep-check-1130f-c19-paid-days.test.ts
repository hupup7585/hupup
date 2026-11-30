import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { paidSummary } from "@/lib/paid-summary";

/* Deep check Nov 30 15:00 C19: /paid paired the summary's delivery details with the price lines by position; the summary
   keeps a cancelled day with money on it and the lines do not, so the next day showed the cancelled day's time and
   address. Each day is now found by its own order; dt / dd sit inside a dl. */
const day = (id: number, status: string, address: string) => ({
  order: { id, eventDate: `2027-03-0${id}`, pickupDate: `2027-03-0${id + 1}`, deliveryTime: `${id}:00 PM`, deliveryAddress: address, paidCents: 5000, totalCents: 5000, subtotalCents: 5000, status },
  items: [{ qty: 1, name: "Soft Hop" }],
});

describe("C19: /paid day details by order", () => {
  it("each summary day carries its order", () => {
    const s = paidSummary("1001", [day(1, "CANCELLED", "1 Old Rd"), day(2, "CONFIRMED", "2 New Rd")]);
    expect(s.days.map((d) => [d.orderId, d.address])).toEqual([[1, "1 Old Rd"], [2, "2 New Rd"]]);
  });
  it("the page finds the day by its order and keeps dt / dd inside a dl", () => {
    const page = readFileSync("src/app/paid/page.tsx", "utf8");
    expect(page).toContain("summary.days.find((x) => x.orderId === day.orderId)");
    expect(page).not.toContain("summary.days[n]");
    expect(page).not.toMatch(/<div[^>]*data-paid-(total|balance)/);
  });
});
