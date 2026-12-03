"use server";

import { headers } from "next/headers";
import type { InquiryKind } from "@/lib/inquiry-copy";

/** New plan NP-W28..W33: the website inquiry forms post here. A lead only: never an order, a hold or a payment. */
export type InquiryState = { done?: boolean; error?: string; field?: string; limit?: boolean };

async function send(kind: InquiryKind, form: FormData): Promise<InquiryState> {
  const { inquiryFormNow, submitInquiry } = await import("@/lib/inquiries");
  const words = await inquiryFormNow(kind);
  if (!words) return { error: "This form is not available. Please call us." };
  const h = await headers();
  const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || null;
  const g = (k: string) => String(form.get(k) ?? "");
  const r = await submitInquiry(
    kind,
    {
      name: g("name"),
      phone: g("phone"),
      email: g("email"),
      eventDate: g("eventDate"),
      town: g("town"),
      address: g("address"),
      interest: g("interest"),
      message: g("message"),
      callbackTime: g("callbackTime"),
      orgName: g("orgName"),
      attendance: g("attendance"),
      location: g("location"),
      poRequired: form.get("poRequired") === "on",
      orderTexts: form.get("orderTexts") === "on",
      promoTexts: form.get("promoTexts") === "on",
      trap: g("website"),
    },
    {
      ip,
      userAgent: h.get("user-agent"),
      // new plan (switch siteUtmOn, Off): the UTM codes of the page the form was sent from are kept with the page
      page: (await import("@/lib/lead-insights")).pageWithUtm(kind === "organization" ? "/contact/organizations" : "/contact", h.get("referer"), (await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>),
    },
    words,
  );
  if (r.ok) return { done: true };
  if ("trap" in r) return { done: true }; // a bot: shown the same thank-you, nothing saved
  if ("limit" in r) return { limit: true };
  return { error: r.error, field: r.field };
}

// long list A (Dec 3, 2026): a failure while saving shows the Owner's form failure line (WB-46; today = the error page)
const guarded = async (kind: InquiryKind, form: FormData): Promise<InquiryState> => {
  const { withDownLine } = await import("@/lib/form-down-line");
  return withDownLine(() => send(kind, form), (line) => ({ error: line }));
};
export async function sendContactInquiry(_prev: InquiryState, form: FormData): Promise<InquiryState> {
  return guarded("contact", form);
}
export async function sendOrgInquiry(_prev: InquiryState, form: FormData): Promise<InquiryState> {
  return guarded("organization", form);
}
