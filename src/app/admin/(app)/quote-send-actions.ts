"use server";

import { currentStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { quoteCatalogAction } from "./quote-calc-actions";

/**
 * Decided item A19 (Off): email the quote to the customer. Only with the switch on and the Owner's words approved.
 * Catalog items and services are priced again here at today's Admin prices (custom amounts as typed); logged.
 */
export async function quoteSendAction(input: { email: string; lines: { key: string; name: string; unitCents: number; qty: number; taxable: boolean; custom?: boolean }[]; taxOff: boolean }): Promise<{ ok: boolean; message: string }> {
  const s = await currentStaff();
  if (!s || (s.role !== "owner" && s.role !== "secretary")) return { ok: false, message: "Not allowed." };
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const qs = await import("@/lib/quote-send");
  const no = qs.quoteSendRefusal(st);
  if (no) return { ok: false, message: `Not sent. ${no}` };
  const email = String(input.email ?? "").trim();
  if (!qs.QUOTE_EMAIL_RE.test(email) || email.length > 200) return { ok: false, message: "Not sent. Enter the customer's email address." };
  const cat = await quoteCatalogAction();
  if (!cat) return { ok: false, message: "Not sent. Prices could not be loaded." };
  const lines = [];
  for (const l of (input.lines ?? []).slice(0, 100)) {
    const qty = Math.floor(Number(l.qty));
    if (!(qty >= 1 && qty <= 999)) continue;
    const [kind, id] = String(l.key).split(":");
    const it = kind === "i" ? cat.items.find((x) => String(x.id) === id) : null;
    const sv = kind === "s" ? cat.services.find((x) => String(x.id) === id) : null;
    if (it) lines.push({ key: l.key, name: it.name, unitCents: it.priceCents, qty, taxable: true });
    else if (sv) lines.push({ key: l.key, name: sv.name, unitCents: sv.priceCents, qty, taxable: sv.taxable });
    else if (kind === "c" && Number.isInteger(l.unitCents) && l.unitCents > 0 && l.unitCents <= 100_000_000) lines.push({ key: l.key, name: String(l.name ?? "").replace(/[<>]/g, "").slice(0, 60) || "Custom amount", unitCents: l.unitCents, qty, taxable: l.taxable !== false, custom: true });
  }
  if (!lines.length) return { ok: false, message: "Not sent. Add at least one item." };
  const body = qs.quoteEmailBody(qs.quoteWords(st)!, lines, cat.taxPercent, input.taxOff === true);
  const { sendEmail } = await import("@/lib/notify");
  const r = await sendEmail(email, qs.quoteSubject(st)!, body).catch(() => ({ sent: false }));
  await db.insert(schema.auditLog).values({ userId: s.userId ?? null, action: "quote.emailed", entityType: "quote", entityId: email, after: { lines: lines.length, taxOff: input.taxOff === true, sent: Boolean(r.sent) } });
  return r.sent ? { ok: true, message: `Quote emailed to ${email}.` } : { ok: false, message: "Not sent. The email could not go out; please try again." };
}
