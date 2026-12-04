"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

/** Ideas list Website #7 (siteQuoteFormOn, Off): a price request, saved as a website inquiry (a lead only). */
export async function sendQuoteRequest(fd: FormData) {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const W = await import("@/lib/web-ideas-3");
  if (!W.quoteWords(s)) redirect("/");
  const g = (k: string) => String(fd.get(k) ?? "");
  const items = fd.getAll("i").map(String).filter((x) => /^[\w-]{1,80}$/.test(x));
  const { landingItems } = await import("@/lib/seo-landing");
  const names = (await landingItems()).filter((i) => items.includes(i.slug)).map((i) => i.name);
  const h = await headers();
  const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || null;
  // #11 referral code and #12 loyalty discount: lines for staff only (switches Off: none)
  const notes = await (await import("@/lib/web-ideas-4")).requestNotes(s, { referral: g("referral"), coupon: g("coupon"), phone: g("phone") }).catch(() => [] as string[]);
  const { submitInquiry } = await import("@/lib/inquiries");
  const r = await submitInquiry(
    "contact",
    { name: g("name"), phone: g("phone"), email: g("email"), eventDate: g("eventDate"), town: g("town"), interest: names.join(", ").slice(0, 200) || "Quote request", message: W.quoteMessage(names, g("guests"), g("budget"), [g("message"), ...(notes.length ? ["", "For staff:", ...notes] : [])].join("\n")), trap: g("website") },
    { ip, userAgent: h.get("user-agent"), page: "/quote" },
  );
  const back = new URLSearchParams(items.map((x) => ["i", x]));
  if (r.ok || "trap" in r) redirect("/quote?done=1");
  back.set("m", "limit" in r ? "limit" : "error" in r ? r.error : "error");
  redirect(`/quote?${back.toString()}`);
}
