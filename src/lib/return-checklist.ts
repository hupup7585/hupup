import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan CR-12-7 / CR-A-460 / CR-A-272 / CR-A-816 (approved Dec 3, 2026): at a pickup the driver checks each unit off
 * as Returned, Damaged or Missing. Damaged or Missing takes that unit out of service (its future days move to another
 * free unit, as on the Units page), reports a problem on the pickup (the Owner gets the usual "Delivery problem" alert)
 * and is noted in the order's history. Nothing is ever charged by itself. Behind returnChecklistOn (Off): Off = as
 * today, no checklist.
 */
type St = Record<string, unknown> | null | undefined;
export const returnChecklistOn = (st: St) => st?.returnChecklistOn === true;

export const RETURN_MARKS = { returned: "Returned", damaged: "Damaged", missing: "Missing" } as const;
export type ReturnMark = keyof typeof RETURN_MARKS;
export const returnMarkOf = (v: unknown): ReturnMark | null => (typeof v === "string" && Object.prototype.hasOwnProperty.call(RETURN_MARKS, v) ? (v as ReturnMark) : null);

export type OrderUnit = { unitId: number; code: string; productName: string; status: string };

/** The units this order had (any day), by code. */
export async function unitsOnOrder(orderId: number): Promise<OrderUnit[]> {
  const ids = [...new Set((await db.select({ unitId: schema.unitBookings.unitId }).from(schema.unitBookings).where(eq(schema.unitBookings.orderId, orderId))).map((r) => r.unitId))];
  if (!ids.length) return [];
  return db
    .select({ unitId: schema.equipmentUnits.id, code: schema.equipmentUnits.code, productName: schema.products.name, status: schema.equipmentUnits.status })
    .from(schema.equipmentUnits)
    .innerJoin(schema.products, eq(schema.products.id, schema.equipmentUnits.productId))
    .where(inArray(schema.equipmentUnits.id, ids))
    .orderBy(asc(schema.equipmentUnits.code));
}

/** The last checklist saved for this order (unit id → mark), or null. */
export async function lastReturnCheck(orderId: number): Promise<Record<string, ReturnMark> | null> {
  const { desc } = await import("drizzle-orm");
  const [r] = await db
    .select({ after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "order.return_check"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId))))
    .orderBy(desc(schema.auditLog.createdAt), desc(schema.auditLog.id))
    .limit(1);
  return ((r?.after as { marks?: Record<string, ReturnMark> } | null)?.marks ?? null) || null;
}

export class ReturnCheckError extends Error {}

/**
 * Saves the checklist. Every unit of the order needs a mark. Returns what was taken out of service.
 * record: auditLog "order.return_check" (+ "unit.status" per unit, + a "problem" stop event that alerts the Owner)
 */
export async function saveReturnCheck(orderId: number, raw: Record<string, unknown>, who: { userId: number | null; name: string }, note = ""): Promise<{ outOfService: string[] }> {
  const units = await unitsOnOrder(orderId);
  if (!units.length) throw new ReturnCheckError("This order has no numbered units to check.");
  const marks: Record<string, ReturnMark> = {};
  for (const u of units) {
    const m = returnMarkOf(raw[String(u.unitId)]);
    if (!m) throw new ReturnCheckError(`Please mark ${u.code} as Returned, Damaged or Missing.`);
    marks[String(u.unitId)] = m;
  }
  const clean = String(note ?? "").trim().slice(0, 300);
  // delivery idea #4 (problemPhotoRequired, Off): a unit marked Damaged needs a photo of the pickup first (checked
  // before anything is saved; a Missing unit never needs one)
  if (Object.values(marks).includes("damaged")) {
    const block = await (await import("@/lib/problem-photos")).problemPhotoBlock(orderId, "pickup", (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
    if (block) throw new ReturnCheckError(block);
  }
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "order.return_check", entityType: "order", entityId: String(orderId), after: { marks, note: clean || null } });
  const bad = units.filter((u) => marks[String(u.unitId)] !== "returned");
  if (!bad.length) return { outOfService: [] };
  const { setUnitStatus } = await import("@/lib/units");
  const out: string[] = [];
  for (const u of bad) {
    const m = marks[String(u.unitId)] as "damaged" | "missing";
    // the driver's check: recorded under the driver's own name, the change itself is the system's (role "pickup_check")
    await setUnitStatus(u.unitId, m, `Pickup check by ${who.name}${clean ? `: ${clean}` : ""}`, { userId: who.userId, role: "pickup_check", name: who.name });
    out.push(`${u.code} (${u.productName}) ${RETURN_MARKS[m].toLowerCase()}`);
  }
  const { recordStage } = await import("@/lib/delivery-stages");
  await recordStage(orderId, "pickup", "problem", who.userId, `Pickup check: ${out.join("; ")}${clean ? `. ${clean}` : ""}`, who.name);
  return { outOfService: out };
}
