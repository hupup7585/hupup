import { SHORT_STEP } from "@/lib/journey-labels";

/**
 * Phone menu names in the call log (Q54, Abraham, Dec 1, 2026, 10:36 PM ET): every phone menu step has a plain name,
 * and the Owner can rename any of them in Admin > Phone system > Menu Names. The call log keeps each step by its fixed
 * ID (the phone system's step name) and shows the current name when the page is shown, so a rename shows on every past
 * and new call. The names are for Admin only: never spoken to callers, and no recording changes.
 */
export const MENU_NAMES_KEY = "phoneMenuNames";
export const MENU_NAME_MAX = 60;

export type MenuGroup = { id: string; name: string; steps: string[] };

/** One row per menu: the steps that share a name are one menu (its ID is its first step). */
export function menuGroups(): MenuGroup[] {
  const byName = new Map<string, MenuGroup>();
  for (const [step, name] of Object.entries(SHORT_STEP)) {
    const g = byName.get(name);
    if (g) g.steps.push(step);
    else byName.set(name, { id: step, name, steps: [step] });
  }
  return [...byName.values()];
}

/** The saved renames ({ menu ID: name }), cleaned: only known menus, plain text, at most 60 characters. */
export function cleanNames(raw: unknown): Record<string, string> {
  const ids = new Set(menuGroups().map((g) => g.id));
  const out: Record<string, string> = {};
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      v = {};
    }
  }
  if (!v || typeof v !== "object") return out;
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    const name = String(n ?? "").replace(/\s+/g, " ").trim().slice(0, MENU_NAME_MAX);
    if (ids.has(k) && name) out[k] = name;
  }
  return out;
}

/** Step ID → the name to show (the rename of its menu, else the plain name). */
export function stepNames(renames: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of menuGroups()) for (const s of g.steps) out[s] = renames[g.id] ?? g.name;
  return out;
}

/** The saved renames (read when the page is shown). */
export async function loadMenuNames(): Promise<Record<string, string>> {
  const { getSettings } = await import("@/lib/settings");
  return cleanNames(await getSettings().then((x) => x.phoneMenuNames).catch(() => null));
}

/** The menus a call went through, in order (the same menu twice in a row is shown once). */
export function menusInOrder(events: { kind: string; step: string | null; label: string }[], names: Record<string, string>): string[] {
  const out: string[] = [];
  for (const e of events) {
    if (e.kind !== "step") continue;
    const step = e.step ?? (/^[a-z0-9-]+$/.test(e.label) ? e.label : null);
    const name = step ? names[step] : undefined;
    if (name && out[out.length - 1] !== name) out.push(name);
  }
  return out;
}
