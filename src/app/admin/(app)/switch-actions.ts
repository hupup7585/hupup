"use server";

import { requireOwner } from "@/lib/auth";
import { confirmMode, requestSwitchCode, type ConfirmMode, type SensitiveSwitch } from "@/lib/switch-guard";

/** Owner only: send a fresh code for turning on one sensitive switch (Hark's review item 9). */
export async function requestSwitchCodeAction(sw: SensitiveSwitch) {
  const o = await requireOwner("Owner only");
  return requestSwitchCode(o.userId ?? null, sw);
}

/** Decided item A10: which boxes the safety check shows for this switch (both, the code only, or the words only). */
export async function switchConfirmModeAction(sw: SensitiveSwitch): Promise<ConfirmMode> {
  await requireOwner("Owner only");
  return confirmMode((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>, sw);
}
