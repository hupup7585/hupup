"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { archiveOrder, unarchiveOrder, type ArchiveResult } from "@/lib/order-archive";

/** New plan CR-4: the Owner archives a finished order (hidden from the lists, everything kept). Logged in Activity. */
export async function archiveOrderAction(orderId: number): Promise<ArchiveResult> {
  if (!Number.isInteger(orderId) || orderId < 1) return { ok: false, message: "Order not found." };
  const s = await requireOwner(`/admin/orders/${orderId}`);
  const r = await archiveOrder(orderId, { userId: s.userId ?? null, role: s.role, name: s.name });
  if (r.ok) revalidatePath(`/admin/orders/${orderId}`);
  return r;
}

/** Back on the lists (always allowed for the Owner, also with the switch off). Logged in Activity. */
export async function unarchiveOrderAction(orderId: number): Promise<ArchiveResult> {
  if (!Number.isInteger(orderId) || orderId < 1) return { ok: false, message: "Order not found." };
  const s = await requireOwner(`/admin/orders/${orderId}`);
  const r = await unarchiveOrder(orderId, { userId: s.userId ?? null, role: s.role, name: s.name });
  if (r.ok) revalidatePath(`/admin/orders/${orderId}`);
  return r;
}
