import { ORDER_STATUSES, UNIT_STATUSES } from "@/lib/db/schema";

/**
 * Item 44 (new plan, Abraham, Dec 2, 2026): order statuses, delivery stages, unit statuses and unit conditions as
 * lists the Owner can reorder, turn off and add to (Settings > Statuses). Built-in names are renamed in Settings >
 * Wording as before; conditions and added entries are named here. An added entry is kept with "Needs Claude to
 * Connect" until code uses it. Locked (rule R7): statuses the system sets from payments and deliveries, the stages that
 * finish a stop, "Report a problem", and "Available" stay on, and the page says why. With nothing changed everything
 * is as today (R5).
 */
export type StatusGroup = "order" | "stage" | "unit" | "condition";
export const STATUS_LISTS_CONNECTED = false; // added entries are kept until Claude connects them

export const STATUS_GROUPS: Record<StatusGroup, { title: string; keys: readonly string[]; locked: Record<string, string>; wordPrefix?: string }> = {
  order: {
    title: "Order Statuses",
    keys: ORDER_STATUSES,
    locked: Object.fromEntries(ORDER_STATUSES.map((k) => [k, "Set by the system from payments and deliveries, so it stays on."])),
    wordPrefix: "status.",
  },
  stage: {
    title: "Delivery Stages",
    keys: ["booked", "out_for_delivery", "delivered", "out_for_pickup", "picked_up", "problem"],
    locked: {
      booked: "Every stop starts here.",
      delivered: "Finishes the delivery and the order.",
      picked_up: "Finishes the pickup and the order.",
      problem: "Drivers must always be able to tell the office about a problem.",
    },
    wordPrefix: "stage.",
  },
  unit: {
    title: "Unit Statuses",
    keys: UNIT_STATUSES,
    locked: { available: "A unit must be able to be booked." },
    wordPrefix: "unitstatus.",
  },
  condition: { title: "Unit Conditions", keys: ["good", "fair", "poor"], locked: {} },
};

export const CONDITION_NAMES: Record<string, string> = { good: "Good", fair: "Fair", poor: "Poor" };

export type StatusEntry = { id: string; name?: string; on: boolean; locked?: string; extra?: boolean };
type Saved = { order?: string[]; off?: string[]; extra?: { id: string; name: string }[]; names?: Record<string, string> };

const clean = (s: unknown, max = 40) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function parseStatusLists(raw: unknown): Partial<Record<StatusGroup, Saved>> {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : {};
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Partial<Record<StatusGroup, Saved>> = {};
  for (const g of Object.keys(STATUS_GROUPS) as StatusGroup[]) {
    const s = (v as Record<string, unknown>)[g];
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>;
    out[g] = {
      order: Array.isArray(o.order) ? o.order.map(String) : undefined,
      off: Array.isArray(o.off) ? o.off.map(String) : undefined,
      extra: Array.isArray(o.extra)
        ? (o.extra as unknown[]).map((e) => ({ id: clean((e as Record<string, unknown>)?.id, 40), name: clean((e as Record<string, unknown>)?.name) })).filter((e) => /^x_[a-z0-9_]{1,36}$/.test(e.id) && e.name)
        : undefined,
      names: o.names && typeof o.names === "object" ? Object.fromEntries(Object.entries(o.names as Record<string, unknown>).map(([k, n]) => [k, clean(n)]).filter(([, n]) => n)) : undefined,
    };
  }
  return out;
}

/** The group's list in the Owner's order: built-in entries first in their saved place, then added ones. */
export function statusList(group: StatusGroup, st: Record<string, unknown> | null | undefined): StatusEntry[] {
  const def = STATUS_GROUPS[group];
  const saved = parseStatusLists(st?.statusLists)[group] ?? {};
  const extras = saved.extra ?? [];
  const all = [...def.keys, ...extras.map((e) => e.id)];
  const order = [...(saved.order ?? []).filter((k) => all.includes(k)), ...all.filter((k) => !(saved.order ?? []).includes(k))];
  const off = new Set(saved.off ?? []);
  const uniq = [...new Set(order)];
  return uniq.map((id) => {
    const extra = extras.find((e) => e.id === id);
    const locked = def.locked[id];
    const name = extra?.name ?? saved.names?.[id] ?? (group === "condition" ? CONDITION_NAMES[id] : undefined);
    return { id, name, on: locked ? true : !off.has(id), ...(locked ? { locked } : {}), ...(extra ? { extra: true } : {}) };
  });
}

/** The built-in entries that are on, in the Owner's order (what dropdowns and buttons show). */
export function shownStatuses(group: StatusGroup, st: Record<string, unknown> | null | undefined): string[] {
  return statusList(group, st).filter((e) => e.on && !e.extra).map((e) => e.id);
}

export function statusOn(group: StatusGroup, id: string, st: Record<string, unknown> | null | undefined): boolean {
  return shownStatuses(group, st).includes(id);
}

/** Check and tidy a list from the Statuses page; returns the stored form or an error. */
export function statusListToSave(group: StatusGroup, list: StatusEntry[]): { ok: true; saved: Saved } | { ok: false; message: string } {
  const def = STATUS_GROUPS[group];
  const ids = new Set<string>();
  const order: string[] = [];
  const off: string[] = [];
  const extra: { id: string; name: string }[] = [];
  const names: Record<string, string> = {};
  for (const e of list) {
    const id = String(e.id ?? "");
    if (ids.has(id)) continue;
    const builtin = def.keys.includes(id);
    if (!builtin && !/^x_[a-z0-9_]{1,36}$/.test(id)) continue;
    ids.add(id);
    order.push(id);
    const name = clean(e.name);
    if (!builtin) {
      if (!name) return { ok: false, message: `${def.title}: every added entry needs a name.` };
      extra.push({ id, name });
    } else if (group === "condition" && name && name !== CONDITION_NAMES[id]) names[id] = name;
    if (!e.on && !def.locked[id]) off.push(id);
  }
  for (const k of def.keys) if (!ids.has(k)) order.push(k); // built-in entries can be turned off, never removed
  if (group === "condition" && def.keys.every((k) => off.includes(k))) return { ok: false, message: "Keep at least one unit condition on." };
  const saved: Saved = {};
  if (order.join() !== [...def.keys, ...extra.map((e) => e.id)].join()) saved.order = order;
  if (off.length) saved.off = off;
  if (extra.length) saved.extra = extra;
  if (Object.keys(names).length) saved.names = names;
  return { ok: true, saved };
}

export const newStatusId = (name: string, taken: string[]) => {
  const base = `x_${clean(name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "entry"}`;
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}_${i}`;
  return id;
};
