import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, todayISO } from "@/lib/dates";
import { getSettings } from "@/lib/settings";
import type { CustomTrigger } from "@/lib/message-triggers";

/**
 * Deep check A-23 (Abraham, Dec 2, 2026, 8:40 PM ET): the Owner's own triggers (Messages and triggers > Triggers) send.
 *  - Only while the Owner's switch ownTriggersSendOn is on (Off = today: nothing is sent).
 *  - Only a trigger that is on, picks one of the Owner's own templates, and whose template words are approved (a
 *    draft is never sent). Words are the Owner's own; nothing new is written here.
 *  - Customer texts go out as order texts (consent rules, opt-out, email when there is no text consent); Owner ones to
 *    ADMIN_PHONE / ADMIN_EMAIL. Nothing is sent on Shabbos or Yom Tov: the next run after it ends sends it.
 *  - Each trigger is sent once per order (kept in the activity log as trigger.sent).
 * Run by the 3-hourly job. "Something else" cannot be connected (it has no event); it stays waiting.
 */
export const CONNECTED_EVENTS = ["day_before_delivery", "evening_before_pickup", "after_pickup", "review_request", "order_cancelled", "hold_ending"] as const;
export const isOwnTriggersOn = (st: Record<string, unknown> | null | undefined) => st?.ownTriggersSendOn === true || st?.ownTriggersSendOn === "true";

const LIVE = ["CONFIRMED", "PENDING_PAYMENT", "NEEDS_ATTENTION"];

/** The orders a trigger's event covers right now (today = Eastern date). */
export async function ordersFor(t: CustomTrigger, now: Date): Promise<number[]> {
  const today = todayISO(now);
  const O = schema.orders;
  const ids = async (where: ReturnType<typeof and>) => (await db.select({ id: O.id }).from(O).where(where)).map((r) => r.id);
  // a delay (minutes) moves the day: e.g. a review request 3 days (4320 minutes) after the event
  const dayShift = Math.floor((t.delayMinutes ?? 0) / 1440);
  switch (t.event) {
    case "day_before_delivery":
      return ids(and(inArray(O.status, LIVE as never), eq(O.eventDate, addDays(today, 1))));
    case "evening_before_pickup":
      // from 5 PM Eastern the day before
      if (Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(now)) < 17) return [];
      return ids(and(inArray(O.status, [...LIVE, "DELIVERED"] as never), eq(O.pickupDate, addDays(today, 1))));
    case "after_pickup":
      return ids(and(eq(O.status, "PICKED_UP" as never), lte(O.pickupDate, addDays(today, -dayShift)), gte(O.pickupDate, addDays(today, -dayShift - 3))));
    case "review_request": {
      const back = Math.max(dayShift, 1);
      return ids(and(inArray(O.status, ["DELIVERED", "PICKED_UP"] as never), eq(O.eventDate, addDays(today, -back))));
    }
    case "order_cancelled":
      return ids(and(eq(O.status, "CANCELLED" as never), gte(O.updatedAt, new Date(now.getTime() - 24 * 3_600_000))));
    case "hold_ending":
      return ids(and(eq(O.status, "PENDING_PAYMENT" as never), gte(O.holdExpiresAt, now), lte(O.holdExpiresAt, new Date(now.getTime() + Math.max(t.delayMinutes || 180, 60) * 60_000))));
    default:
      return [];
  }
}

async function alreadySent(triggerId: string, orderId: number): Promise<boolean> {
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'trigger.sent' AND entity_type = 'trigger' AND entity_id = ${`${triggerId}:${orderId}`} LIMIT 1`);
  return r.rows.length > 0;
}

export type TriggerRun = { skipped?: string; sent: number; checked: number };

export async function runOwnTriggers(now = new Date()): Promise<TriggerRun> {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!isOwnTriggersOn(st)) return { skipped: "switch off", sent: 0, checked: 0 };
  const { bookingLock } = await import("@/lib/jewish-calendar");
  if (bookingLock(now, st as never).locked) return { skipped: "Shabbos or Yom Tov", sent: 0, checked: 0 };
  const { loadTriggers } = await import("@/lib/message-triggers");
  const { loadTemplates } = await import("@/lib/message-templates");
  const templates = await loadTemplates();
  let sent = 0;
  let checked = 0;
  for (const t of await loadTriggers()) {
    if (!t.on || !(CONNECTED_EVENTS as readonly string[]).includes(t.event)) continue;
    const words = templates.custom.find((c) => `custom.${c.id}` === t.template)?.text;
    if (!words) continue; // no template, or its words are still a draft
    for (const orderId of await ordersFor(t, now)) {
      checked++;
      if (await alreadySent(t.id, orderId)) continue;
      // new plan CR-20-2 (messagePauseOn, Off): an order whose automatic messages are paused is skipped (customer ones)
      if (t.who !== "owner" && (await (await import("@/lib/message-pause")).skipPaused(st, orderId, `trigger:${t.id}`))) continue;
      const ok = await sendOne(t, orderId, words);
      if (ok) {
        sent++;
        await db.insert(schema.auditLog).values({ userId: null, action: "trigger.sent", entityType: "trigger", entityId: `${t.id}:${orderId}`, after: { trigger: t.name, orderId, who: t.who, channel: t.channel } });
      }
    }
  }
  return { sent, checked };
}

async function sendOne(t: CustomTrigger, orderId: number, words: string): Promise<boolean> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return false;
  const notify = await import("@/lib/notify");
  const subject = t.name;
  if (t.who === "owner") {
    const { config } = await import("@/lib/config");
    const { orderNumber } = await import("@/lib/order-number");
    const body = `${words}\n\nOrder number ${orderNumber(orderId)}`; // Admin deep audit (Dec 4, 2026): the real order number, staff wording
    let any = false;
    if (t.channel !== "email" && config.adminPhone()) any = Boolean((await notify.sendSms(config.adminPhone(), body, { kind: "transactional", event: "own_trigger", orderId })).sent) || any;
    if (t.channel !== "text" && config.adminEmail()) any = Boolean((await notify.sendEmail(config.adminEmail(), subject, body)).sent) || any;
    return any;
  }
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const phone = o.textPhone ?? c?.phone ?? null;
  const email = c?.email ?? null;
  if (t.channel === "email") return email ? Boolean((await notify.sendEmail(email, subject, words)).sent) : false;
  if (!phone) return email && t.channel === "both" ? Boolean((await notify.sendEmail(email, subject, words)).sent) : false;
  const r = await notify.sendOrderText({ phone, email: t.channel === "both" ? email : null, subject, body: words, orderId, customerId: o.customerId, event: "own_trigger" });
  if (t.channel === "both" && r.texted && email) await notify.sendEmail(email, subject, words).catch(() => undefined);
  return r.texted || r.emailed;
}

/**
 * New plan CR-20-1 (Complete spec p.17; approved Dec 3, 2026): on the Triggers page, when each of the Owner's own
 * triggers last sent and how many orders it has sent for, plus the last run of the job and its last error. Read only.
 */
export async function triggerLastSent(ids: string[]): Promise<Map<string, { at: Date; count: number }>> {
  const out = new Map<string, { at: Date; count: number }>();
  if (!ids.length) return out;
  const rows = (
    await db.execute(sql`SELECT split_part(entity_id, ':', 1) AS id, max(created_at) AS at, count(*)::int AS n
      FROM audit_log WHERE action = 'trigger.sent' AND entity_type = 'trigger' GROUP BY 1`)
  ).rows as { id: string; at: string | Date; n: number }[];
  for (const r of rows) if (ids.includes(r.id)) out.set(r.id, { at: new Date(r.at), count: Number(r.n) });
  return out;
}

export async function triggerJobLast(): Promise<{ at: Date; ok: boolean | null; error: string | null } | null> {
  const r = (
    await db.execute(sql`SELECT started_at AS at, ok, error FROM job_runs WHERE name LIKE 'Your own triggers%' ORDER BY started_at DESC, id DESC LIMIT 1`)
  ).rows as { at: string | Date; ok: boolean | null; error: string | null }[];
  return r[0] ? { at: new Date(r[0].at), ok: r[0].ok, error: r[0].error } : null;
}
