import { CODE_SWITCHES, CODE_SWITCHES_KEY, parseOverrides, turnsOnSensitive } from "@/lib/code-switches";

/**
 * O-20: save the Features page form. Each switch: "today" (the code's value), "on", "off", or a mode. Turning ON a
 * sensitive one needs the Owner's code and typed words (TURN ON THIS SWITCH); turning off never does.
 */
export async function saveCodeSwitches(userId: number | null, form: { get(k: string): unknown }): Promise<{ ok: true; changed: string[] } | { ok: false; error: string }> {
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const before = parseOverrides(st[CODE_SWITCHES_KEY]);
  const next: Record<string, boolean | string> = {};
  const changed: string[] = [];
  let needsCode = false;
  for (const d of CODE_SWITCHES) {
    const raw = String(form.get(`cs_${d.id}`) ?? "today");
    let v: boolean | string | null = null;
    if (raw !== "today") {
      if (d.modes) {
        if (!d.modes.includes(raw)) return { ok: false, error: `${d.label}: choose one of the listed choices.` };
        v = raw;
      } else if (raw === "on" || raw === "off") v = raw === "on";
      else return { ok: false, error: `${d.label}: choose today's value, on or off.` };
    }
    if (v !== null) next[d.id] = v;
    const nowVal = Object.hasOwn(before, d.id) ? before[d.id] : d.today;
    const nextVal = v ?? d.today;
    if (nextVal !== nowVal || Object.hasOwn(before, d.id) !== (v !== null)) changed.push(d.id);
    if (turnsOnSensitive(d.id, nextVal, nowVal)) needsCode = true;
  }
  if (needsCode) {
    const { sensitiveRefusal } = await import("@/lib/switch-guard");
    const refusal = await sensitiveRefusal(userId, "codeSwitchOn", true, form);
    if (refusal) return { ok: false, error: refusal };
  }
  if (!changed.length) return { ok: true, changed };
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting(CODE_SWITCHES_KEY, Object.keys(next).length ? JSON.stringify(next) : "", userId, `Features page: ${changed.join(", ")}`);
  return { ok: true, changed };
}

/** For the page: each switch with its value now and whether the Owner has set it. */
export function codeSwitchRows(st: Record<string, unknown>) {
  const set = parseOverrides(st[CODE_SWITCHES_KEY]);
  return CODE_SWITCHES.map((d) => ({ ...d, chosen: Object.hasOwn(set, d.id) ? (typeof set[d.id] === "boolean" ? (set[d.id] ? "on" : "off") : String(set[d.id])) : "today", now: Object.hasOwn(set, d.id) ? set[d.id] : d.today }));
}
