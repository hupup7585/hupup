import { isMoneyKey, type Layers } from "@/lib/option-layers";

/**
 * Move of the website option rules onto Admin's one option list (main, Dec 3, 2026): the website kept its own rules in
 * the optionLayers setting; Admin's list is optionRules (who may change a setting: settingChangeRoles). This only works
 * out the copy; nothing here saves, and the website's own saved rules are never deleted by it.
 *
 * Differences it takes care of:
 * - order: on the website list the first matching rule wins; on Admin's list the lower one wins, so the order is reversed;
 * - a daily time window (start and end time) goes into the rule's hours (a window with only a start or an end is copied Off);
 * - a rule with customer words: Admin's list takes none (it refuses them), so it is not copied and is listed instead;
 * - who may change it: Owner only (or nothing saved) = nothing on Admin's list; money settings stay the Owner's alone.
 * Each copied rule gets an id from the setting and its place, so copying twice never makes two of the same rule.
 */
export type AdminChannel = "website" | "phone" | "text" | "admin";
export type CopiedRule = {
  id: string;
  key: string;
  value: boolean | string;
  on: boolean;
  channels?: AdminChannel[];
  categoryIds?: number[];
  productIds?: number[];
  customerIds?: number[];
  orderIds?: number[];
  from?: string;
  to?: string;
  weekdays?: number[];
  hours?: { from: string; to: string };
  shabbos: "any" | "only" | "never";
  note?: string;
};
export type CopyResult = { rules: CopiedRule[]; changeRoles: Record<string, string[]>; keptOff: string[]; notCopied: string[] };

const list = (v?: number[]) => (v && v.length ? [...v] : undefined);

export function layersToAdminRules(layers: Layers, isWords: (key: string) => boolean, typeOf: (key: string) => string | undefined, eligible: (key: string) => boolean = () => true): CopyResult {
  const rules: CopiedRule[] = [];
  const changeRoles: Record<string, string[]> = {};
  const keptOff: string[] = [];
  const notCopied: string[] = [];
  for (const [key, layer] of Object.entries(layers)) {
    // Admin's list never takes rules for customer words (they keep their own approval steps): listed for the Owner instead
    const own = eligible(key) ? (layer.rules ?? []) : [];
    if (!eligible(key)) (layer.rules ?? []).forEach((_, i) => notCopied.push(`${key} #${i + 1}`));
    own.forEach((r, i) => {
      const w = r.when ?? {};
      const why: string[] = [];
      const hours = w.start && w.end && w.start !== w.end ? { from: w.start, to: w.end } : undefined;
      if ((w.start || w.end) && !hours) why.push(`time of day ${w.start ?? ""} to ${w.end ?? ""} needs both a start and an end`);
      if (isWords(key)) why.push("customer words are never changed by a rule");
      const value: boolean | string = typeOf(key) === "bool" ? r.value === true || r.value === "on" || r.value === "true" : String(r.value ?? "");
      const from = why.length ? `copied from the website rules, kept Off: ${why.join("; ")}` : "copied from the website rules";
      const note = r.note ? `${r.note} (${from})` : from;
      if (why.length) keptOff.push(`${key} #${i + 1}`);
      rules.push({
        id: `web-${key}-${i + 1}`,
        key,
        value,
        on: why.length === 0,
        channels: w.channels && w.channels.length ? [...w.channels] : undefined,
        categoryIds: list(w.categories),
        productIds: list(w.items),
        customerIds: list(w.customers),
        orderIds: list(w.orders),
        from: w.from,
        to: w.to,
        weekdays: list(w.days),
        hours,
        shabbos: w.shabbos ?? "any",
        note: note.slice(0, 200),
      });
    });
    const who = (layer.editRoles ?? []).filter((x) => x !== "owner");
    if (who.length && !isMoneyKey(key) && !isWords(key)) changeRoles[key] = who;
  }
  // the website list: first match wins; Admin's list: the lower one wins. Per setting, reverse the order.
  const byKey = new Map<string, CopiedRule[]>();
  for (const r of rules) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
  return { rules: [...byKey.values()].flatMap((rs) => rs.reverse()), changeRoles, keptOff, notCopied };
}

/** The website rules not yet on Admin's list (by the copy's id), so the website layer keeps applying only those. */
export function uncopiedLayers(layers: Layers, adminIds: Set<string>): Layers {
  const out: Layers = {};
  for (const [key, layer] of Object.entries(layers)) {
    const rules = (layer.rules ?? []).filter((_, i) => !adminIds.has(`web-${key}-${i + 1}`));
    if (rules.length) out[key] = { ...layer, rules };
  }
  return out;
}

/** Adds the copies to Admin's saved list, leaving every rule already there as it is (same id = already copied). */
export function mergeCopied(existing: { id: string }[], copied: CopiedRule[]): unknown[] {
  const have = new Set(existing.map((r) => r.id));
  return [...existing, ...copied.filter((r) => !have.has(r.id))];
}
