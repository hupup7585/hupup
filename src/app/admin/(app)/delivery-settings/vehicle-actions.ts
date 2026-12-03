"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan WF-8-2 / WF-8-6 (Dec 3, 2026): the Owner's vehicle list on Delivery Settings. Audited in src/lib/vehicles.ts. */
const back = (m: string) => redirect(`/admin/delivery-settings?${msgQuery(m)}#vehicles`);

export async function addVehicleAction(form: FormData) {
  const owner = await requireOwner("/admin/delivery-settings");
  const { addVehicle, VehicleError } = await import("@/lib/vehicles");
  let message = "Vehicle added.";
  try {
    await addVehicle(form.get("name"), form.get("capacity"), owner.userId ?? null);
  } catch (e) {
    if (!(e instanceof VehicleError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath("/admin/delivery-settings");
  back(message);
}

export async function updateVehicleAction(form: FormData) {
  const owner = await requireOwner("/admin/delivery-settings");
  const id = Number(form.get("id"));
  if (!isDbId(id)) return back("That vehicle is not on the list.");
  const { updateVehicle, VehicleError } = await import("@/lib/vehicles");
  let message = "Vehicle saved.";
  try {
    await updateVehicle(id, form.get("name"), form.get("capacity"), form.get("active") === "on", owner.userId ?? null);
  } catch (e) {
    if (!(e instanceof VehicleError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath("/admin/delivery-settings");
  back(message);
}
