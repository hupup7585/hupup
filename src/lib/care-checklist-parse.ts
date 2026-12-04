/**
 * Admin idea #4 (Dec 4, 2026): cleaning steps per item, browser safe (no db). The setting careChecklists holds one line
 * per item: "item ID: step, step, step" (for example "12: Sweep, Wipe the walls, Check the blower"). Empty = no list.
 */
export type CareChecklists = Map<number, string[]>;

export function parseCareChecklists(raw: unknown): CareChecklists {
  const out: CareChecklists = new Map();
  if (typeof raw !== "string") return out;
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s*:\s*(.+)$/.exec(line);
    if (!m) continue;
    const steps = [...new Set(m[2].split(",").map((x) => x.trim().slice(0, 80)).filter(Boolean))].slice(0, 20);
    if (steps.length) out.set(Number(m[1]), steps);
  }
  return out;
}

/** The rule for the setting: every non-empty line is "item ID: step, step". */
export function careChecklistsRule(raw: unknown): string | null {
  if (typeof raw !== "string") return "Write one line per item.";
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!/^\s*\d+\s*:\s*\S/.test(line)) return `This line needs "item ID: step, step": ${line.trim().slice(0, 60)}`;
  }
  return null;
}

export const checklistFor = (st: Record<string, unknown>, productId: number): string[] => parseCareChecklists(st.careChecklists).get(productId) ?? [];
