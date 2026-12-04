import { field, isApproved, isSaleCommand, last4Of, orderIdFromInvoice, paymentResultOf } from "@/lib/sola";
import { paymentReceivedNotices, recordPaymentResult } from "@/lib/payment-result";
import { getPaymentGroup, markGroupPaid } from "@/lib/orders";
import { linkPaymentToAcceptance } from "@/lib/rental-terms";
import { parseMoneyToCents } from "@/lib/money";
import { alertOwner } from "@/lib/ops-alerts";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * A payment Sola already told us about (gap review, Nov 26, 2026): any earlier approved notice with the same Sola
 * reference, not only the latest one on the order, so a repeat of an older payment is never counted twice.
 */
export async function alreadyApproved(ref: string | null): Promise<boolean> {
  if (!ref) return false;
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'payment.approved' AND after->>'solaRef' = ${ref} LIMIT 1`);
  return r.rows.length > 0;
}

/**
 * One Sola notice, after its signature was checked (the webhook), or one approved sale read from Sola's own report
 * (the safety net, src/lib/sola-confirm.ts: order 1094, Nov 29, 2026), handled exactly the same way.
 */
export async function processSolaNotice(fields: Record<string, string>): Promise<Response> {
  // Audit C1 (Nov 24, 2026): only a sale is a payment. A refund, void, auth-only, save or adjust notice for the same
  // invoice is logged and ignored, never counted as new money.
  const command = (field(fields, "xCommand") || "").trim().toLowerCase();
  // Ideas #4 (Dec 4, 2026, cardHoldOn, Off): a damage deposit card hold (cc:authonly on its own HU-1234-H invoice) is
  // recorded as the order's security deposit; never a payment. Any other authorization is ignored, as before.
  if (command === "cc:authonly") {
    const held = await (await import("@/lib/card-hold")).recordHoldNotice({ command, invoice: field(fields, "xInvoice"), ref: field(fields, "xRefNum"), amount: field(fields, "xAuthAmount") || field(fields, "xAmount"), approved: paymentResultOf(fields) === "approved", last4: last4Of(fields) });
    if (held) return new Response(`ok (${held})`);
  }
  if (command && !isSaleCommand(command)) {
    console.log(`[sola webhook] ignored ${command} for ${field(fields, "xInvoice") ?? "(no invoice)"} ref ${field(fields, "xRefNum") ?? ""}`);
    return new Response(`ignored (${command})`);
  }
  const result = paymentResultOf(fields);
  const orderId = orderIdFromInvoice(field(fields, "xInvoice"));
  if (result === "declined") {
    // Declined (Abraham, Nov 12, 2026): marked on the order with the date and time and the card's last 4 only. The
    // order stays waiting for payment, so the customer can try again with the same link while the hold lasts.
    if (!orderId) return new Response("ignored (no invoice)");
    const group = await getPaymentGroup(orderId);
    if (!group) return new Response("unknown order", { status: 404 });
    // Deep check Nov 27 #23: a decline never overwrites "Paid" on a day already paid (a second try on another card, or
    // a late notice); it is marked only on the days still waiting, and always kept in the activity log
    const waitingIds = group.orders.filter((d) => d.order.paymentResult !== "approved" && d.order.paymentResult !== "card_approved" && d.order.status === "PENDING_PAYMENT").map((d) => d.order.id);
    // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): "Card Declined" also on an Admin New booking order On hold (it
    // stays On hold, no minutes added); never over a "Card Approved" try still being checked in Sola's records
    const onHoldIds = group.orders.filter((d) => d.order.paymentResult !== "approved" && d.order.paymentResult !== "card_approved" && (d.order.status === "ON_HOLD" || d.order.status === "HOLD") && d.order.paidCents <= 0).map((d) => d.order.id);
    if (waitingIds.length || onHoldIds.length) await recordPaymentResult([...waitingIds, ...onHoldIds], "declined", last4Of(fields), field(fields, "xRefNum") || null);
    // Abraham, Nov 30, 2026, 10:34 / 10:39 PM ET: a declined card adds 5 minutes to the hold and gives the add-3 uses back
    if (waitingIds.length) await (await import("@/lib/late-payment")).holdAfterDecline(waitingIds, field(fields, "xRefNum") || null).catch((e) => console.error("[sola webhook] decline hold", (e as Error).message));
    else if (!onHoldIds.length) await db.insert(schema.auditLog).values({ action: "payment.declined", entityType: "order", entityId: String(orderId), after: { orders: [], note: "declined notice on an order already paid or not waiting; order unchanged", solaRef: field(fields, "xRefNum") || null } });
    return new Response("ok (declined)");
  }
  if (!isApproved(fields)) return new Response("ignored (not approved)");

  const cents = parseMoneyToCents(field(fields, "xAuthAmount") || field(fields, "xAmount") || "");
  // Deep check Nov 29 U29 (= 03:00 T26): a card payment by phone (Sola PhonePay) carries the caller's phone number as its
  // invoice; the phone line's own check records it, so it is logged here, never emailed as "could not be matched"
  const inv = field(fields, "xInvoice");
  if (!orderId && inv && (inv.replace(/\D/g, "").length === 10 || (inv.replace(/\D/g, "").length === 11 && inv.replace(/\D/g, "").startsWith("1"))) && !/HU/i.test(inv)) {
    console.log(`[sola webhook] phone card payment ${field(fields, "xRefNum") ?? ""}: recorded by the phone line's check`);
    // Wait for Sola (Abraham, Dec 3, 2026, 3:19 PM ET; Off by default): with the switch on, the notice is kept as proof
    // for a caller waiting on the line (matched to that try by the phone line's own check; never counted here)
    if (cents !== null && cents > 0) {
      const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
      const masked = field(fields, "xMaskedCardNumber") ?? "";
      const kept = { refNum: field(fields, "xRefNum") ?? "", amountCents: cents, invoice: inv, last4: /\d{4}$/.test(masked) ? masked.slice(-4) : null, cardType: field(fields, "xCardType") ?? null };
      await (await import("@/lib/sola-wait"))
        .keepPhoneNotice(st, kept)
        .catch((e) => console.error("[sola webhook] keep phone notice failed", (e as Error).message));
    }
    return new Response("ok (phone payment)");
  }
  if (!orderId || cents === null) {
    await alertOwner("a Sola payment could not be matched to an order", `Sola sent an approved payment (reference ${field(fields, "xRefNum") ?? "none"}) without an order number or amount. Please check it in Sola and in Admin.`, { type: "payment_callback", id: field(fields, "xRefNum") ?? "sola" });
    return new Response("ignored (no invoice/amount)");
  }
  if (cents <= 0) return new Response("ignored (zero amount)");
  // Hark for Abraham, Nov 30, 2026, 10:23 PM: an approved notice with no Sola reference (xRefNum) is never marked paid
  // with an empty reference: the order is flagged for staff (Needs attention, a note, the Owner emailed) to check it in
  // Sola and record it with its Ref #
  if (!(field(fields, "xRefNum") || "").trim()) {
    const g = await getPaymentGroup(orderId);
    if (!g) return new Response("unknown order", { status: 404 });
    const note = `Sola sent an approved payment of $${(cents / 100).toFixed(2)} with no Sola reference: check it in Sola, then record it with its Ref #. `;
    const flagged = await db
      .update(schema.orders)
      .set({ status: "NEEDS_ATTENTION", holdExpiresAt: null, updatedAt: new Date(), notes: sql`COALESCE(${schema.orders.notes}, '') || ${note}` })
      .where(and(inArray(schema.orders.id, g.orders.map((d) => d.order.id)), inArray(schema.orders.status, ["PENDING_PAYMENT", "HOLD", "ON_HOLD"])))
      .returning({ id: schema.orders.id });
    const { explainStatus } = await import("@/lib/status-history");
    for (const f of flagged) await explainStatus(f.id, "NEEDS_ATTENTION", note.trim());
    await db.insert(schema.auditLog).values({ action: "payment.approved_no_ref", entityType: "order", entityId: String(orderId), after: { cents, flagged: flagged.map((f) => f.id), invoice: field(fields, "xInvoice") ?? null } });
    await alertOwner("a Sola payment came with no reference", `Sola sent an approved payment of $${(cents / 100).toFixed(2)} for invoice ${field(fields, "xInvoice") ?? "(none)"} with no Sola reference number, so it was not marked paid. The order is marked Needs attention: find the sale in Sola and record it on the order with its Ref #.`, { type: "payment_callback", id: `no-ref-${orderId}` }).catch(() => null);
    return new Response("flagged (no reference)");
  }
  // The same payment sent again (Sola retries): counted once, whatever came in between
  if (await alreadyApproved(field(fields, "xRefNum") || null)) return new Response("ok (already recorded)");

  // One payment may cover several rental days booked together (a payment group); all of them are confirmed.
  const group = await getPaymentGroup(orderId);
  if (!group) {
    await alertOwner("a Sola payment could not be matched to an order", `Sola sent an approved payment of $${(cents / 100).toFixed(2)} (reference ${field(fields, "xRefNum") ?? "none"}) for invoice ${field(fields, "xInvoice") ?? "(none)"}, but no such order was found. Please check it in Sola and in Admin.`, { type: "payment_callback", id: field(fields, "xRefNum") ?? "sola" });
    return new Response("unknown order", { status: 404 });
  }
  const before = group.primary;
  const days = group.orders;
  // Q22 (Abraham, Dec 1, 2026): Sola approved late on a booking already paid through the Stripe backup: the Sola sale is
  // voided in Sola (nobody pays twice) and the Owner is emailed; a void that fails is recorded as usual (second payment)
  if (group.paid && before.order.solaRefNum !== (field(fields, "xRefNum") || null)) {
    const { lateSolaSaleAfterBackup } = await import("@/lib/stripe-backup");
    if (await lateSolaSaleAfterBackup(orderId, field(fields, "xRefNum")!, cents).catch(() => false)) return new Response("ok (voided: paid through the Stripe backup)");
  }
  // Deep check Nov 27 #7: a payment saved halfway before (same reference, order still waiting) is finished now, with
  // its paid notice, as if new
  const ref = field(fields, "xRefNum") || null;
  const resumed = Boolean(ref) && before.order.solaRefNum === ref && ["PENDING_PAYMENT", "HOLD", "CANCELLED"].includes(before.order.status);
  const fresh = before.order.solaRefNum !== ref || resumed;
  // Deep check Nov 30 W: our own report check (sola-confirm) passes the sale's New York day, so money found after
  // midnight is booked on the day it was charged; never a day in the future
  const bookDay = (fields.hupBookDate ?? "").trim();
  const bookDate = /^\d{4}-\d{2}-\d{2}$/.test(bookDay) && bookDay <= new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }) ? bookDay : undefined;
  const updated = await markGroupPaid(orderId, cents, "sola", field(fields, "xRefNum") || null, { bookDate });
  // Deep check 06:00 M26: two copies of the same notice at the same moment: the second finds the payment already
  // counted (duplicate) and sends nothing
  if (updated.length && updated.every((u) => "duplicate" in u && u.duplicate)) {
    // Deep check 11-28 R2: the first copy may still be running, or may have stopped halfway: "try again later" (503),
    // so Sola sends it again and a repeat after 20 seconds finishes a payment that stopped halfway
    if (updated.some((u) => "inProgress" in u && u.inProgress)) return new Response("in progress, try again later", { status: 503 });
    return new Response("ok (already recorded)");
  }
  // Deep check 06:00 M40: "Paid" only on the days this payment went to; a day still released or cancelled (no money on
  // it) is not shown as paid (the activity log keeps the whole notice)
  const after = await db.select({ id: schema.orders.id, status: schema.orders.status, paidCents: schema.orders.paidCents }).from(schema.orders).where(inArray(schema.orders.id, days.map((d) => d.order.id)));
  // only days with money on them now (a day still waiting whose hold ran out, and so got nothing, is not "Paid")
  const paidDays = after.filter((d) => d.paidCents > 0).map((d) => d.id);
  await recordPaymentResult(paidDays.length ? paidDays : [orderId], "approved", last4Of(fields), field(fields, "xRefNum") || null, new Date(), field(fields, "xCardType") || null);
  if (!updated.length && fresh) return new Response("unknown order", { status: 404 });
  // Evidence: tie this payment to the rental terms version the customer accepted (or record that none was).
  if (fresh) await linkPaymentToAcceptance(orderId, field(fields, "xRefNum") || null, cents);
  // Q23: the customer ticked "save my card" (option On, words approved): Sola's card token is kept, encrypted
  const cardToken = field(fields, "xToken");
  if (fresh && cardToken) await (await import("@/lib/saved-card")).keepSolaToken(paidDays.length ? paidDays : [orderId], cardToken, last4Of(fields), field(fields, "xCardType") || null);

  // Decision 14 (Nov 30, 2026, 10:47 PM ET): paid while payments are closed for Shabbes / Yom Tov (the card page opened
  // before the cut-off): recorded, then flagged for the Owner (Needs attention, items held, email after Shabbes); no
  // "you are all set" message to the customer until the Owner confirms
  // Deep check Nov 30 03:00 Z1: only the days THIS payment went to and that were still waiting for it (or released); a
  // day of the group paid before the cut-off, or an overpayment on a booking already paid, is never flagged (the Owner's
  // Cancel would have cancelled a booking paid properly). An overpayment keeps its own overpaid email.
  const waitedBefore = new Set(days.filter((d) => ["PENDING_PAYMENT", "HOLD", "CANCELLED"].includes(d.order.status)).map((d) => d.order.id));
  const lateDays = updated
    .filter((u) => !("duplicate" in u && u.duplicate) && !("overpaid" in u && u.overpaid) && waitedBefore.has(u.id))
    .map((u) => u.id)
    .filter((id) => paidDays.includes(id));
  const lateCheck = fresh && lateDays.length ? (await import("@/lib/paid-after-cutoff")).flagIfPaidAfterCutoff(lateDays, cents, fields) : Promise.resolve(false);
  const lateFlag = await lateCheck.catch((e: Error) => {
    console.error("[sola webhook] paid after cut-off check failed", e.message);
    return false;
  });
  // The "paid" notice only when the booking is now confirmed (Audit C1: never for less than the total)
  // Hark's backend list 2 (Nov 26, 2026): money on an order that was already paid in full sends the customer nothing
  // (the Owner is emailed to refund it)
  if (!lateFlag && (!group.paid || resumed) && fresh && updated.some((u) => u.status === "CONFIRMED")) {
    // Deep check M26 (Nov 27, 2026): two copies of the same notice at the same moment both got here; only the one that
    // claims this payment reference on the order sends the "paid" text and email
    const key = ref ?? `${orderId}:${cents}`;
    const [claimed] = await db
      .update(schema.orders)
      .set({ paidNoticeRef: key })
      .where(and(eq(schema.orders.id, before.order.id), sql`${schema.orders.paidNoticeRef} IS DISTINCT FROM ${key}`))
      .returning({ id: schema.orders.id });
    if (claimed) await paymentReceivedNotices(orderId, cents);
  }
  // Deep check Nov 29 03:00 T2: a phone card try of this booking that could not be confirmed (its charges set aside as
  // unclear) is settled now the booking is paid by the link: those charges are voided as after a later phone try that
  // goes through (another order's payment is left alone) and the Owner is emailed; before, the caller stayed charged twice
  // Decision D30 (Abraham, Nov 29, 2026, 3:03 PM): also when the link payment lands as Needs attention (items taken
  // meanwhile, the order refunded or moved) or is an overpayment: any link payment counted on this order settles them
  if (fresh && ref && updated.some((u) => !("duplicate" in u && u.duplicate))) {
    const { voidUnclearAfterPaid } = await import("@/lib/sola-phonepay");
    const mail = async (subject: string, text: string) => {
      const { config } = await import("@/lib/config");
      const to = config.adminEmail();
      if (!to) return;
      const { sendEmail } = await import("@/lib/notify");
      await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("phone_payment_check", to, subject, text).catch(() => null);
    };
    const { getSettings } = await import("@/lib/settings");
    const st = (await getSettings()) as Record<string, unknown>;
    const voidOn = st.linkPayVoidPhoneCharges === true || st.linkPayVoidPhoneCharges === "true";
    // Payments deep check Dec 2 item 8: only days with a phone try are looked at, once per payment (a one-statement
    // claim, so Sola resending the notice never repeats the Sola calls or the Owner's email), after Sola is answered
    const tried = new Set((await db.select({ id: schema.phonepayAttempts.orderId }).from(schema.phonepayAttempts).where(inArray(schema.phonepayAttempts.orderId, days.map((d) => d.order.id)))).map((r) => r.id));
    const job = async () => {
      for (const d of days.filter((x) => tried.has(x.order.id))) {
        const claim = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${`lock:void-after-paid:${ref}:${d.order.id}`}, '"claimed"'::jsonb, now()) ON CONFLICT (key) DO NOTHING RETURNING key`);
        if (!claim.rows.length) continue;
        await voidUnclearAfterPaid(d.order.id, ref, mail, undefined, { voidOn }).catch((e) => console.error("[sola webhook] unclear phone charges", (e as Error).message));
      }
    };
    await afterReply(job);
  }
  return new Response("ok");
}

/**
 * Payments deep check Dec 2 item 8: work that should not keep Sola waiting runs after the reply (Next.js after()); where
 * there is no request (the order checks, the sweep, tests) it simply runs now.
 */
async function afterReply(job: () => Promise<void>) {
  try {
    const { after } = await import("next/server");
    after(job);
  } catch {
    await job();
  }
}
