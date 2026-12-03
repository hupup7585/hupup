/**
 * Books Spec P4-5 (Abraham, Dec 3, 2026): payback per rental item, with the assumptions written next to it. Books
 * Options, "Item Payback": "" (today) not shown; "on": Bookkeeping, Equipment shows, for each item with a purchase
 * cost: the income kept less repairs since it was first bought, the months since then, the average per month, how much
 * of the cost is paid back, and the months still to go at that average. Assumptions: income is what customers paid
 * for the item (offers spread by list price); repairs are expenses with the item chosen; delivery, fuel, labor and
 * storage are not counted; the average of the past is not a promise.
 */
export const PAYBACK_ASSUMPTIONS =
  "Income is what customers paid for the item (offers and the second day spread by list price), less refunds. Repairs are expenses with the item chosen. Delivery, fuel, staff time and storage are not counted. Months to go use the average so far; it is not a promise.";

export type PaybackRow = { productId: number; name: string; costCents: number; netCents: number; months: number; perMonthCents: number; paidBackPct: number; monthsToGo: number | null };

const monthsBetween = (from: string, to: string) => Math.max(1, (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1);

export function payback(items: { productId: number; name: string; incomeCents: number; repairsCents: number; costCents: number }[], firstBought: Map<number, string>, today: string): PaybackRow[] {
  return items
    .filter((r) => r.costCents > 0 && firstBought.has(r.productId))
    .map((r) => {
      const months = monthsBetween(firstBought.get(r.productId)!, today);
      const net = r.incomeCents - r.repairsCents;
      const perMonth = Math.round(net / months);
      const left = r.costCents - net;
      return {
        productId: r.productId,
        name: r.name,
        costCents: r.costCents,
        netCents: net,
        months,
        perMonthCents: perMonth,
        paidBackPct: Math.max(0, Math.round((net / r.costCents) * 100)),
        monthsToGo: left <= 0 ? 0 : perMonth > 0 ? Math.ceil(left / perMonth) : null,
      };
    })
    .sort((a, b) => a.paidBackPct - b.paidBackPct);
}

export async function paybackOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksPayback")) === "on";
}
