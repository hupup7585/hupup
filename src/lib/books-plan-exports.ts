import type { Sheet } from "@/lib/xlsx";

/**
 * Website-First p8 (Books plan B10, N15; Dec 3, 2026): the new Books plan reports download as Excel or CSV (and print
 * as PDF from the browser), with the same permission as every Books download ("Books: download reports"; the Owner
 * always) and a line in the Activity log. Each downloads only while its Books Options switch shows it.
 */
export const PLAN_REPORTS = ["money-exceptions", "daily-reconciliation", "unit-values", "repeat-customers", "quote-conversion", "utilization", "customers", "towns", "staff", "items-rented", "expected", "overpaid", "overdue", "fees-tips", "year-compare", "job-cost", "kpi", "telecom", "route-cost", "reconciliations", "profit-by", "pay", "inventory", "income-accounts", "purchase-orders", "tax-overrides", "fulfillment", "vendors"] as const;
export type PlanReport = (typeof PLAN_REPORTS)[number];
export const isPlanReport = (r: string): r is PlanReport => (PLAN_REPORTS as readonly string[]).includes(r);

const $ = (c: number | null | undefined) => (c == null ? null : c / 100);

/** The sheets, or null when the report's switch is off. */
export async function planReport(report: PlanReport, from: string, to: string, today: string): Promise<Sheet[] | null> {
  if (report === "money-exceptions" || report === "daily-reconciliation") {
    const X = await import("@/lib/money-exceptions");
    if (!(await X.exceptionsOn())) return null;
    if (report === "money-exceptions") return [{ name: "Money Exceptions", header: ["Date", "Kind", "What", "Amount", "Booking"], rows: (await X.moneyExceptions(today)).map((e) => [e.date, e.kind, e.label, $(e.cents), e.orderId]) }];
    const rec = await X.dailyReconciliation(from, to);
    const inv = (await (await import("@/lib/books-options")).booksOptionNow("booksDailyReconInvoices")) === "on"; // D5
    return [{ name: "Daily Reconciliation", header: ["Day", "In the Books", "Card Payouts", "Payouts Not Matched", "Bank Deposits", ...(inv ? ["Invoices Issued", "Invoice Payments"] : [])], rows: rec.map((d) => [d.day, $(d.bookedCents), $(d.payoutsCents), d.payoutsUnmatched, $(d.bankDepositsCents), ...(inv ? [$(d.invoicesIssuedCents ?? 0), $(d.invoicePaymentsCents ?? 0)] : [])]) }];
  }
  if (report === "unit-values") {
    const U = await import("@/lib/books-unit-values");
    if (!(await U.unitValuesOn())) return null;
    const v = await U.unitValues();
    return [{ name: "Equipment Value", header: ["Item", "Unit", "Bought", "Cost", "Replacement Value", "Condition", "Status", "Repairs"], rows: v.rows.map((r) => [r.item, r.code, r.purchaseDate, $(r.costCents), $(r.replacementCents), r.condition, r.status, r.repairs.map((x) => `${x.day} ${x.status}${x.reason ? `: ${x.reason}` : ""}`).join("; ")]) }];
  }
  const M = await import("@/lib/books-more-reports");
  const more: Partial<Record<PlanReport, keyof typeof M.MORE_REPORTS>> = { customers: "booksRptCustomers", towns: "booksRptTowns", staff: "booksRptStaff", "items-rented": "booksRptItems", expected: "booksRptExpected", overpaid: "booksRptOverpaid" };
  if (more[report]) {
    if (!(await M.moreReportOn(more[report]!))) return null;
    if (report === "customers") return [{ name: "Customers", header: ["Customer", "Bookings", "Paid", "Average Order", "Last Event"], rows: (await M.customersReport(from, to)).map((r) => [r.customer, r.bookings, $(r.paidCents), $(r.averageCents), r.lastEvent]) }];
    if (report === "towns") return [{ name: "Top Towns", header: ["Town", "Bookings", "Paid"], rows: (await M.townsReport(from, to)).map((r) => [r.town, r.bookings, $(r.paidCents)]) }];
    if (report === "staff") return [{ name: "Sales by Staff", header: ["Placed By", "Bookings", "Total", "Paid"], rows: (await M.staffReport(from, to)).map((r) => [r.placedBy, r.bookings, $(r.totalCents), $(r.paidCents)]) }];
    if (report === "items-rented") return [{ name: "Items Rented", header: ["Item", "Bookings", "Quantity", "List Price Total"], rows: (await M.itemsRentedReport(from, to)).map((r) => [r.name, r.bookings, r.qty, $(r.listCents)]) }];
    if (report === "expected") {
      const e = await M.moneyExpected(today);
      return [
        { name: "By Month", header: ["Month", "Bookings", "Booked", "Paid", "Still Due"], rows: e.byMonth.map((m) => [m.month, m.bookings, $(m.bookedCents), $(m.paidCents), $(m.dueCents)]) },
        { name: "By Event Day", header: ["Event Day", "Bookings with a Balance", "Still Due"], rows: e.byDay.map((d) => [d.day, d.bookings, $(d.dueCents)]) },
      ];
    }
    return [{ name: "Overpaid", header: ["Booking", "Event Date", "Status", "Total", "Kept", "Over"], rows: (await M.overpaidReport()).map((r) => [r.orderId, r.eventDate, r.status, $(r.totalCents), $(r.keptCents), $(r.overCents)]) }];
  }
  const more2: Partial<Record<PlanReport, keyof typeof M.MORE_REPORTS_2>> = { overdue: "booksRptOverdue", "fees-tips": "booksRptFeesTips", "year-compare": "booksRptYearCompare" };
  if (more2[report]) {
    if (!(await M.moreReport2On(more2[report]!))) return null;
    if (report === "overdue") return [{ name: "Overdue", header: ["Booking", "Customer", "Event Date", "Days Since", "Still Due"], rows: (await M.overdueReport(today)).map((r) => [r.orderId, r.customer, r.eventDate, r.daysLate, $(r.dueCents)]) }];
    if (report === "fees-tips") return [{ name: "Delivery Fees and Tips", header: ["Month", "Delivery Fees", "Tips"], rows: (await M.feesTipsReport(from, to)).map((r) => [r.month, $(r.deliveryCents), $(r.tipCents)]) }];
    const y = await M.yearCompare(Number(to.slice(0, 4)));
    return [{ name: "Year Against Year", header: ["Month", String(y.year), String(y.year - 1), "Change"], rows: y.rows.map((r) => [r.month, $(r.thisYearCents), $(r.lastYearCents), $(r.changeCents)]) }];
  }
  if (report === "income-accounts" || report === "purchase-orders" || report === "tax-overrides") {
    // Register proof A776, A779, A781 (each a Books Option, Off to start)
    const X = await import("@/lib/books-accounting-extras");
    if (report === "income-accounts") {
      const r = await X.incomeByAccount(from, to);
      return r && [{ name: "Income by Account", header: ["Entry", "Date", "Booking", "Income Account", "Amount"], rows: r.map((x) => [`B${x.entryId}`, x.date, x.orderId, x.account, $(x.cents)]) }];
    }
    if (report === "purchase-orders") {
      const r = await X.purchaseOrdersExport(from, to);
      return r && [{ name: "Purchase Orders", header: ["Number", "Date", "Vendor", "Items", "Amount", "Status", "Bill"], rows: r.map((x) => [x.number, x.date, x.vendor, x.items, $(x.amountCents), x.status, x.bill]) }];
    }
    const r = await X.taxOverrides(from, to);
    return r && [{ name: "Tax Overrides", header: ["Entry", "Date", "Booking", "Amount", "Why"], rows: r.map((x) => [`B${x.entryId}`, x.date, x.orderId, $(x.amountCents), x.why]) }];
  }
  if (report === "inventory") {
    // New plan A236 (Books Options "Inventory Download", Off to start): every item with its units, price and image link
    if ((await (await import("@/lib/books-options")).booksOptionNow("booksRptInventory")) !== "on") return null;
    const inv = await inventoryRows();
    // A771: a totals row (units owned, and the price of every unit owned)
    const totals = [["Total", `${inv.length} items`, inv.reduce((t, r) => t + (Number(r.units) || 0), 0), $(inv.reduce((t, r) => t + (Number(r.units) || 0) * (r.priceCents ?? 0), 0)), "", "", ""]];
    return [{ name: "Inventory", header: ["Category", "Item", "Units Owned", "Price", "Active", "Size", "Image Link"], rows: [...inv.map((r) => [r.category, r.item, r.units, $(r.priceCents), r.active ? "Yes" : "No", r.size, r.image]), ...totals] }];
  }
  if (report === "vendors") {
    // Books #7 (Dec 4, 2026), Books Options "Vendor List", off to start: by supplier, or by supplier and category
    const X = await import("@/lib/books-dec4");
    const by = await X.vendorListMode();
    if (!by) return null;
    return [X.vendorSheet(await X.vendorList(from, to, by), by)];
  }
  if (report === "fulfillment") {
    // A769 (Books Options "Fulfillment Download", Off to start): what goes out and comes back each day, by item
    if ((await (await import("@/lib/books-options")).booksOptionNow("booksRptFulfillment")) !== "on") return null;
    const r = await (await import("@/lib/books-accounting-extras")).fulfillmentRows(from, to);
    return [{ name: "Fulfillment", header: ["Day", "Going Out or Coming Back", "Item", "Quantity", "Bookings"], rows: r.map((x) => [x.day, x.move, x.item, x.qty, x.bookings]) }];
  }
  if (report === "pay") {
    // Y3: Owner only, read only
    if (!(await M.payReportOn()) || (await (await import("@/lib/auth")).currentStaff())?.role !== "owner") return null;
    return [{ name: "Pay by Person", header: ["Month", "Person", "Contractor Payments", "Wages", "Total", "Payments"], rows: (await M.payReport(from, to)).map((r) => [r.month, r.person, $(r.contractorCents), $(r.wagesCents), $(r.totalCents), r.payments]) }];
  }
  if (report === "kpi" || report === "telecom") {
    if (!(await M.moreReport3On(report === "kpi" ? "booksRptKpi" : "booksRptTelecom"))) return null;
    if (report === "kpi") return [{ name: "KPIs by Month", header: ["Month", "Bookings", "Booked", "Average Order", "New Customers", "Repeat Bookings"], rows: (await M.kpiByMonth(from, to)).map((r) => [r.month, r.bookings, $(r.bookedCents), $(r.averageCents), r.newCustomers, r.repeatBookings]) }];
    return [{ name: "Phone and Text Costs", header: ["Month", "Bills", "Cost", "Taxes and Fees"], rows: (await M.telecomCosts(from, to)).map((r) => [r.month, r.bills, $(r.costCents), $(r.taxCents)]) }];
  }
  // Books Spec P5-1 (Dec 3, 2026): the reconciliation report, every statement reconciliation with its statement date
  // in the dates (completed and reopened), while statement reconciliation is on
  if (report === "reconciliations") {
    const C = await import("@/lib/books-reconcile");
    if (!(await C.reconcileOn())) return null;
    const rows = (await C.listReconciliations()).filter((r) => r.statementDate >= from && r.statementDate <= to);
    const lines = rows.flatMap((r) => r.snapshot.lines.map((l) => [r.id, r.account, l.date, l.description, $(l.cents), l.status]));
    const uncleared = rows.flatMap((r) => r.snapshot.uncleared.map((e) => [r.id, r.account, e.date, e.kind, e.method, $(e.cents)]));
    return [
      { name: "Reconciliations", header: ["Number", "Account", "From", "Statement Date", "Beginning", "Statement Lines", "Ending", "Difference", "Adjustment", "Adjustment Note", "Status", "Completed", "Reopened", "Reopen Reason"], rows: rows.map((r) => [r.id, r.account, r.periodFrom, r.statementDate, $(r.beginningCents), $(r.linesCents), $(r.endingCents), $(r.differenceCents), $(r.adjustmentCents), r.adjustmentNote, r.status, r.completedAt.toISOString().slice(0, 10), r.reopenedAt ? r.reopenedAt.toISOString().slice(0, 10) : null, r.reopenReason]) },
      { name: "Statement Lines", header: ["Reconciliation", "Account", "Date", "Statement Line", "Amount", "Status"], rows: lines },
      { name: "Not Cleared", header: ["Reconciliation", "Account", "Date", "Kind", "Method", "Amount"], rows: uncleared },
    ];
  }
  // Books Spec P4-12: profit by each grouping, one sheet each
  if (report === "profit-by") {
    const P = await import("@/lib/books-profit-by");
    if (!(await P.profitByOn())) return null;
    const out: Sheet[] = [];
    for (const [k, label] of Object.entries(P.PROFIT_DIMENSIONS) as [keyof typeof P.PROFIT_DIMENSIONS, string][]) {
      const r = await P.profitBy(k, from, to);
      out.push({ name: `By ${label}`, header: [label, "Bookings", "Money In", "Costs", "Profit"], rows: [...r.rows, ...(r.rows.length ? [r.total] : [])].map((x) => [x.name, x.bookings, $(x.incomeCents), $(x.costCents), $(x.profitCents)]) });
    }
    return out;
  }
  if (report === "route-cost") {
    if (!(await M.routeCostOn())) return null;
    return [{ name: "Delivery Day Costs", header: ["Day", "Deliveries", "Pickups", "Miles", "Fuel and Vehicle", "Labor", "Cost per Stop"], rows: (await M.routeCosts(from, to)).map((r) => [r.day, r.deliveries, r.pickups, r.milesTenths / 10, $(r.vehicleCents), $(r.laborCents), $(r.perStopCents)]) }];
  }
  if (report === "job-cost") {
    if (!(await M.jobCostOn())) return null;
    return [{ name: "Profit per Event", header: ["Booking", "Event Date", "Customer", "Money In", "Expenses", "Contractors", "Card Fees", "Left"], rows: (await M.jobCostReport(from, to)).rows.map((r) => [r.orderId, r.eventDate, r.customer, $(r.incomeCents), $(r.expenseCents), $(r.contractorCents), $(r.feeCents), $(r.profitCents)]) }];
  }
  const R = await import("@/lib/books-business-reports");
  if (!(await R.businessReportsOn())) return null;
  if (report === "repeat-customers") {
    const r = await R.repeatCustomers(from, to);
    return [{ name: "Repeat Customers", header: ["Customers", "Repeat", "New", "Repeat %", "Paid by Repeat", "Paid by New"], rows: [[r.customers, r.repeat, r.newCustomers, r.ratePct, $(r.repeatPaidCents), $(r.newPaidCents)]] }];
  }
  if (report === "quote-conversion") {
    const q = await R.quoteConversion(from, to);
    return [{ name: "Quote Conversion", header: ["Bookings Made", "Booked", "Lost", "Still Open", "Booked %", "Booked Value", "Books Quotes", "Turned Into Invoices", "Quotes %"], rows: [[q.bookingsMade, q.booked, q.lost, q.stillOpen, q.bookedPct, $(q.bookedValueCents), q.quotes, q.quotesTurned, q.quotesPct]] }];
  }
  return [{ name: "Item Utilization", header: ["Item", "Units", "Rented Unit-Days", "Possible Unit-Days", "Used %"], rows: (await R.itemUtilization(from, to)).map((r) => [r.name, r.units, r.rentedUnitDays, r.possibleUnitDays, r.pct]) }];
}

/** A236: the inventory with absolute image links (a relative image path gets the site's address). */
export async function inventoryRows() {
  const { db, schema } = await import("@/lib/db");
  const { asc, eq } = await import("drizzle-orm");
  const { config } = await import("@/lib/config");
  const base = config.baseUrl().replace(/\/$/, "");
  const rows = await db
    .select({ item: schema.products.name, category: schema.categories.name, units: schema.products.quantity, priceCents: schema.products.priceCents, active: schema.products.active, size: schema.products.dimensions, image: schema.products.imageUrl })
    .from(schema.products)
    .innerJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .orderBy(asc(schema.categories.name), asc(schema.products.name));
  return rows.map((r) => ({ ...r, image: !r.image ? "" : /^https?:\/\//.test(r.image) ? r.image : `${base}${r.image.startsWith("/") ? "" : "/"}${r.image}` }));
}
