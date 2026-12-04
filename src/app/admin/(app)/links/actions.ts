"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { config } from "@/lib/config";
import { msgQuery } from "@/lib/url-message";

/** New plan A513 / A539 (shortLinksOn, trackingLinksOn, Off): the Owner's Links page. Each action checks its switch. */
const go = (m: string): never => redirect(`/admin/links?${msgQuery(m, "lk")}`);

async function run(fn: (L: typeof import("@/lib/links"), st: Record<string, unknown>, who: { userId: number | null; role: string }) => Promise<string>, sw: "shortLinksOn" | "trackingLinksOn") {
  const s = await requireOwner("/admin/links");
  const L = await import("@/lib/links");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!L[sw](st)) go("This is turned off in Settings.");
  let m: string;
  try {
    m = await fn(L, st, { userId: s.userId ?? null, role: s.role });
  } catch (e) {
    if (!(e instanceof L.LinkError)) throw e;
    m = `Not saved: ${e.message}`;
  }
  revalidatePath("/admin/links");
  go(m);
}

/** A513: a new short link. record: makeShortLink writes staff_entries "msg_short_link" and auditLog "links.short_made". */
export async function makeShortLinkAction(fd: FormData) {
  await run(async (L, st, who) => {
    const r = await L.makeShortLink(String(fd.get("target") ?? ""), String(fd.get("label") ?? ""), st, config.siteUrl(), who);
    return `Short link made: ${config.siteUrl()}/l/${r.code}`;
  }, "shortLinksOn");
}

/** A539: a new tracking link. record: makeTrackingLink writes staff_entries "mkt_tracking_link" and auditLog "links.tracking_made". */
export async function makeTrackingLinkAction(fd: FormData) {
  await run(async (L, st, who) => {
    const r = await L.makeTrackingLink({ page: String(fd.get("page") ?? ""), source: String(fd.get("source") ?? ""), medium: String(fd.get("medium") ?? ""), campaign: String(fd.get("campaign") ?? ""), content: String(fd.get("content") ?? ""), short: fd.get("short") === "1" }, st, config.siteUrl(), who);
    return `Tracking link made${r.short ? " with a short link" : ""}.`;
  }, "trackingLinksOn");
}
