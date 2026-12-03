import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { nearbyDays, nearestSize } from "@/lib/alternatives";

/**
 * New plan WF-4.4-5 (Website-First p.6, Dec 3, 2026): when an item shows 0 available on New Booking, staff can see the
 * nearest options, the same ones the phone line offers (src/lib/alternatives.ts): the next size up and down in the same
 * category that is free that day, and the same item on the nearest free days before and after. Read only; behind the
 * Owner's switch posAlternativesOn (default Off = nothing shown, as today).
 */
export type PosAlternatives = { sizes: { id: number; name: string; dir: "up" | "down" }[]; before: string | null; after: string | null; nextDay: boolean };

export async function posAlternatives(productId: number, date: string): Promise<PosAlternatives | null> {
  const cal = await getSettings();
  if ((cal as unknown as Record<string, unknown>).posAlternativesOn !== true) return null;
  const [p] = await db.select().from(schema.products).where(and(eq(schema.products.id, productId), eq(schema.products.active, true))).limit(1);
  if (!p) return null;
  const [up, down, days] = await Promise.all([nearestSize(p, date, 1, cal), nearestSize(p, date, -1, cal), nearbyDays(p, date, cal)]);
  const sizes = [...(up ? [{ id: up.id, name: up.name, dir: "up" as const }] : []), ...(down ? [{ id: down.id, name: down.name, dir: "down" as const }] : [])];
  return { sizes, before: days.before, after: days.after, nextDay: days.near };
}
