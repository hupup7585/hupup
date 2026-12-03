/**
 * Books Spec P5-10: monthly goals, one per line, "Goal = number" (no imports, so Books Options can check them).
 * The goals: Income (money in before sales tax, less refunds), Bookings (bookings with an event in the month),
 * Average Booking (income over bookings), Expenses at Most (expenses no more than this).
 */
export const GOAL_NAMES = ["Income", "Bookings", "Average Booking", "Expenses at Most"] as const;
export type GoalName = (typeof GOAL_NAMES)[number];

export function parseGoals(text: string): { goals: { name: GoalName; value: number }[]; error: string | null } {
  const goals: { name: GoalName; value: number }[] = [];
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (!l) continue;
    const m = /^(.{1,40}?)\s*=\s*\$?([\d,]{1,10}(?:\.\d{1,2})?)$/.exec(l);
    const name = m ? GOAL_NAMES.find((g) => g.toLowerCase() === m[1].trim().toLowerCase()) : undefined;
    if (!m || !name) return { goals: [], error: `Write each line as Goal = number, with a goal from: ${GOAL_NAMES.join(", ")} ("${l.slice(0, 40)}").` };
    if (goals.some((g) => g.name === name)) return { goals: [], error: `${name} is listed twice.` };
    const n = Number(m[2].replace(/,/g, ""));
    goals.push({ name, value: name === "Bookings" ? Math.round(n) : Math.round(n * 100) });
  }
  return { goals, error: null };
}
