"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { ORDERS_CSV_COLUMNS, ALWAYS_ON } from "@/lib/orders-csv";

/** Orders page, "CSV columns" box (Owner only): a ticked box keeps its column in the CSV; an unticked one leaves it out. */
export async function saveCsvColumnsAction(form: FormData) {
  const owner = await requireOwner("/admin/orders");
  const on = new Set(form.getAll("col").map(String));
  const off = ORDERS_CSV_COLUMNS.filter((c) => c !== ALWAYS_ON && !on.has(c));
  await saveSetting("ordersCsvColumnsOff", off.join("\n"), owner.userId ?? null, "Orders page, CSV columns");
  revalidatePath("/admin/orders");
  redirect("/admin/orders?csvSaved=1");
}
