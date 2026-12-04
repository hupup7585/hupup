"use server";

import { redirect } from "next/navigation";
import { getSettings } from "@/lib/settings";
import { invoiceLinkState } from "@/lib/signed-link";

/** A413 (Off by default): the customer accepts a quote from their own signed link. The link is checked again here. */
export async function acceptQuoteOnlineAction(fd: FormData) {
  const id = Number(fd.get("id") || 0);
  const q = { t: String(fd.get("t") ?? ""), v: String(fd.get("v") ?? "0"), e: String(fd.get("e") ?? "0") };
  const { invoiceLinkVersion } = await import("@/lib/invoice-link");
  if (!Number.isInteger(id) || id <= 0 || invoiceLinkState(id, q, await invoiceLinkVersion(id)) !== "ok") redirect("/");
  const L = await import("@/lib/quote-accept");
  let ok = "1";
  try {
    await L.acceptOnline(id, fd.get("name"), (await getSettings()) as unknown as Record<string, unknown>);
  } catch (e) {
    if (!(e instanceof L.QuoteAcceptError)) throw e;
    ok = "0";
  }
  redirect(`/invoice/${id}?${new URLSearchParams({ ...q, a: ok }).toString()}`);
}

/** A430 (eventPlanFormOn, Off by default): the customer sends event details from their own signed quote link. The link
 * is checked again here; the details are kept for staff to review and never change an order. */
export async function saveEventPlanAction(fd: FormData) {
  const id = Number(fd.get("id") || 0);
  const q = { t: String(fd.get("t") ?? ""), v: String(fd.get("v") ?? "0"), e: String(fd.get("e") ?? "0") };
  const { invoiceLinkVersion } = await import("@/lib/invoice-link");
  if (!Number.isInteger(id) || id <= 0 || invoiceLinkState(id, q, await invoiceLinkVersion(id)) !== "ok") redirect("/");
  const X = await import("@/lib/quote-extras");
  let ok = "1";
  try {
    // record: saveEventPlan writes staff_entries "doc_event_plan" and auditLog "quote.event_plan"
    await X.saveEventPlan(id, fd, (await getSettings()) as unknown as Record<string, unknown>);
  } catch (e) {
    if (!(e instanceof X.QuoteExtraError)) throw e;
    ok = "0";
  }
  redirect(`/invoice/${id}?${new URLSearchParams({ ...q, p: ok }).toString()}`);
}
