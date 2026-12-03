import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { depositActive, writtenDay } from "@/lib/deposit-rules";
import { orderNumber } from "@/lib/order-number";
import { orderPath } from "@/lib/order-path";

/**
 * Books request B-20 (Dec 3, 2026): the balance reminder for orders confirmed by a deposit. Abraham has approved no
 * reminder words for customers, so NOTHING is sent to the customer: on the balance day (or later) the Owner is emailed
 * once per order with what is still due, and the order's Status History already shows "Deposit $X paid; $Y due by ...".
 * Deposits off (depositOn "no", the default) or no approved deposit words: nothing runs, as today.
 */
export async function depositBalanceReminders(now = new Date()): Promise<{ skipped?: string; orders: number }> {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!depositActive(st)) return { skipped: "deposits are off", orders: 0 };
  const today = now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const r = await db.execute(sql`
    SELECT DISTINCT ON (o.id) o.id, (a.after->>'dueDate') AS due_date,
      (coalesce(o.total_cents, o.subtotal_cents) + coalesce(o.refund_due_again_cents, 0) - o.paid_cents)::int AS left_cents
    FROM audit_log a JOIN orders o ON a.entity_type = 'order' AND o.id::text = a.entity_id
    WHERE a.action = 'order.deposit_confirmed' AND (a.after->>'dueDate') <= ${today}
      AND o.status NOT IN ('CANCELLED', 'NEEDS_ATTENTION')
      AND coalesce(o.total_cents, o.subtotal_cents) + coalesce(o.refund_due_again_cents, 0) - o.paid_cents > 0
      AND NOT EXISTS (SELECT 1 FROM audit_log b WHERE b.action = 'order.deposit_balance_reminder' AND b.entity_type = 'order' AND b.entity_id = a.entity_id)
    ORDER BY o.id, a.created_at DESC`);
  const rows = r.rows as { id: number; due_date: string; left_cents: number }[];
  if (!rows.length) return { orders: 0 };
  const { config, BUSINESS_NAME } = await import("@/lib/config");
  const lines = rows.map((x) => `Order #${orderNumber(x.id)}: $${(x.left_cents / 100).toFixed(2)} still due, due by ${writtenDay(x.due_date)}. ${config.baseUrl()}${orderPath(x.id)}`);
  const to = config.adminEmail();
  if (to) {
    const { sendEmail } = await import("@/lib/notify");
    await sendEmail(to, `${BUSINESS_NAME}: balance due after a deposit (${rows.length} order${rows.length === 1 ? "" : "s"})`, [...lines, "", "Nothing was sent to the customers: there are no approved reminder words yet. Charge the balance with Charge Card Now, or record it when it is paid."].join("\n"));
  }
  for (const x of rows) await db.insert(schema.auditLog).values({ action: "order.deposit_balance_reminder", entityType: "order", entityId: String(x.id), after: { leftCents: x.left_cents, dueDate: x.due_date, ownerEmailed: Boolean(to), customerSent: false } });
  return { orders: rows.length };
}
