import { CHANNELS, SCOPABLE, checkScopes, mayChange, parseScopes, type Channel, type Scope } from "@/lib/setting-scope";
import type { Role } from "@/lib/db/schema";

/** Read the "Where, When and Who" form (All Settings) and save it (Owner only; logged in the settings history). */
export async function saveScopes(userId: number | null, f: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  const next: Record<string, Scope> = {};
  for (const x of SCOPABLE) {
    const sc: Scope = {};
    const from = String(f.get(`sc_${x.key}_from`) ?? "").trim();
    const to = String(f.get(`sc_${x.key}_to`) ?? "").trim();
    if (from) sc.from = from;
    if (to) sc.to = to;
    const ch = CHANNELS.filter((c) => x.channels.includes(c.id) && f.get(`sc_${x.key}_ch_${c.id}`) === "on").map((c) => c.id as Channel);
    // all of a switch's channels ticked (or none) = everywhere, as today
    if (ch.length && ch.length < x.channels.length) sc.channels = ch;
    if (f.get(`sc_${x.key}_rest`) === "on") sc.notOnRest = true;
    const roles = (["secretary", "delivery"] as Role[]).filter((r) => f.get(`sc_${x.key}_role_${r}`) === "on");
    if (roles.length) sc.roles = roles;
    if (Object.keys(sc).length) next[x.key] = sc;
  }
  const raw = Object.keys(next).length ? JSON.stringify(next) : "";
  const err = checkScopes(raw);
  if (err) return { ok: false, error: err };
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("settingScopes", raw, userId, "All Settings: where, when and who");
  return { ok: true };
}

/** A staff member changes one switch the Owner opened to their role (Owner always may). Logged with their name. */
export async function saveScopedSwitch(staff: { userId: number | null; role: Role }, key: string, value: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  if (!SCOPABLE.some((x) => x.key === key)) return { ok: false, error: "That switch cannot be changed here." };
  if (!mayChange(s, key, staff.role)) return { ok: false, error: "Only the Owner can change this switch." };
  const { configDef, validateConfig } = await import("@/lib/config-registry");
  const d = configDef(key);
  if (!d || d.wording) return { ok: false, error: "Words are changed and approved by the Owner on All Settings." };
  const v = d.type === "bool" ? (value === "on" || value === "true" ? "true" : "false") : value;
  if (d.type !== "bool" && !validateConfig(d, v).ok) return { ok: false, error: "That value is not allowed." };
  const { publishNow } = await import("@/lib/setting-publish");
  await publishNow(key, v, staff.userId, `Changed by ${staff.role} on My Switches`);
  return { ok: true };
}

export { parseScopes };
