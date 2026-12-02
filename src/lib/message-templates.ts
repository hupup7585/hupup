import { getSettings } from "@/lib/settings";
import { DELIVERY_TEMPLATES, type TemplateKey } from "@/lib/delivery-templates";

/**
 * New plan item 33 (Abraham, Dec 2, 2026), Messages and triggers > Templates. One setting ("messageTemplates", JSON)
 * holds what the Owner changed in the list: the order, which texts are off, and his own templates. Empty (the default)
 * = today's list exactly: the four approved driver texts, all on, in today's order (R5).
 *
 * - Driver texts: the four approved ones (their words on Settings > Wording) plus any the Owner adds. Off = not in the
 *   driver's list (kept, can be turned on again). Order = the order in the driver's list.
 * - The Owner's own templates: new words start as a draft; only approved words are ever sent. A template that is not a
 *   driver text has nothing that sends it yet: it shows "Needs Claude to connect" (R4) until a trigger sends it.
 * Every change goes through the settings history (who, when, old, new; Undo the last change) and the Activity log.
 */
export const TEMPLATES_KEY = "messageTemplates";

export type CustomTemplate = {
  id: string;
  label: string;
  /** "driver": in the driver's list on Deliveries; "other": waits for a trigger (Needs Claude to connect) */
  use: "driver" | "other";
  /** The approved words (sent); null until the first draft is approved */
  text: string | null;
  /** Words waiting for the Owner's approval (never sent) */
  draft: string | null;
};
export type TemplateState = { order: string[]; off: string[]; custom: CustomTemplate[] };

export const BUILTIN_DRIVER = Object.keys(DELIVERY_TEMPLATES).map((k) => `deliverytext.${k}`);
export const EMPTY_STATE: TemplateState = { order: [], off: [], custom: [] };
const MAX_CUSTOM = 40;
export const MAX_TEMPLATE_CHARS = 320;
export const MAX_LABEL_CHARS = 60;

/** Checks the Owner's own words (plain text, no blanks, no links other than plain words, not too long). */
export function checkTemplateWords(text: string): string | null {
  const t = text.trim();
  if (!t) return "Write the words first.";
  if (t.length > MAX_TEMPLATE_CHARS) return `Keep it under ${MAX_TEMPLATE_CHARS} characters (two texts).`;
  if (/[<>]/.test(t)) return "Plain words only (no < or > signs).";
  if (/\{[^}]*\}/.test(t)) return "A new template cannot fill in changing parts like {date} yet (Needs Claude to connect). Use plain words.";
  return null;
}

export function checkLabel(label: string): string | null {
  const t = label.trim();
  if (!t) return "Give the template a name.";
  if (t.length > MAX_LABEL_CHARS) return `Keep the name under ${MAX_LABEL_CHARS} characters.`;
  if (/[<>{}]/.test(t)) return "Plain words only in the name.";
  return null;
}

/** Reads and checks a stored list; anything broken is a plain-English reason (the check used on save). */
export function parseTemplates(raw: string): { ok: true; value: TemplateState } | { ok: false; error: string } {
  if (!raw.trim()) return { ok: true, value: { ...EMPTY_STATE } };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The template list is not readable." };
  }
  const o = v as Partial<TemplateState>;
  if (!o || typeof o !== "object" || !Array.isArray(o.order) || !Array.isArray(o.off) || !Array.isArray(o.custom)) return { ok: false, error: "The template list is not complete." };
  if (o.custom.length > MAX_CUSTOM) return { ok: false, error: `Up to ${MAX_CUSTOM} of your own templates.` };
  const ids = new Set<string>();
  for (const c of o.custom) {
    if (!c || typeof c.id !== "string" || !/^c\d{1,12}$/.test(c.id) || ids.has(c.id)) return { ok: false, error: "A template has a broken number." };
    ids.add(c.id);
    if (c.use !== "driver" && c.use !== "other") return { ok: false, error: "Choose where the template is used." };
    const bad = checkLabel(String(c.label ?? "")) ?? (c.text !== null ? checkTemplateWords(String(c.text)) : null) ?? (c.draft !== null && c.draft !== undefined ? checkTemplateWords(String(c.draft)) : null);
    if (bad) return { ok: false, error: `${c.label || "A template"}: ${bad}` };
  }
  const known = new Set([...BUILTIN_DRIVER, ...[...ids].map((i) => `custom.${i}`)]);
  for (const k of [...o.order, ...o.off]) if (typeof k !== "string" || !known.has(k)) return { ok: false, error: "The list names a template that does not exist." };
  return { ok: true, value: { order: [...new Set(o.order)], off: [...new Set(o.off)], custom: o.custom.map((c) => ({ id: c.id, label: c.label.trim(), use: c.use, text: c.text?.trim() || null, draft: c.draft?.trim() || null })) } };
}

/** For the settings check (All settings and this page): null = fine. */
export const checkTemplatesSetting = (raw: string) => {
  const r = parseTemplates(raw);
  if (!r.ok) return r.error;
  // audit (Dec 2, 2026): the same rule as Approve on the Templates page, so All Settings cannot skip it
  const unnamed = r.value.custom.find((c) => c.use === "driver" && c.text && !/hup up attractions/i.test(c.text));
  return unnamed ? `${unnamed.label}: a driver text goes to customers, so it must name Hup Up Attractions.` : null;
};

/** The driver list keys in their order: the Owner's order first, then any not placed yet (new ones at the end). */
export function driverOrder(state: TemplateState): string[] {
  const all = [...BUILTIN_DRIVER, ...state.custom.filter((c) => c.use === "driver").map((c) => `custom.${c.id}`)];
  const placed = state.order.filter((k) => all.includes(k));
  return [...placed, ...all.filter((k) => !placed.includes(k))];
}

export async function loadTemplates(): Promise<TemplateState> {
  const s = (await getSettings()) as unknown as Record<string, string>;
  const r = parseTemplates(String(s[TEMPLATES_KEY] ?? ""));
  return r.ok ? r.value : { ...EMPTY_STATE }; // a broken value never stops the drivers' texts: today's list
}

export type DriverChoice = { key: string; label: string };

/**
 * The driver's list on Deliveries, in order, on only. A template of the Owner's own is listed once its words are
 * approved. The words themselves are read on the server when sending (never from the browser).
 */
export async function driverChoices(): Promise<DriverChoice[]> {
  const state = await loadTemplates();
  const off = new Set(state.off);
  const out: DriverChoice[] = [];
  for (const k of driverOrder(state)) {
    if (off.has(k)) continue;
    if (k.startsWith("deliverytext.")) {
      const t = DELIVERY_TEMPLATES[k.slice(13) as TemplateKey];
      if (t) out.push({ key: k.slice(13), label: t.label });
    } else {
      const c = state.custom.find((x) => `custom.${x.id}` === k);
      if (c?.text) out.push({ key: k, label: c.label });
    }
  }
  return out;
}

/** The approved words of an on driver template of the Owner's own ("custom.c123"), or null. */
export async function customDriverText(key: string): Promise<{ label: string; text: string } | null> {
  const state = await loadTemplates();
  if (state.off.includes(key)) return null;
  const c = state.custom.find((x) => `custom.${x.id}` === key && x.use === "driver");
  return c?.text ? { label: c.label, text: c.text } : null;
}

/** An approved driver text is on (a built-in one turned off is not sent). */
export async function builtinDriverOn(key: TemplateKey): Promise<boolean> {
  return !(await loadTemplates()).off.includes(`deliverytext.${key}`);
}

/** One change on the Templates page. Pure (tested): returns the new list or a plain-English reason. */
export type TemplateOp =
  | { op: "add"; label: string; use: "driver" | "other"; words: string; id: string }
  | { op: "rename"; id: string; label: string }
  | { op: "draft"; id: string; words: string }
  | { op: "approve"; id: string }
  | { op: "discard"; id: string }
  | { op: "remove"; id: string }
  | { op: "toggle"; key: string }
  | { op: "move"; key: string; dir: "up" | "down" };

export function applyTemplateOp(state: TemplateState, o: TemplateOp): { ok: true; value: TemplateState } | { ok: false; error: string } {
  const s: TemplateState = { order: [...state.order], off: [...state.off], custom: state.custom.map((c) => ({ ...c })) };
  const find = (id: string) => s.custom.find((c) => c.id === id);
  switch (o.op) {
    case "add": {
      const bad = checkLabel(o.label) ?? checkTemplateWords(o.words);
      if (bad) return { ok: false, error: bad };
      if (s.custom.length >= MAX_CUSTOM) return { ok: false, error: `Up to ${MAX_CUSTOM} of your own templates.` };
      s.custom.push({ id: o.id, label: o.label.trim(), use: o.use, text: null, draft: o.words.trim() });
      break;
    }
    case "rename": {
      const c = find(o.id);
      if (!c) return { ok: false, error: "That template is gone." };
      const bad = checkLabel(o.label);
      if (bad) return { ok: false, error: bad };
      c.label = o.label.trim();
      break;
    }
    case "draft": {
      const c = find(o.id);
      if (!c) return { ok: false, error: "That template is gone." };
      const bad = checkTemplateWords(o.words);
      if (bad) return { ok: false, error: bad };
      if (o.words.trim() === c.text) return { ok: false, error: "Those are the approved words already." };
      c.draft = o.words.trim();
      break;
    }
    case "approve": {
      const c = find(o.id);
      if (!c?.draft) return { ok: false, error: "There are no words waiting for approval." };
      // audit (Dec 2, 2026): a text that goes to customers says who it is from, like the four approved driver texts
      if (c.use === "driver" && !/hup up attractions/i.test(c.draft)) return { ok: false, error: "A driver text goes to customers, so it must name Hup Up Attractions (like the approved driver texts). Edit the words first." };
      c.text = c.draft;
      c.draft = null;
      break;
    }
    case "discard": {
      const c = find(o.id);
      if (!c?.draft) return { ok: false, error: "There are no words waiting for approval." };
      c.draft = null;
      break;
    }
    case "remove": {
      if (!find(o.id)) return { ok: false, error: "That template is gone." };
      s.custom = s.custom.filter((c) => c.id !== o.id);
      s.order = s.order.filter((k) => k !== `custom.${o.id}`);
      s.off = s.off.filter((k) => k !== `custom.${o.id}`);
      break;
    }
    case "toggle": {
      const known = BUILTIN_DRIVER.includes(o.key) || s.custom.some((c) => `custom.${c.id}` === o.key);
      if (!known) return { ok: false, error: "That template is gone." };
      s.off = s.off.includes(o.key) ? s.off.filter((k) => k !== o.key) : [...s.off, o.key];
      break;
    }
    case "move": {
      const list = driverOrder(s);
      const i = list.indexOf(o.key);
      const j = o.dir === "up" ? i - 1 : i + 1;
      if (i < 0) return { ok: false, error: "Only driver texts have an order." };
      if (j < 0 || j >= list.length) return { ok: false, error: o.dir === "up" ? "It is first already." : "It is last already." };
      [list[i], list[j]] = [list[j], list[i]];
      s.order = list;
      break;
    }
  }
  const check = parseTemplates(JSON.stringify(s));
  return check.ok ? { ok: true, value: s } : check;
}
