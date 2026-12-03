/** Bookkeeping screens, in the side menu under BOOKKEEPING, sorted into small groups (Abraham, Nov 9, 2026). */
export const BOOK_GROUPS: { label: string; tabs: [string, string][] }[] = [
  { label: "Money in", tabs: [["overview", "Overview"], ["income", "Income"], ["payments", "Payments"], ["invoices", "Invoices"]] },
  { label: "Money out", tabs: [["expenses", "Expenses"], ["bills", "Bills I owe"], ["refunds", "Refunds"], ["processor", "Sola fees"], ["stripe", "Stripe fees"]] },
  { label: "Bank and tax", tabs: [["bank", "Bank & card"], ["tax", "Sales tax"]] },
  { label: "Business", tabs: [["equipment", "Equipment"], ["people", "Staff & 1099"], ["mileage", "Mileage"]] },
  { label: "Records", tabs: [["reports", "Reports"], ["ledger", "All entries"], ["gl", "General ledger"], ["settings", "Settings"]] },
];

export const BOOK_TABS: [string, string][] = BOOK_GROUPS.flatMap((g) => g.tabs);

export const bookTabHref = (tab: string) => `/admin/bookkeeping?tab=${tab}`;

/** The page name for a tab (the big title on each Bookkeeping page). */
export const bookTabLabel = (tab: string) => BOOK_TABS.find(([k]) => k === tab)?.[1] ?? "Overview";

/** Decided item B1 alternative (Dec 3, 2026): the simple view (money in and out only) shows these tabs; Off to start. */
export const SIMPLE_BOOK_TABS = ["overview", "income", "payments", "expenses", "reports", "ledger", "settings"];
