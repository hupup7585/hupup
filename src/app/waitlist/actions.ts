"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

/** Ideas list Website #13 (siteWaitlistOn, Off): join the waitlist for a booked day. Nothing is held or booked. */
export async function joinWaitlistAction(fd: FormData) {
  const X = await import("@/lib/web-ideas-4");
  const g = (k: string) => String(fd.get(k) ?? "");
  const p = Number(g("p"));
  const back = (m: string) => `/waitlist?p=${Number.isInteger(p) && p > 0 ? p : ""}&d=${encodeURIComponent(g("date").slice(0, 10))}&m=${m}`;
  if (g("website").trim()) redirect("/waitlist?done=1"); // a robot
  const h = await headers();
  const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || null;
  if (!X.waitlistAllowed(ip)) redirect(back("limit"));
  let to = "/waitlist?done=1";
  try {
    await X.joinWaitlist({ productId: p, date: g("date"), name: g("name"), phone: g("phone"), email: g("email"), consent: g("consent") === "yes" });
  } catch (e) {
    if (!(e instanceof X.WaitlistError)) throw e;
    to = e.message === "off" ? "/" : back(e.message === "free" ? "free" : "error");
  }
  redirect(to);
}
