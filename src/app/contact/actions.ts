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
  // New plan (switch siteInquiryExtraOn, Off): the longer form's answers, added to the message for staff
  let message = g("message");
  if (kind === "contact") {
    const { inquiryExtra, extraDetails } = await import("@/lib/inquiry-extra");
    const xw = inquiryExtra((await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>);
    if (xw && !g("website").trim()) {
      const x = extraDetails((k) => (form.get(k) === null ? null : String(form.get(k))), xw);
      if (!x.ok) return { error: x.error, field: x.field };
      // the message box and the extra answers share the inquiry's 2,000 characters: say how much room is left
      const room = Math.max(0, 2000 - x.text.length - 2);
      if (message.trim().length > room) return { error: `Please keep this to ${room} characters.`, field: "message" };
      message = message.trim() ? `${message.trim()}\n\n${x.text}` : x.text;
    }
  }
  // New plan (switch siteInquiryPhotosOn, Off): the photos are checked now and kept only once the inquiry is saved
  let photos: { data: Uint8Array; type: "jpg" | "png" | "webp" }[] = [];
  if (kind === "contact" && !g("website").trim()) {
    const ip = await import("@/lib/inquiry-photos");
    const { r2Ready } = await import("@/lib/r2");
    const pw = ip.inquiryPhotos((await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>, process.env, r2Ready());
    const files = pw ? form.getAll("xPhotos").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && f.size > 0) : [];
    if (pw && files.length) {
      const data = files.length <= ip.MAX_PHOTOS ? await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer()))) : [];
      const c = ip.checkPhotos(files.map((f, i) => ({ size: f.size, head: data[i]?.subarray(0, 16) ?? new Uint8Array() })), pw);
      if (!c.ok) return { error: c.error, field: "xPhotos" };
      photos = data.map((d, i) => ({ data: d, type: c.types[i] }));
    }
  }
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
      message,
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
  if (r.ok) {
    if (photos.length) await (await import("@/lib/inquiry-photos-save")).saveInquiryPhotos(r.id, photos);
    // coverage A493 (switch siteLeadPagesOn, Off): how many pages the visitor saw, in the staff notes only
    await (await import("@/lib/lead-pages-save")).saveLeadPages(r.id, form.get("xPagesSeen"));
    return { done: true };
  }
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
