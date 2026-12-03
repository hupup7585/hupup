"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";

const PAGE = "/admin/privacy-requests";

/** O29: log a privacy request (Owner only, while the log is on). Nothing is changed or deleted by it. */
export async function addPrivacyRequestAction(f: FormData) {
  const staff = await requireOwner(PAGE);
  if ((await getSettings()).privacyRequestLogOn !== true) redirect(`${PAGE}?${msgQuery("The privacy request log is off.", "err")}`);
  const { addPrivacyRequest } = await import("@/lib/privacy-requests");
  let msg: string;
  try {
    const id = await addPrivacyRequest({ name: String(f.get("name") ?? ""), contact: String(f.get("contact") ?? ""), kind: String(f.get("kind") ?? ""), note: String(f.get("note") ?? ""), receivedOn: String(f.get("receivedOn") ?? "") }, staff.userId);
    msg = msgQuery(`Logged as ${id}.`, "ok");
  } catch (e) {
    msg = msgQuery(`Not saved: ${(e as Error).message}`, "err");
  }
  revalidatePath(PAGE);
  redirect(`${PAGE}?${msg}`);
}

export async function donePrivacyRequestAction(f: FormData) {
  const staff = await requireOwner(PAGE);
  if ((await getSettings()).privacyRequestLogOn !== true) redirect(`${PAGE}?${msgQuery("The privacy request log is off.", "err")}`);
  const { markPrivacyRequestDone } = await import("@/lib/privacy-requests");
  let msg = msgQuery("Marked done.", "ok");
  try {
    await markPrivacyRequestDone(String(f.get("id") ?? ""), String(f.get("note") ?? ""), staff.userId);
  } catch (e) {
    msg = msgQuery(`Not saved: ${(e as Error).message}`, "err");
  }
  revalidatePath(PAGE);
  redirect(`${PAGE}?${msg}`);
}
