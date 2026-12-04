import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";

/**
 * Q24 (Hark for Abraham, Dec 2, 2026, 12:00 AM ET): a phone caller who hung up in the middle of a Sola PhonePay payment
 * (the result unknown). Only orders with such an unfinished phone payment are checked:
 *  1. Sola is checked for that try 5 minutes after the hang-up. Paid = the order is paid (the normal confirmation flow).
 *  2. Otherwise again at 10 minutes. Still not paid = the order's hold is released (items back in stock).
 *  3. One backup check at 1 hour (in case Sola was down). Then that order is not checked again.
 *  4. The 1-hour check finds an approved charge on an order already released: the same order is booked again right away
 *     (same items, dates, address and price) if everything is still free, and the Owner is emailed with the result:
 *     "rebooked" or "not available, needs your care or refund". Never refunded automatically; never charged twice
 *     (a Sola reference is counted once).
 *  The times are in Admin (Settings > All settings, group Payments: 5, 10 and 60 minutes by default).
 *  Triggers (free on Vercel Hobby): the call's end (Twilio's status callback) records the checks and sets a wake time on
 *  our free Cloudflare storage; the free Cloudflare scheduler calls /api/cron/frequent every 5 minutes and runs the
 *  checks once that time has come (the database wakes only then); and any use of the site or phone line runs any check
 *  that is due (runWhileAwake). So each check runs at most about 5 minutes after its time.
 *  No customer text or email is sent for a rebooking.
 */
const PREFIX = "hangup-check:";
type Rec = { attemptId: number; orderId: number; callSid: string; hungUpAt: string; stage: 0 | 1 | 2; released?: boolean; declinedOnly?: boolean };

export async function hangupTimes(): Promise<{ first: number; second: number; backup: number }> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  const n = (v: unknown, d: number) => {
    const x = Number(v);
    return Number.isInteger(x) && x >= 1 && x <= 1440 ? x : d;
  };
  const first = n(s.phoneHangupCheck1Minutes, 5);
  const second = Math.max(first, n(s.phoneHangupCheck2Minutes, 10));
  const backup = Math.max(second, n(s.phoneHangupBackupMinutes, 60));
  return { first, second, backup };
}

const dueAt = (r: Rec, t: { first: number; second: number; backup: number }) => new Date(new Date(r.hungUpAt).getTime() + [t.first, t.second, t.backup][r.stage] * 60_000);

async function save(r: Rec) {
  const key = `${PREFIX}${r.attemptId}`;
  await db
    .insert(schema.appSettings)
    .values({ key, value: r as never, updatedAt: new Date() })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: r as never, updatedAt: new Date() } });
}
async function drop(r: Rec) {
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, `${PREFIX}${r.attemptId}`));
}
async function all(): Promise<Rec[]> {
  const rows = (await db.execute(sql`SELECT value FROM app_settings WHERE key LIKE ${`${PREFIX}%`}`)).rows as { value: Rec | string }[];
  return rows.map((r) => (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as Rec);
}

/** The tries of this call still unfinished (no result yet, or Sola could not confirm it), before anything else looks at them. */
export async function unfinishedTries(callSid: string): Promise<number[]> {
  const rows = await db
    .select({ id: schema.phonepayAttempts.id, result: schema.phonepayAttempts.result, endedAt: schema.phonepayAttempts.endedAt, orderId: schema.phonepayAttempts.orderId, kind: schema.phonepayAttempts.kind })
    .from(schema.phonepayAttempts)
    .where(eq(schema.phonepayAttempts.callSid, callSid));
  // Payments deep check Dec 2 item 1: a try recorded "declined" in the last 15 minutes too (Sola's report can show the
  // approval a few seconds after our check): it gets one look at the first check only, nothing released
  const recent = Date.now() - 15 * 60_000;
  return rows.filter((a) => a.orderId && a.kind !== "custom" && ((a.result === null && a.endedAt === null) || a.result === "unclear" || a.result === "check_failed" || a.result === "check_failed_seen" || (a.result === "declined" && (a.endedAt?.getTime() ?? 0) >= recent))).map((a) => a.id);
}

/**
 * The caller hung up: each unfinished try whose order is still not paid gets its checks. The order stays held until the
 * second check (it is released there when nothing is found), and the wake time is set.
 */
export async function startHangupChecks(tryIds: number[], hungUpAt = new Date()): Promise<number> {
  if (!tryIds.length) return 0;
  const t = await hangupTimes();
  const tries = await db.select().from(schema.phonepayAttempts).where(inArray(schema.phonepayAttempts.id, tryIds));
  const { getPaymentGroup } = await import("@/lib/orders");
  let n = 0;
  for (const a of tries) {
    if (!a.orderId || a.result === "paid") continue;
    const g = await getPaymentGroup(a.orderId);
    if (a.result === "declined") {
      // item 1: one look only; the order may be back in the cart (On hold), so its hold is left as it is
      if (!g || g.paid) continue;
      await save({ attemptId: a.id, orderId: a.orderId, callSid: a.callSid, hungUpAt: hungUpAt.toISOString(), stage: 0, declinedOnly: true });
      await db.insert(schema.auditLog).values({ action: "pay.hangup_checks_started", entityType: "order", entityId: String(a.orderId), after: { attempt: a.id, callSid: a.callSid, checksAt: [t.first], declined: true } });
      n++;
      continue;
    }
    if (!g || g.paid || g.due <= 0) continue;
    const r: Rec = { attemptId: a.id, orderId: a.orderId, callSid: a.callSid, hungUpAt: hungUpAt.toISOString(), stage: 0 };
    await save(r);
    // held until the second check (released there if Sola shows nothing); never shortened
    const until = new Date(hungUpAt.getTime() + t.second * 60_000);
    const waiting = g.orders.filter((d) => d.order.status === "PENDING_PAYMENT" && d.order.paidCents === 0).map((d) => d.order.id);
    if (waiting.length)
      await db
        .update(schema.orders)
        .set({ holdExpiresAt: until, updatedAt: new Date() })
        .where(and(inArray(schema.orders.id, waiting), sql`(${schema.orders.holdExpiresAt} IS NULL OR ${schema.orders.holdExpiresAt} < ${until})`));
    await db.insert(schema.auditLog).values({ action: "pay.hangup_checks_started", entityType: "order", entityId: String(a.orderId), after: { attempt: a.id, callSid: a.callSid, checksAt: [t.first, t.second, t.backup] } });
    n++;
  }
  if (n) await armNext();
  return n;
}

async function armNext() {
  const t = await hangupTimes();
  const recs = await all();
  const next = recs.length ? new Date(Math.min(...recs.map((r) => dueAt(r, t).getTime()))) : null;
  const { armWake } = await import("@/lib/wake-flags");
  await armWake("phone-hangup-checks", next);
}

/** Sola looked at for this try (its own time window): true when a charge was found and recorded on the order. */
async function solaPaid(r: Rec, fetcher?: typeof fetch, now = new Date()): Promise<boolean> {
  const [a] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, r.attemptId)).limit(1);
  if (!a || !a.orderId) return false;
  if (a.result === "paid") return true;
  const { checkPhonePayTry } = await import("@/lib/sola-phonepay");
  const end = (a.endedAt ?? new Date(r.hungUpAt)).getTime() + 2 * 60_000;
  const quiet = r.stage === 2 && Boolean(r.released);
  const { ownLateEmail } = await import("@/lib/late-payment");
  if (quiet) ownLateEmail.add(a.orderId); // the Owner gets this check's own email ("rebooked" / "not available"), not two
  try {
    // the backup check after the hold was released: no customer message for the rebooking (Q24 rule 6)
    const res = await checkPhonePayTry(a.orderId, a.id, a.amountCents, { fetcher, waitMs: 0, now: () => new Date(Math.min(end, now.getTime())), recheck: true, quiet });
    if (!a.endedAt) await db.update(schema.phonepayAttempts).set({ endedAt: new Date(r.hungUpAt) }).where(and(eq(schema.phonepayAttempts.id, a.id), isNull(schema.phonepayAttempts.endedAt)));
    return res.result === "paid";
  } catch (e) {
    console.error("[hang-up check]", (e as Error).message);
    return false;
  } finally {
    ownLateEmail.delete(a.orderId);
  }
}

/** Release the order's hold (every day of the booking still waiting with nothing paid). */
async function release(orderId: number, minutes: number) {
  const { getPaymentGroup } = await import("@/lib/orders");
  const g = await getPaymentGroup(orderId);
  const ids = (g?.orders ?? []).filter((d) => d.order.status === "PENDING_PAYMENT" && d.order.paidCents === 0).map((d) => d.order.id);
  if (!ids.length) return [];
  const res = await db
    .update(schema.orders)
    .set({ status: "CANCELLED", holdExpiresAt: new Date(), updatedAt: new Date(), notes: sql`COALESCE(${schema.orders.notes}, '') || 'Hold released: no payment found in Sola after the caller hung up. '` })
    .where(and(inArray(schema.orders.id, ids), eq(schema.orders.status, "PENDING_PAYMENT"), eq(schema.orders.paidCents, 0)))
    .returning({ id: schema.orders.id });
  const { explainStatus } = await import("@/lib/status-history");
  for (const r of res) await explainStatus(r.id, "CANCELLED", `Hold released: no payment found in Sola ${minutes} minutes after the caller hung up during the card payment`);
  const { releaseUnits } = await import("@/lib/units");
  for (const r of res) await releaseUnits(r.id).catch(() => undefined);
  return res.map((r) => r.id);
}

/**
 * Runs every check whose time has come. Returns what happened per try (for the job log and tests). Never throws.
 */
export async function runHangupChecks(deps: { fetcher?: typeof fetch; now?: Date } = {}): Promise<{ attemptId: number; step: string }[]> {
  const out: { attemptId: number; step: string }[] = [];
  const now = deps.now ?? new Date();
  try {
    const t = await hangupTimes();
    for (const r of await all()) {
      if (dueAt(r, t) > now) continue;
      try {
        const paid = await solaPaid(r, deps.fetcher, now);
        if (r.declinedOnly) {
          await drop(r); // one look only
          out.push({ attemptId: r.attemptId, step: paid ? "declined try found paid" : "declined try: nothing in Sola" });
          continue;
        }
        if (r.stage === 0) {
          if (paid) {
            await drop(r);
            out.push({ attemptId: r.attemptId, step: "paid at first check" });
          } else {
            await save({ ...r, stage: 1 });
            out.push({ attemptId: r.attemptId, step: "not paid at first check" });
          }
        } else if (r.stage === 1) {
          if (paid) {
            await drop(r);
            out.push({ attemptId: r.attemptId, step: "paid at second check" });
          } else {
            const ids = await release(r.orderId, t.second);
            // released here, or already by the clock's own release of ended holds
            const { getPaymentGroup } = await import("@/lib/orders");
            const g = await getPaymentGroup(r.orderId);
            const released = ids.length > 0 || Boolean(g?.orders.some((d) => d.order.status === "CANCELLED" && d.order.paidCents === 0));
            await save({ ...r, stage: 2, released });
            await db.insert(schema.auditLog).values({ action: "pay.hangup_released", entityType: "order", entityId: String(r.orderId), after: { attempt: r.attemptId, released: ids } });
            out.push({ attemptId: r.attemptId, step: ids.length ? "released at second check" : "nothing to release at second check" });
          }
        } else {
          await drop(r); // the last check: never again
          if (paid) {
            await backupFound(r);
            out.push({ attemptId: r.attemptId, step: "paid at backup check" });
          } else out.push({ attemptId: r.attemptId, step: "not paid at backup check: stopped" });
        }
      } catch (e) {
        console.error("[hang-up check]", (e as Error).message);
      }
    }
    await armNext();
  } catch (e) {
    console.error("[hang-up checks]", (e as Error).message);
  }
  return out;
}

/**
 * The backup check found an approved charge. Recording it (checkPhonePayTry, as Sola's own payment) already books the
 * same order again when everything on it is still free (the late-payment rule: same items, dates, address and price),
 * or marks it Needs attention when something was taken. The Owner is emailed with the result. Never refunded here.
 */
async function backupFound(r: Rec) {
  const { getPaymentGroup, orderNumber } = await import("@/lib/orders");
  const g = await getPaymentGroup(r.orderId);
  const [a] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, r.attemptId)).limit(1);
  const days = g?.orders ?? [];
  const paidDays = days.filter((d) => d.order.paidCents > 0);
  const rebooked = paidDays.length > 0 && paidDays.every((d) => d.order.status === "CONFIRMED");
  const result = rebooked ? "rebooked" : "not available, needs your care or refund";
  await db.insert(schema.auditLog).values({ action: "pay.hangup_backup_paid", entityType: "order", entityId: String(r.orderId), after: { attempt: r.attemptId, released: Boolean(r.released), result, solaRef: a?.solaRef ?? null } });
  // Y37 (Dec 3, 2026): MONEY, the Owner's switch, Off by default (today: never voided). Only when the order could not be
  // booked again: the charge is voided in Sola and the void is logged; an order booked again is never voided.
  let voidLine = "";
  if (!rebooked && a?.solaRef) {
    const { getSettings } = await import("@/lib/settings");
    const { hangupAutoVoidOn } = await import("@/lib/pay-alternatives");
    if (hangupAutoVoidOn((await getSettings()) as Record<string, unknown>)) {
      const { autoSolaVoid } = await import("@/lib/sola-phonepay");
      const v = await autoSolaVoid(a.solaRef, undefined, r.orderId).catch((e: Error) => ({ ok: false, error: e.message }));
      await db.insert(schema.auditLog).values({ action: "pay.hangup_auto_void", entityType: "order", entityId: String(r.orderId), after: { attempt: r.attemptId, solaRef: a.solaRef, cents: a.amountCents, voided: v.ok, error: v.error ?? null, switch: "hangupAutoVoid" } });
      voidLine = v.ok
        ? `The charge was voided in Sola (the Owner's switch "void a charge found on a released order" is on). The payment recorded on the order was not changed: please correct it on the order.`
        : `The charge could not be voided in Sola (${v.error}). Please void or refund it in Sola.`;
    }
  }
  const to = config.adminEmail();
  if (!to) return;
  const p = g?.primary;
  const items = p ? p.items.map((i) => `${i.qty} x ${i.name}`).join(", ") : "";
  const lines = [
    `A phone caller hung up during the card payment on order #${orderNumber(r.orderId)}. ${r.released ? "Nothing was found in Sola at the 10-minute check, so the hold was released." : ""} The 1-hour backup check found an approved Sola charge.`,
    "",
    `Result: ${result}`,
    `Order: #${orderNumber(r.orderId)} (${config.baseUrl()}/admin/orders/${r.orderId})`,
    p ? `Customer: ${p.customer?.name ?? ""} ${p.customer?.phone ?? ""}`.trim() : "",
    p ? `Date: ${p.order.eventDate}${p.order.pickupDate ? `, pickup ${p.order.pickupDate}` : ""}` : "",
    p?.order.deliveryAddress ? `Address: ${p.order.deliveryAddress}` : "",
    items ? `Items: ${items}` : "",
    a ? `Charged: $${(a.amountCents / 100).toFixed(2)}${a.last4 ? ` (card ending ${a.last4})` : ""}${a.solaRef ? `, Sola reference ${a.solaRef}` : ""}` : "",
    "",
    rebooked ? "The same order was booked again with the same items, dates, address and price. Nothing was sent to the customer." : voidLine.startsWith("The charge was voided") ? "Something on the order was booked by someone else meanwhile, so it is marked Needs attention. Nothing was sent to the customer." : "Something on the order was booked by someone else meanwhile, so it is marked Needs attention. Please take care of it or refund it. Nothing was refunded automatically and nothing was sent to the customer.",
    voidLine,
  ].filter((l) => l !== "");
  const { sendEmail } = await import("@/lib/notify");
  await sendEmail(to, `Late phone payment found: order #${orderNumber(r.orderId)} ${rebooked ? "rebooked" : "not available, needs your care or refund"}`, lines.join("\n"), [], { hold: "ownerMoney" }).catch(() => null);
}

/** For tests and Admin: the checks still waiting. */
export async function pendingHangupChecks() {
  return all();
}
