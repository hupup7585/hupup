"use server";

import { isDbId } from "@/lib/db-id";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { ServiceError } from "@/lib/order-services";
import { addCatalogService, updateCatalogService } from "@/lib/service-catalog";

/** The Services list (Abraham, Nov 30, 2026, 10:38 PM ET): Owner only. */
export type CatalogResult = { ok: boolean; message: string };

async function run(fn: () => Promise<unknown>, done: string): Promise<CatalogResult> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ServiceError) return { ok: false, message: e.message };
    console.error("service catalog", e);
    return { ok: false, message: "Not saved. Something went wrong; please try again." };
  }
  revalidatePath("/admin", "layout");
  return { ok: true, message: done };
}

export async function addCatalogServiceAction(form: { name: string; price: string; taxable: boolean; additional?: string; outsideExtra?: string }): Promise<CatalogResult> {
  const me = await requireOwner("/admin/services");
  const noPrices = await (await import("@/lib/staff-perms")).actionRefusal(me, "action:prices"); // deep check A-01
  if (noPrices) return { ok: false, message: noPrices };
  return run(() => addCatalogService(form, me.userId ?? null), "Service added to the list.");
}

export async function updateCatalogServiceAction(id: number, form: { name: string; price: string; taxable: boolean; active: boolean; additional?: string; outsideExtra?: string }): Promise<CatalogResult> {
  if (!isDbId(id)) return { ok: false, message: "Service not found." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const me = await requireOwner("/admin/services");
  const noPrices = await (await import("@/lib/staff-perms")).actionRefusal(me, "action:prices"); // deep check A-01
  if (noPrices) return { ok: false, message: noPrices };
  return run(() => updateCatalogService(id, form, me.userId ?? null), form.active ? "Saved." : "Saved. It is turned off: it no longer shows in Add Service.");
}
