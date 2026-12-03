"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { ConfigError, publishDraft, resetToOriginal } from "@/lib/config-versions";
import { publishNow, undoNow } from "@/lib/setting-publish";
import { msgQuery } from "@/lib/url-message";
import { EMAIL_LOOK_KEY, LOOK_COLORS, parseEmailLook } from "@/lib/email-look";

/** General Settings > Email look (new plan item 38). Owner only; every change is in the settings history (R6). */
const ANCHOR = String.fromCharCode(35);

async function run(change: (userId: number | null) => Promise<void>, ok: string, anchorId = "email-look") {
  const owner = await requireOwner("/admin/settings");
  let msg = ok;
  let good = true;
  try {
    await change(owner.userId);
  } catch (e) {
    good = false;
    msg = e instanceof ConfigError ? `Not saved: ${e.message}` : "Not saved: something went wrong. Nothing changed.";
    if (!(e instanceof ConfigError)) console.error("email look action failed", e);
  }
  revalidatePath("/admin", "layout");
  redirect(`/admin/settings?${msgQuery(msg, good ? "ok" : "err")}${ANCHOR}${anchorId}`);
}

export async function saveEmailLookAction(f: FormData) {
  const v: Record<string, unknown> = { logoOn: f.get("logoOn") === "on", logoWidth: Number(f.get("logoWidth")), fontSize: Number(f.get("fontSize")) };
  for (const c of LOOK_COLORS) v[c.key] = String(f.get(c.key) ?? "");
  await run(async (u) => {
    const r = parseEmailLook(JSON.stringify(v));
    if (!r.ok) throw new ConfigError(r.error);
    await publishNow(EMAIL_LOOK_KEY, JSON.stringify(r.value), u, "Email look changed");
  }, "Saved. The next email goes out with this look.");
}

export async function undoEmailLookAction() {
  await run((u) => undoNow(EMAIL_LOOK_KEY, u), "The email look from before the last change is back.");
}

export async function resetEmailLookAction() {
  await run(async (u) => {
    const d = await resetToOriginal(EMAIL_LOOK_KEY, u);
    await publishDraft(EMAIL_LOOK_KEY, d.id, u, { approveWords: true });
  }, "Emails look as they did originally.");
}

/** New plan item 58: the Owner switch for setting a price on an order by hand (off by default). */
export async function saveHandPriceOnAction(f: FormData) {
  const on = f.get("handPriceOn") === "on";
  await run(async (u) => {
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("handPriceOn", on, u, on ? "Price by hand switched on" : "Price by hand switched off");
  }, on ? "Price by hand is on: the box shows on each order's page (Owner only)." : "Price by hand is off.", "hand-price");
}
