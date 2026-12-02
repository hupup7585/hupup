"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { editCustomerCard, type CustomerCardInput, type CustomerCardResult } from "@/lib/customer-card-edit";

/** Customer card Edit (Message 82 item 3): Owner and Secretary, logged in Status History and Activity. */
export async function editCustomerCardAction(orderId: number, input: CustomerCardInput): Promise<CustomerCardResult> {
  const me = await requireAdmin();
  if (!isDbId(orderId)) return { ok: false, message: "Not saved. Order not found." };
  const r = await editCustomerCard(orderId, input, { userId: me.userId ?? null, role: me.role, name: me.name ?? null });
  if (r.ok) revalidatePath(`/admin/orders/${orderId}`);
  return r;
}
