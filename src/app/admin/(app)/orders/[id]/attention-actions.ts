"use server";

import { isDbId } from "@/lib/db-id";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { confirmAttentionOrder } from "@/lib/late-payment";
import { orderPath } from "@/lib/order-path";

/** Owner or Secretary: confirm a late-paid order once its items are free again (re-checked on the server). */
export async function confirmAttentionAction(orderId: number) {
  if (!isDbId(orderId)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireStaff(["owner", "secretary"]);
  const ok = await confirmAttentionOrder(orderId);
  if (ok) await (await import("@/lib/status-history")).explainStatus(orderId, "CONFIRMED", "Confirmed by staff after checking the items are free again", s.userId);
  await db.insert(schema.auditLog).values({ userId: s.userId, action: ok ? "order.attention_confirmed" : "order.attention_still_taken", entityType: "order", entityId: String(orderId) });
  revalidatePath(orderPath(orderId));
}

/** Decision 14 (Nov 30, 2026, 10:47 PM ET): the Owner confirms or cancels an order paid after the Shabbes cut-off. */
export async function reviewPaidAfterCutoffAction(orderId: number, choice: "confirm" | "cancel") {
  if (!isDbId(orderId)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireStaff(["owner"]);
  const { reviewPaidAfterCutoff } = await import("@/lib/paid-after-cutoff");
  await reviewPaidAfterCutoff(orderId, choice === "cancel" ? "cancel" : "confirm", s.userId);
  revalidatePath(orderPath(orderId));
}
