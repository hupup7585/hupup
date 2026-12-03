"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan WF-4.2-3 / WF-4.2-4 (Dec 3, 2026): the customer page's Contacts box. Audited in src/lib/customer-contacts.ts. */
const back = (id: number, m: string) => redirect(`/admin/customers/${id}?${msgQuery(m)}#contacts`);

async function start(form: FormData) {
  const id = Number(form.get("customerId"));
  const me = await requireStaff(["owner", "secretary"]);
  if (!isDbId(id)) redirect("/admin/customers");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const lib = await import("@/lib/customer-contacts");
  if (!lib.contactsOn(st)) back(id, "The Contacts box is turned off in Settings.");
  return { id, userId: me.userId ?? null, st, lib };
}

async function run(id: number, ok: string, lib: typeof import("@/lib/customer-contacts"), fn: () => Promise<unknown>) {
  let message = ok;
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof lib.ContactError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath(`/admin/customers/${id}`);
  back(id, message);
}

export async function addContactAction(form: FormData) {
  const { id, userId, lib } = await start(form);
  await run(id, "Contact added.", lib, () => lib.addContact(id, form.get("kind"), form.get("value"), form.get("label"), userId));
}

export async function removeContactAction(form: FormData) {
  const { id, userId, lib } = await start(form);
  const contactId = Number(form.get("contactId"));
  if (!isDbId(contactId)) return back(id, "That contact is not on this customer.");
  // record: removeContact writes the auditLog row "customer.contact_removed" (who, when, the old contact)
  await run(id, "Contact removed.", lib, () => lib.removeContact(id, contactId, userId));
}

export async function setCustomerTypeAction(form: FormData) {
  const { id, userId, st, lib } = await start(form);
  // record: setCustomerType writes the auditLog row "customer.type_changed" (old and new type)
  await run(id, "Customer type saved.", lib, () => lib.setCustomerType(id, form.get("type"), lib.customerTypes(st.customerTypes), userId));
}
