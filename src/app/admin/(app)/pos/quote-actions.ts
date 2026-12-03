"use server";

import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { quoteAction } from "./actions";

/**
 * New plan WF-4.4-7 / WF-4.4-8 (Dec 3, 2026): Save as Quote on New Booking (switch posQuotesOn, default Off). Prices the
 * quote the same way as the live total, then saves a version and a Books quote (draft). Holds no stock, charges nothing.
 */
export type SaveQuoteResult = { ok: boolean; message: string; quoteId?: number; version?: number; bookInvoiceId?: number };

export async function saveQuoteAction(input: {
  quoteId: number | null;
  date: string;
  items: Record<string, number>;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  thuSun: boolean;
  taxExempt: boolean;
  setup: boolean;
  discount?: { type: string; value: string; afterDelivery?: boolean; reason?: string } | null;
}): Promise<SaveQuoteResult> {
  const staff = await requireAdmin();
  const lib = await import("@/lib/pos-quotes");
  if (!lib.posQuotesOn((await getSettings()) as unknown as Record<string, unknown>)) return { ok: false, message: "Save as Quote is turned off in Settings." };
  const quoteId = input.quoteId === null ? null : Number(input.quoteId);
  if (quoteId !== null && !(await import("@/lib/db-id")).isDbId(quoteId)) return { ok: false, message: "That quote is not on the list." };
  try {
    const form = lib.parseQuoteForm(input);
    const priced = await quoteAction({ date: form.date, items: form.items, phone: form.phone, address: form.address, thuSun: form.thuSun, taxExempt: form.taxExempt, setup: form.setup, discount: input.discount ?? null });
    if (!priced) return { ok: false, message: "Not saved: pick an event date." };
    if (priced.discountProblem) return { ok: false, message: `Not saved: ${priced.discountProblem}` };
    // Audit (Dec 3, 2026): the same discount checks as New Booking (who may, the reason, the Secretary's most)
    const want = input.discount && String(input.discount.value ?? "").trim() ? input.discount : null;
    if (want) {
      const D = await import("@/lib/order-discounts");
      const p = D.parseDiscount({ type: want.type, value: want.value, afterDelivery: want.afterDelivery, reason: want.reason });
      if (!p.ok) return { ok: false, message: `Not saved. Discount: ${p.message}` };
      const stD = (await getSettings()) as unknown as Record<string, unknown>;
      const no = D.discountReasonRefusal(stD, p.spec.reason) ?? (await D.discountRefusal(staff, stD, p.spec.type === "amount" ? p.spec.amountCents : undefined));
      if (no) return { ok: false, message: `Not saved. ${no}` };
      const { parseMoneyToCents } = await import("@/lib/money");
      const max = staff.role === "owner" ? null : parseMoneyToCents(String(stD.officeDiscountMax ?? "").replace(/[$,\s]/g, "")) || null;
      if (max && (priced.discountCents ?? 0) > max) return { ok: false, message: `Not saved. The Secretary can give a discount of up to $${(max / 100).toFixed(2)}. Ask the Owner for a bigger one.` };
    }
    const r = await lib.saveQuoteVersion(form, priced, quoteId, staff.userId ?? null);
    const noDelivery = priced.deliveryCents === null ? " It has no delivery price yet (check the address)." : "";
    return { ok: true, message: `Quote ${r.number} saved (version ${r.version}) in Books as a draft.${noDelivery} No stock is held.`, quoteId: r.quoteId, version: r.version, bookInvoiceId: r.bookInvoiceId };
  } catch (e) {
    const { BooksError } = await import("@/lib/books");
    if (e instanceof lib.QuoteError || e instanceof BooksError) return { ok: false, message: `Not saved: ${e.message}` };
    throw e;
  }
}
