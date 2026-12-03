/**
 * Deep check MN-02 (Dec 3, 2026): the Phone screens editor's switches as shown at the top of Phone Screens, each with
 * its current value in words (changed in All Settings).
 */
export type SwitchRow = { key: string; label: string; value: string; note?: string; href: string };

/** The setting on All Settings (searched for and scrolled to). */
const hrefOf = (key: string) => `/admin/config?q=${key}` + "#" + key;

const onOff = (v: unknown, dflt: boolean) => ((v === undefined || v === null ? dflt : v === true || v === "true") ? "On" : "Off");
const SCOPE: Record<string, string> = { new: "New Controls Only (Today)", all: "Every Phone Screens Change", split: "Two Switches" };

export function editorSwitchRows(st: Record<string, unknown>): SwitchRow[] {
  const scope = String(st.phoneScreensEditorScope ?? "new");
  return [
    { key: "phoneScreensEditorOn", href: hrefOf("phoneScreensEditorOn"), label: "Use the Phone Screens Editor", value: onOff(st.phoneScreensEditorOn, false) },
    { key: "phoneScreensEditorScope", href: hrefOf("phoneScreensEditorScope"), label: "What the Switch Covers", value: SCOPE[scope] ?? SCOPE.new },
    { key: "phoneScreensOldChangesOn", href: hrefOf("phoneScreensOldChangesOn"), label: "Changes Made Before December 2", value: onOff(st.phoneScreensOldChangesOn, true), note: scope === "split" ? undefined : "used only with Two Switches" },
  ];
}
