/**
 * Books Spec P4-11 (Abraham, Dec 3, 2026): what the vans really cost per mile, without counting anything twice.
 * Books Options, "Vehicle Expense Categories": the expense categories that are vehicle costs (fuel, repairs,
 * insurance, registration), separated by commas; empty (today) not shown. Bookkeeping, Mileage then shows for the
 * dates: the vehicle expenses (each entry once, corrections netted), the miles in the mileage log, and the cost per
 * mile. The standard mileage rate is not added on top: the accountant uses either the actual costs or the mileage
 * rate for taxes, never both.
 */
export async function vehicleCategories(): Promise<string[]> {
  const v = await (await import("@/lib/books-options")).booksOptionNow("booksVehicleCategories");
  return v.split(",").map((c) => c.trim()).filter(Boolean);
}

export async function vehicleCostPerMile(from: string, to: string) {
  const cats = (await vehicleCategories()).map((c) => c.toLowerCase());
  if (!cats.length) return null;
  const { entriesBetween, mileageSummary } = await import("@/lib/books-reports");
  const entries = (await entriesBetween(from, to)).filter((e) => e.kind === "expense" && cats.includes((e.category ?? "").trim().toLowerCase()));
  const byCategory = new Map<string, number>();
  for (const e of entries) byCategory.set(e.category!.trim(), (byCategory.get(e.category!.trim()) ?? 0) + e.amountCents);
  const costCents = entries.reduce((t, e) => t + e.amountCents, 0);
  const m = await mileageSummary(from, to);
  const miles = m.totalTenths / 10;
  return { costCents, miles, perMileCents: miles > 0 ? Math.round(costCents / miles) : null, byCategory: [...byCategory.entries()].map(([category, cents]) => ({ category, cents })) };
}
