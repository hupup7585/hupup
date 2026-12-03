/** WF-16: the accessoryNeeds setting, read and checked (no database; safe for the settings list). See accessory-stock.ts. */
export type AccessoryNeed = { accessoryProductId: number; qtyPerUnit: number };
export type AccessoryNeeds = Map<number, AccessoryNeed[]>;

const posInt = (v: unknown) => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;
};

/** Read the accessoryNeeds setting (a JSON string or an object). Bad entries are left out; never throws. */
export function parseAccessoryNeeds(raw: unknown): AccessoryNeeds {
  const out: AccessoryNeeds = new Map();
  let obj: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return out;
    try {
      obj = JSON.parse(raw);
    } catch {
      return out;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  for (const [k, list] of Object.entries(obj as Record<string, unknown>)) {
    const item = posInt(k);
    if (!item || !Array.isArray(list)) continue;
    const needs = new Map<number, number>();
    for (const e of list) {
      if (!e || typeof e !== "object") continue;
      const acc = posInt((e as Record<string, unknown>).accessoryProductId);
      const per = posInt((e as Record<string, unknown>).qtyPerUnit ?? 1);
      if (!acc || !per || acc === item) continue;
      needs.set(acc, (needs.get(acc) ?? 0) + per);
    }
    if (needs.size) out.set(item, [...needs].map(([accessoryProductId, qtyPerUnit]) => ({ accessoryProductId, qtyPerUnit })));
  }
  return out;
}

/** Admin check for the accessoryNeeds setting: null when fine, else what is wrong. */
export function accessoryNeedsRule(v: string): string | null {
  if (!v.trim()) return null;
  const msg = 'Empty, or a list like {"12": [{"accessoryProductId": 30, "qtyPerUnit": 1}]} (item number: the accessories each unit needs).';
  try {
    const o = JSON.parse(v);
    if (!o || typeof o !== "object" || Array.isArray(o)) return msg;
    for (const [k, list] of Object.entries(o as Record<string, unknown>)) {
      if (!posInt(k) || !Array.isArray(list)) return msg;
      for (const e of list) {
        if (!e || typeof e !== "object") return msg;
        const r = e as Record<string, unknown>;
        if (!posInt(r.accessoryProductId) || (r.qtyPerUnit !== undefined && !posInt(r.qtyPerUnit))) return msg;
        if (Number(r.accessoryProductId) === Number(k)) return "An item cannot be its own accessory.";
      }
    }
    return null;
  } catch {
    return msg;
  }
}

