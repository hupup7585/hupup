/**
 * New plan 9C item 23 (Abraham, Dec 2, 2026): main-menu key 2 (instructions) and key 6 (learn about our rentals): which
 * recordings play for each attraction type, set on Phone settings (setting phoneAttractionLines, JSON by type key).
 * Blank = today's lines. Only recording slots can be chosen, so every word keeps the draft, approve and version flow
 * in Hotline prompts; a chosen slot still waiting for approval behaves as today (instructions: customer service).
 * The types themselves (1 jumping balloons, 2 laser tag, 3 paddle boats) stay as the recorded key 2 and key 6 menus
 * say them; each type's category is set in Catalog > Item types.
 */
export const ATTRACTION_TYPES = [
  { key: "1", label: "Jumping Balloons", instr: ["instr_balloons"], learn: "learn_balloons" },
  { key: "2", label: "Laser Tag", instr: ["instr_laser_1", "instr_laser_2", "instr_laser_3"], learn: "learn_laser" },
  { key: "3", label: "Paddle Boats", instr: ["instr_paddle"], learn: "learn_paddle" },
] as const;
export type AttractionKey = (typeof ATTRACTION_TYPES)[number]["key"];
export type AttractionLines = Partial<Record<AttractionKey, { instr?: string[]; learn?: string }>>;
export const MAX_INSTR_PARTS = 5;

const slot = (v: unknown) => (typeof v === "string" && /^[a-z0-9_]{1,80}$/.test(v) ? v : undefined);

export function parseAttractionLines(text: unknown): AttractionLines {
  let raw: unknown;
  try {
    raw = JSON.parse(String(text ?? "").trim() || "{}");
  } catch {
    raw = {};
  }
  const out: AttractionLines = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const t of ATTRACTION_TYPES) {
    const r = (raw as Record<string, unknown>)[t.key];
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    const instr = Array.isArray(x.instr) ? x.instr.map(slot).filter((s): s is string => Boolean(s)).slice(0, MAX_INSTR_PARTS) : [];
    const learn = slot(x.learn);
    if (instr.length || learn) out[t.key] = { ...(instr.length ? { instr } : {}), ...(learn ? { learn } : {}) };
  }
  return out;
}

/** The lines for a type: the Owner's choice, else today's. */
export function attractionLines(settings: Record<string, unknown> | undefined, key: AttractionKey): { instr: string[]; learn: string } {
  const t = ATTRACTION_TYPES.find((x) => x.key === key)!;
  const own = parseAttractionLines(settings?.phoneAttractionLines)[key] ?? {};
  return { instr: own.instr ?? [...t.instr], learn: own.learn ?? t.learn };
}
