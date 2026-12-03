import { CONFIG_LOCK_NOT_IN_USE } from "@/lib/config-registry";

/**
 * Settings plan, step 9 (Nov 30, 2026): every place whose words or switches cannot be changed from Settings yet, in
 * plain English, shown in the "Not editable yet" box on the Settings page. Remove a line when its part is built.
 * Call log menu names (Q54) and the staff card switches (Q53) were built on Dec 1-2, 2026, so their lines are gone.
 */
export const NOT_EDITABLE_YET: { area: string; what: string; why?: string }[] = [
  { area: "Website", what: "The lines you dictated exactly (the hero subtitle, the slogan and section copy).", why: "Locked on purpose so nobody changes them by mistake; your question 1 on the settings plan asks if you want them unlocked." },
];

export type NotEditableLine = { area: string; what: string; why?: string };

/**
 * Deep check A-27 (Dec 3, 2026): the box lists everything, not only the lines written by hand: each switch that is
 * saved but waits for Claude to connect it (the Switches list), every setting locked as not in use or retired, the added
 * fees and own offers that wait, and the business numbers that can't be changed yet. A new waiting item shows here by
 * itself.
 */
export async function notEditableList(settings?: Record<string, unknown>): Promise<NotEditableLine[]> {
  const out: NotEditableLine[] = [...NOT_EDITABLE_YET];
  const { featureSwitches } = await import("@/lib/feature-switches");
  for (const f of featureSwitches(settings as never)) {
    if (/Needs Claude/i.test(f.waitsFor) || f.state === "Saved, not used yet") out.push({ area: "Switches", what: `${f.label}.`, why: `Saved in Admin, not used yet. Waits for: ${f.waitsFor}.` });
  }
  const { configDefs } = await import("@/lib/config-registry");
  for (const d of configDefs()) {
    if (d.mode === "locked" && d.locked && (d.locked === CONFIG_LOCK_NOT_IN_USE || /^(Retired|Moved)\b/.test(d.locked))) out.push({ area: "All Settings", what: `${d.label}.`, why: d.locked });
  }
  const { parseFees, FEE_PENDING, feeStatus, isAutoFeesOn } = await import("@/lib/fees-tax");
  // deep check A-22: a fee staff add on an order, or an automatic one while that switch is on, is connected
  for (const fee of parseFees(settings?.addedFees)) if (!feeStatus(fee, isAutoFeesOn(settings as Record<string, unknown>)).connected) out.push({ area: "Fees and Tax", what: `Added fee "${fee.name}".`, why: `${FEE_PENDING}: it is saved but never added to an order yet.` });
  const bn = await import("@/lib/business-numbers");
  if (!bn.HOTLINE_CONNECTED) out.push({ area: "Business Numbers", what: "The hotline number.", why: "Saved in Admin; the phone system still uses the number set up in Twilio (Needs Claude to connect)." });
  if (!bn.CALLBACK_ID_CONNECTED) out.push({ area: "Business Numbers", what: "The call-back caller ID.", why: "Saved in Admin; call-backs still show the number set up in Twilio (Needs Claude to connect)." });
  return out;
}
