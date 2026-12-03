/**
 * O40 (Phase 1; Complete Rental System p17 "an emergency stop for all outbound messages"): one switch,
 * "emergencyPauseSends" (off = today), that stops every text and email at once (a wrong campaign, a broken job, a
 * leak). Sign-in and switch codes still go, so staff can always sign in and turn it off again. Each stop is logged.
 */
const ALWAYS = new Set(["login_code", "switch_code"]);
export const PAUSED_NOTE = "Not sent: all texts and emails are paused (All Settings, emergency pause).";

export async function sendsPaused(what: { event?: string | null; kind?: string }): Promise<boolean> {
  if (ALWAYS.has(String(what.event)) || what.kind === "code") return false;
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings().catch(() => null)) as Record<string, unknown> | null;
  return s?.emergencyPauseSends === true || s?.emergencyPauseSends === "true";
}
