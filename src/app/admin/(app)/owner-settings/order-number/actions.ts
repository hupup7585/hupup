"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { cleanPrefix, setNextOrderNumber } from "@/lib/order-number-settings";

export type OrderNumberResult = { ok: boolean; message: string; needsConfirm?: boolean };

/** Item 45 (new plan, Abraham, Dec 2, 2026): the next order number (only up) and the prefix. Owner only, logged. */
export async function saveOrderNumberAction(v: { next: string; prefix: string; confirmed?: boolean }): Promise<OrderNumberResult> {
  const me = await requireOwner("/admin/owner-settings/order-number");
  const raw = String(v.next ?? "").trim();
  if (!/^\d{1,8}$/.test(raw)) return { ok: false, message: "The next order number is a whole number." };
  const r = await setNextOrderNumber(db as never, Number(raw), Boolean(v.confirmed));
  if (!r.ok) return r;
  const msgs: string[] = [];
  if (r.message !== "No changes.") {
    await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.next_order_number", entityType: "orders", entityId: "next", before: { next: r.before }, after: { next: Number(raw) } });
    msgs.push(r.message);
  }
  const prefix = cleanPrefix(v.prefix);
  const before = String(((await getSettings()) as unknown as Record<string, unknown>).orderNumberPrefix ?? "");
  if (prefix !== before) {
    await saveSetting("orderNumberPrefix" as never, prefix as never, me.userId ?? null, "Settings: Order number");
    await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.order_number_prefix", entityType: "settings", entityId: "orderNumberPrefix", before: { prefix: before }, after: { prefix } });
    msgs.push(prefix ? `Prefix saved: ${prefix}.` : "Prefix removed.");
  }
  revalidatePath("/admin/owner-settings/order-number");
  return { ok: true, message: msgs.length ? msgs.join(" ") : "No changes." };
}

/** Undo the last change (R6): only the prefix can be undone; the order number never goes back. */
export async function undoOrderNumberAction(): Promise<OrderNumberResult> {
  const me = await requireOwner("/admin/owner-settings/order-number");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(["orderNumberPrefix"] as never, me.userId ?? null, "Settings: Order number");
  revalidatePath("/admin/owner-settings/order-number");
  if (!r.restored.length) return { ok: false, message: "Nothing to undo. The order number itself never goes back, so a number is never used twice." };
  return { ok: true, message: "The last prefix change was undone." };
}
