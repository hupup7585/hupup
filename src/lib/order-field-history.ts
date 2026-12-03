import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan WF-12 (Website-First p6 §4.4; plan item 13): an order's changes field by field (who, when, old and new).
 *
 * Owner switch orderFieldHistoryOn (default Off = today: nothing new is written). On: each change to a customer-facing
 * field made through Admin's edit paths adds one append-only audit_log row (action "order.field_changed", after =
 * { field, from, to, by, via }), but only for what is not already kept elsewhere. Already kept today, and read back here
 * instead of being written twice:
 * - Edit Order ("order.edited": dates, items, customer name, phone, email, address, notes, total)
 * - the order's address and notes box ("order.details": address, notes, total)
 * - the customer card ("order.customer_edited"), moving an order for weather ("order.weather_moved": dates), tax exempt
 *   ("order.tax_exempt": total) and a hand-set price ("order.hand_price_set" / "_removed": total)
 * - every status change (order_status_history, written by the database trigger for every status write, with who)
 * listOrderFieldHistory joins them into one list for Admin's order page. Audit rows are never updated or deleted.
 */

export type FieldVia = "admin" | "phone" | "website" | "system";

export const ORDER_FIELDS = ["eventDate", "pickupDate", "deliveryAddress", "deliveryTime", "customerName", "customerPhone", "customerEmail", "notes", "items", "status", "total"] as const;
export type OrderField = (typeof ORDER_FIELDS)[number];

/** Staff words for each field (Title Case, as labels on the order page). */
export const FIELD_LABEL: Record<string, string> = {
  eventDate: "Event Date",
  pickupDate: "Pickup Date",
  deliveryAddress: "Delivery Address",
  deliveryTime: "Delivery Time",
  customerName: "Customer Name",
  customerFirstName: "Customer First Name",
  customerLastName: "Customer Last Name",
  customerPhone: "Customer Phone",
  customerEmail: "Customer Email",
  notes: "Notes",
  items: "Items",
  status: "Status",
  total: "Total",
};

type Value = string | number | null;
export type OrderSnapshot = Record<OrderField, Value>;
export type FieldChange = { field: string; from: unknown; to: unknown };

export async function fieldHistoryOn(): Promise<boolean> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  return s.orderFieldHistoryOn === true || s.orderFieldHistoryOn === "true";
}

/** "2 x Castle, 1 x Slide" (by name), "" when no items. */
function itemsText(lines: { name: string; qty: number }[]): string {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.name, (m.get(l.name) ?? 0) + l.qty);
  return [...m].sort(([a], [b]) => a.localeCompare(b)).map(([n, q]) => `${q} x ${n}`).join(", ");
}

/** The order's customer-facing fields as they are now (null when the order is not found). */
export async function orderSnapshot(orderId: number): Promise<OrderSnapshot | null> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return null;
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const lines = await db
    .select({ name: schema.products.name, qty: schema.orderItems.qty })
    .from(schema.orderItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
    .where(eq(schema.orderItems.orderId, orderId));
  return {
    eventDate: o.eventDate,
    pickupDate: o.pickupDate ?? null,
    deliveryAddress: o.deliveryAddress ?? null,
    deliveryTime: o.deliveryTime ?? null,
    customerName: c?.name ?? null,
    customerPhone: o.textPhone || c?.phone || null,
    customerEmail: c?.email ?? null,
    notes: o.notes ?? null,
    items: itemsText(lines),
    status: o.status,
    total: o.totalCents ?? null,
  };
}

const norm = (v: unknown) => (v === undefined || v === "" ? null : v);

/** The fields that differ between two snapshots, leaving out `skip` (fields the caller's own log already keeps). */
export function diffSnapshots(a: OrderSnapshot, b: OrderSnapshot, skip: readonly OrderField[] = []): FieldChange[] {
  return ORDER_FIELDS.filter((f) => !skip.includes(f) && norm(a[f]) !== norm(b[f])).map((f) => ({ field: f, from: norm(a[f]), to: norm(b[f]) }));
}

/** Write one "order.field_changed" row per change (append-only). */
export async function writeFieldChanges(orderId: number, changes: FieldChange[], ctx: { by: number | null; via: FieldVia }): Promise<number> {
  if (!changes.length) return 0;
  await db.insert(schema.auditLog).values(
    changes.map((c) => ({ userId: ctx.by, action: "order.field_changed", entityType: "order", entityId: String(orderId), after: { field: c.field, from: c.from, to: c.to, by: ctx.by, via: ctx.via } })),
  );
  return changes.length;
}

export type FieldTracker = { done: (extraSkip?: readonly OrderField[]) => Promise<number> };

/**
 * Before a change: remember the order as it is. After it: `done()` writes a row for each field that changed, except the
 * fields in `skip` (already kept by that path's own log). Off: null, nothing is read or written.
 */
export async function trackOrderFields(orderId: number, ctx: { by: number | null; via: FieldVia; skip?: readonly OrderField[] }): Promise<FieldTracker | null> {
  if (!(await fieldHistoryOn())) return null;
  const before = await orderSnapshot(orderId);
  if (!before) return null;
  return {
    done: async (extraSkip = []) => {
      const after = await orderSnapshot(orderId);
      if (!after) return 0;
      // status: every status write is already kept by the database trigger (order_status_history), with who
      return writeFieldChanges(orderId, diffSnapshots(before, after, ["status", ...(ctx.skip ?? []), ...extraSkip]), ctx);
    },
  };
}

/** The fields the existing Admin logs already keep (so a tracker skips them). */
export const KEPT_BY_EDIT_ORDER: readonly OrderField[] = ["eventDate", "pickupDate", "items", "customerName", "customerPhone", "customerEmail", "deliveryAddress", "notes", "total"];
export const KEPT_BY_CUSTOMER_CARD: readonly OrderField[] = ["customerName", "customerPhone", "customerEmail", "deliveryAddress", "notes"];
export const KEPT_BY_WEATHER_MOVE: readonly OrderField[] = ["eventDate", "pickupDate"];

export type FieldHistoryEntry = {
  at: Date;
  field: string;
  label: string;
  from: unknown;
  to: unknown;
  by: number | null;
  byName: string | null;
  via: FieldVia;
  /** where the line comes from: the audit action, or "status_history" */
  source: string;
};

const READ_ACTIONS = ["order.field_changed", "order.edited", "order.details", "order.customer_edited", "order.weather_moved", "order.tax_exempt", "order.hand_price_set", "order.hand_price_removed"];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : typeof v === "string" ? (JSON.parse(v) as Record<string, unknown>) : {});

/** Every field change kept for this order, oldest first (field_changed rows and the older logs read field by field). */
export async function listOrderFieldHistory(orderId: number): Promise<FieldHistoryEntry[]> {
  const rows = await db
    .select({ a: schema.auditLog, who: schema.adminUsers.name })
    .from(schema.auditLog)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.auditLog.userId))
    .where(and(eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)), inArray(schema.auditLog.action, READ_ACTIONS)))
    .orderBy(asc(schema.auditLog.createdAt), asc(schema.auditLog.id));
  const needsNames = rows.some((r) => r.a.action === "order.edited");
  const names = needsNames ? new Map((await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products)).map((p) => [String(p.id), p.name])) : new Map<string, string>();
  const itemsOf = (m: unknown) => itemsText(Object.entries(obj(m)).map(([id, q]) => ({ name: names.get(id) ?? `Item ${id}`, qty: Number(q) })));
  const out: FieldHistoryEntry[] = [];
  for (const { a, who } of rows) {
    const before = obj(a.before);
    const after = obj(a.after);
    const push = (field: string, from: unknown, to: unknown, via: FieldVia = "admin", by: number | null = a.userId ?? null) => {
      if (norm(from) === norm(to)) return;
      out.push({ at: a.createdAt, field, label: FIELD_LABEL[field] ?? field, from: norm(from), to: norm(to), by, byName: who ?? null, via, source: a.action });
    };
    const pairs = (map: Record<string, string>) => {
      for (const [k, field] of Object.entries(map)) if (k in before || k in after) push(field, before[k], after[k]);
    };
    switch (a.action) {
      case "order.field_changed":
        push(String(after.field), after.from, after.to, (after.via as FieldVia) ?? "admin", (after.by as number | null) ?? a.userId ?? null);
        break;
      case "order.edited":
        pairs({ date: "eventDate", pickup: "pickupDate", name: "customerName", phone: "customerPhone", email: "customerEmail", address: "deliveryAddress", notes: "notes", totalCents: "total" });
        if (JSON.stringify(before.items ?? {}) !== JSON.stringify(after.items ?? {})) push("items", itemsOf(before.items), itemsOf(after.items));
        break;
      case "order.details":
        pairs({ deliveryAddress: "deliveryAddress", notes: "notes", totalCents: "total" });
        break;
      case "order.customer_edited":
        pairs({ firstName: "customerFirstName", lastName: "customerLastName", phone: "customerPhone", email: "customerEmail", address: "deliveryAddress", instructions: "notes" });
        break;
      case "order.weather_moved":
        pairs({ eventDate: "eventDate", pickupDate: "pickupDate" });
        break;
      case "order.tax_exempt":
        push("total", after.totalBefore, after.totalAfter);
        break;
      default: // hand price set or removed
        push("total", before.totalCents, after.totalCents);
    }
  }
  const status = await db
    .select({ h: schema.orderStatusHistory, who: schema.adminUsers.name })
    .from(schema.orderStatusHistory)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.orderStatusHistory.userId))
    .where(eq(schema.orderStatusHistory.orderId, orderId))
    .orderBy(asc(schema.orderStatusHistory.at), asc(schema.orderStatusHistory.id));
  for (const { h, who } of status) {
    if (!h.fromStatus || h.fromStatus === h.toStatus) continue; // the first status, or a history note (not a change)
    out.push({ at: h.at, field: "status", label: FIELD_LABEL.status, from: h.fromStatus, to: h.toStatus, by: h.userId ?? null, byName: who ?? null, via: h.userId ? "admin" : "system", source: "status_history" });
  }
  return out.sort((x, y) => x.at.getTime() - y.at.getTime());
}
