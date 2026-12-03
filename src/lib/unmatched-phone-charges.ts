import { gte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Payments deep check (Dec 2, 2026) item 1.3: "Unmatched phone charges". Sola's approved sales of the last 24 hours
 * whose Invoice is empty or a phone number (a Sola PhonePay charge) and whose Sola reference is not recorded anywhere
 * (a phone try, an order, the books, a try's unclear charges, an audit line) are emailed to the Owner once each, with
 * the calls that had a try of that amount within 20 minutes. Never voided, refunded or recorded here.
 *
 * Admin switch: unmatchedPhoneChargeReport (Payments), Off by default (today: no such report).
 */
export type UnmatchedCharge = { ref: string; cents: number; at: Date; last4: string | null; invoice: string | null; calls: { orderId: number | null; callSid: string; result: string | null }[] };

export async function unmatchedReportOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  const v = ((await getSettings()) as Record<string, unknown>).unmatchedPhoneChargeReport;
  return v === true || v === "true";
}

export async function findUnmatchedPhoneCharges(deps: { fetcher?: typeof fetch; now?: Date } = {}): Promise<UnmatchedCharge[]> {
  const now = deps.now ?? new Date();
  const { solaApprovedBetween, isPhonePayInvoice, isSaleTxn } = await import("@/lib/sola-phonepay");
  const txns = await solaApprovedBetween(new Date(now.getTime() - 24 * 3600_000), new Date(now.getTime() + 60_000), deps.fetcher ?? fetch);
  const phone = txns.filter((t) => t.approved && isSaleTxn(t) && t.refNum && isPhonePayInvoice(t.invoice));
  if (!phone.length) return [];
  const refs = phone.map((t) => t.refNum);
  const { refsSeen } = await import("@/lib/sola-confirm");
  const seen = await refsSeen(refs);
  const tries = await db.select().from(schema.phonepayAttempts).where(gte(schema.phonepayAttempts.startedAt, new Date(now.getTime() - 26 * 3600_000)));
  for (const a of tries) {
    if (a.solaRef) seen.add(a.solaRef);
    for (const r of (a.unclearRefs ?? "").split(",").filter(Boolean)) seen.add(r);
  }
  const audit = await db.execute(sql`SELECT DISTINCT COALESCE(after->>'solaRef', after->>'ref') AS ref FROM audit_log WHERE COALESCE(after->>'solaRef', after->>'ref') IN (${sql.join(refs.map((r) => sql`${r}`), sql`, `)})`);
  for (const r of audit.rows as { ref: string | null }[]) if (r.ref) seen.add(r.ref);
  return phone
    .filter((t) => !seen.has(t.refNum))
    .map((t) => ({
      ref: t.refNum,
      cents: t.amountCents,
      at: t.at,
      last4: t.last4,
      invoice: t.invoice,
      calls: tries.filter((a) => a.amountCents === t.amountCents && Math.abs(a.startedAt.getTime() - t.at.getTime()) <= 20 * 60_000).map((a) => ({ orderId: a.orderId, callSid: a.callSid, result: a.result })),
    }));
}

/** The report run: Off = nothing. Each charge is emailed to the Owner once (claimed in one statement). */
export async function runUnmatchedPhoneChargeReport(deps: { fetcher?: typeof fetch; now?: Date } = {}): Promise<{ emailed: string[] }> {
  if (!(await unmatchedReportOn())) return { emailed: [] };
  const list = await findUnmatchedPhoneCharges(deps);
  const fresh: UnmatchedCharge[] = [];
  for (const c of list) {
    const claim = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${`unmatched-phone-charge:${c.ref}`}, '"emailed"'::jsonb, now()) ON CONFLICT (key) DO NOTHING RETURNING key`);
    if (claim.rows.length) fresh.push(c);
  }
  if (!fresh.length) return { emailed: [] };
  const { orderNumber } = await import("@/lib/orders");
  const { config } = await import("@/lib/config");
  const when = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const lines = fresh.map((c) => {
    const calls = c.calls.length ? c.calls.map((x) => (x.orderId ? `order #${orderNumber(x.orderId)} (${config.baseUrl()}/admin/orders/${x.orderId}), try ${x.result ?? "not finished"}` : `call ${x.callSid}, try ${x.result ?? "not finished"}`)).join("; ") : "no phone try of this amount within 20 minutes";
    return `$${(c.cents / 100).toFixed(2)} on ${when(c.at)}, card ending ${c.last4 ?? "(not known)"}, Sola reference ${c.ref}${c.invoice ? `, invoice ${c.invoice}` : ""}. Calls: ${calls}`;
  });
  await db.insert(schema.auditLog).values({ action: "payment.unmatched_phone_charges", entityType: "system", entityId: null, after: { refs: fresh.map((c) => c.ref) } });
  const to = config.adminEmail();
  if (to)
    await (await import("@/lib/owner-alert-routes"))
      .ownerAlertEmail("phone_payment_check", to, `Hup Up Attractions: ${fresh.length} phone card charge${fresh.length === 1 ? "" : "s"} not on any order`, `These Sola PhonePay charges are approved in Sola but are not recorded on any order. Nothing was voided or refunded. Please check each one in Sola and record it on its order, or refund it.\n\n${lines.join("\n")}`)
      .catch((e: Error) => console.error("[unmatched phone charges]", e.message));
  return { emailed: fresh.map((c) => c.ref) };
}

/** For Admin > Sola PhonePay: the list now (read only). */
export async function unmatchedForAdmin(deps: { fetcher?: typeof fetch } = {}): Promise<UnmatchedCharge[] | null> {
  if (!(await unmatchedReportOn())) return null;
  return findUnmatchedPhoneCharges(deps).catch(() => null);
}
