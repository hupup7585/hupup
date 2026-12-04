import { asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { sendEmail } from "@/lib/notify";
import { orderPath } from "@/lib/order-path";
import { word } from "@/lib/customer-words";

/*
 * Delivery statuses (Abraham, Nov 15, 2026): Booked, Out for delivery, Delivered, Out for pickup, Picked up,
 * Problem reported. Each change is saved with its time and the staff member; "Problem reported" emails the office.
 */
export type Stop = "delivery" | "pickup";
export type Stage = "booked" | "out_for_delivery" | "delivered" | "out_for_pickup" | "picked_up" | "problem" | ExtraStage;
/** New plan WF-8-7 (Website-First p.8, Dec 3, 2026): more driver steps, only while the Owner's switch moreDriverStagesOn
 * is on (default Off = today's six). Each is a record with its time and driver; none changes the order's status. */
export type ExtraStage = "accepted" | "loaded" | "arrived" | "returned" | "inspected";

/** The stage names in the Owner's words (Settings > Wording, Delivery stage names; the defaults Booked, Out for
 * delivery, Delivered, Out for pickup, Picked up, Problem reported), read fresh each time; call loadWords() first. */
const STAGES: Stage[] = ["booked", "out_for_delivery", "delivered", "out_for_pickup", "picked_up", "problem", "accepted", "loaded", "arrived", "returned", "inspected"];
export const STAGE_LABEL = Object.defineProperties(
  {} as Record<Stage, string>,
  Object.fromEntries(STAGES.map((k) => [k, { enumerable: true, get: () => word(`stage.${k}`) }])),
);

/** Which stages a stop can move to by the driver's buttons. */
export const STOP_STAGES: Record<Stop, Stage[]> = {
  delivery: ["out_for_delivery", "delivered", "problem"],
  pickup: ["out_for_pickup", "picked_up", "problem"],
};

/** WF-8-7: the extra steps of each stop, in order (delivery: accepted, loaded, arrived; pickup: accepted, arrived, then
 * back at the warehouse and checked once it is picked up). */
export const EXTRA_STAGES: Record<Stop, ExtraStage[]> = {
  delivery: ["accepted", "loaded", "arrived"],
  pickup: ["accepted", "arrived", "returned", "inspected"],
};
export const isExtraStage = (s: string): s is ExtraStage => ["accepted", "loaded", "arrived", "returned", "inspected"].includes(s);

export type StageNow = { stage: Stage; at: Date | null; note: string | null; /** WF-8-7 extra steps done (records only) */ steps?: ExtraStage[]; history: { stage: Stage; at: Date; note: string | null; userId: number | null }[] };

/** The current stage of each stop (latest event), "Booked" when nothing happened yet. Key: `${orderId}-${stop}`. */
export async function stagesFor(orderIds: number[]): Promise<Map<string, StageNow>> {
  const out = new Map<string, StageNow>();
  if (!orderIds.length) return out;
  const rows = await db.select().from(schema.deliveryEvents).where(inArray(schema.deliveryEvents.orderId, orderIds)).orderBy(asc(schema.deliveryEvents.at), asc(schema.deliveryEvents.id));
  for (const r of rows) {
    const key = `${r.orderId}-${r.stop}`;
    const cur = out.get(key) ?? { stage: "booked" as Stage, at: null, note: null, history: [] };
    cur.history.push({ stage: r.stage as Stage, at: r.at, note: r.note, userId: r.userId });
    // Audit (Dec 3, 2026): an extra step (WF-8-7) is a record only; the stop keeps its stage (a reported problem stays)
    if (isExtraStage(r.stage)) {
      cur.steps = [...new Set([...(cur.steps ?? []), r.stage])];
      out.set(key, cur);
      continue;
    }
    cur.stage = r.stage as Stage;
    cur.at = r.at;
    cur.note = r.note;
    out.set(key, cur);
  }
  return out;
}

export async function stageOf(orderId: number, stop: Stop): Promise<Stage> {
  return (await stagesFor([orderId])).get(`${orderId}-${stop}`)?.stage ?? "booked";
}

/** Save a stage change. A problem needs a short note and emails the Owner. */
export async function recordStage(orderId: number, stop: Stop, stage: Stage, userId: number | null, note?: string | null, who?: string, extraOn = false) {
  if (!STOP_STAGES[stop].includes(stage) && !(extraOn && isExtraStage(stage) && EXTRA_STAGES[stop].includes(stage))) throw new Error("That status isn't for this stop.");
  const clean = (note ?? "").trim().slice(0, 500) || null;
  if (stage === "problem" && !clean) throw new Error("Please say what the problem is.");
  await db.insert(schema.deliveryEvents).values({ orderId, stop, stage, note: clean, userId });
  if (stage === "problem") {
    const to = config.adminEmail();
    const { orderNumber } = await import("@/lib/orders");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    // delivery idea #4 (problemAlertPhotos, off = today): the stop's photos as links or attached
    const st = (await (await import("@/lib/settings")).getSettings().catch(() => ({}))) as unknown as Record<string, unknown>;
    const pics = await (await import("@/lib/problem-photos")).problemAlertPhotos(orderId, stop, st);
    if (to)
      await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("delivery_problem", 
        to,
        `Hup Up Attractions: problem on the ${stop} for order #${orderNumber(orderId)}`,
        `${who ?? "A driver"} reported a problem on the ${stop} for order #${orderNumber(orderId)}${o?.deliveryAddress ? ` (${o.deliveryAddress})` : ""}:\n\n${clean}\n\n${config.baseUrl()}${orderPath(orderId)}${pics.text}`,
        pics.attachments.length ? { attachments: pics.attachments } : {},
      ).catch(() => null);
  }
}
