"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { ConfigError, discardDraft, publishDraft, resetToOriginal, saveDraft, undoLast } from "@/lib/config-versions";
import type { OkCode } from "./messages";
import { msgQuery } from "@/lib/url-message";

/** The link mark that jumps to one setting's box on the page */
const ANCHOR = "\u0023";

/** All settings (Admin handoff Phase 2): Owner only; every action logged. Saved or Not saved, with the reason. */
async function run(key: string, fn: (userId: number | null) => Promise<unknown>, done: OkCode, typed?: { value: string; reason: string }) {
  const owner = await requireOwner("/admin/config");
  let msg = "";
  let ok = true;
  try {
    await fn(owner.userId);
  } catch (e) {
    if (!(e instanceof ConfigError)) console.error("config action failed", e);
    ok = false;
    msg = e instanceof ConfigError ? `Not saved: ${e.message}` : "Not saved: something went wrong. The live value did not change. Please try again.";
  }
  // A published setting can change the website and every Admin page (Hark's review M11)
  revalidatePath("/", "layout");
  revalidatePath("/admin", "layout");
  // Success is a message code, never free text in the address (Hark's review L11)
  // Hark's review L2: back to the same setting (not the top of the page), and a rejected value stays typed in the box
  const keep = !ok && typed ? `&v=${encodeURIComponent(typed.value.slice(0, 1000))}&r=${encodeURIComponent(typed.reason.slice(0, 300))}` : "";
  const at = `${ANCHOR}${encodeURIComponent(key)}`; // the setting's own place on the page
  redirect(ok ? `/admin/config?ok=${done}&k=${encodeURIComponent(key)}${at}` : `/admin/config?${msgQuery(msg, "err")}&k=${encodeURIComponent(key)}${keep}${at}`);
}

export async function saveDraftAction(f: FormData) {
  const key = String(f.get("key") ?? "");
  const raw = f.get("type") === "bool" ? (f.get("value") === "on" ? "on" : "off") : String(f.get("value") ?? "");
  await run(key, (u) => saveDraft(key, raw, u, String(f.get("reason") ?? "")), "draft", { value: raw, reason: String(f.get("reason") ?? "") });
}
export async function publishAction(f: FormData) {
  const key = String(f.get("key") ?? "");
  const version = Number(f.get("version"));
  await run(key, async (u) => {
    // deep check A-01 (Dec 3, 2026): approving the words of a setting needs the Approve Wording tick
    if (f.get("approveWords") === "on") {
      const no = await (await import("@/lib/staff-perms")).actionRefusal(await requireOwner("/admin/config"), "action:approveWording");
      if (no) throw new ConfigError(no);
    }
    return publishDraft(key, version, u, { approveWords: f.get("approveWords") === "on", confirmPhrase: String(f.get("confirmPhrase") ?? "") });
  }, "published");
}
export async function discardAction(f: FormData) {
  const key = String(f.get("key") ?? "");
  const version = Number(f.get("version"));
  await run(key, (u) => discardDraft(key, version, u), "discarded");
}
export async function undoAction(f: FormData) {
  const key = String(f.get("key") ?? "");
  await run(key, (u) => undoLast(key, u), "undo");
}
export async function resetAction(f: FormData) {
  const key = String(f.get("key") ?? "");
  await run(key, (u) => resetToOriginal(key, u), "reset");
}
