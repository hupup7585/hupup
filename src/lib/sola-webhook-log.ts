import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { field, verifyWebhookSignature } from "@/lib/sola";

/**
 * Every Sola notice that reaches /api/sola/webhook is written down (Hark, Nov 29, 2026, 3:08 PM, order 1094: Sola has
 * no delivery log, so our side must show each hit): the time, invoice, reference, command, result, amount, what we
 * answered and, when refused, why. Never card data: the card number, expiry and CVV fields are never kept, only the
 * names of the fields that came. Shown in Admin > System status ("Sola payment notices").
 */
export const WEBHOOK_ACTION = "sola.webhook";

/** The notice's fields: a normal form post, or JSON (Sola's newer webhooks), or a form body sent without its type. */
export function parseSolaBody(raw: string, contentType: string | null): { fields: Record<string, string>; format: "form" | "json" } {
  const t = raw.trim();
  if ((contentType ?? "").toLowerCase().includes("json") || t.startsWith("{")) {
    try {
      const j = JSON.parse(t) as Record<string, unknown>;
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(j ?? {})) if (v !== null && v !== undefined && typeof v !== "object") fields[k] = String(v);
      return { fields, format: "json" };
    } catch {
      /* not JSON: read as a form */
    }
  }
  const fields: Record<string, string> = {};
  new URLSearchParams(raw).forEach((v, k) => {
    fields[k] = v;
  });
  return { fields, format: "form" };
}

/** The same values as sent, before URL decoding (some senders sign those). */
function rawFields(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split("&")) {
    if (!part) continue;
    const i = part.indexOf("=");
    const k = i < 0 ? part : part.slice(0, i);
    let key = k;
    try {
      key = decodeURIComponent(k.replace(/\+/g, " "));
    } catch {
      /* keep */
    }
    out[key] = i < 0 ? "" : part.slice(i + 1);
  }
  return out;
}

/**
 * Which way the ck-signature matches: over the decoded values (Sola's documented way), over the values as sent, or
 * null. Every way needs the PIN, so none is weaker than the other.
 */
export function signatureMatch(fields: Record<string, string>, raw: string, signature: string | null, pin: string, format: "form" | "json"): "decoded" | "as_sent" | null {
  if (verifyWebhookSignature(fields, signature, pin)) return "decoded";
  if (format === "form" && verifyWebhookSignature(rawFields(raw), signature, pin)) return "as_sent";
  return null;
}

const CARD_FIELD = /card|cvv|cvc|exp|track|account|routing|pin/i;

export async function logWebhookHit(h: { fields: Record<string, string>; format: string; contentType: string | null; status: number; answer: string; reason?: string | null; signature: "decoded" | "as_sent" | "missing" | "mismatch" | "not_checked" }) {
  const f = h.fields;
  const invoice = field(f, "xInvoice") ?? null;
  await db
    .insert(schema.auditLog)
    .values({
      action: WEBHOOK_ACTION,
      entityType: "sola_webhook",
      entityId: invoice ?? "none",
      after: {
        invoice,
        ref: field(f, "xRefNum") ?? null,
        command: field(f, "xCommand") ?? null,
        result: field(f, "xResult") ?? field(f, "xStatus") ?? null,
        amount: field(f, "xAuthAmount") ?? field(f, "xAmount") ?? null,
        status: h.status,
        answer: h.answer.slice(0, 120),
        reason: h.reason ?? null,
        signature: h.signature,
        format: h.format,
        contentType: (h.contentType ?? "").slice(0, 80),
        // only the names, and never even the names' values for card fields
        fieldNames: Object.keys(f).sort().slice(0, 60),
        cardFieldsSent: Object.keys(f).filter((k) => CARD_FIELD.test(k)).length,
        bodyHash: crypto.createHash("sha256").update(JSON.stringify(f)).digest("hex").slice(0, 12),
      },
    })
    .catch((e) => console.error("[sola webhook] could not write the notice log:", (e as Error).message));
}

/**
 * Payments deep check (Dec 2, 2026) item 23: "Process again" for a logged Sola notice that failed (500). The notice's
 * own fields are not kept (only their names), so the order on its invoice is checked against Sola's own report, the
 * same check as the payment page and the hourly job: an approved Sola sale for it is recorded on the order. Owner only;
 * every press is in the activity log. Nothing is charged, voided or refunded.
 */
export async function reprocessSolaNotice(auditId: number, userId: number | null, deps: { fetcher?: typeof fetch } = {}): Promise<{ ok: boolean; message: string }> {
  const [row] = await db.select({ after: schema.auditLog.after }).from(schema.auditLog).where(and(eq(schema.auditLog.id, auditId), eq(schema.auditLog.action, WEBHOOK_ACTION))).limit(1);
  if (!row) return { ok: false, message: "That notice is not in the log." };
  const hit = row.after as { status?: number; invoice?: string | null; ref?: string | null };
  if (!hit.status || hit.status < 500) return { ok: false, message: "Only a notice that failed (500) can be processed again." };
  const { orderIdFromInvoice } = await import("@/lib/sola");
  const orderId = orderIdFromInvoice(hit.invoice);
  if (!orderId) return { ok: false, message: "That notice has no order invoice (HU- number), so there is nothing to check." };
  const { confirmFromSola } = await import("@/lib/sola-confirm");
  const r = await confirmFromSola(orderId, { source: "Process again (System status)", fetcher: deps.fetcher });
  await db.insert(schema.auditLog).values({ userId, action: "sola.webhook_reprocessed", entityType: "order", entityId: String(orderId), after: { auditId, ref: hit.ref ?? null, result: r.result } });
  const { orderNumber } = await import("@/lib/order-number");
  const n = orderNumber(orderId);
  if (r.result === "recorded") return { ok: true, message: `Order #${n}: the Sola payment was recorded.` };
  if (r.result === "already_paid") return { ok: true, message: `Order #${n} was already recorded as paid. Nothing changed.` };
  if (r.result === "none") return { ok: true, message: `Order #${n}: Sola has no approved sale for it. Nothing changed.` };
  return { ok: false, message: `Sola could not be checked just now. Try again in a few minutes.` };
}

export type WebhookHit = { id?: number; at: Date; invoice: string | null; ref: string | null; command: string | null; result: string | null; amount: string | null; status: number; answer: string; reason: string | null; signature: string };

/** The newest notices first (System status). */
export async function recentWebhookHits(limit = 25): Promise<WebhookHit[]> {
  const rows = await db.select({ id: schema.auditLog.id, at: schema.auditLog.createdAt, after: schema.auditLog.after }).from(schema.auditLog).where(and(eq(schema.auditLog.action, WEBHOOK_ACTION), eq(schema.auditLog.entityType, "sola_webhook"))).orderBy(desc(schema.auditLog.id)).limit(limit);
  return rows.map((r) => ({ id: r.id, at: r.at, ...(r.after as Omit<WebhookHit, "at" | "id">) }));
}
