/**
 * Books request B-20, phone (Dec 3, 2026): the phone card payment (Sola PhonePay, and the Stripe keypad backup) takes the
 * deposit instead of the whole amount, behind the Admin switch phoneDepositOn (Off by default = today exactly).
 *
 * The phone charges the deposit only when all three are true:
 *  1. phoneDepositOn is on (Settings, All Settings, Payments),
 *  2. deposits are active (depositActive: depositOn "yes" and the deposit words for customers approved),
 *  3. the spoken deposit line (pay_deposit_line) is approved in Phone Recordings (a draft never plays).
 * Otherwise the phone charges the whole amount due and says nothing new, exactly as today.
 *
 * The amount is the same as the payment link's (linkChargeCents: the deposit still missing on the days waiting for
 * payment), worked out on the server from the order, never from the caller. The payment is recorded as today
 * (markGroupPaid / markPaid), which confirms each day at its deposit and keeps the rest due by the balance day.
 */
import { balanceDueDate, depositActive, linkChargeCents } from "@/lib/deposit-rules";
import { promptWaiting, type PromptOverrides } from "@/lib/ivr/prompts";

export const PHONE_DEPOSIT_PROMPT = "pay_deposit_line" as const;

type St = Record<string, unknown> | null | undefined;
type Day = { order: { id: number; status: string; eventDate: string; totalCents: number | null; subtotalCents: number; paidCents: number; refundDueAgainCents?: number | null } };
type Group = { orders: Day[]; due: number; paid: boolean };

const switchOn = (st: St) => st?.phoneDepositOn === true || String(st?.phoneDepositOn ?? "") === "true";

/** The phone takes the deposit: the switch on, deposits active, and the spoken deposit line approved. */
export function phoneDepositLive(st: St, prompts: PromptOverrides): boolean {
  return switchOn(st) && depositActive(st) && !promptWaiting(prompts, PHONE_DEPOSIT_PROMPT);
}

/** What the phone charges for this payment: the deposit still missing (phone deposit live), else the amount due (today). */
export function phoneChargeCents(group: Group, st: St, prompts: PromptOverrides): number {
  if (group.due <= 0 || !phoneDepositLive(st, prompts)) return group.due;
  return linkChargeCents(group.orders, group.due, st);
}

/**
 * The deposit line's values when the phone charges less than the amount due (null = the whole amount, nothing new is
 * said). The balance is due by the first waiting day's balance day.
 */
export function phoneDepositWords(group: Group, st: St, prompts: PromptOverrides): { depositCents: number; balanceCents: number; dueDate: string } | null {
  const charge = phoneChargeCents(group, st, prompts);
  if (charge <= 0 || charge >= group.due) return null;
  const days = group.orders.filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.eventDate).sort();
  if (!days.length) return null;
  return { depositCents: charge, balanceCents: group.due - charge, dueDate: balanceDueDate(days[0], st) };
}

/** Every day still counted (not a day cancelled with nothing paid) is confirmed with money on it: confirmed at the deposit. */
export function confirmedAtDeposit(group: Group): boolean {
  const live = group.orders.filter((d) => !(d.order.status === "CANCELLED" && d.order.paidCents === 0));
  return live.length > 0 && live.every((d) => d.order.status === "CONFIRMED" && d.order.paidCents > 0);
}

/**
 * Paid, for the phone's after-payment steps: paid in full (today), or, only while the phone deposit is live, confirmed at
 * the deposit (the approved lines, the receipt offer and the paid goodbye follow as after a full payment).
 */
export function phonePaidEnough(group: Group | null | undefined, st: St, prompts: PromptOverrides): boolean {
  if (!group) return false;
  if (group.paid) return true;
  return phoneDepositLive(st, prompts) && confirmedAtDeposit(group);
}
