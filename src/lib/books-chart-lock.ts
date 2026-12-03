import { BooksError } from "@/lib/books";

/**
 * Books deep check BK-07 (Dec 3, 2026) and decision B3 (Q58, Dec 1): the chart of accounts and the opening cash are
 * Owner only (as decided, the default). Books Options "Chart and Opening Cash After the Accountant Approves":
 *  - "" (decided): Owner-only edits, approved or not.
 *  - "afterApproval": once the accountant's approval is recorded, locked; the Owner unlocks one save by typing unlock.
 *  - "noUnlock": once approved, locked with no unlock in Admin (withdraw the approval under Ledger Setup first).
 */
export const UNLOCK_WORD = "unlock";

export async function assertChartEditable(opts: { role: string | null | undefined; unlockTyped?: string }): Promise<void> {
  if (opts.role !== "owner") throw new BooksError("Only the Owner can change the chart of accounts or the opening cash.");
  const { booksOptionNow } = await import("@/lib/books-options");
  const lock = await booksOptionNow("booksChartLock");
  if (!lock) return;
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!String(st.glChartApprovedOn ?? "")) return;
  if (lock === "afterApproval" && String(opts.unlockTyped ?? "").trim().toLowerCase() === UNLOCK_WORD) return;
  throw new BooksError(
    lock === "afterApproval"
      ? `The accountant approved the chart on ${st.glChartApprovedOn}, so it is locked. Type ${UNLOCK_WORD} in the Unlock box to change it.`
      : `The accountant approved the chart on ${st.glChartApprovedOn}, so it is locked. Withdraw the approval under Ledger Setup to change it.`,
  );
}
