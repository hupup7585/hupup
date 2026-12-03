"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { parseDiscountForm } from "@/lib/customer-discounts";
import { getSettings } from "@/lib/settings";
import { secretaryDiscountProblem } from "@/lib/y-options";
import { msgQuery } from "@/lib/url-message";

const back = (m: string) => redirect(`/admin/customers/give-discount?${msgQuery(m)}`);

/**
 * Payments decision Y6 alternative: a Secretary gives a customer a percent off, up to the Owner's limit
 * (secretaryDiscountMaxPercent; 0 to start = Owner only, then this is refused). Logged with the Secretary's name.
 */
export async function giveSecretaryDiscountAction(form: FormData) {
  const me = await requireStaff(["secretary"]);
  const d = parseDiscountForm({ phone: String(form.get("phone") ?? ""), kind: "percent", value: String(form.get("value") ?? ""), endsOn: String(form.get("endsOn") ?? ""), note: String(form.get("note") ?? "") });
  if ("error" in d) return back(d.error);
  const problem = secretaryDiscountProblem({ kind: d.kind, percent: d.percent }, (await getSettings()) as unknown as Record<string, unknown>);
  if (problem) return back(problem);
  const [row] = await db.insert(schema.customerDiscounts).values({ ...d, percent: String(d.percent), createdBy: me.userId }).returning();
  await db.insert(schema.auditLog).values({ userId: me.userId, action: "discount.added_by_secretary", entityType: "customer_discount", entityId: String(row.id), after: { ...d, by: me.name } });
  revalidatePath("/admin/discounts");
  return back("Saved. It counts on this customer's bookings from now on, before tax.");
}
