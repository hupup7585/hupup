"use server";

import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { addShortLink, campaignLinksOn, setShortLinkOff, utmUrl, LINK_ERRORS } from "@/lib/campaign-links";

const back = (q: Record<string, string>) => `/admin/campaigns/links?${new URLSearchParams(q).toString()}`;

/** A539: save a short link for the built campaign link (Owner only; switch campaignLinksOn). */
export async function saveShortLinkAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns/links");
  const input = { path: String(form.get("path") ?? ""), source: String(form.get("source") ?? ""), medium: String(form.get("medium") ?? ""), campaign: String(form.get("campaign") ?? ""), content: String(form.get("content") ?? "") };
  const keep = { path: input.path, source: input.source, medium: input.medium, campaign: input.campaign, content: input.content };
  if (s.role !== "owner" || !(await campaignLinksOn())) redirect(back({ err: "off" }));
  const built = utmUrl(input);
  if ("error" in built) redirect(back({ ...keep, err: built.error }));
  const r = await addShortLink(String(form.get("code") ?? ""), built.url, { userId: s.userId, name: s.name });
  if (!r.ok) redirect(back({ ...keep, err: r.error in LINK_ERRORS ? r.error : "code" }));
  redirect(back({ ...keep, ok: "1" }));
}

/** Turn one short link off or on again (kept in the list). */
export async function shortLinkOffAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns/links");
  if (s.role === "owner" && (await campaignLinksOn())) await setShortLinkOff(String(form.get("code") ?? ""), form.get("off") === "1", { userId: s.userId, name: s.name });
  redirect("/admin/campaigns/links");
}
