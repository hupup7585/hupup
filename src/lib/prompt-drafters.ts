import { redirect } from "next/navigation";
import type { Role } from "@/lib/db/schema";

/**
 * M1 alternative (Owner options, Dec 3, 2026). The decision stays: only the Owner drafts and approves Hotline prompt
 * wording. The Owner switch "officeDraftPrompts" (off by default) lets a Secretary open Hotline prompts and save a
 * draft only; approving, discarding, restoring and recordings stay with the Owner (their actions keep requireOwner).
 */
export const PROMPTS_PATH = "/admin/phone/prompts";

/** Is this the Hotline prompts page itself (not the slots list or anything under it)? */
export const isPromptDraftPath = (path: string | null) => ((path ?? "").split("?")[0].replace(/\/+$/, "") || "/") === PROMPTS_PATH;

/** May this role save prompt drafts through the switch? (The Owner always may, without it.) */
export function secretaryMayDraft(role: Role, switchOn: boolean): boolean {
  return role === "secretary" && switchOn;
}

export async function secretaryDraftsOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  return (await getSettings()).officeDraftPrompts === true;
}

/**
 * Who opens Hotline prompts and how: the Owner (and anyone the Owner ticked for the page) gets every button; a Secretary
 * let in only by the switch gets drafts only. Anyone else goes through requireOwner (sent to their own first screen).
 */
export async function promptsAccess(): Promise<{ s: { userId: number | null; role: Role }; draftOnly: boolean }> {
  const { currentStaff, requireOwner } = await import("@/lib/auth");
  const s = await currentStaff();
  if (!s) redirect("/admin/login");
  if (s.role === "owner") return { s, draftOnly: false };
  if (secretaryMayDraft(s.role, await secretaryDraftsOn())) {
    const { pathAllowed } = await import("@/lib/staff-perms");
    const ticked = (await pathAllowed(s, PROMPTS_PATH, true)) === true;
    return { s, draftOnly: !ticked };
  }
  return { s: await requireOwner("/admin/phone/prompts"), draftOnly: false };
}
