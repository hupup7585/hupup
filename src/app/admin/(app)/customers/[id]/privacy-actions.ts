"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** Deep check A-33: erase a customer's personal details (Owner, switch on, typed confirmation). */
export async function erasePersonalAction(fd: FormData) {
  const id = Number(fd.get("customerId"));
  const me = await requireOwner(isDbId(id) ? `/admin/customers/${id}` : "/admin/customers");
  if (!isDbId(id)) redirect("/admin/customers");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const r = await (await import("@/lib/customer-privacy")).erasePersonalDetails(id, String(fd.get("confirm") ?? ""), { userId: me.userId ?? null, role: me.role }, st);
  revalidatePath(`/admin/customers/${id}`);
  redirect(`/admin/customers/${id}?${msgQuery(r.message)}`);
}
