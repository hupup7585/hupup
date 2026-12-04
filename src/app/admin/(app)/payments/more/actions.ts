"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { parseMoneyToCents } from "@/lib/money";

/**
 * Payments, Abraham's approved list of 26 (Dec 3, 2026, 2:52 PM ET): one door for the tools on Payments > More Payment
 * Tools and the order page's More Payment Tools panel. Each tool is checked here: its Admin switch (Off = refused, as
 * today), who may use it, and its own checks in its library. Nothing here charges, refunds or voids a card or sends
 * anything to a customer; a payment (gift card use, a split payment) goes through the usual Record Payment.
 */
export type MoreResult = { ok: boolean; message: string; code?: string };
type F = Record<string, string>;
const on = (v: unknown) => v === true || v === "true";
const OFF = "This tool is switched off (All Settings, Payments).";
const OWNER = "Only the Owner can do this.";

const isId = (v: unknown) => /^\d{1,9}$/.test(String(v ?? "")) && Number(v) > 0;

export async function moreAction(tool: string, f: F): Promise<MoreResult> {
  const me = await requireAdmin();
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const by = { userId: me.userId ?? null, name: me.name, role: me.role };
  const owner = me.role === "owner";
  const cents = (v: string | undefined) => parseMoneyToCents(String(v ?? "")) ?? 0;
  const orderId = isId(f.orderId) ? Number(f.orderId) : null;
  const done = (r: MoreResult) => {
    revalidatePath("/admin/payments/more");
    if (orderId) revalidatePath(`/admin/orders/${orderId}`);
    return r;
  };
  switch (tool) {
    // A63/A68/A67/A73/A60: payment policies (Owner)
    case "policyAdd":
    case "policyRename":
    case "policyDelete":
    case "customerPolicy": {
      const P = await import("@/lib/payment-policies");
      if (!P.policiesOn(st)) return { ok: false, message: OFF };
      if (!owner) return { ok: false, message: OWNER };
      if (tool === "policyAdd") return done(await P.addPolicy({ name: f.name ?? "", kind: f.kind ?? "", value: f.kind === "amount" ? cents(f.value) : Number(f.value || 0), daysBefore: Number(f.daysBefore || 0), netDays: Number(f.netDays || 30) }, by));
      if (tool === "policyRename") return done(await P.renamePolicy(f.id ?? "", f.name ?? "", by));
      if (tool === "policyDelete") return done(await P.deletePolicy(f.id ?? "", by));
      if (!isId(f.customerId)) return { ok: false, message: "Enter the customer number." };
      return done(await P.setCustomerPolicy(Number(f.customerId), f.policyId || null, by));
    }
    // A60/A73: confirm the order on the customer's policy (a waived deposit or net terms), through the usual Confirm
    case "confirmOnPolicy": {
      const P = await import("@/lib/payment-policies");
      if (!P.policiesOn(st)) return { ok: false, message: OFF };
      if (me.role !== "owner" && me.role !== "secretary") return { ok: false, message: "Only the Owner or the Secretary can confirm an order on a payment policy." };
      if (!orderId) return { ok: false, message: "Order not found." };
      const op = await P.orderPolicy(orderId);
      if (!op) return { ok: false, message: "This customer has no payment policy." };
      if (!op.terms.confirmWithoutPayment) return { ok: false, message: `${op.policy.name} asks for a deposit first: record it, and the order is confirmed as usual.` };
      const { updateStatusAction } = await import("../../orders/actions");
      const r = await updateStatusAction(orderId, "CONFIRMED" as never, `Confirmed on the customer's payment policy: ${op.terms.line}`);
      return done({ ok: r.ok, message: r.ok ? `Confirmed on ${op.policy.name}. Nothing was charged.` : r.message });
    }
    // A57: an item's own deposit (Owner)
    case "itemDeposit": {
      if (!on(st.depositPerItemOn)) return { ok: false, message: OFF };
      if (!owner) return { ok: false, message: OWNER };
      if (!isId(f.productId)) return { ok: false, message: "Choose the item." };
      const c = String(f.amount ?? "").trim() === "" ? 0 : parseMoneyToCents(f.amount ?? "");
      if (c === null || c < 0 || c > 10_000_000) return { ok: false, message: "Enter dollars and cents, or leave it empty for no deposit." };
      const { setItemDeposit } = await import("@/lib/deposit-rules");
      return done(await setItemDeposit(Number(f.productId), c, by));
    }
    // A58/A59: security deposits (record and decide: Owner and Secretary; staff with the money permission)
    case "securityTake":
    case "securityDecide": {
      const S = await import("@/lib/security-deposits");
      if (!S.securityDepositOn(st)) return { ok: false, message: OFF };
      if (me.role !== "owner" && me.role !== "secretary") return { ok: false, message: "Only the Owner or the Secretary can record a security deposit." };
      if (tool === "securityTake") {
        if (!orderId) return { ok: false, message: "Order not found." };
        return done(await S.recordSecurityDeposit(orderId, cents(f.amount), f.way ?? "", f.note ?? "", by));
      }
      if (!isId(f.id)) return { ok: false, message: "Security deposit not found." };
      return done(await S.decideSecurityDeposit(Number(f.id), String(f.kept ?? "").trim() === "" ? 0 : cents(f.kept), f.reason ?? "", by));
    }
    // Ideas #4 (Dec 4, 2026, cardHoldOn, Off): damage deposit card hold. The link: Owner and Secretary. Release: the
    // Owner. Keep part or all (Sola captures it): the Owner, with a reason.
    case "cardHoldLink":
    case "cardHoldRelease":
    case "cardHoldKeep": {
      const H = await import("@/lib/card-hold");
      if (!H.cardHoldOn(st)) return { ok: false, message: OFF };
      if (tool === "cardHoldLink") {
        if (me.role !== "owner" && me.role !== "secretary") return { ok: false, message: "Only the Owner or the Secretary can make a card hold link." };
        if (!orderId) return { ok: false, message: "Order not found." };
        const r = await H.cardHoldLink(st, orderId, cents(f.amount));
        return "error" in r ? { ok: false, message: r.error } : done({ ok: true, message: `Card hold link (send it to the customer yourself): ${r.url}`, code: r.url });
      }
      if (!owner) return { ok: false, message: OWNER };
      if (!isId(f.id)) return { ok: false, message: "Card hold not found." };
      if (tool === "cardHoldRelease") return done(await H.releaseCardHold(st, Number(f.id), by, "Owner clicked Release Hold"));
      return done(await H.keepFromCardHold(st, Number(f.id), cents(f.kept), f.reason ?? "", by));
    }
    // A74: PO number (any signed-in staff who can open the order)
    case "poNumber": {
      const P = await import("@/lib/po-number");
      if (!P.poNumberOn(st)) return { ok: false, message: OFF };
      if (!orderId) return { ok: false, message: "Order not found." };
      return done(await P.setPoNumber(orderId, f.po ?? "", by));
    }
    // A92: a split payment, each part through the usual Record Payment (its own permission and checks)
    case "splitPayment": {
      const B = await import("@/lib/combined-billing");
      if (!B.splitPaymentOn(st)) return { ok: false, message: OFF };
      if (!orderId) return { ok: false, message: "Order not found." };
      const parts = [1, 2, 3, 4].map((i) => ({ method: f[`method${i}`] ?? "", cents: cents(f[`amount${i}`]), reference: f[`ref${i}`] ?? "", solaRef: f[`sola${i}`] ?? "" })).filter((p) => p.cents > 0);
      const { getPaymentGroup, balanceDueCents } = await import("@/lib/services/payments");
      const g = await getPaymentGroup(orderId);
      const day = g?.orders.find((d) => d.order.id === orderId)?.order;
      if (!day) return { ok: false, message: "Order not found." };
      const refusal = B.checkSplit(parts, balanceDueCents(day));
      if (refusal) return { ok: false, message: refusal };
      const { recordPaymentAction } = await import("../../orders/actions");
      const lines: string[] = [];
      // audit (Dec 4, 2026): one receipt email for the whole split (A84, offlineReceiptOn), not one per part; card
      // (Sola) parts are left out of it, as a single card payment gets no hand-payment receipt
      const receipt = { cents: 0, ways: [] as string[] };
      const NAMES: Record<string, string> = { cash: "Cash", check: "Check", zelle: "Zelle", bank: "Bank transfer", other: "Other" };
      const sendReceipt = async () => {
        if (!receipt.cents) return;
        const { sendOfflineReceipt } = await import("@/lib/payments-parked");
        await sendOfflineReceipt(st, orderId, receipt.cents, [...new Set(receipt.ways)].join(", "), by.userId);
      };
      for (const [i, p] of parts.entries()) {
        const r = await recordPaymentAction(orderId, (p.cents / 100).toFixed(2), p.method, p.solaRef || undefined, p.reference || undefined, { receipt: false });
        lines.push(`Part ${i + 1} ($${(p.cents / 100).toFixed(2)}): ${r.ok ? "recorded" : `not recorded (${r.message})`}`);
        if (!r.ok) {
          await sendReceipt();
          return done({ ok: false, message: `${lines.join(". ")}. The parts after it were not recorded.` });
        }
        if (p.method !== "sola") {
          receipt.cents += p.cents;
          receipt.ways.push(NAMES[p.method] ?? p.method);
        }
      }
      await sendReceipt();
      return done({ ok: true, message: `${lines.join(". ")}.` });
    }
    // A98/A99/A215: gift cards (Owner)
    case "giftIssue":
    case "giftVoid":
    case "giftUse": {
      const G = await import("@/lib/gift-cards");
      if (!G.giftCardsOn(st)) return { ok: false, message: OFF };
      if (!owner) return { ok: false, message: OWNER };
      if (tool === "giftIssue") return done(await G.issueGiftCard({ cents: cents(f.amount), customerId: isId(f.customerId) ? Number(f.customerId) : null, soldOnOrderId: isId(f.soldOnOrderId) ? Number(f.soldOnOrderId) : null, note: f.note }, by));
      if (tool === "giftVoid") return done(await G.voidGiftCard(f.code ?? "", f.reason ?? "", by));
      if (!orderId) return { ok: false, message: "Order not found." };
      const c = cents(f.amount);
      const take = await G.takeFromGiftCard(f.code ?? "", orderId, c, by);
      if (!take.ok) return { ok: false, message: take.message };
      const { recordPaymentAction } = await import("../../orders/actions");
      const r = await recordPaymentAction(orderId, (c / 100).toFixed(2), "other", undefined, `Gift card ${take.code}`);
      if (!r.ok) {
        await G.putBackGiftCardUse(take.useId, r.message, by);
        return done({ ok: false, message: `Not used: ${r.message} The gift card's balance is as it was.` });
      }
      return done({ ok: true, message: `$${(c / 100).toFixed(2)} from gift card ${take.code} recorded on the order; $${(take.left / 100).toFixed(2)} left on the card.` });
    }
    // A101: loyalty points
    case "loyaltyAdd":
    case "loyaltyEarn": {
      const L = await import("@/lib/loyalty");
      if (!L.loyaltyOn(st)) return { ok: false, message: OFF };
      if (me.role !== "owner" && me.role !== "secretary") return { ok: false, message: "Only the Owner or the Secretary can change points." };
      if (tool === "loyaltyEarn") {
        if (!orderId) return { ok: false, message: "Order not found." };
        return done(await L.earnForOrder(st, orderId, by));
      }
      if (!isId(f.customerId)) return { ok: false, message: "Enter the customer number." };
      return done(await L.addLoyaltyPoints(Number(f.customerId), Math.trunc(Number(f.points)), f.note ?? "", by));
    }
    // CR-B07/CR-B70/A106: charges after the event (propose: staff; decide: Owner)
    case "chargePropose":
    case "chargeDecide": {
      const C = await import("@/lib/post-event-charges");
      if (!C.postEventChargesOn(st)) return { ok: false, message: OFF };
      if (tool === "chargePropose") {
        if (!orderId) return { ok: false, message: "Order not found." };
        return done(await C.proposeCharge(orderId, { kind: f.kind ?? "", item: f.item, cents: cents(f.amount), note: f.note ?? "" }, by));
      }
      if (!isId(f.id)) return { ok: false, message: "Charge not found." };
      return done(await C.decideCharge(Number(f.id), f.approve === "yes", f.reason ?? "", by));
    }
    // Parked items, built around Abraham's open questions (Dec 3, 2026); each Off by default
    case "orderDeposit":
    case "orderPolicy":
    case "cashHidden":
    case "waiverGiveBack":
    case "tipAdd": {
      const X = await import("@/lib/payments-parked");
      if (!orderId) return { ok: false, message: "Order not found." };
      if (tool === "orderDeposit") {
        if (!X.depositPerOrderOn(st)) return { ok: false, message: OFF };
        if (!owner) return { ok: false, message: OWNER };
        const c = String(f.amount ?? "").trim() === "" ? null : parseMoneyToCents(f.amount ?? "");
        if (c === 0 || (c === null && String(f.amount ?? "").trim() !== "")) return { ok: false, message: "Enter dollars and cents, or leave it empty for the usual rule." };
        return done(await X.setOrderDeposit(orderId, c, by));
      }
      if (tool === "orderPolicy") {
        if (!X.policyPerOrderOn(st) || !(await import("@/lib/payment-policies")).policiesOn(st)) return { ok: false, message: OFF };
        if (!owner && me.role !== "secretary") return { ok: false, message: "Only the Owner or the Secretary can choose an order's payment policy." };
        return done(await X.setOrderPolicy(st, orderId, f.policyId || null, by));
      }
      if (tool === "cashHidden") {
        if (!X.cashPerOrderOn(st)) return { ok: false, message: OFF };
        if (!owner && me.role !== "secretary") return { ok: false, message: "Only the Owner or the Secretary can change this." };
        return done(await X.setCashHidden(orderId, f.hidden === "yes", by));
      }
      if (tool === "waiverGiveBack") {
        if (!X.giveBackWaiverOn(st)) return { ok: false, message: OFF };
        if (!owner) return { ok: false, message: OWNER };
        return done(await X.giveBackWaiver(st, orderId, by));
      }
      if (!X.orderTipsOn(st)) return { ok: false, message: OFF };
      if (!owner && me.role !== "secretary") return { ok: false, message: "Only the Owner or the Secretary can add a tip line." };
      return done(await X.addTip(st, orderId, cents(f.amount), by));
    }
    default:
      return { ok: false, message: "Unknown tool." };
  }
}
