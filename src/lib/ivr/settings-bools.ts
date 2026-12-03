import { SETTING_DEFAULTS, type Settings } from "@/lib/settings";

/**
 * Phone Line audit (Admin's audit, Dec 3, 2026): an on/off switch stored as text ("false", "0") counted as On wherever
 * the phone read it by truthiness (call recording, hold music and others). Every switch the phone reads goes through
 * here: "false", "0", "off", "no" and blank are Off; "true", "1", "on", "yes" are On; anything else is its default.
 */
const OFF = new Set(["false", "0", "off", "no", ""]);
const ON = new Set(["true", "1", "on", "yes"]);
export function switchValue(v: unknown, fallback: boolean): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") {
    const t = v.trim().toLowerCase();
    if (OFF.has(t)) return false;
    if (ON.has(t)) return true;
  }
  return fallback;
}
export function withSafeSwitches(s: Settings): Settings {
  const out = { ...s } as Record<string, unknown>;
  for (const [k, def] of Object.entries(SETTING_DEFAULTS)) if (typeof def === "boolean") out[k] = switchValue(out[k], def);
  return out as Settings;
}
