import { MENU_COMBOS, wholeCurrent, type PromptKey, type PromptOverrides } from "@/lib/ivr/prompts";
import { SCREENS } from "@/lib/ivr/screens";

/**
 * The screen editor (Abraham, Nov 26, 2026): from Admin, with no code change, the Owner can
 *  - put a menu's lines in any order, turn any line on or off, and add a line anywhere (any recording from the list,
 *    or a new one typed in Admin) on the menus built from fixed lines;
 *  - add lines at the end of any screen that waits for a key;
 *  - choose what a key does on any screen: go to a screen, ring a staff extension (its hours and voicemail), a
 *    voicemail box, play lines then come back, send a text (or a picture text), forward the call, add an item, or go back.
 * Star and pound stay as built. A key the screen does not already use works only once its line is added and on. A new
 * line starts off. With nothing saved, every screen plays and acts exactly as built.
 * Stored in the setting `screenEditor` (JSON).
 */

/**
 * pause (new plan 3B item 1h): milliseconds of quiet after the line (500, 750 or 1000); none when absent.
 * when (new plan 3B item 1g): the line plays only in this case; every time when absent.
 */
export type Line = { ref: string; on: boolean; pause?: LinePause; when?: LineWhen; switchKey?: string };
export const LINE_WHENS = ["firstTime", "cartItems", "cartEmpty", "officeOpen", "officeClosed", "switchOn", "knownCaller", "newCaller"] as const;
export type LineWhen = (typeof LINE_WHENS)[number];
export const WHEN_LABEL: Record<LineWhen, string> = {
  firstTime: "First time on this screen only",
  cartItems: "Only when the cart has items",
  cartEmpty: "Only when the cart is empty",
  officeOpen: "Only during office hours",
  officeClosed: "Only after hours",
  switchOn: "Only when a switch is on",
  knownCaller: "Only when the caller is a saved customer", // new plan B5 (RS #14): caller ID matches a customer; identity not confirmed
  newCaller: "Only when the caller is not a saved customer",
};
/** The answers for this call step (worked out only when a line asks); switches: each Owner switch a line names. */
export type WhenFacts = Partial<Record<Exclude<LineWhen, "switchOn" | "firstTime">, boolean>> & { switches?: Record<string, boolean>; seen?: readonly string[] };
export const LINE_PAUSES = [500, 750, 1000] as const;
export type LinePause = (typeof LINE_PAUSES)[number];
export const PAUSE_LABEL: Record<LinePause, string> = { 500: "Half a second", 750: "Three quarters of a second", 1000: "One second" };
export type KeyAction =
  | { type: "screen"; target: string }
  | { type: "ring"; ext: string }
  | { type: "voicemail"; box: string }
  | { type: "play"; lines: string[] }
  | { type: "text"; text: string; picture?: string }
  | { type: "forward"; phone: string }
  | { type: "item"; productId: number }
  | { type: "back" }
  // New plan 3D item 4 (Dec 2, 2026), only with the Owner's "Use the Phone screens editor" switch on:
  | { type: "category"; categoryId: number }
  | { type: "hangup"; line?: string };
export type KeyDef = { key: string; on: boolean; line?: string; action: KeyAction };
/**
 * The Owner's own screens (new plan 9C item 19, Dec 2, 2026): a name and on/off here; the screen's lines are
 * extra["own:<id>"] and its keys keys["own:<id>"], so the usual line and key controls work on it. A caller reaches one
 * only from a key set to "Go to another screen", and only with the Use the Phone screens editor switch on.
 */
export type OwnScreen = { name: string; on: boolean };
export type Editor = { layouts: Record<string, Line[]>; extra: Record<string, Line[]>; keys: Record<string, KeyDef[]>; own?: Record<string, OwnScreen> };
export const OWN_PREFIX = "own:";
export const isOwnScreen = (screen: string) => screen.startsWith(OWN_PREFIX);

export const EMPTY_EDITOR: Editor = { layouts: {}, extra: {}, keys: {} };
export const KEY_ACTIONS: Record<KeyAction["type"], string> = {
  screen: "Go to another menu or step",
  ring: "Ring a staff extension (its hours and voicemail)",
  voicemail: "Go to a voicemail box",
  play: "Play recording lines, then come back to this menu",
  text: "Send a text or picture text",
  forward: "Forward the call to a phone number",
  item: "Add an item to the cart",
  category: "Open an item list (a category)",
  hangup: "Hang up after a goodbye line",
  back: "Go back (the same as star)",
};

/** Built parts that are not recordings: the shared go-back line, a half pause, and key 7's hours from the Hours page. */
export const BUILT_PARTS = new Set(["star", "pause", "hours_lines"]);

/** The menu (layout) a combined slot belongs to: the coming-back bookings menu shares the bookings menu's. */
export function layoutIdFor(comboId: string): string {
  return comboId === "book_again" ? "book" : comboId;
}

/** A layout's default lines: its combined slot's lines (both variants for the shared ones), all on. */
export function defaultLayout(layoutId: string): Line[] {
  const parts = [...(MENU_COMBOS[layoutId] ?? [])];
  // The customer service hours line (Nov 26, 2026) sits right after 3a, so it can be turned off in Phone screens
  if (layoutId === "book" && parts.includes("book_r3a")) parts.splice(parts.indexOf("book_r3a") + 1, 0, "book_r3c");
  return parts.filter((p) => p !== "pause").map((ref) => ({ ref, on: true }));
}

export function parseEditor(v: unknown): Editor {
  const x = (v && typeof v === "object" ? v : {}) as Partial<Editor>;
  const lines = (l: unknown): Line[] =>
    Array.isArray(l)
      ? l
          .filter((y) => y && typeof y.ref === "string")
          .map((y) => ({
            ref: String(y.ref),
            on: y.on !== false,
            ...((LINE_PAUSES as readonly number[]).includes(Number(y.pause)) ? { pause: Number(y.pause) as LinePause } : {}),
            ...((LINE_WHENS as readonly string[]).includes(String(y.when)) && (y.when !== "switchOn" || /^[a-zA-Z0-9]+$/.test(String(y.switchKey ?? ""))) ? { when: String(y.when) as LineWhen } : {}),
            ...(y.when === "switchOn" && /^[a-zA-Z0-9]+$/.test(String(y.switchKey ?? "")) ? { switchKey: String(y.switchKey) } : {}),
          }))
      : [];
  const rec = <T>(o: unknown, f: (y: unknown) => T): Record<string, T> => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).map(([k, y]) => [k, f(y)]));
  return {
    layouts: rec(x.layouts, lines),
    extra: rec(x.extra, lines),
    keys: rec(x.keys, (k) => (Array.isArray(k) ? (k as KeyDef[]).filter((d) => d && /^[0-9]$/.test(d.key) && d.action && d.action.type in KEY_ACTIONS) : [])),
    ...(x.own && typeof x.own === "object"
      ? {
          own: Object.fromEntries(
            Object.entries(x.own as Record<string, unknown>)
              .filter(([k, v]) => /^[a-z0-9-]{1,40}$/.test(k) && v && typeof v === "object" && typeof (v as OwnScreen).name === "string")
              .map(([k, v]) => [k, { name: String((v as OwnScreen).name).slice(0, 80), on: (v as OwnScreen).on !== false }]),
          ),
        }
      : {}),
  };
}

/**
 * The parts to play this call: the layout's order and on/off over what the code would play now. Pauses stay with the
 * line after them; a built part missing from the layout keeps its place after the part before it; an added line plays
 * where it sits once on. No layout = exactly what the code plays.
 */
export function applyLayout(layout: Line[] | undefined, parts: readonly string[], facts?: WhenFacts, layoutId?: string): string[] {
  if (!layout?.length) return [...parts];
  // New plan 3B item 1g: a line whose case does not hold this call step is off for this step (no facts: every case holds)
  if (facts && layout.some((l) => l.when)) {
    const holds = (l: Line) =>
      l.when === "switchOn" ? facts.switches?.[l.switchKey ?? ""] !== false
      : l.when === "firstTime" ? !(layoutId && facts.seen?.includes(layoutId))
      : !l.when || facts[l.when] !== false;
    layout = layout.map((l) => (holds(l) ? l : { ...l, on: false }));
  }
  // units: a part with the pauses just before it
  const units: { part: string; pre: number }[] = [];
  let pre = 0;
  for (const p of parts) {
    if (p === "pause") pre++;
    else {
      units.push({ part: p, pre });
      pre = 0;
    }
  }
  const present = new Map(units.map((u) => [u.part, u]));
  const inLayout = new Set(layout.map((l) => l.ref));
  const out: string[] = [];
  // where each layout line ends in `out` (so a part placed "after" a switched-off line goes where that line would be)
  const endAt = new Map<string, number>();
  const emit = (u: { part: string; pre: number }) => out.push(...Array(u.pre).fill("pause"), u.part);
  for (const l of layout) {
    const u = present.get(l.ref);
    if (u) {
      if (l.on) emit(u);
    } else if (l.on && !isBuiltRef(l.ref)) out.push(l.ref); // an added line (only when on)
    // New plan 3B item 1h: the Owner's pause after this line ("pause:<ms>"; only stored pauses, see stripPauses)
    if (l.on && l.pause && (u || !isBuiltRef(l.ref))) out.push(`pause:${l.pause}`);
    endAt.set(l.ref, out.length);
  }
  // built parts the layout does not know (new in the code): after the part before them, as built; when that part is
  // switched off, where it would have played (after the lines the Owner put before and after it)
  units.forEach((u, i) => {
    if (inLayout.has(u.part)) return;
    const prev = units[i - 1]?.part;
    const shown = prev ? out.lastIndexOf(prev) : -1;
    const at = !prev ? 0 : shown >= 0 ? shown + 1 : inLayout.has(prev) ? Math.min(out.length, endAt.get(prev) ?? 0) : 0;
    out.splice(at, 0, ...Array(u.pre).fill("pause"), u.part);
  });
  return out;
}

/** Key actions added by the new plan: they act only with the Owner's switch on. */
export const NEW_PLAN_KEY_TYPES: readonly KeyAction["type"][] = ["category", "hangup"];

/**
 * The editor without the new-plan choices (the Phone screens editor switch is off): no pauses after lines and no keys
 * with a new-plan action, so the phone line is exactly today's.
 */
export function stripPauses(e: Editor): Editor {
  const strip = (o: Record<string, Line[]>) => Object.fromEntries(Object.entries(o).map(([k, l]) => [k, l.map(({ ref, on }) => ({ ref, on }))]));
  // own screens are new-plan too: off, they are not reached and no key goes to one
  const toOwn = (d: KeyDef) => d.action.type === "screen" && isOwnScreen(d.action.target);
  const keys = Object.fromEntries(Object.entries(e.keys).filter(([k]) => !isOwnScreen(k)).map(([k, list]) => [k, list.filter((d) => !NEW_PLAN_KEY_TYPES.includes(d.action.type) && !toOwn(d))]));
  const extra = Object.fromEntries(Object.entries(e.extra).filter(([k]) => !isOwnScreen(k)));
  return { layouts: strip(e.layouts), extra: strip(extra), keys };
}

/**
 * Deep check MN-02 option c (Dec 3, 2026): only the new-plan controls, without the Nov 26 editor changes: the Owner's own
 * screens (their lines and keys) and the new-plan key actions; the built screens' line order and lines stay as built.
 */
export function onlyNewPlan(e: Editor): Editor {
  const toOwn = (d: KeyDef) => d.action.type === "screen" && isOwnScreen(d.action.target);
  const keys = Object.fromEntries(Object.entries(e.keys).map(([k, list]) => [k, isOwnScreen(k) ? list : list.filter((d) => NEW_PLAN_KEY_TYPES.includes(d.action.type) || toOwn(d))]).filter(([, list]) => (list as KeyDef[]).length));
  const extra = Object.fromEntries(Object.entries(e.extra).filter(([k]) => isOwnScreen(k)));
  return { layouts: {}, extra, keys };
}

/** Set (or clear, with null) when one line plays. */
export function setLineWhen(e: Editor, where: { layout?: string; screen?: string }, index: number, when: LineWhen | null, switchKey?: string): Editor {
  return edit(e, where, (l) =>
    l.map((x, i) => {
      if (i !== index) return x;
      const { when: _w, switchKey: _s, ...rest } = x;
      if (!when || (when === "switchOn" && !switchKey)) return rest;
      return { ...rest, when, ...(when === "switchOn" ? { switchKey } : {}) };
    }),
  );
}

/** Set (or clear, with null) the pause after one line. */
export function setLinePause(e: Editor, where: { layout?: string; screen?: string }, index: number, pause: LinePause | null): Editor {
  return edit(e, where, (l) => l.map((x, i) => (i !== index ? x : pause ? { ...x, pause } : (({ pause: _p, ...rest }) => rest)(x))));
}

/** A line the code itself plays somewhere (a recording slot of a screen, or a built part), not an added line. */
function isBuiltRef(ref: string): boolean {
  // book_r3c: a built bookings menu line that is skipped when it has no upload, never played as an added line
  return BUILT_PARTS.has(ref) || ref === "book_r3c" || Object.values(MENU_COMBOS).some((p) => p.includes(ref));
}

/** Is this line in the screen's lines (its layouts or its end lines) and on? */
export function lineOnAt(e: Editor, screen: string, ref: string): boolean {
  const s = SCREENS[screen];
  const lists = [...(s?.combos ?? []).map((c) => e.layouts[layoutIdFor(c)] ?? []), e.extra[screen] ?? []];
  return lists.some((l) => l.some((x) => x.ref === ref && x.on));
}

/**
 * The Owner's key for this screen, when it may act now: on, not star or pound, and (for a key the screen does not
 * already use) its line added and on.
 */
export function activeKey(e: Editor, screen: string, digit: string | undefined): KeyDef | null {
  if (!digit || !/^[0-9]$/.test(digit)) return null;
  if (protectedKeys(screen).includes(digit)) return null; // an old stored key on a protected step is ignored
  const d = (e.keys[screen] ?? []).find((k) => k.key === digit && k.on);
  if (!d) return null;
  const built = (SCREENS[screen]?.keys ?? "").includes(digit);
  if (!built && !(d.line && lineOnAt(e, screen, d.line))) return null;
  return d;
}

/* ---------- editing (pure; the Admin actions save the result) ---------- */

const withLayout = (e: Editor, id: string, f: (l: Line[]) => Line[]): Editor => ({ ...e, layouts: { ...e.layouts, [id]: f([...(e.layouts[id] ?? defaultLayout(id))]) } });
const withExtra = (e: Editor, screen: string, f: (l: Line[]) => Line[]): Editor => ({ ...e, extra: { ...e.extra, [screen]: f([...(e.extra[screen] ?? [])]) } });
const edit = (e: Editor, where: { layout?: string; screen?: string }, f: (l: Line[]) => Line[]) => (where.layout ? withLayout(e, where.layout, f) : withExtra(e, where.screen!, f));

export function moveLine(e: Editor, where: { layout?: string; screen?: string }, index: number, dir: -1 | 1): Editor {
  return edit(e, where, (l) => {
    const j = index + dir;
    if (index < 0 || index >= l.length || j < 0 || j >= l.length) return l;
    [l[index], l[j]] = [l[j], l[index]];
    return l;
  });
}
export function toggleLine(e: Editor, where: { layout?: string; screen?: string }, index: number, on: boolean): Editor {
  return edit(e, where, (l) => l.map((x, i) => (i === index ? { ...x, on } : x)));
}
/** A new line starts off: nothing changes on the phone until the Owner turns it on. */
export function addLine(e: Editor, where: { layout?: string; screen?: string }, ref: string, at?: number): Editor {
  return edit(e, where, (l) => {
    const pos = at === undefined || at < 0 || at > l.length ? l.length : at;
    l.splice(pos, 0, { ref, on: false });
    return l;
  });
}
/** Only an added line can be removed; a built line is turned off instead. */
export function removeLine(e: Editor, where: { layout?: string; screen?: string }, index: number): Editor {
  return edit(e, where, (l) => (where.screen || !isBuiltRef(l[index]?.ref ?? "") ? l.filter((_, i) => i !== index) : l));
}

/**
 * Protected screens (Hark's Phases 1-3 review, item 3, Nov 26, 2026): the Terms, consent, payment, read-back and
 * voicemail password steps. A key set in Admin there could skip the caller's agreement, a payment or a password (a
 * 1 on the Terms step sent callers to the main menu, so no phone booking could finish). No Admin key is allowed on
 * them, a stored one is refused at publish, and a live call ignores it.
 */
const PROTECTED_SCREENS = new Set(["terms", "sms-consent", "pay-consent", "pay-choice", "readback", "addr-readback", "promo-consent", "paylink", "pay-approved", "pay-approved-text", "phonepay-go", "phonepay-retry", "pay-confirm-how", "pay-unconfirmed"]); // E17: payment steps listed Nov 30 21:00
export function isProtectedScreen(screen: string): boolean {
  return PROTECTED_SCREENS.has(screen) || screen.startsWith("vma-") || /consent/.test(screen);
}
/** The keys Admin may not set on this screen (every key on a protected screen). */
export function protectedKeys(screen: string): string {
  return isProtectedScreen(screen) ? "0123456789" : "";
}
export const PROTECTED_REASON = "This step is protected: it takes the caller's agreement, a payment, a read-back or a password, so its keys stay exactly as built.";
/** Admin keys stored on protected screens (refused when publishing). */
export function protectedKeyProblems(e: Editor): string[] {
  return Object.entries(e?.keys ?? {}).flatMap(([screen, list]) => (list ?? []).filter((k) => protectedKeys(screen).includes(k.key)).map((k) => `${screen}: key ${k.key}`));
}

/** Set (or replace) a key on a screen. Star and pound are reserved; a key starts as the Owner chose (on or off). */
export function setKey(e: Editor, screen: string, def: KeyDef): Editor | { error: string } {
  if (!/^[0-9]$/.test(def.key)) return { error: "Choose a key from 0 to 9. Star and pound stay as built." };
  if (!SCREENS[screen]?.choice && !(isOwnScreen(screen) && e.own?.[screen.slice(OWN_PREFIX.length)])) return { error: "This step does not wait for a key." };
  if (protectedKeys(screen).includes(def.key)) return { error: PROTECTED_REASON };
  const list = (e.keys[screen] ?? []).filter((k) => k.key !== def.key);
  return { ...e, keys: { ...e.keys, [screen]: [...list, def].sort((a, b) => a.key.localeCompare(b.key)) } };
}
export function removeKey(e: Editor, screen: string, key: string): Editor {
  return { ...e, keys: { ...e.keys, [screen]: (e.keys[screen] ?? []).filter((k) => k.key !== key) } };
}

/**
 * Does the combined recording whole_<id> fit (Hark's review 2, item 1)? Only when it is on the line, these parts are
 * exactly its lines, the layout from Admin leaves them exactly so (every line on, none moved, none added), and the
 * lines still have the words and recordings it was made for. Otherwise the separate lines play.
 */
export function wholeFits(id: string, parts: readonly string[], layout: Line[] | undefined, overrides: PromptOverrides): boolean {
  const combo = MENU_COMBOS[id];
  if (!combo || !overrides[`whole_${id}` as PromptKey]?.recordingId) return false;
  // New plan 3C item 4: a line that plays only in some cases means the screen is not always the combined recording's lines
  if (layout?.some((l) => l.when)) return false;
  const want = combo.join("|");
  return parts.join("|") === want && applyLayout(layout, parts).join("|") === want && wholeCurrent(id, overrides);
}
