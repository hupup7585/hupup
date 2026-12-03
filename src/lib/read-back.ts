/**
 * New plan WF-4.4-9 (Website-First p.6, Dec 3, 2026): before New Booking books, staff read the order back to the
 * customer from one summary (date, pickup, address, items, total, phone) and tick Confirmed. Behind the Owner's switch
 * posReadBackOn (default Off = Book It books at once, as today). Admin words only: staff read the facts in their own words.
 */
export type ReadBackInput = {
  date: string;
  pickup: string | null;
  address: string;
  items: { name: string; qty: number }[];
  totalCents: number | null;
  itemsCents: number;
  phone: string;
};

export const READ_BACK_REFUSAL = "Not booked. Read the order back to the customer and tick Confirmed first.";

const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** The lines of the summary, in reading order. Nothing is left out: a missing value says so. */
export function readBackLines(i: ReadBackInput): [string, string][] {
  const items = i.items.filter((x) => x.qty > 0);
  return [
    ["Event Date", i.date || "Not chosen"],
    ["Pickup", i.pickup || "Not known yet"],
    ["Address", i.address.trim() || "None given"],
    ["Items", items.length ? items.map((x) => `${x.qty} × ${x.name}`).join(", ") : "None"],
    ["Total", i.totalCents != null ? money(i.totalCents) : `${money(i.itemsCents)} (items only, until the address is priced)`],
    ["Phone", i.phone.trim() || "None given"],
  ];
}

/** The server's check: with the switch on, a new booking needs the Confirmed tick. */
export function readBackRefusal(switchOn: unknown, confirmed: unknown): string | null {
  return switchOn === true && confirmed !== true ? READ_BACK_REFUSAL : null;
}
