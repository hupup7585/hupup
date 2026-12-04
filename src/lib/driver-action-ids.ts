import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan EA-13 (Employee App spec p.5; approved by Abraham Dec 3, 2026, 1:39 PM ET): every driver button press
 * (Out for Delivery, Delivered, Picked Up, a problem, a template text, a photo) carries an action id made on the phone.
 * The same id sent again (a retry on a weak signal, a double send) changes nothing the second time and answers what the
 * first one answered. Behind driverActionIdsOn (All Settings, Delivery, Off = as today). A press that failed is
 * forgotten, so trying again works.
 */
type St = Record<string, unknown> | null | undefined;
type Result = { ok: boolean; message: string };
export const driverActionIdsOn = (st: St) => st?.driverActionIdsOn === true;
export const validActionId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9-]{8,64}$/.test(v);

export async function onceOnly<T extends Result>(st: St, actionId: unknown, userId: number | null, orderId: number, kind: string, fn: () => Promise<T>): Promise<T | Result> {
  if (!driverActionIdsOn(st) || !validActionId(actionId) || !Number.isSafeInteger(orderId) || orderId <= 0) return fn();
  const t = schema.driverActionIds;
  const got = await db.insert(t).values({ actionId, userId, orderId, kind }).onConflictDoNothing().returning({ id: t.actionId });
  if (!got.length) {
    const [r] = await db.select().from(t).where(eq(t.actionId, actionId)).limit(1);
    if (!r || r.userId !== userId || r.orderId !== orderId || r.kind !== kind) return { ok: false, message: "That press could not be matched. Please try again." };
    return r.result ?? { ok: true, message: "Already being saved." };
  }
  try {
    const res = await fn();
    if (res.ok) await db.update(t).set({ result: { ok: res.ok, message: res.message } }).where(eq(t.actionId, actionId));
    else await db.delete(t).where(and(eq(t.actionId, actionId), eq(t.orderId, orderId)));
    return res;
  } catch (e) {
    await db.delete(t).where(and(eq(t.actionId, actionId), eq(t.orderId, orderId)));
    throw e;
  }
}
