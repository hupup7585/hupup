import { codeSwitch } from "@/lib/code-switches";
import { loadPromptOverrides, promptText, type PromptOverrides } from "@/lib/ivr/prompts";
import { sendEmail } from "@/lib/notify";
import { orderNumber } from "@/lib/orders";
import { inboxWhen } from "@/lib/inbox-format";

/**
 * Our own receipt after a phone payment is Paid (Abraham, Nov 12, 2026), from info@. Approved Nov 13, 2026. Stripe's own automatic receipts are turned off in Stripe's settings, so
 * customers get just this one.
 */
export const RECEIPT_APPROVED = true; // Abraham, Nov 13, 2026: approved; replaces the short "payment received" email

export function phoneReceipt(input: { orderId: number; paidAt: Date; amountCents: number; last4: string | null; name?: string | null; grouped?: string | null }, overrides: PromptOverrides = {}) {
  const num = orderNumber(input.orderId);
  const body = promptText(overrides, "msg_receipt_body", {
    greeting: `Hi${input.name ? ` ${input.name.split(" ")[0]}` : ""},`,
    number: num,
    paid_on: inboxWhen(input.paidAt),
    amount: (input.amountCents / 100).toFixed(2),
    last4: input.last4 ?? "on file",
  });
  return {
    subject: promptText(overrides, "msg_receipt_subject", { number: num }),
    // Abraham, Nov 27, 2026 (item 4): the same grouping as the pay page, after the receipt wording
    text: input.grouped ? `${body}\n\n${input.grouped}` : body,
  };
}

export async function sendPhoneReceipt(to: string | null | undefined, input: Parameters<typeof phoneReceipt>[0], approved = codeSwitch("phone_receipt", RECEIPT_APPROVED)) {
  if (!approved || !to) return { sent: false };
  const r = phoneReceipt({ ...input, grouped: input.grouped ?? (await receiptGrouping(input.orderId, input.amountCents).catch(() => null)) }, await loadPromptOverrides());
  const refLine = await receiptRefLine(input.orderId).catch(() => null);
  return sendEmail(to, r.subject, refLine ? `${r.text.trimEnd()}\n\n${refLine}` : r.text, [], { hold: "receipt" });
}

/**
 * Books P2-13 (Dec 3, 2026): the receipt shows the transaction number and the balance left. Customer words, so only
 * with the Admin switch receiptRefLineOn (Off = today: no line) and Abraham's approved words (receiptRefWords, a draft
 * to start). {ref} is the order's card payment reference (Sola, or Stripe for the backup); {balance} what is still due
 * on the booking. Null = no line (today).
 */
export async function receiptRefLine(orderId: number): Promise<string | null> {
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!(st.receiptRefLineOn === true || st.receiptRefLineOn === "true")) return null;
  const words = (await import("@/lib/draft-words")).cleanWords(st.receiptRefWords);
  if (!words) return null;
  const { getPaymentGroup } = await import("@/lib/orders");
  const g = await getPaymentGroup(orderId);
  if (!g) return null;
  const { balanceDueCents } = await import("@/lib/balance-due");
  const live = g.orders.filter((d) => d.order.status !== "CANCELLED");
  const ref = String(g.primary.order.solaRefNum || g.primary.order.stripePaymentId || "").trim();
  if (!ref && words.includes("{ref}")) return null;
  const balance = live.reduce((n, d) => n + Math.max(0, balanceDueCents(d.order)), 0);
  return words.replace(/\{ref\}/g, ref).replace(/\{balance\}/g, `$${(balance / 100).toFixed(2)}`);
}

/** The receipt's grouped lines: the days paid, Discount, Partial payment (paid before this payment) and Total due. */
export async function receiptGrouping(orderId: number, paidNowCents: number): Promise<string | null> {
  const { getPaymentGroup } = await import("@/lib/orders");
  const group = await getPaymentGroup(orderId);
  if (!group) return null;
  await (await import("@/lib/customer-words")).loadWords(); // the Owner's line names (Settings > Wording)
  const { payBreakdown, payBreakdownText, pickupSentenceFor } = await import("@/lib/pay-breakdown");
  const { getSettings } = await import("@/lib/settings");
  const live = group.orders.filter((d) => d.order.status !== "CANCELLED");
  const text0 = payBreakdownText(payBreakdown(group.orders, { paidNowCents }), await pickupSentenceFor(live.map((d) => d.order), (await getSettings()) as never), String((await (await import("@/lib/setting-scope")).scopedValue("payBreakdownPickupLine")) ?? "kept"), String(((await getSettings()) as unknown as Record<string, unknown>).payBreakdownPickupWords ?? ""));
  // WB-48 (Dec 2, 2026): the receipt's last line, Admin "receiptLastLine" (due = today's "Total due")
  const fullyPaid = live.length > 0 && live.every((d) => d.order.paidCents >= (d.order.totalCents ?? d.order.subtotalCents));
  const text = receiptLastLine(text0, String(((await getSettings()) as Record<string, unknown>).receiptLastLine ?? "due"), fullyPaid, (await import("@/lib/pay-breakdown")).BREAKDOWN_LABELS.totalDue);
  // Deep check Nov 30 03:00 Z15: written text says "Shabbos" (Abraham, Nov 30, 12:42 AM; the pay page already does)
  const { writtenShabbos } = await import("@/lib/written-shabbos");
  // Z16 (item 28.1, Abraham, Nov 29, 10:45 PM ET): "Please make sure someone is home to receive it." at the end of the
  // delivery details of every booking confirmation email with a delivery
  const { DELIVERY_SOMEONE_HOME } = await import("@/lib/delivery-someone-home");
  const delivered = live.some((d) => d.order.deliveryAddress?.trim());
  // One discount per order (Abraham, Dec 2, 2026, 12:04 AM, his approved words): only when a discount was left out
  const one = await (await import("@/lib/discount-combine")).oneDiscountNotice(live.map((d) => d.order.id), live.reduce((n, d) => n + (d.order.totalCents ?? d.order.subtotalCents), 0));
  const out = writtenShabbos(one ? `${text.trimEnd()}\n\n${one.text}` : text);
  return delivered && !out.includes(DELIVERY_SOMEONE_HOME) ? `${out.trimEnd()}\n\n${DELIVERY_SOMEONE_HOME}` : out;
}

/**
 * WB-48: "due" (today): the last line says Total due. "paid": once the order is paid in full it says Total paid
 * instead (a balance left: still Total due). "both": paid in full, Total due and then Total paid. "Total paid" is a draft.
 */
export function receiptLastLine(text: string, mode: string, fullyPaid: boolean, dueLabel = "Total due"): string {
  if (mode === "due" || !fullyPaid) return text;
  const lines = text.split("\n");
  const i = lines.map((l) => l.startsWith(`${dueLabel}: `)).lastIndexOf(true);
  if (i === -1) return text;
  const paid = `Total paid: ${lines[i].slice(dueLabel.length + 2)}`;
  if (mode === "paid") lines[i] = paid;
  else if (mode === "both") lines.splice(i + 1, 0, paid);
  return lines.join("\n");
}
