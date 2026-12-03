import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { getUsage, usedOn } from "@/lib/availability";
import { balanceDueCents } from "@/lib/balance-due";

/**
 * New plan WF-4.1 (Website-First p.5: the dashboard shows "inventory conflicts, low stock, damaged/missing equipment and
 * maintenance blocks" and "payments due ... and reconciliation exceptions", Dec 3, 2026). Two Dashboard cards, each off
 * until the Owner turns it on in "Cards shown". Read only: nothing here changes an order, a unit or money.
 */

export type InventoryProblems = {
  /** a day where more units are booked than the item has (needs staff now) */
  overbooked: { productId: number; name: string; day: string; booked: number; owned: number }[];
  /** a day in the next 7 where every unit of an item is booked */
  soldOut: { productId: number; name: string; day: string; owned: number }[];
  /** equipment units that are not available (maintenance, damaged, missing, unavailable) */
  units: { id: number; code: string; name: string; status: string; notes: string | null }[];
};

export async function inventoryProblems(today: string, days = 14): Promise<InventoryProblems> {
  const to = addDays(today, days - 1);
  const products = await db.select({ id: schema.products.id, name: schema.products.name, quantity: schema.products.quantity }).from(schema.products).where(eq(schema.products.active, true)).orderBy(asc(schema.products.name));
  const usage = await getUsage(today, to);
  const overbooked: InventoryProblems["overbooked"] = [];
  const soldOut: InventoryProblems["soldOut"] = [];
  for (const p of products) {
    for (let i = 0; i < days; i++) {
      const day = addDays(today, i);
      const used = usedOn(usage, p.id, day);
      if (used > p.quantity) overbooked.push({ productId: p.id, name: p.name, day, booked: used, owned: p.quantity });
      else if (i < 7 && p.quantity > 0 && used === p.quantity) soldOut.push({ productId: p.id, name: p.name, day, owned: p.quantity });
    }
  }
  const units = await db
    .select({ id: schema.equipmentUnits.id, code: schema.equipmentUnits.code, name: schema.products.name, status: schema.equipmentUnits.status, notes: schema.equipmentUnits.notes })
    .from(schema.equipmentUnits)
    .innerJoin(schema.products, eq(schema.products.id, schema.equipmentUnits.productId))
    .where(ne(schema.equipmentUnits.status, "available"))
    .orderBy(asc(schema.equipmentUnits.code));
  return { overbooked, soldOut, units };
}

export type MoneyProblems = {
  /** orders the system put in Needs Attention (a payment after cutoff, a mismatch, a short payment and the like) */
  needsAttention: { id: number; eventDate: string; notes: string | null }[];
  /** booked orders with a balance due, event within the next 7 days */
  balanceDue: { id: number; eventDate: string; dueCents: number }[];
  /** paid more than the total (a discount or a change after payment): credit owed, never refunded by itself */
  creditOwed: { id: number; eventDate: string; creditCents: number }[];
};

export async function moneyProblems(today: string): Promise<MoneyProblems> {
  const soon = addDays(today, 7);
  const rows = await db
    .select({ id: schema.orders.id, status: schema.orders.status, eventDate: schema.orders.eventDate, notes: schema.orders.notes, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, paidCents: schema.orders.paidCents, refundedCents: schema.orders.refundedCents, refundDueAgainCents: schema.orders.refundDueAgainCents })
    .from(schema.orders)
    .where(and(inArray(schema.orders.status, ["CONFIRMED", "DELIVERED", "NEEDS_ATTENTION", "PENDING_PAYMENT"]), sql`${schema.orders.eventDate} >= ${addDays(today, -30)}`))
    .orderBy(asc(schema.orders.eventDate));
  const needsAttention = rows.filter((o) => o.status === "NEEDS_ATTENTION").map((o) => ({ id: o.id, eventDate: o.eventDate, notes: o.notes }));
  const balanceDue = rows
    .filter((o) => o.status !== "NEEDS_ATTENTION" && o.status !== "PENDING_PAYMENT" && o.eventDate >= today && o.eventDate <= soon)
    .map((o) => ({ id: o.id, eventDate: o.eventDate, dueCents: balanceDueCents(o) }))
    .filter((o) => o.dueCents > 0);
  const creditOwed = rows
    .filter((o) => o.status !== "PENDING_PAYMENT")
    .map((o) => ({ id: o.id, eventDate: o.eventDate, creditCents: -balanceDueCents(o) }))
    .filter((o) => o.creditCents > 0);
  return { needsAttention, balanceDue, creditOwed };
}

/**
 * New plan WF-4.1-1 / 4.1-5 / 4.1-6 (Dec 3, 2026): the Office To-Do card. Each part shows only to someone who may open
 * that screen (Orders, Voicemail, Tasks); the Owner's personal voicemail box is never counted for anyone else.
 */
export type OfficeQueue = {
  holds: { id: number; customer: string | null; eventDate: string; expiresAt: string }[] | null;
  unheardVoicemails: number | null;
  tasks: { name: string; open: number; overdue: number }[] | null;
};
export async function officeQueue(staff: { userId: number | null; role: string }, today: string): Promise<OfficeQueue> {
  const { can } = await import("@/lib/staff-perms");
  const [seeOrders, seeVm, seeTasks] = await Promise.all([can(staff as never, "/admin/orders"), can(staff as never, "/admin/voicemail"), can(staff as never, "/admin/tasks")]);
  const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
  const holds = seeOrders
    ? (
        await rows<{ id: number; customer: string | null; event_date: string; expires: string }>(sql`
          SELECT o.id, c.name AS customer, o.event_date::text AS event_date, o.hold_expires_at::text AS expires
          FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
          WHERE o.status = 'ON_HOLD' AND o.hold_expires_at > now() ORDER BY o.hold_expires_at, o.id LIMIT 50`)
      ).map((r) => ({ id: Number(r.id), customer: r.customer, eventDate: r.event_date, expiresAt: r.expires }))
    : null;
  let unheardVoicemails: number | null = null;
  if (seeVm) {
    const { hiddenBoxIds } = await import("@/lib/vm-privacy");
    const hidden = await hiddenBoxIds(staff);
    const [r] = await rows<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM voicemails v
      WHERE v.state = 'submitted' AND v.heard_at IS NULL AND v.deleted_at IS NULL AND v.purged_at IS NULL
        ${hidden.length ? sql`AND v.box_id NOT IN (${sql.join(hidden.map((h) => sql`${h}`), sql`, `)})` : sql``}`);
    unheardVoicemails = Number(r?.n ?? 0);
  }
  const tasks = seeTasks
    ? (
        await rows<{ name: string | null; open: number; overdue: number }>(sql`
          SELECT COALESCE(u.name, 'Not assigned') AS name, COUNT(*)::int AS open,
                 COUNT(*) FILTER (WHERE t.due_date < ${today}::date)::int AS overdue
          FROM tasks t LEFT JOIN admin_users u ON u.id = t.assigned_to
          WHERE t.status <> 'done' GROUP BY u.id, u.name ORDER BY COUNT(*) DESC, u.name LIMIT 30`)
      ).map((r) => ({ name: r.name ?? "Not assigned", open: Number(r.open), overdue: Number(r.overdue) }))
    : null;
  return { holds, unheardVoicemails, tasks };
}

/**
 * New plan WF-4.1-1 / WF-4.1-4 (Dec 3, 2026): the "Quotes Waiting" card (off until the Owner ticks it): Bookkeeping
 * quotes not yet an invoice, still a draft or sent, soonest date first. Its date (valid until) is flagged when it is
 * past or within 7 days. Read only. Shown only to someone who may use Bookkeeping.
 */
export type QuoteWaiting = { id: number; number: string | null; customer: string; status: string; dueDate: string; cents: number; soon: boolean; past: boolean };
export async function quotesWaiting(today: string, limit = 12): Promise<QuoteWaiting[]> {
  const rows = await db
    .select({ id: schema.bookInvoices.id, number: schema.bookInvoices.number, customer: schema.bookInvoices.customerName, status: schema.bookInvoices.status, dueDate: schema.bookInvoices.dueDate, cents: schema.bookInvoices.amountCents })
    .from(schema.bookInvoices)
    .where(and(eq(schema.bookInvoices.kind, "quote"), inArray(schema.bookInvoices.status, ["draft", "open"]), sql`${schema.bookInvoices.relatedInvoiceId} IS NULL`))
    .orderBy(asc(schema.bookInvoices.dueDate), asc(schema.bookInvoices.id))
    .limit(limit);
  const week = addDays(today, 7);
  return rows.map((r) => ({ ...r, past: r.dueDate < today, soon: r.dueDate >= today && r.dueDate <= week }));
}
