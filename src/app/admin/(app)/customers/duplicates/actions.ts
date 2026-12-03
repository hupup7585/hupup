"use server";
import { isDbId } from "@/lib/db-id";

import { requireOwner } from "@/lib/auth";
import { mergeCustomers, type MergeResult } from "@/lib/duplicate-customers";

/** Owner only: merges one group, only when the Owner presses its Merge button (Hark for Abraham, Nov 27, 2026). */
export async function mergeGroupAction(keepId: number, otherIds: number[]): Promise<MergeResult> {
  const me = await requireOwner("/admin/customers/duplicates");
  // S36: a crafted id (letters, 11+ digits) never reaches the database
  if (![keepId, ...(otherIds ?? [])].every((v) => isDbId(Number(v)))) return { ok: false, message: "Customer not found." };
  // decided item A22: with Suggest Only on, nothing can be merged
  if ((((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).duplicatesSuggestOnly === true)) return { ok: false, message: "Merging is turned off (All Settings, Customers: Duplicate Customers: Suggest Only). Nothing was changed." };
  const r = await mergeCustomers(Number(keepId), (otherIds ?? []).map(Number), me.userId ?? null);
  if (r.ok) {
    const { revalidatePath } = await import("next/cache");
    revalidatePath("/admin/customers/duplicates");
    revalidatePath("/admin/customers");
  }
  return r;
}
