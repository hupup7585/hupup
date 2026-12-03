import { and, gte, lte, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { parseGoals, type GoalName } from "@/lib/books-goals-parse";

/**
 * Books Spec P5-10 (Abraham, Dec 3, 2026): monthly goals and a scorecard. Books Options, "Monthly Goals": empty
 * (today) not shown; goal lines: Bookkeeping, Reports shows this month against each goal (and last month). Read only.
 */
export type ScoreRow = { name: GoalName; goal: number; actual: number; met: boolean; money: boolean };

export async function goalsSet() {
  return parseGoals(await (await import("@/lib/books-options")).booksOptionNow("booksGoals")).goals;
}

export async function scorecard(month: string): Promise<ScoreRow[] | null> {
  const goals = await goalsSet();
  if (!goals.length) return null;
  const [y, m] = month.split("-").map(Number);
  const from = `${month}-01`;
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const { entriesBetween } = await import("@/lib/books-reports");
  const entries = await entriesBetween(from, to);
  const income = entries.reduce((t, e) => t + (["income", "deposit", "cancellation_fee"].includes(e.kind) ? e.amountCents - e.taxCents : e.kind === "refund" ? -(e.amountCents - e.taxCents) : 0), 0);
  const expenses = entries.filter((e) => e.kind === "expense").reduce((t, e) => t + e.amountCents, 0);
  const bookings = (await db.select({ id: schema.orders.id }).from(schema.orders).where(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to), ne(schema.orders.status, "CANCELLED")))).length;
  const actual: Record<GoalName, number> = { Income: income, Bookings: bookings, "Average Booking": bookings ? Math.round(income / bookings) : 0, "Expenses at Most": expenses };
  return goals.map((g) => ({ name: g.name, goal: g.value, actual: actual[g.name], met: g.name === "Expenses at Most" ? actual[g.name] <= g.value : actual[g.name] >= g.value, money: g.name !== "Bookings" }));
}
