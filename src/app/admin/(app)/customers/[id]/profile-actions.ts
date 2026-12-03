"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** Main proof part 1 (CR-B25, CR-B26, CR-B27): the customer page's Profile box. Audited in src/lib/record-profiles.ts. */
const back = (id: number, m: string) => redirect(`/admin/customers/${id}?${msgQuery(m)}#profile`);

async function run(form: FormData, ok: string, fn: (lib: typeof import("@/lib/record-profiles"), id: number, userId: number | null, st: Record<string, unknown>) => Promise<unknown>) {
  const id = Number(form.get("customerId"));
  const me = await requireStaff(["owner", "secretary"]);
  if (!isDbId(id)) redirect("/admin/customers");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const lib = await import("@/lib/record-profiles");
  let message = ok;
  try {
    await fn(lib, id, me.userId ?? null, st);
  } catch (e) {
    if (!(e instanceof lib.ProfileError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath(`/admin/customers/${id}`);
  back(id, message);
}

export async function saveCustomerExtrasAction(form: FormData) {
  await run(form, "Profile saved.", (lib, id, userId, st) =>
    lib.saveCustomerExtras(id, { tags: form.get("tags"), referralSource: form.get("referralSource"), blocked: form.get("blocked"), blockedReason: form.get("blockedReason"), billingAddress: form.get("billingAddress") }, userId, st),
  );
}

export async function saveOrgBillingAction(form: FormData) {
  await run(form, "Billing details saved.", (lib, id, userId, st) =>
    lib.saveOrgBilling(id, { poRequired: form.get("poRequired"), poNumber: form.get("poNumber"), poNotes: form.get("poNotes"), billToCustomerId: form.get("billToCustomerId") }, userId, st),
  );
}

export async function saveVenueDetailsAction(form: FormData) {
  await run(form, "Venue details saved.", (lib, id, userId, st) =>
    lib.saveVenueDetails(
      id,
      Number(form.get("contactId")),
      { accessInstructions: form.get("accessInstructions"), mapPin: form.get("mapPin"), permitRequired: form.get("permitRequired"), permitNotes: form.get("permitNotes"), surface: form.get("surface"), power: form.get("power") },
      userId,
      st,
    ),
  );
}
