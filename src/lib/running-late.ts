import { and, eq, gte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkLateMinutes } from "@/lib/running-late-rules";
export { checkLateMinutes };

/**
 * Delivery idea #5 (Abraham's ideas list, approved Dec 4, 2026, 11:05 AM ET: "all options possible ... but turn off"):
 * a one-tap Running Late text from a stop on the Delivery screen. Already built and kept as it is: the stop's template
 * list, which has Abraham's approved "Delivery delay" words and the Owner's own driver texts (two taps). This adds:
 * - runningLateButton: "" (Off, today: no button) | "delay" (the approved Delivery delay words, as set on Settings >
 *   Wording) | "custom.cN" (one of the Owner's own driver texts, Messages and Triggers > Templates). Only approved,
 *   switched-on words are ever sent: no new customer words.
 * - runningLateMinutes: the minute choices shown on the button when the words have {minutes} ("15, 30, 45, 60").
 * - runningLateChannel: "text" (today's rule for driver texts: a text, an email only when there is no text consent),
 *   "email" (email only) or "both".
 * - runningLateMaxPerStop: how many a stop can send in a day (1 to 5, 2 to start).
 * - runningLateWho: "all" (the driver of the stop, Owner and Secretary) or "office" (Owner and Secretary only).
 * - Owner alerts > "running_late" (Off): the Owner is told when one is sent.
 * Never on Shabbos or Yom Tov; Pause Automatic Messages is for automatic messages, so a tap still sends.
 * Cost: a text is about $0.0083 per segment (Twilio, US; a long text is 2 segments); an email is free (Resend free tier).
 */
type St = Record<string, unknown>;
export type LateChannel = "text" | "email" | "both";
export const RUNNING_LATE_EVENT = "delivery_running_late";

export function runningLateRules(st: St) {
  const key = String(st.runningLateButton ?? "").trim();
  const ok = key === "delay" || /^custom\.c\d{1,12}$/.test(key);
  const minutes = [...new Set(String(st.runningLateMinutes ?? "15, 30, 45, 60").split(/[,\s]+/).map((x) => Math.round(Number(x))).filter((n) => Number.isFinite(n) && n >= 5 && n <= 240))].sort((a, b) => a - b).slice(0, 8);
  const ch = String(st.runningLateChannel ?? "text");
  const max = Math.round(Number(st.runningLateMaxPerStop ?? 2));
  return {
    on: ok,
    key: ok ? key : "",
    minutes: minutes.length ? minutes : [15, 30, 45, 60],
    channel: (ch === "email" || ch === "both" ? ch : "text") as LateChannel,
    max: Number.isFinite(max) && max >= 1 && max <= 5 ? max : 2,
    officeOnly: st.runningLateWho === "office",
  };
}


/** The words with {minutes} filled in (a minute choice that was not offered is refused). Pure. */
export function fillLate(words: string, minutes: number | null): string {
  const m = minutes ? `${minutes} minutes` : "";
  return words.replace(/\{minutes\}/g, m).replace(/\s{2,}/g, " ").replace(/\s+([.,!?])/g, "$1").trim();
}

/** The approved words of the chosen button, or null (Off, a turned-off or removed template). */
export async function runningLateWords(st: St): Promise<string | null> {
  const r = runningLateRules(st);
  if (!r.on) return null;
  if (r.key === "delay") {
    const { builtinDriverOn } = await import("@/lib/message-templates");
    if (!(await builtinDriverOn("delay"))) return null;
    return (await import("@/lib/delivery-text-words")).deliveryTextBody("delay");
  }
  const { customDriverText } = await import("@/lib/message-templates");
  return (await customDriverText(r.key))?.text ?? null;
}

/** Sends today for this stop (the activity log, one row per send). */
async function sentToday(orderId: number, stop: string, now: Date, ex: Pick<typeof db, "select"> = db): Promise<number> {
  const day = now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const since = new Date(now.getTime() - 36 * 3_600_000);
  const rows = await ex
    .select({ after: schema.auditLog.after, at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "delivery.running_late"), eq(schema.auditLog.entityId, String(orderId)), gte(schema.auditLog.createdAt, since)));
  return rows.filter((r) => (r.after as { stop?: string } | null)?.stop === stop && r.at.toLocaleDateString("en-CA", { timeZone: "America/New_York" }) === day).length;
}

export type LateResult = { ok: boolean; message: string };

/**
 * One Running Late tap. `staff`: who pressed; `allowed`: the caller already checked that a driver's stop is theirs.
 * Messages only: nothing about the order changes.
 */
export async function sendRunningLate(input: { orderId: number; stop: "delivery" | "pickup"; minutes: number | null; staff: { userId: number | null; role: string; name?: string | null }; now?: Date }): Promise<LateResult> {
  const now = input.now ?? new Date();
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as St;
  const r = runningLateRules(st);
  if (!r.on) return { ok: false, message: "The Running Late button is off (All Settings, Delivery)." };
  if (r.officeOnly && input.staff.role === "delivery") return { ok: false, message: "Only the office sends Running Late texts (All Settings, Delivery)." };
  const words = await runningLateWords(st);
  if (!words) return { ok: false, message: "The Running Late words are turned off or removed (Messages and Triggers > Templates)." };
  const needsMinutes = words.includes("{minutes}");
  if (needsMinutes && (!input.minutes || !r.minutes.includes(input.minutes))) return { ok: false, message: "Choose how many minutes late." };
  if ((await import("@/lib/sms")).restNow(now)) return { ok: false, message: "Not sent: it is Shabbos or Yom Tov." };
  if ((await sentToday(input.orderId, input.stop, now)) >= r.max) return { ok: false, message: `Already sent ${r.max} time${r.max === 1 ? "" : "s"} for this stop today.` };
  // two quick taps (or two people) never send twice: one send per stop at a time, the limit counted again under the lock
  const claim = await claimLate(input.orderId, input.stop, r.max, now);
  if (!claim) return { ok: false, message: "Already being sent for this stop. Check the order's messages in a moment." };
  try {
    return await sendLate(input, st, r, words, needsMinutes, now);
  } finally {
    await (await import("@/lib/action-claims")).releaseClaim(claim);
  }
}

async function claimLate(orderId: number, stop: string, max: number, now: Date): Promise<number | null> {
  const { sql } = await import("drizzle-orm");
  const { claimKey } = await import("@/lib/action-claims");
  const key = `running-late:${orderId}:${stop}`;
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
    if ((await sentToday(orderId, stop, now, tx as never)) >= max) return null;
    return claimKey(tx as never, key, 2 * 60, now);
  });
}

async function sendLate(input: Parameters<typeof sendRunningLate>[0], st: St, r: ReturnType<typeof runningLateRules>, words: string, needsMinutes: boolean, now: Date): Promise<LateResult> {
  const { getOrderWithItems } = await import("@/lib/services/orders");
  const { orderNumber } = await import("@/lib/order-number");
  const full = await getOrderWithItems(input.orderId);
  if (!full?.customer) return { ok: false, message: "Order not found." };
  const body = fillLate(words, needsMinutes ? input.minutes : null);
  const phone = full.order.textPhone || full.customer.phone || null;
  const email = full.customer.email?.trim() || null;
  const { BUSINESS_NAME } = await import("@/lib/config");
  const subject = `${BUSINESS_NAME} order #${orderNumber(input.orderId)}`;
  const notify = await import("@/lib/notify");
  let texted = false;
  let emailed = false;
  let note = "";
  if (r.channel !== "email") {
    if (phone) {
      const t = await notify.sendOrderText({ phone, email: r.channel === "text" ? email : null, subject, body, orderId: input.orderId, customerId: full.customer.id, userId: input.staff.userId, event: RUNNING_LATE_EVENT });
      texted = t.texted;
      emailed = t.emailed;
      if (!t.texted && !t.emailed) note = t.message;
    } else note = "No phone on this order.";
  }
  if (r.channel !== "text" && !emailed) {
    if (email) emailed = Boolean((await notify.sendEmail(email, subject, body, [], { hold: "orderText" }).catch(() => ({ sent: false }))).sent);
    else if (r.channel === "email") note = "No email on this order.";
  }
  if (!texted && !emailed) return { ok: false, message: note || "Not sent." };
  await db.insert(schema.auditLog).values({ userId: input.staff.userId, action: "delivery.running_late", entityType: "order", entityId: String(input.orderId), after: { stop: input.stop, minutes: needsMinutes ? input.minutes : null, texted, emailed, channel: r.channel }, createdAt: now });
  const { ownerAlertEmail } = await import("@/lib/owner-alert-routes");
  await ownerAlertEmail("running_late", process.env.ADMIN_EMAIL || "",
    `Running late on the ${input.stop} for order #${orderNumber(input.orderId)}`,
    `${input.staff.name ?? "Staff"} sent the Running Late ${texted && emailed ? "text and email" : texted ? "text" : "email"}${needsMinutes ? ` (${input.minutes} minutes)` : ""} for the ${input.stop} of order #${orderNumber(input.orderId)}.`,
  ).catch(() => null);
  return { ok: true, message: `${texted && emailed ? "Texted and emailed" : texted ? "Texted" : "Emailed"} the customer.` };
}

/** For the Delivery screen: the button's minute choices, or null while it is off (or the words are off). */
export async function runningLateButton(st: St, role: string): Promise<{ minutes: number[] | null } | null> {
  const r = runningLateRules(st);
  if (!r.on || (r.officeOnly && role === "delivery")) return null;
  const words = await runningLateWords(st);
  if (!words) return null;
  return { minutes: words.includes("{minutes}") ? r.minutes : null };
}

